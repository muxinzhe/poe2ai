import path from 'node:path';
import fs from 'node:fs/promises';
import type { Poe2DbEnrichment } from '../../../shared/types.js';
import { atomicWriteFile } from './storage.js';

export type Poe2DbKind = Poe2DbEnrichment['kind'];

export interface Poe2DbServiceOptions {
  dataDir: string;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
  ttlMs?: number;
  baseUrl?: string;
}

const DEFAULT_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const DEFAULT_TIMEOUT_MS = 5_000;
const DEFAULT_BASE_URL = 'https://poe2db.tw';
const BATCH_CONCURRENCY = 5;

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

export class Poe2DbService {
  private readonly cachePath: string;
  private readonly fetchFn: typeof fetch;
  private readonly timeoutMs: number;
  private readonly ttlMs: number;
  private readonly baseUrl: string;

  private cache: Record<string, Poe2DbEnrichment> | null = null;
  private readonly inFlight = new Map<string, Promise<Poe2DbEnrichment>>();
  private cacheLoadPromise: Promise<void> | null = null;
  private saveTimer: Promise<void> = Promise.resolve();

  constructor(options: Poe2DbServiceOptions) {
    this.cachePath = path.join(path.resolve(options.dataDir), 'poe2db-cache.json');
    this.fetchFn = options.fetchFn ?? fetch;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.ttlMs = options.ttlMs ?? DEFAULT_TTL_MS;
    this.baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, '');
  }

  private cacheKey(kind: Poe2DbKind, name: string): string {
    return `${kind}:${name.trim().toLowerCase()}`;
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

  private async fetchPage(url: string): Promise<string | null> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    timer.unref?.();

    try {
      const response = await this.fetchFn(url, {
        method: 'GET',
        headers: {
          'User-Agent': 'poe2ai/0.1 (metadata lookup)',
          Accept: 'text/html,application/xhtml+xml',
        },
        signal: controller.signal,
      });
      if (!response.ok) {
        return null;
      }
      return await response.text();
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  async lookup(kind: Poe2DbKind, name: string): Promise<Poe2DbEnrichment> {
    const trimmedName = name.trim();
    const key = this.cacheKey(kind, trimmedName);
    const slug = toPoe2DbSlug(trimmedName);
    const canonicalUrl = `${this.baseUrl}/us/${slug}`;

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
        const [cnHtml, usHtml] = await Promise.all([
          this.fetchPage(`${this.baseUrl}/cn/${slug}`),
          this.fetchPage(canonicalUrl),
        ]);

        const fallback: Poe2DbEnrichment = {
          query: trimmedName,
          kind,
          name: trimmedName,
          url: canonicalUrl,
          cachedAt: new Date().toISOString(),
        };

        if (!cnHtml && !usHtml) {
          // Do not poison the 7-day cache on complete network failure
          return fallback;
        }

        const cnTitle = cnHtml ? extractTitle(cnHtml) : undefined;
        const usTitle = usHtml ? extractTitle(usHtml) : undefined;
        const description =
          (usHtml ? extractMetaContent(usHtml, 'description') ?? extractMetaContent(usHtml, 'og:description') : undefined) ??
          (cnHtml ? extractMetaContent(cnHtml, 'description') ?? extractMetaContent(cnHtml, 'og:description') : undefined);
        const iconUrl =
          (usHtml ? extractIconUrl(usHtml) : undefined) ??
          (cnHtml ? extractIconUrl(cnHtml) : undefined);
        const tags =
          (usHtml ? extractTags(usHtml) : undefined) ??
          (cnHtml ? extractTags(cnHtml) : undefined);

        const enrichment: Poe2DbEnrichment = {
          query: trimmedName,
          kind,
          name: usTitle || trimmedName,
          ...(cnTitle ? { nameCn: cnTitle } : {}),
          ...(description ? { description } : {}),
          ...(tags ? { tags } : {}),
          ...(iconUrl ? { iconUrl } : {}),
          url: canonicalUrl,
          cachedAt: new Date().toISOString(),
        };

        this.cache![key] = enrichment;
        await this.persistCache();
        return enrichment;
      } catch {
        return {
          query: trimmedName,
          kind,
          name: trimmedName,
          url: canonicalUrl,
          cachedAt: new Date().toISOString(),
        };
      } finally {
        this.inFlight.delete(key);
      }
    })();

    this.inFlight.set(key, promise);
    return promise;
  }

  async batchLookup(
    items: Array<{ kind: Poe2DbKind; name: string }>,
  ): Promise<Record<string, Poe2DbEnrichment>> {
    const unique = new Map<string, { kind: Poe2DbKind; name: string }>();
    for (const item of items) {
      if (!item?.name?.trim()) continue;
      const key = this.cacheKey(item.kind, item.name);
      if (!unique.has(key)) {
        unique.set(key, { kind: item.kind, name: item.name.trim() });
      }
    }

    const entries = [...unique.entries()];
    const results: Record<string, Poe2DbEnrichment> = {};

    for (let i = 0; i < entries.length; i += BATCH_CONCURRENCY) {
      const slice = entries.slice(i, i + BATCH_CONCURRENCY);
      const resolved = await Promise.all(
        slice.map(async ([key, item]) => [key, await this.lookup(item.kind, item.name)] as const),
      );
      for (const [key, value] of resolved) {
        results[key] = value;
      }
    }

    return results;
  }
}
