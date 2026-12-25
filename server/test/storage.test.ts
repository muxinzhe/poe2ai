import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { BuildStorage } from '../src/services/storage.js';

describe('BuildStorage', () => {
  let tmpDir: string;
  let storage: BuildStorage;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'poe2ai-storage-'));
    storage = new BuildStorage(tmpDir);
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('creates, persists, lists, updates, duplicates, and deletes builds', async () => {
    assert.deepEqual(await storage.list(), []);

    const created = await storage.create(
      {
        name: 'Spark Archmage',
        className: 'Sorceress',
        ascendClassName: 'Stormweaver',
        level: 90,
        tags: ['league-starter'],
        source: { type: 'manual', importedAt: '2026-01-01T00:00:00.000Z' },
        statsPreview: { combinedDPS: 120000, life: 1800, energyShield: 4200, spirit: 100 },
      },
      '<Build level="90"/>',
    );

    const fetched = await storage.get(created.meta.id);
    assert.ok(fetched);
    assert.equal(fetched.xml, '<Build level="90"/>');
    assert.equal(fetched.meta.name, 'Spark Archmage');

    // Re-open storage from disk to prove persistence
    const reloaded = new BuildStorage(tmpDir);
    const listAfterCreate = await reloaded.list();
    assert.equal(listAfterCreate.length, 1);
    assert.equal(listAfterCreate[0].id, created.meta.id);

    const updatedMeta = await storage.updateMeta(created.meta.id, {
      name: 'Spark Stormweaver',
      notes: 'Crit variant',
      tags: ['endgame', 'crit'],
    });
    assert.equal(updatedMeta.name, 'Spark Stormweaver');
    assert.equal(updatedMeta.notes, 'Crit variant');
    assert.deepEqual(updatedMeta.tags, ['endgame', 'crit']);

    const updatedXml = await storage.updateXml(created.meta.id, '<Build level="92"/>', {
      level: 92,
    });
    assert.equal(updatedXml.xml, '<Build level="92"/>');
    assert.equal(updatedXml.meta.level, 92);

    const duplicated = await storage.duplicate(created.meta.id);
    assert.notEqual(duplicated.meta.id, created.meta.id);
    assert.equal(duplicated.meta.name, 'Spark Stormweaver (Copy)');
    assert.equal(duplicated.xml, '<Build level="92"/>');

    const all = await storage.list();
    assert.equal(all.length, 2);

    assert.equal(await storage.delete(created.meta.id), true);
    assert.equal(await storage.delete(created.meta.id), false);
    assert.equal(await storage.get(created.meta.id), null);
    assert.equal((await storage.list()).length, 1);
  });

  it('rejects unsafe build ids to prevent path traversal', async () => {
    await assert.rejects(() => storage.get('../secret'), /Invalid build id/);
    await assert.rejects(() => storage.delete('a/b'), /Invalid build id/);
  });
});
