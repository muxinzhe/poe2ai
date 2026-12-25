import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { Poe2DbService, toPoe2DbSlug } from '../src/services/poe2db.js';
import { TranslatorService, parseTwoColumnCsv } from '../src/services/translator.js';

describe('Poe2DbService (anti-ban & offline fallback)', () => {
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

  it('fetches single /cn/ page, deduplicates, and caches lookups to disk', async () => {
    let fetchCalls = 0;
    const mockFetch: typeof fetch = async () => {
      fetchCalls++;
      return new Response(
        `<html><head>
          <title>电球 - 流亡2编年史, Path of Exile Wiki cn</title>
          <meta name="description" content="发射无法预测的电球。">
          <meta name="keywords" content="法术, 闪电, 投射物">
          <meta property="og:image" content="https://cdn.poe2db.tw/image/spark.webp">
        </head><body><h1>电球</h1></body></html>`,
        { status: 200 },
      );
    };

    const service = new Poe2DbService({ dataDir: tmpDir, fetchFn: mockFetch, minIntervalMs: 0 });
    const [a, b] = await Promise.all([
      service.lookup('gem', 'Spark'),
      service.lookup('gem', 'Spark'),
    ]);

    assert.equal(fetchCalls, 1); // single /cn/ request only, deduplicated!
    assert.equal(a.name, 'Spark');
    assert.equal(a.nameCn, '电球');
    assert.equal(a.description, '发射无法预测的电球。');
    assert.deepEqual(a.tags, ['法术', '闪电', '投射物']);
    assert.equal(a.iconUrl, 'https://cdn.poe2db.tw/image/spark.webp');
    assert.equal(a.url, 'https://poe2db.tw/tw/Spark');
    assert.deepEqual(a, b);

    // Fresh instance loads from disk cache without fetching
    const reloaded = new Poe2DbService({ dataDir: tmpDir, fetchFn: mockFetch, minIntervalMs: 0 });
    const c = await reloaded.lookup('gem', 'Spark');
    assert.equal(fetchCalls, 1);
    assert.equal(c.nameCn, '电球');
  });

  it('trips circuit breaker on HTTP 429/403 and stops sending requests during cooldown', async () => {
    let attempts = 0;
    const rateLimitedFetch: typeof fetch = async () => {
      attempts++;
      return new Response('Too Many Requests', { status: 429 });
    };

    const service = new Poe2DbService({
      dataDir: tmpDir,
      fetchFn: rateLimitedFetch,
      minIntervalMs: 0,
      cooldownMs: 60_000,
    });

    const first = await service.lookup('item', 'Astramentis');
    assert.equal(first.url, 'https://poe2db.tw/tw/Astramentis');
    assert.equal(attempts, 1);

    // Second request immediately short-circuits without hitting fetchFn
    const second = await service.lookup('gem', 'Arc');
    assert.equal(second.url, 'https://poe2db.tw/tw/Arc');
    assert.equal(attempts, 1);
  });

  it('batchLookup never bulk-scrapes poe2db.tw', async () => {
    let attempts = 0;
    const spyFetch: typeof fetch = async () => {
      attempts++;
      return new Response('', { status: 200 });
    };

    const service = new Poe2DbService({ dataDir: tmpDir, fetchFn: spyFetch, minIntervalMs: 0 });
    const res = await service.batchLookup([
      { kind: 'gem', name: 'Spark' },
      { kind: 'gem', name: 'Arc' },
    ]);

    assert.equal(attempts, 0);
    assert.equal(res['gem:spark'].url, 'https://poe2db.tw/tw/Spark');
    assert.equal(res['gem:arc'].url, 'https://poe2db.tw/tw/Arc');
  });

  it('TranslatorService translates passive names, gems, items, and numeric stat templates offline', async () => {
    const i18nDir = path.join(tmpDir, 'zh-rTW');
    await fs.mkdir(i18nDir, { recursive: true });
    await fs.writeFile(path.join(i18nDir, 'tree_dn.csv'), '"Shock Chance",感電機率\n', 'utf8');
    await fs.writeFile(path.join(i18nDir, 'tree_sd.csv'), '"15% increased chance to Shock","感電機率提高 15%"\n', 'utf8');
    await fs.writeFile(path.join(i18nDir, 'Items_Gems.txt.csv'), 'Spark,電球\n', 'utf8');
    await fs.writeFile(path.join(i18nDir, 'Items_Armour.txt.csv'), '"Elementalist Robe",元素使長袍\n', 'utf8');
    await fs.writeFile(
      path.join(i18nDir, 'statDescriptions.csv'),
      '"+{0} to maximum Life","最大生命 +{0}"\n"Adds {0} to {1} Fire Damage to Attacks","攻擊附加 {0} 至 {1} 火焰傷害"\n',
      'utf8',
    );

    const parsed = parseTwoColumnCsv('"A, B","甲, 乙"\nPlain,普通\n');
    assert.deepEqual(parsed, [['A, B', '甲, 乙'], ['Plain', '普通']]);

    const translator = new TranslatorService(i18nDir);
    assert.equal(translator.translatePassiveName('Shock Chance'), '感電機率');
    assert.equal(translator.translateGemName('Spark'), '電球');
    assert.equal(translator.translateItemName('Elementalist Robe'), '元素使長袍');
    assert.equal(translator.translateStatLine('15% increased chance to Shock'), '感電機率提高 15%');
    assert.equal(translator.translateStatLine('+95 to maximum Life'), '最大生命 +95');
    assert.equal(translator.translateStatLine('Adds 10 to 20 Fire Damage to Attacks'), '攻擊附加 10 至 20 火焰傷害');
  });
});
