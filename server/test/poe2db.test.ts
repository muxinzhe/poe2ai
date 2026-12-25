import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { Poe2DbService, toPoe2DbSlug } from '../src/services/poe2db.js';

describe('Poe2DbService', () => {
  let tmpDir: string;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'poe2ai-poe2db-'));
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('builds clean poe2db slugs', () => {
    assert.equal(toPoe2DbSlug('Lightning Rod'), 'Lightning_Rod');
    assert.equal(toPoe2DbSlug("Witch's Boon"), 'Witchs_Boon');
  });

  it('fetches, parses, deduplicates, and caches lookups to disk', async () => {
    let fetchCalls = 0;
    const mockFetch: typeof fetch = async (input) => {
      fetchCalls++;
      const url = String(input);
      if (url.includes('/cn/')) {
        return new Response(
          '<html><head><title>电球 - PoE2DB</title></head><body><h1>电球</h1></body></html>',
          { status: 200 },
        );
      }
      return new Response(
        `<html><head>
          <title>Spark - PoE2DB</title>
          <meta name="description" content="Launches unpredictable sparks &amp; lightning.">
          <meta name="keywords" content="Spell, Lightning, Projectile">
          <meta property="og:image" content="https://cdn.poe2db.tw/image/spark.webp">
        </head><body><h1>Spark</h1></body></html>`,
        { status: 200 },
      );
    };

    const service = new Poe2DbService({ dataDir: tmpDir, fetchFn: mockFetch });
    const [a, b] = await Promise.all([
      service.lookup('gem', 'Spark'),
      service.lookup('gem', 'Spark'),
    ]);

    assert.equal(fetchCalls, 2); // 1 cn + 1 us (deduplicated!)
    assert.equal(a.name, 'Spark');
    assert.equal(a.nameCn, '电球');
    assert.equal(a.description, 'Launches unpredictable sparks & lightning.');
    assert.deepEqual(a.tags, ['Spell', 'Lightning', 'Projectile']);
    assert.equal(a.iconUrl, 'https://cdn.poe2db.tw/image/spark.webp');
    assert.equal(a.url, 'https://poe2db.tw/us/Spark');
    assert.deepEqual(a, b);

    // Fresh instance loads from disk cache without fetching
    const reloaded = new Poe2DbService({ dataDir: tmpDir, fetchFn: mockFetch });
    const c = await reloaded.lookup('gem', 'Spark');
    assert.equal(fetchCalls, 2);
    assert.equal(c.nameCn, '电球');
  });

  it('returns safe fallback on network failure without throwing or caching outage', async () => {
    let attempts = 0;
    const failingFetch: typeof fetch = async () => {
      attempts++;
      throw new Error('ECONNRESET');
    };

    const service = new Poe2DbService({ dataDir: tmpDir, fetchFn: failingFetch });
    const res = await service.lookup('item', 'Astramentis');
    assert.equal(res.name, 'Astramentis');
    assert.equal(res.url, 'https://poe2db.tw/us/Astramentis');
    assert.equal(attempts, 2);

    // Next call retries because outage was not cached
    await service.lookup('item', 'Astramentis');
    assert.equal(attempts, 4);
  });
});
