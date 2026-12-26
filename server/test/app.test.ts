import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import type {
  BuildState,
  CalculationSelection,
  BuildStatsSummary,
  GemCatalogEntry,
  PassiveTreeData,
} from '../../shared/types.js';
import { createApp } from '../src/app.js';
import type { IPobClient } from '../src/engine/pobClient.js';
import { encodeBuildCode } from '../src/services/importers.js';
import { Poe2DbService } from '../src/services/poe2db.js';
import { PoeAuthService } from '../src/services/poeAuth.js';
import { BuildStorage } from '../src/services/storage.js';

function makeStats(dps = 1000, life = 1500): BuildStatsSummary {
  return {
    totalDPS: dps,
    combinedDPS: dps,
    fullDPS: dps,
    averageDamage: dps / 2,
    speed: 2,
    critChance: 10,
    critMultiplier: 200,
    hitChance: 100,
    bleedDPS: 0,
    igniteDPS: 0,
    poisonDPS: 0,
    life,
    lifeUnreserved: life,
    mana: 500,
    manaUnreserved: 500,
    spirit: 100,
    spiritUnreserved: 100,
    energyShield: 200,
    str: 50,
    dex: 50,
    int: 50,
    armour: 500,
    evasion: 500,
    blockChance: 0,
    physicalDamageReduction: 10,
    fireResist: 75,
    coldResist: 75,
    lightningResist: 75,
    chaosResist: 0,
    totalEHP: 5000,
    physicalMaxHit: 4000,
    fireMaxHit: 8000,
    coldMaxHit: 8000,
    lightningMaxHit: 8000,
    chaosMaxHit: 2500,
  };
}

function makeState(overrides: Partial<BuildState> = {}): BuildState {
  return {
    buildName: 'Test Build',
    className: 'Witch',
    ascendClassName: 'Infernalist',
    classId: 2,
    ascendClassId: 1,
    level: 70,
    treeVersion: '0_2',
    mainSocketGroup: 1,
    allocatedNodeIds: [1, 2],
    stats: makeStats(),
    skillGroups: [],
    equippedItems: {},
    itemPool: [],
    ...overrides,
  };
}

class MockPobClient implements IPobClient {
  currentState: BuildState = makeState();
  currentXml = '<Build name="initial" level="70"/>';
  loadXmlCalls: Array<{ xml: string; name?: string }> = [];
  treeCalls = 0;

  isReady(): boolean {
    return true;
  }
  getTreeVersion(): string | null {
    return '0_2';
  }
  async start(): Promise<void> {}
  close(): void {}
  async ping(): Promise<{ pong: true; treeVersion: string }> {
    return { pong: true, treeVersion: '0_2' };
  }
  async newBuild(params?: { name?: string; classId?: number; ascendClassId?: number; level?: number }) {
    this.currentState = makeState({
      buildName: params?.name ?? 'New Build',
      level: params?.level ?? 1,
    });
    this.currentXml = `<Build name="${this.currentState.buildName}" level="${this.currentState.level}"/>`;
    return { state: this.currentState, xml: this.currentXml };
  }
  async loadXml(params: { xml: string; name?: string }) {
    this.loadXmlCalls.push(params);
    this.currentXml = params.xml;
    const lvlMatch = /level="(\d+)"/.exec(params.xml);
    this.currentState = makeState({
      buildName: params.name ?? this.currentState.buildName,
      level: lvlMatch ? Number(lvlMatch[1]) : this.currentState.level,
    });
    return { state: this.currentState, xml: this.currentXml };
  }
  async importCharacterJson(params: { json: string; name?: string }) {
    const parsed = JSON.parse(params.json) as { character?: { name?: string; level?: number } };
    const lvl = parsed.character?.level ?? 88;
    this.currentState = makeState({ buildName: params.name ?? parsed.character?.name ?? 'Char', level: lvl });
    this.currentXml = `<Build name="${this.currentState.buildName}" level="${lvl}"/>`;
    return { state: this.currentState, xml: this.currentXml };
  }
  async importBuildFile(params: { json: string; name?: string }) {
    this.currentState = makeState({ buildName: params.name ?? 'FromBuildFile', level: 60 });
    this.currentXml = `<Build name="${this.currentState.buildName}" level="60"/>`;
    return { state: this.currentState, xml: this.currentXml, warnings: ['Minor warning'] };
  }
  async exportXml() {
    return { xml: this.currentXml };
  }
  async exportBuildFile(params?: { name?: string; author?: string; description?: string }) {
    return {
      json: JSON.stringify({ name: params?.name ?? 'Exported', author: params?.author ?? '' }),
      filename: `${params?.name ?? 'Exported'}.build`,
      defaultDir: '/unused',
    };
  }
  async getState() {
    return this.currentState;
  }
  async setLevel(params: { level: number }) {
    this.currentState = makeState({ ...this.currentState, level: params.level });
    this.currentXml = `<Build name="${this.currentState.buildName}" level="${params.level}"/>`;
    return { state: this.currentState, xml: this.currentXml };
  }
  async setNotes(params: { notes: string }) {
    this.currentState = makeState({ ...this.currentState, notes: params.notes });
    this.currentXml = `<PathOfBuilding2><Build level="${this.currentState.level}"/><Notes>${params.notes}</Notes></PathOfBuilding2>`;
    return { state: this.currentState, xml: this.currentXml };
  }
  async setMainSkill(params: { index: number }) {
    this.currentState = makeState({ ...this.currentState, mainSocketGroup: params.index });
    return { state: this.currentState, xml: this.currentXml };
  }
  async togglePassive(params: { nodeId: number }) {
    const has = this.currentState.allocatedNodeIds.includes(params.nodeId);
    const allocatedNodeIds = has
      ? this.currentState.allocatedNodeIds.filter((n) => n !== params.nodeId)
      : [...this.currentState.allocatedNodeIds, params.nodeId];
    this.currentState = makeState({ ...this.currentState, allocatedNodeIds });
    return { state: this.currentState, xml: this.currentXml };
  }
  async importItem(params: { rawText: string; slotName?: string; equip?: boolean }) {
    const before = this.currentState.stats;
    const after = makeStats(before.combinedDPS + 500, before.life + 100);
    this.currentState = makeState({ ...this.currentState, stats: after });
    return {
      item: {
        id: 10,
        name: 'Test Wand',
        baseName: 'Bone Wand',
        type: 'Wand',
        rarity: 'RARE' as const,
        slot: params.slotName ?? 'Weapon 1',
        raw: params.rawText,
        implicitMods: [],
        explicitMods: [],
        enchantMods: [],
        runeMods: [],
        corrupted: false,
      },
      equippedSlot: params.slotName ?? 'Weapon 1',
      state: this.currentState,
      before,
      after,
      delta: {
        combinedDPS: 500,
        totalDPS: 500,
        life: 100,
        energyShield: 0,
        mana: 0,
        spirit: 0,
        armour: 0,
        evasion: 0,
        fireResist: 0,
        coldResist: 0,
        lightningResist: 0,
        chaosResist: 0,
        totalEHP: 0,
      },
      xml: this.currentXml,
    };
  }
  async equipItem() {
    return { state: this.currentState, xml: this.currentXml };
  }
  async removeItem() {
    return { state: this.currentState, xml: this.currentXml };
  }
  async toggleSkillGroup() {
    return { state: this.currentState, xml: this.currentXml };
  }
  async toggleGem() {
    return { state: this.currentState, xml: this.currentXml };
  }
  async configureCalculation(selection: CalculationSelection) {
    this.currentState.calculationOutput = selection.output;
    return { state: this.currentState, xml: this.currentXml };
  }
  async removeGem() {
    return { state: this.currentState, xml: this.currentXml };
  }
  async upsertGem() {
    return { state: this.currentState, xml: this.currentXml };
  }
  async addSocketGroup() {
    return { state: this.currentState, xml: this.currentXml };
  }
  async getTreeData(): Promise<PassiveTreeData> {
    this.treeCalls++;
    return {
      version: '0_2',
      minX: 0,
      maxX: 100,
      minY: 0,
      maxY: 100,
      classes: [],
      nodes: [],
    };
  }
  async getGemCatalog(): Promise<GemCatalogEntry[]> {
    return [
      { id: 'Spark', name: 'Spark', isSupport: false, color: 'blue', tags: ['Spell'], maxLevel: 20 },
    ];
  }
}

describe('Express API routes', () => {
  let tmpDir: string;
  let gameDir: string;
  let server: http.Server;
  let baseUrl: string;
  let mockClient: MockPobClient;
  let poeAuth: PoeAuthService;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'poe2ai-app-'));
    gameDir = path.join(tmpDir, 'BuildPlanner');
    mockClient = new MockPobClient();

    await fs.writeFile(
      path.join(tmpDir, 'auth.json'),
      JSON.stringify({
        accessToken: 'tok-ok',
        refreshToken: 'ref-ok',
        expiresAt: Date.now() + 3_600_000,
        accountName: 'ExileOne',
      }),
    );

    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.startsWith('https://pobb.in/pob/')) {
        return new Response(encodeBuildCode('<Build name="Pobb" level="77"/>'), { status: 200 });
      }
      if (url.endsWith('/character/poe2')) {
        return new Response(
          JSON.stringify({
            characters: [{ id: '1', name: 'Sparkle', class: 'Sorceress', league: 'Standard', level: 88 }],
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/character/poe2/Sparkle')) {
        return new Response(
          JSON.stringify({ character: { name: 'Sparkle', league: 'Standard', level: 88 } }),
          { status: 200 },
        );
      }
      return new Response('', { status: 404 });
    };

    const storage = new BuildStorage(tmpDir);
    poeAuth = new PoeAuthService({ dataDir: tmpDir, fetchFn: mockFetch });
    const poe2db = new Poe2DbService({ dataDir: tmpDir, fetchFn: mockFetch });

    const app = createApp({
      pobClient: mockClient,
      storage,
      poeAuth,
      poe2db,
      fetchFn: mockFetch,
      buildPlannerDir: gameDir,
    });

    server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const { port } = server.address() as { port: number };
    baseUrl = `http://127.0.0.1:${port}`;
  });

  afterEach(async () => {
    poeAuth.dispose();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  async function api<T>(method: string, route: string, body?: unknown): Promise<{ status: number; data: T }> {
    const res = await fetch(`${baseUrl}${route}`, {
      method,
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const data = (await res.json()) as T;
    return { status: res.status, data };
  }

  it('serves health, caches tree data, returns gem catalog and poe2db fallback', async () => {
    const health = await api<{ ok: boolean; engineReady: boolean; treeVersion: string }>('GET', '/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.data.ok, true);
    assert.equal(health.data.engineReady, true);

    await api('GET', '/api/tree');
    await api('GET', '/api/tree');
    assert.equal(mockClient.treeCalls, 1);

    const gems = await api<GemCatalogEntry[]>('GET', '/api/gems?q=Spark&limit=10');
    assert.equal(gems.status, 200);
    assert.equal(gems.data[0].name, 'Spark');

    const lookup = await api<{ name: string; url: string }>('GET', '/api/poe2db/lookup?kind=gem&name=Spark');
    assert.equal(lookup.status, 200);
    assert.equal(lookup.data.url, 'https://poe2db.tw/tw/Spark');

    const batch = await api<Record<string, { url: string }>>('POST', '/api/poe2db/batch', {
      items: [{ kind: 'item', name: 'Astramentis' }],
    });
    assert.equal(batch.status, 200);
    assert.equal(batch.data['item:astramentis'].url, 'https://poe2db.tw/tw/Astramentis');
  });

  it('manages builds, auto-switches activeBuildId, mutates, imports, and exports safely', async () => {
    const b1 = await api<{ meta: { id: string; level: number } }>('POST', '/api/builds', {
      name: 'Build One',
      level: 50,
    });
    assert.equal(b1.status, 201);

    const b2 = await api<{ meta: { id: string; level: number } }>('POST', '/api/builds', {
      name: 'Build Two',
      level: 65,
    });
    assert.equal(b2.status, 201);

    // Mutating b1 while b2 is active must reload b1's XML first
    mockClient.loadXmlCalls = [];
    const leveled = await api<{ meta: { level: number } }>('POST', `/api/builds/${b1.data.meta.id}/level`, {
      level: 75,
    });
    assert.equal(leveled.status, 200);
    assert.equal(leveled.data.meta.level, 75);
    assert.equal(mockClient.loadXmlCalls.length, 1);
    assert.match(mockClient.loadXmlCalls[0].xml, /level="50"/);

    // Passive toggle, main skill, skills, items
    await api('POST', `/api/builds/${b1.data.meta.id}/main-skill`, { index: 2 });
    const toggled = await api<{ state: { allocatedNodeIds: number[] } }>(
      'POST',
      `/api/builds/${b1.data.meta.id}/passives/toggle`,
      { nodeId: 99 },
    );
    assert.ok(toggled.data.state.allocatedNodeIds.includes(99));

    await api('POST', `/api/builds/${b1.data.meta.id}/skills/toggle-group`, { index: 1, enabled: true });
    await api('POST', `/api/builds/${b1.data.meta.id}/skills/toggle-gem`, {
      groupIndex: 1,
      gemIndex: 1,
      enabled: false,
    });
    await api('POST', `/api/builds/${b1.data.meta.id}/skills/add`, { pasteText: 'Spark' });
    const output = { groupIndex: 1, gemIndex: 2 };
    const configured = await api<{ state: BuildState }>('POST', `/api/builds/${b1.data.meta.id}/calculation`, {
      output, enabledSkills: [output],
    });
    assert.equal(configured.status, 200);
    assert.deepEqual(configured.data.state.calculationOutput, output);
    for (const body of [{ output, enabledSkills: [] }, { output, enabledSkills: [null] },
      { output: { groupIndex: 0, gemIndex: 1 }, enabledSkills: [output] }]) {
      assert.equal((await api('POST', `/api/builds/${b1.data.meta.id}/calculation`, body)).status, 400);
    }
    assert.equal((await api('POST', `/api/builds/${b1.data.meta.id}/skills/remove-gem`, output)).status, 200);
    assert.equal((await api('POST', `/api/builds/${b1.data.meta.id}/skills/remove-gem`, { groupIndex: 1, gemIndex: 0 })).status, 400);

    const itemRes = await api<{ delta: { combinedDPS: number }; build: { meta: { id: string } } }>(
      'POST',
      `/api/builds/${b1.data.meta.id}/items/import`,
      { rawText: 'Rarity: Rare\nTest Wand', slotName: 'Weapon 1', equip: true },
    );
    assert.equal(itemRes.status, 200);
    assert.equal(itemRes.data.delta.combinedDPS, 500);
    assert.equal(itemRes.data.build.meta.id, b1.data.meta.id);

    const upsertAddRes = await api('POST', `/api/builds/${b1.data.meta.id}/skills/upsert-gem`, {
      groupIndex: 1,
      gemName: 'Controlled Destruction',
    });
    assert.equal(upsertAddRes.status, 200);

    const upsertReplaceRes = await api('POST', `/api/builds/${b1.data.meta.id}/skills/upsert-gem`, {
      groupIndex: 1,
      gemIndex: 2,
      gemName: 'Arcane Tempo',
    });
    assert.equal(upsertReplaceRes.status, 200);

    await api('POST', `/api/builds/${b1.data.meta.id}/items/equip`, { itemId: 10 });
    await api('DELETE', `/api/builds/${b1.data.meta.id}/items/10`);

    // Import from URL, code, and .build file
    const fromUrl = await api<{ meta: { level: number; source: { type: string } } }>(
      'POST',
      '/api/builds/import/url',
      { url: 'https://pobb.in/demo123' },
    );
    assert.equal(fromUrl.status, 201);
    assert.equal(fromUrl.data.meta.level, 77);
    assert.equal(fromUrl.data.meta.source.type, 'url');

    const fromCode = await api<{ meta: { level: number } }>('POST', '/api/builds/import/code', {
      code: encodeBuildCode('<Build name="Coded" level="81"/>'),
      name: 'Coded Build',
    });
    assert.equal(fromCode.status, 201);
    assert.equal(fromCode.data.meta.level, 81);

    const fromBuildFile = await api<{ meta: { level: number }; warnings: string[] }>(
      'POST',
      '/api/builds/import/build-file',
      { content: '{"skills":[]}', name: 'InGame' },
    );
    assert.equal(fromBuildFile.status, 201);
    assert.deepEqual(fromBuildFile.data.warnings, ['Minor warning']);

    // Exports (including saveToGameDir with traversal attempt sanitized)
    const expXml = await api<{ xml: string; filename: string }>(
      'GET',
      `/api/builds/${b1.data.meta.id}/export/xml`,
    );
    assert.match(expXml.data.xml, /level="75"/);
    assert.equal(expXml.data.filename, 'Build One.xml');

    const expCode = await api<{ code: string }>('GET', `/api/builds/${b1.data.meta.id}/export/code`);
    assert.ok(expCode.data.code.length > 5);

    const expBuild = await api<{ savedPath?: string; defaultDir: string }>(
      'POST',
      `/api/builds/${b1.data.meta.id}/export/build-file`,
      { author: 'Tester', saveToGameDir: true, targetPath: '../escape.build' },
    );
    assert.equal(expBuild.status, 200);
    assert.ok(expBuild.data.savedPath);
    assert.ok(expBuild.data.savedPath.startsWith(gameDir + path.sep));
    const written = await fs.readFile(expBuild.data.savedPath, 'utf8');
    assert.match(written, /Tester/);

    // PoE OAuth import and in-place refresh
    const authStatus = await api<{ authenticated: boolean; accountName: string }>(
      'GET',
      '/api/auth/poe/status',
    );
    assert.equal(authStatus.data.authenticated, true);
    assert.equal(authStatus.data.accountName, 'ExileOne');

    const chars = await api<{ characters: Array<{ name: string }> }>(
      'GET',
      '/api/auth/poe/characters?realm=poe2',
    );
    assert.equal(chars.data.characters[0].name, 'Sparkle');

    const importedChar = await api<{ meta: { id: string; level: number; source: { type: string } } }>(
      'POST',
      '/api/auth/poe/import',
      { characterName: 'Sparkle', realm: 'poe2' },
    );
    assert.equal(importedChar.status, 200);
    assert.equal(importedChar.data.meta.source.type, 'poe_oauth');

    const refreshedChar = await api<{ meta: { id: string; level: number } }>(
      'POST',
      `/api/builds/${importedChar.data.meta.id}/refresh-poe`,
    );
    assert.equal(refreshedChar.status, 200);
    assert.equal(refreshedChar.data.meta.id, importedChar.data.meta.id);

    // Notes update + raw XML write-back + SSE event broadcast
    const sseController = new AbortController();
    const sseRes = await fetch(`${baseUrl}/api/events`, { signal: sseController.signal });
    assert.equal(sseRes.status, 200);
    const reader = sseRes.body!.getReader();
    const decoder = new TextDecoder();
    let sseBuffer = '';
    const readUntil = async (needle: string) => {
      const deadline = Date.now() + 2000;
      while (!sseBuffer.includes(needle) && Date.now() < deadline) {
        const chunk = await reader.read();
        if (chunk.done) break;
        sseBuffer += decoder.decode(chunk.value, { stream: true });
      }
      return sseBuffer;
    };

    await readUntil('"type":"connected"');

    const notesRes = await api<{ state: { notes?: string }; meta: { notes?: string } }>(
      'PUT',
      `/api/builds/${b1.data.meta.id}/notes`,
      { notes: '### 手套\n- **P0 必选**：混沌抗性 ≥ 25%' },
    );
    assert.equal(notesRes.status, 200);
    assert.equal(notesRes.data.state.notes, '### 手套\n- **P0 必选**：混沌抗性 ≥ 25%');

    const rawXmlPut = await fetch(`${baseUrl}/api/builds/${b1.data.meta.id}/xml`, {
      method: 'PUT',
      headers: { 'content-type': 'application/xml' },
      body: '<PathOfBuilding2><Build level="92"/></PathOfBuilding2>',
    });
    assert.equal(rawXmlPut.status, 200);
    const rawXmlData = (await rawXmlPut.json()) as { meta: { id: string; level: number }; xml: string };
    assert.equal(rawXmlData.meta.id, b1.data.meta.id);
    assert.equal(rawXmlData.meta.level, 92);
    assert.match(rawXmlData.xml, /level="92"/);

    const sseText = await readUntil(`"buildId":"${b1.data.meta.id}"`);
    assert.match(sseText, /"type":"build_changed"/);
    assert.match(sseText, /"action":"updated"/);
    sseController.abort();
  });
});
