import zlib from 'node:zlib';
import { HttpError } from '../httpError.js';

export interface ResolvedExternalUrl {
  site: string;
  downloadUrl: string;
}

interface SiteRule {
  site: string;
  protocolId: string;
  matchAndExtract: (url: string) => string | null;
  buildDownloadUrl: (id: string) => string;
}

function stripQueryHashAndTrailingSlash(segment: string): string {
  return segment.split(/[?#]/, 1)[0].replace(/\/+$/, '').trim();
}

function extractByRegex(url: string, regex: RegExp): string | null {
  const match = regex.exec(url);
  if (!match || !match[1]) {
    return null;
  }
  const cleaned = stripQueryHashAndTrailingSlash(match[1]);
  return cleaned.length > 0 ? cleaned : null;
}

/**
 * Mirrors BuildSiteTools.lua websiteList from PathOfBuilding-PoE2.
 */
const SITE_RULES: SiteRule[] = [
  {
    site: 'maxroll.gg',
    protocolId: 'maxroll',
    matchAndExtract: (url) =>
      extractByRegex(url, /^https?:\/\/(?:www\.)?maxroll\.gg\/poe2\/(?:api\/)?pob\/([^?#\s]+)/i),
    buildDownloadUrl: (id) => `https://maxroll.gg/poe2/api/pob/${id}`,
  },
  {
    site: 'pob.codes',
    protocolId: 'pobcodes',
    matchAndExtract: (url) =>
      extractByRegex(url, /^https?:\/\/(?:www\.)?pob\.codes\/b\/([A-Za-z0-9_-]+)/i) ??
      extractByRegex(url, /^https?:\/\/api\.pob\.codes\/([A-Za-z0-9_-]+)\/raw(?:[/?#]|$)/i),
    buildDownloadUrl: (id) => `https://api.pob.codes/${id}/raw`,
  },
  {
    site: 'pobb.in',
    protocolId: 'pobbin',
    matchAndExtract: (url) =>
      extractByRegex(url, /^https?:\/\/(?:www\.)?pobb\.in\/pob\/([^?#\s]+)/i) ??
      extractByRegex(url, /^https?:\/\/(?:www\.)?pobb\.in\/([^?#\s]+)/i),
    buildDownloadUrl: (id) => `https://pobb.in/pob/${id}`,
  },
  {
    site: 'poe.ninja',
    protocolId: 'poeninja',
    matchAndExtract: (url) =>
      extractByRegex(url, /^https?:\/\/(?:www\.)?poe2?\.ninja\/(?:poe2\/)?pob\/raw\/([^?#\s]+)/i) ??
      extractByRegex(url, /^https?:\/\/(?:www\.)?poe2?\.ninja\/(?:poe2\/)?pob\/([^?#\s]+)/i),
    buildDownloadUrl: (id) => `https://poe.ninja/poe2/pob/raw/${id}`,
  },
  {
    site: 'poe2db.tw',
    protocolId: 'poe2db',
    matchAndExtract: (url) =>
      extractByRegex(url, /^https?:\/\/(?:www\.)?poe2db\.tw\/(?:[a-z]{2}\/)?pob\/([^/?#\s]+)\/raw/i) ??
      extractByRegex(url, /^https?:\/\/(?:www\.)?poe2db\.tw\/(?:[a-z]{2}\/)?pob\/([^?#\s]+)/i),
    buildDownloadUrl: (id) => `https://poe2db.tw/pob/${id}/raw`,
  },
  {
    site: 'pastebin.com',
    protocolId: 'pastebin',
    matchAndExtract: (url) =>
      extractByRegex(url, /^https?:\/\/(?:www\.)?pastebin\.com\/raw\/([A-Za-z0-9]+)/i) ??
      extractByRegex(url, /^https?:\/\/(?:www\.)?pastebin\.com\/([A-Za-z0-9]+)/i),
    buildDownloadUrl: (id) => `https://pastebin.com/raw/${id}`,
  },
  {
    site: 'pastebinp.com',
    protocolId: 'pastebinproxy',
    matchAndExtract: (url) =>
      extractByRegex(url, /^https?:\/\/(?:www\.)?pastebinp\.com\/raw\/([A-Za-z0-9]+)/i) ??
      extractByRegex(url, /^https?:\/\/(?:www\.)?pastebinp\.com\/([A-Za-z0-9]+)/i),
    buildDownloadUrl: (id) => `https://pastebinp.com/raw/${id}`,
  },
  {
    site: 'rentry.co',
    protocolId: 'rentry',
    matchAndExtract: (url) =>
      extractByRegex(url, /^https?:\/\/(?:www\.)?rentry\.co\/paste\/([A-Za-z0-9_-]+)\/raw/i) ??
      extractByRegex(url, /^https?:\/\/(?:www\.)?rentry\.co\/([A-Za-z0-9_-]+)/i),
    buildDownloadUrl: (id) => `https://rentry.co/paste/${id}/raw`,
  },
];

export function encodeBuildCode(xml: string): string {
  const compressed = zlib.deflateSync(Buffer.from(xml, 'utf8'));
  return compressed.toString('base64url');
}

function decodeBase64Flexible(input: string): Buffer {
  const compact = input.replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
  if (!/^[A-Za-z0-9+/=]+$/.test(compact)) {
    throw new HttpError(400, 'Invalid PoB build code characters');
  }
  const rem = compact.length % 4;
  const padded = rem === 0 ? compact : compact + '='.repeat(4 - rem);
  return Buffer.from(padded, 'base64');
}

export function decodeBuildCode(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) {
    throw new HttpError(400, 'Build code or XML is empty');
  }

  if (trimmed.startsWith('<')) {
    return trimmed;
  }

  const rawBytes = decodeBase64Flexible(trimmed);
  let inflated: Buffer | null = null;
  let lastError: unknown = null;

  for (const fn of [zlib.inflateSync, zlib.inflateRawSync, zlib.gunzipSync]) {
    try {
      inflated = fn(rawBytes);
      break;
    } catch (err) {
      lastError = err;
    }
  }

  if (!inflated) {
    const detail = lastError instanceof Error ? lastError.message : String(lastError);
    throw new HttpError(400, `Failed to decompress PoB build code: ${detail}`);
  }

  const xml = inflated.toString('utf8').trim();
  if (!xml.startsWith('<')) {
    throw new HttpError(400, 'Decoded PoB build code does not contain valid XML');
  }

  return xml;
}

export function resolveExternalUrl(rawUrl: string): ResolvedExternalUrl | null {
  const url = rawUrl.trim();
  if (!url) {
    return null;
  }

  // Handle PoB-PoE2 protocol URIs, e.g. pob2://poeninja/<id> or pob2://pobbin/<id>
  const protoMatch = /^pob2:[/\\]*([A-Za-z0-9]+)[/\\]+(.+)$/i.exec(url);
  if (protoMatch) {
    const protoId = protoMatch[1].toLowerCase();
    const id = stripQueryHashAndTrailingSlash(protoMatch[2]);
    if (!id) {
      return null;
    }
    const rule = SITE_RULES.find((item) => item.protocolId === protoId);
    if (!rule) {
      return null;
    }
    return {
      site: rule.site,
      downloadUrl: rule.buildDownloadUrl(id),
    };
  }

  for (const rule of SITE_RULES) {
    const id = rule.matchAndExtract(url);
    if (id) {
      return {
        site: rule.site,
        downloadUrl: rule.buildDownloadUrl(id),
      };
    }
  }

  return null;
}

export interface FetchBuildResult {
  xml: string;
  site: string;
  downloadUrl: string;
}

export async function fetchBuildFromUrl(
  rawUrl: string,
  fetchFn: typeof fetch = fetch,
  timeoutMs: number = 15_000,
): Promise<FetchBuildResult> {
  const resolved = resolveExternalUrl(rawUrl);
  if (!resolved) {
    throw new HttpError(
      400,
      'Unsupported build URL. Supported sites: poe.ninja, pobb.in, maxroll.gg, pob.codes, poe2db.tw, pastebin.com, pastebinp.com, rentry.co, and pob2:// links.',
    );
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  timer.unref?.();

  let response: Response;
  try {
    response = await fetchFn(resolved.downloadUrl, {
      method: 'GET',
      headers: {
        'User-Agent': 'poe2ai/0.1 (PathOfBuilding-PoE2 compatible)',
        Accept: 'text/plain, application/xml, text/xml, */*',
      },
      signal: controller.signal,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new HttpError(502, `Failed to fetch build from ${resolved.site}: ${message}`);
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) {
    throw new HttpError(
      502,
      `Failed to fetch build from ${resolved.site}: HTTP ${response.status} ${response.statusText}`,
    );
  }

  const body = await response.text();
  const xml = decodeBuildCode(body);
  return {
    xml,
    site: resolved.site,
    downloadUrl: resolved.downloadUrl,
  };
}
