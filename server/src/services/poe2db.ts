import path from 'node:path';
import fs from 'node:fs/promises';
import type { Poe2DbEnrichment } from '../../../shared/types.js';
import { atomicWriteFile } from './storage.js';
import type { TranslatorService } from './translator.js';

export type Poe2DbKind = Poe2DbEnrichment['kind'];

export interface Poe2DbServiceOptions {
  dataDir: string;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
  ttlMs?: number;
  baseUrl?: string;
  minIntervalMs?: number;
  cooldownMs?: number;
  translator?: TranslatorService;
}

const DEFAULT_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const DEFAULT_TIMEOUT_MS = 5_000;
const DEFAULT_BASE_URL = 'https://poe2db.tw';
const DEFAULT_MIN_INTERVAL_MS = 1_200; // >= 1.2s between live requests
const DEFAULT_COOLDOWN_MS = 10 * 60 * 1000; // 10 min circuit-breaker on 403/429/503

export function toPoe2DbSlug(name: string): string {
  const cleaned = name
    .trim()
    .replace(/['’]/g, '')
    .replace(/[^\p{L}\p{N}\s_-]+/gu, ' ')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '');
  return encodeURIComponent(cleaned || name.trim());
}

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, num: string) => String.fromCodePoint(Number(num)))
    .replace(/\s+/g, ' ')
    .trim();
}

function extractMetaContent(html: string, key: string): string | undefined {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const patterns = [
    new RegExp(`<meta[^>]+(?:name|property)=["']${escaped}["'][^>]+content=["']([^"']+)["']`, 'i'),
    new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+(?:name|property)=["']${escaped}["']`, 'i'),
  ];
  for (const re of patterns) {
    const match = re.exec(html);
    if (match?.[1]) {
      const value = decodeHtmlEntities(match[1]);
      if (value) return value;
    }
  }
  return undefined;
}

function extractTitle(html: string): string | undefined {
  const h1 = /<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(html);
  if (h1?.[1]) {
    const stripped = decodeHtmlEntities(h1[1].replace(/<[^>]+>/g, ''));
    if (stripped) return stripped;
  }
  const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  if (title?.[1]) {
    const cleaned = decodeHtmlEntities(
      title[1].replace(/\s*[-|–—]\s*(?:PoE2DB|Path of Exile|流亡2编年史|流放之路2|編年史|编年史).*$/i, ''),
    );
    if (cleaned) return cleaned;
  }
  return undefined;
}

function extractTags(html: string): string[] | undefined {
  const keywords = extractMetaContent(html, 'keywords');
  if (!keywords) return undefined;
  const tags = keywords
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part.length > 0 && part.length <= 40);
  return tags.length > 0 ? [...new Set(tags)].slice(0, 12) : undefined;
}

function extractIconUrl(html: string): string | undefined {
  const ogImage = extractMetaContent(html, 'og:image');
  if (ogImage && /^https?:\/\//i.test(ogImage)) {
    return ogImage;
  }
  const cdnMatch = /<img[^>]+src=["'](https:\/\/cdn\.poe2db\.tw\/[^"']+)["']/i.exec(html);
  if (cdnMatch?.[1]) {
    return decodeHtmlEntities(cdnMatch[1]);
  }
  return undefined;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const t = setTimeout(resolve, ms);
    t.unref?.();
  });
}

export class Poe2DbService {
  private readonly cachePath: string;
  private readonly fetchFn: typeof fetch;
  private readonly timeoutMs: number;
  private readonly ttlMs: number;
  private readonly baseUrl: string;
  private readonly minIntervalMs: number;
  private readonly cooldownMs: number;
  private readonly translator?: TranslatorService;

  private cache: Record<string, Poe2DbEnrichment> | null = null;
  private readonly inFlight = new Map<string, Promise<Poe2DbEnrichment>>();
  private cacheLoadPromise: Promise<void> | null = null;
  private saveTimer: Promise<void> = Promise.resolve();

  // Anti-ban protection: strict serial fetch queue + rate limit + 403/429/503 circuit breaker
  private fetchQueue: Promise<void> = Promise.resolve();
  private lastFetchAt = 0;
  private blockedUntil = 0;

  constructor(options: Poe2DbServiceOptions) {
    this.cachePath = path.join(path.resolve(options.dataDir), 'poe2db-cache.json');
    this.fetchFn = options.fetchFn ?? fetch;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.ttlMs = options.ttlMs ?? DEFAULT_TTL_MS;
    this.baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, '');
    this.minIntervalMs = options.minIntervalMs ?? DEFAULT_MIN_INTERVAL_MS;
    this.cooldownMs = options.cooldownMs ?? DEFAULT_COOLDOWN_MS;
    this.translator = options.translator;
  }

  private cacheKey(kind: Poe2DbKind, name: string): string {
    return `${kind}:${name.trim().toLowerCase()}`;
  }

  private offlineNameCn(kind: Poe2DbKind, name: string): string | undefined {
    if (!this.translator) return undefined;
    if (kind === 'gem') return this.translator.translateGemName(name);
    if (kind === 'passive') return this.translator.translatePassiveName(name);
    return this.translator.translateItemName(name);
  }

  private buildFallback(kind: Poe2DbKind, name: string): Poe2DbEnrichment {
    const slug = toPoe2DbSlug(name);
    const nameCn = this.offlineNameCn(kind, name);
    return {
      query: name,
      kind,
      name,
      ...(nameCn ? { nameCn } : {}),
      url: `${this.baseUrl}/tw/${slug}`,
      cachedAt: new Date().toISOString(),
    };
  }

  private async ensureCacheLoaded(): Promise<void> {
    if (this.cache !== null) return;
    if (this.cacheLoadPromise) return this.cacheLoadPromise;

    this.cacheLoadPromise = (async () => {
      try {
        const raw = await fs.readFile(this.cachePath, 'utf8');
        const parsed = JSON.parse(raw) as unknown;
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          this.cache = parsed as Record<string, Poe2DbEnrichment>;
        } else {
          this.cache = {};
        }
      } catch {
        this.cache = {};
      } finally {
        this.cacheLoadPromise = null;
      }
    })();

    return this.cacheLoadPromise;
  }

  private persistCache(): Promise<void> {
    const snapshot = JSON.stringify(this.cache ?? {}, null, 2) + '\n';
    this.saveTimer = this.saveTimer.then(
      () => atomicWriteFile(this.cachePath, snapshot).catch(() => undefined),
      () => atomicWriteFile(this.cachePath, snapshot).catch(() => undefined),
    );
    return this.saveTimer;
  }

  private isFresh(entry: Poe2DbEnrichment): boolean {
    const ts = Date.parse(entry.cachedAt);
    if (Number.isNaN(ts)) return false;
    return Date.now() - ts < this.ttlMs;
  }

  private runSerializedFetch<T>(fn: () => Promise<T>): Promise<T> {
    const task = this.fetchQueue.then(async () => {
      if (this.minIntervalMs > 0 && this.lastFetchAt > 0) {
        const elapsed = Date.now() - this.lastFetchAt;
        if (elapsed < this.minIntervalMs) {
          await sleep(this.minIntervalMs - elapsed);
        }
      }
      this.lastFetchAt = Date.now();
      return fn();
    });
    this.fetchQueue = task.then(
      () => undefined,
      () => undefined,
    );
    return task;
  }

  private async fetchPage(url: string): Promise<{ html: string | null; blocked: boolean }> {
    if (Date.now() < this.blockedUntil) {
      return { html: null, blocked: true };
    }

    return this.runSerializedFetch(async () => {
      if (Date.now() < this.blockedUntil) {
        return { html: null, blocked: true };
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);
      timer.unref?.();

      try {
        const response = await this.fetchFn(url, {
          method: 'GET',
          headers: {
            'User-Agent': 'poe2ai/0.1 (single on-demand lookup)',
            Accept: 'text/html,application/xhtml+xml',
          },
          signal: controller.signal,
        });

        if (response.status === 403 || response.status === 429 || response.status === 503) {
          this.blockedUntil = Date.now() + this.cooldownMs;
          return { html: null, blocked: true };
        }
        if (!response.ok) {
          return { html: null, blocked: false };
        }
        return { html: await response.text(), blocked: false };
      } catch {
        return { html: null, blocked: false };
      } finally {
        clearTimeout(timer);
      }
    });
  }

  /**
   * Explicit single on-demand lookup (at most 1 HTTP request to /tw/<slug>, rate-limited & circuit-broken).
   */
  async lookup(kind: Poe2DbKind, name: string): Promise<Poe2DbEnrichment> {
    const trimmedName = name.trim();
    const key = this.cacheKey(kind, trimmedName);
    const slug = toPoe2DbSlug(trimmedName);
    const twUrl = `${this.baseUrl}/tw/${slug}`;

    await this.ensureCacheLoaded();
    const cached = this.cache?.[key];
    if (cached && this.isFresh(cached)) {
      return cached;
    }

    const existing = this.inFlight.get(key);
    if (existing) {
      return existing;
    }

    const promise = (async (): Promise<Poe2DbEnrichment> => {
      try {
        const { html: twHtml } = await this.fetchPage(twUrl);
        if (!twHtml) {
          return this.buildFallback(kind, trimmedName);
        }

        const cnTitle = extractTitle(twHtml) ?? this.offlineNameCn(kind, trimmedName);
        const description =
          extractMetaContent(twHtml, 'description') ??
          extractMetaContent(twHtml, 'og:description');
        const iconUrl = extractIconUrl(twHtml);
        const tags = extractTags(twHtml);

        const enrichment: Poe2DbEnrichment = {
          query: trimmedName,
          kind,
          name: trimmedName,
          ...(cnTitle ? { nameCn: cnTitle } : {}),
          ...(description ? { description } : {}),
          ...(tags ? { tags } : {}),
          ...(iconUrl ? { iconUrl } : {}),
          url: twUrl,
          cachedAt: new Date().toISOString(),
        };

        this.cache![key] = enrichment;
        await this.persistCache();
        return enrichment;
      } catch {
        return this.buildFallback(kind, trimmedName);
      } finally {
        this.inFlight.delete(key);
      }
    })();

    this.inFlight.set(key, promise);
    return promise;
  }

  /**
   * Safe cache/offline-only batch lookup: NEVER bulk-scrapes poe2db.tw.
   * Returns locally cached entries or offline dictionary enrichments with canonical poe2db.tw links.
   */
  async batchLookup(
    items: Array<{ kind: Poe2DbKind; name: string }>,
  ): Promise<Record<string, Poe2DbEnrichment>> {
    await this.ensureCacheLoaded();
    const results: Record<string, Poe2DbEnrichment> = {};

    for (const item of items) {
      if (!item?.name?.trim()) continue;
      const trimmed = item.name.trim();
      const key = this.cacheKey(item.kind, trimmed);
      if (results[key]) continue;

      const cached = this.cache?.[key];
      if (cached && this.isFresh(cached)) {
        results[key] = cached;
      } else {
        results[key] = this.buildFallback(item.kind, trimmed);
      }
    }

    return results;
  }
}
