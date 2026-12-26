#!/usr/bin/env node
/**
 * PoE2 Trade2 helper for `.agents/skills/poe2-trade-search`.
 *
 * Offline commands (zero network):
 *   search-stats <query> [--type explicit|implicit|pseudo|enchant|rune|desecrated|fractured|crafted|skill|all] [--limit 20]
 *   validate <query.json | ->
 *   build-url <query.json | -> [--league "Conquerors of Wraeclast"] [--site both|intl|tw]
 *
 * Rate-limited live command (reuses poe2ai official OAuth `account:trade` token in `data/auth.json`):
 *   live-search <query.json | -> [--league "Conquerors of Wraeclast"] [--limit 10] [--site both|intl|tw] [--out /tmp/trade-results.json]
 *
 * Safety guardrails for `live-search`:
 *   - Strictly sequential; never sends parallel requests.
 *   - Enforces >= 2.2s between searches and >= 1.2s between fetches.
 *   - Parses GGG `x-rate-limit-account` / `x-rate-limit-ip` headers and persists
 *     state in `data/.trade-ratelimit.json` (gitignored).
 *   - Hard cap: max 20 items fetched per command (<= 1 search + 2 fetches = 3 HTTP requests).
 *   - Immediate abort + cooldown persistence on HTTP 429 (never hammers retries).
 */

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../../../..');
const STATS_LUA_PATH = path.join(REPO_ROOT, 'thirdparty/PathOfBuilding-PoE2/src/Data/TradeSiteStats.lua');
const STAT_DESC_CSV_PATH = path.join(REPO_ROOT, 'thirdparty/PoeCharm2/Data/Translate/zh-rTW/statDescriptions.csv');
const AUTH_PATH = path.join(REPO_ROOT, 'data/auth.json');
const RATE_LIMIT_STATE_PATH = path.join(REPO_ROOT, 'data/.trade-ratelimit.json');

const POE_OAUTH_CLIENT_ID = 'pob';
const POE_TOKEN_URL = 'https://www.pathofexile.com/oauth/token';
const POE_USER_AGENT = 'OAuth pob/poe2ai (contact: local)';
const DEFAULT_LEAGUE = 'Conquerors of Wraeclast';

const VALID_STATUS = new Set(['available', 'securable', 'onlineleague', 'online', 'any']);
const VALID_RARITY = new Set(['normal', 'magic', 'rare', 'unique', 'uniquefoil', 'nonunique']);
const VALID_STAT_GROUP_TYPES = new Set(['and', 'count', 'weight', 'weight2', 'not', 'if']);
const VALID_PRICE_OPTIONS = new Set([
  'exalted_divine', 'exalted', 'divine', 'chaos', 'alch', 'regal', 'vaal', 'annul', 'aug', 'transmute', 'mirror',
]);
const VALID_INDEXED = new Set([
  '1hour', '3hours', '12hours', '1day', '3days', '1week', '2weeks', '1month', '2months',
]);
const VALID_CATEGORIES = new Set([
  'weapon', 'weapon.onemelee', 'weapon.unarmed', 'weapon.claw', 'weapon.dagger',
  'weapon.onesword', 'weapon.oneaxe', 'weapon.onemace', 'weapon.spear', 'weapon.flail',
  'weapon.twomelee', 'weapon.twosword', 'weapon.twoaxe', 'weapon.twomace', 'weapon.warstaff',
  'weapon.talisman', 'weapon.ranged', 'weapon.bow', 'weapon.crossbow', 'weapon.caster',
  'weapon.wand', 'weapon.sceptre', 'weapon.staff', 'weapon.rod', 'weapon.trap',
  'armour', 'armour.helmet', 'armour.chest', 'armour.gloves', 'armour.boots',
  'armour.quiver', 'armour.shield', 'armour.towershield', 'armour.targe',
  'armour.crestshield', 'armour.focus', 'armour.buckler',
  'accessory', 'accessory.amulet', 'accessory.belt', 'accessory.ring',
  'gem', 'gem.activegem', 'gem.supportgem', 'gem.metagem',
  'jewel', 'flask', 'flask.life', 'flask.mana', 'flask.charm',
  'map', 'map.waystone', 'map.fragment', 'map.logbook', 'map.breachstone',
  'map.barya', 'map.bosskey', 'map.ultimatum', 'map.tablet',
  'card', 'sanctum.relic', 'currency', 'currency.omen', 'currency.socketable',
  'currency.rune', 'currency.soulcore', 'currency.idol',
]);

// Common Simplified -> Traditional & player shorthand expansions for Chinese search
const CN_SYNONYMS = [
  [/移速|跑速/g, 'movement speed'],
  [/精魂/g, 'spirit'],
  [/护盾|護盾|盾量|能量护盾|能量護盾/g, 'energy shield'],
  [/血量|生命/g, 'maximum life'],
  [/魔力|蓝量|藍量/g, 'maximum mana'],
  [/回蓝|回魔|魔力回复|魔力回復/g, 'mana regeneration'],
  [/火抗/g, 'fire resistance'],
  [/冰抗|冷抗/g, 'cold resistance'],
  [/电抗|電抗|闪抗|閃抗/g, 'lightning resistance'],
  [/混抗|混沌抗/g, 'chaos resistance'],
  [/全抗|全元素抗/g, 'all elemental resistances'],
  [/元素抗/g, 'elemental resistance'],
  [/力量/g, 'strength'],
  [/敏捷/g, 'dexterity'],
  [/智慧|智力/g, 'intelligence'],
  [/全属性|全屬性/g, 'all attributes'],
  [/施速|施法速度/g, 'cast speed'],
  [/攻速|攻击速度|攻擊速度/g, 'attack speed'],
  [/暴率|爆率|暴击率|暴擊率/g, 'critical hit chance'],
  [/暴伤|爆伤|暴击伤害|暴擊傷害/g, 'critical damage bonus'],
  [/法伤|法术伤害|法術傷害/g, 'spell damage'],
  [/闪伤|电伤|電傷|闪电伤害|閃電傷害/g, 'lightning damage'],
  [/冰伤|冰冷伤害|冰冷傷害/g, 'cold damage'],
  [/火伤|火焰伤害|火焰傷害/g, 'fire damage'],
  [/物伤|物理伤害|物理傷害/g, 'physical damage'],
  [/混伤|混沌伤害|混沌傷害/g, 'chaos damage'],
  [/元素伤|元素傷害/g, 'elemental damage'],
  [/召唤|召喚/g, 'minion'],
  [/闪电|閃電/g, 'lightning'],
  [/冰冷/g, 'cold'],
  [/火焰/g, 'fire'],
  [/混沌/g, 'chaos'],
  [/法术|法術/g, 'spell'],
  [/攻击|攻擊/g, 'attack'],
  [/近战|近戰/g, 'melee'],
  [/投射物/g, 'projectile'],
  [/技能等级|技能等級|等级|等級/g, 'level of'],
  [/空前缀|空前綴/g, 'empty prefix'],
  [/空后缀|空後綴/g, 'empty suffix'],
  [/空词缀|空詞綴/g, 'empty modifier'],
  [/前缀|前綴/g, 'prefix'],
  [/后缀|後綴/g, 'suffix'],
  [/空/g, 'empty'],
  [/涂油|塗油|配置/g, 'allocates'],
  [/格挡|格擋/g, 'block'],
  [/护甲|護甲/g, 'armour'],
  [/闪避|閃避/g, 'evasion'],
  [/稀有度|掉宝|打宝/g, 'rarity of items'],
  [/命中/g, 'accuracy'],
  [/偷取|吸取/g, 'leech'],
  [/感电|感電/g, 'shock'],
  [/冰冻|冰凍|冻结|凍結/g, 'freeze'],
  [/点燃|點燃/g, 'ignite'],
  [/范围|範圍/g, 'area of effect'],
  [/冷却|冷卻/g, 'cooldown'],
  [/额外|額外/g, 'as extra'],
  [/魔力消耗|蓝耗/g, 'mana cost'],
  [/持续|持續/g, 'duration'],
  [/异常|異常/g, 'ailment'],
  [/护身符|护符/g, 'charm'],
];

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function escapeGGGString(text) {
  if (!text) return '';
  return String(text)
    .replace(/<[^>]+>\{([^}]+)\}/g, '$1')
    .replace(/\[([^|\]]+)\]/g, '$1')
    .replace(/\[[^|\]]+\|([^\]]+)\]/g, '$1')
    .trim();
}

function encodeTradeQueryId(innerQuery) {
  const json = JSON.stringify(innerQuery);
  return zlib.gzipSync(Buffer.from(json, 'utf8')).toString('base64url');
}

function buildTradeUrls(league, queryId, site = 'both') {
  const encodedLeague = encodeURIComponent(league);
  const urls = {};
  if (site === 'both' || site === 'intl') {
    urls.intl = `https://www.pathofexile.com/trade2/search/poe2/${encodedLeague}/${queryId}`;
  }
  if (site === 'both' || site === 'tw') {
    urls.tw = `https://pathofexile.tw/trade2/search/poe2/${encodedLeague}/${queryId}`;
  }
  return urls;
}

function parseLuaStats() {
  if (!fs.existsSync(STATS_LUA_PATH)) {
    throw new Error(`Missing PoB2 TradeSiteStats.lua at ${STATS_LUA_PATH}`);
  }
  const src = fs.readFileSync(STATS_LUA_PATH, 'utf8');
  const entries = [];
  const byId = new Map();
  const baseIdSet = new Set();

  const re = /\["id"\] = "([^"]+)",\s*\n\s*\["text"\] = "((?:\\.|[^"\\])*)",\s*\n\s*\["type"\] = "([^"]+)"/g;
  let m;
  while ((m = re.exec(src)) !== null) {
    const id = m[1];
    const text = m[2].replace(/\\n/g, ' / ').replace(/\\"/g, '"').replace(/\\\\/g, '\\');
    const type = m[3];
    const entry = { id, text, type };
    entries.push(entry);
    byId.set(id, entry);
    const pipeIdx = id.indexOf('|');
    baseIdSet.add(pipeIdx > 0 ? id.slice(0, pipeIdx) : id);
  }
  return { entries, byId, baseIdSet };
}

function normalizeStatPattern(s) {
  return String(s)
    .replace(/\{[^}]+\}/g, '#')
    .replace(/[+-]?\d+(?:\.\d+)?/g, '#')
    .replace(/\+#/g, '#')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function loadZhTranslations() {
  const map = new Map();
  if (!fs.existsSync(STAT_DESC_CSV_PATH)) return map;
  const raw = fs.readFileSync(STAT_DESC_CSV_PATH, 'utf8');
  for (const line of raw.split(/\r?\n/)) {
    if (!line || line.startsWith('#')) continue;
    const match =
      line.match(/^"((?:""|[^"])*)","((?:""|[^"])*)"/) ||
      line.match(/^"((?:""|[^"])*)",(.+)$/) ||
      line.match(/^([^,]+),"((?:""|[^"])*)"/) ||
      line.match(/^([^,]+),(.+)$/);
    if (!match) continue;
    const en = match[1].replace(/""/g, '"').trim();
    const zh = match[2].replace(/""/g, '"').replace(/^"|"$/g, '').trim();
    if (!en || !zh) continue;
    const key = normalizeStatPattern(en);
    if (!map.has(key)) map.set(key, zh.replace(/\{0\}/g, '#'));
  }
  return map;
}

function translateConcreteMod(enLine, zhMap) {
  const clean = escapeGGGString(enLine);
  const template = zhMap.get(normalizeStatPattern(clean));
  if (!template) return undefined;
  const nums = clean.match(/[+-]?\d+(?:\.\d+)?/g) || [];
  let idx = 0;
  return template.replace(/#/g, () => (idx < nums.length ? nums[idx++] : '#'));
}

function expandChineseQuery(rawQuery) {
  let expanded = rawQuery.trim();
  for (const [pattern, replacement] of CN_SYNONYMS) {
    expanded = expanded.replace(pattern, ` ${replacement} `);
  }
  return expanded.replace(/\s+/g, ' ').trim();
}

function scoreEntry(entry, zhText, rawTokens, expandedTokens) {
  const enLower = entry.text.toLowerCase();
  const zhLower = (zhText || '').toLowerCase();
  const combined = `${enLower} ${zhLower}`;

  const tokensToUse = expandedTokens.length > 0 ? expandedTokens : rawTokens;
  for (const tok of tokensToUse) {
    if (!combined.includes(tok)) return -1;
  }

  let score = 100;
  const typeBonus = {
    explicit: 30, implicit: 15, pseudo: 12, enchant: 8, rune: 5,
    desecrated: 4, fractured: 3, crafted: 2, skill: 1, sanctum: 0,
  };
  score += typeBonus[entry.type] ?? 0;
  score -= Math.min(40, Math.floor(entry.text.length / 3));
  if (enLower.includes('monster') || enLower.includes('less ') || enLower.includes('reduced ')) score -= 12;
  if (enLower.includes('increased ') || enLower.startsWith('# to ') || enLower.startsWith('#% to ')) score += 6;
  if (entry.id.includes('|') && !tokensToUse.includes('allocates')) score -= 25;
  for (const tok of tokensToUse) {
    if (enLower.includes(tok)) score += 6;
    if (zhLower.includes(tok)) score += 6;
  }
  return score;
}

function cmdSearchStats(args) {
  let typeFilter = 'all';
  let limit = 20;
  const queryParts = [];

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--type' && args[i + 1]) {
      typeFilter = args[++i].toLowerCase();
    } else if (a === '--limit' && args[i + 1]) {
      limit = Math.max(1, Math.min(100, Number(args[++i]) || 20));
    } else {
      queryParts.push(a);
    }
  }

  const rawQuery = queryParts.join(' ').trim();
  if (!rawQuery) {
    console.error('Usage: trade_helper.mjs search-stats <query> [--type explicit|implicit|pseudo|all] [--limit 20]');
    process.exit(1);
  }

  const { entries } = parseLuaStats();
  const zhMap = loadZhTranslations();

  const rawTokens = rawQuery.toLowerCase().split(/\s+/).filter(Boolean);
  const expanded = expandChineseQuery(rawQuery);
  const expandedTokens = expanded.toLowerCase().split(/\s+/).filter(Boolean);

  const hits = [];
  for (const entry of entries) {
    if (typeFilter !== 'all' && entry.type !== typeFilter) continue;
    const zh = zhMap.get(normalizeStatPattern(entry.text)) || '';
    const score = scoreEntry(entry, zh, rawTokens, expandedTokens);
    if (score >= 0) hits.push({ ...entry, zh, score });
  }

  hits.sort((a, b) => b.score - a.score || a.text.length - b.text.length);
  const top = hits.slice(0, limit);

  console.log(JSON.stringify({
    query: rawQuery,
    expandedQuery: expanded !== rawQuery ? expanded : undefined,
    typeFilter,
    totalMatches: hits.length,
    results: top.map((h) => {
      const pipeIdx = h.id.indexOf('|');
      const out = {
        id: pipeIdx > 0 ? h.id.slice(0, pipeIdx) : h.id,
        type: h.type,
        text: h.text,
      };
      if (pipeIdx > 0) {
        const opt = h.id.slice(pipeIdx + 1);
        out.option = /^\d+$/.test(opt) ? Number(opt) : opt;
      }
      if (h.zh) out.zh = h.zh;
      return out;
    }),
  }, null, 2));
}

function readJsonInput(fileArg) {
  const raw = (!fileArg || fileArg === '-')
    ? fs.readFileSync(0, 'utf8')
    : fs.readFileSync(fileArg, 'utf8');
  return JSON.parse(raw);
}

function normalizePayload(input) {
  const payload = input.query ? structuredClone(input) : { query: structuredClone(input) };
  const q = payload.query;
  q.status = q.status || { option: 'securable' };
  q.stats = Array.isArray(q.stats) ? q.stats : [];

  for (const group of q.stats) {
    if (!Array.isArray(group.filters)) continue;
    for (const f of group.filters) {
      if (typeof f.id === 'string' && f.id.includes('|')) {
        const [baseId, rawOpt] = f.id.split('|');
        f.id = baseId;
        f.value = f.value || {};
        f.value.option = /^\d+$/.test(rawOpt) ? Number(rawOpt) : rawOpt;
      }
    }
  }
  // GGG Trade2 API requires the primary `weight` group at stats[0] for `statgroup.0` sorting
  if (!payload.sort) {
    const firstWeightIdx = q.stats.findIndex((g) => g.type === 'weight' || g.type === 'weight2');
    if (firstWeightIdx > 0) {
      const [wg] = q.stats.splice(firstWeightIdx, 1);
      q.stats.unshift(wg);
    }
  }
  return payload;
}

function validatePayload(payload, statsDb, zhMap) {
  const errors = [];
  const warnings = [];
  const statSummary = [];
  const q = payload.query;

  if (!q || typeof q !== 'object') {
    errors.push('Missing top-level "query" object.');
    return { valid: false, errors, warnings, complexity: 0, statSummary };
  }

  const statusOpt = q.status?.option;
  if (statusOpt && !VALID_STATUS.has(statusOpt)) {
    errors.push(`Invalid query.status.option "${statusOpt}". Valid: ${[...VALID_STATUS].join(', ')}`);
  }

  let complexity = 0;
  const filters = q.filters || {};
  const cat = filters.type_filters?.filters?.category?.option;
  if (cat && !VALID_CATEGORIES.has(cat)) {
    errors.push(`Invalid category "${cat}". Check references/trade2-schema.md.`);
  }
  if (cat) complexity += 2;

  const rarity = filters.type_filters?.filters?.rarity?.option;
  if (rarity && !VALID_RARITY.has(rarity)) {
    errors.push(`Invalid rarity "${rarity}". Valid: ${[...VALID_RARITY].join(', ')}`);
  }
  if (rarity) complexity += 2;

  const priceOpt = filters.trade_filters?.filters?.price?.option;
  if (priceOpt && !VALID_PRICE_OPTIONS.has(priceOpt)) {
    errors.push(`Invalid price currency option "${priceOpt}". Valid: ${[...VALID_PRICE_OPTIONS].join(', ')}`);
  }

  const indexedOpt = filters.trade_filters?.filters?.indexed?.option;
  if (indexedOpt && !VALID_INDEXED.has(indexedOpt)) {
    errors.push(`Invalid trade_filters.indexed "${indexedOpt}". Valid: ${[...VALID_INDEXED].join(', ')}`);
  }

  const miscFilters = filters.misc_filters?.filters || {};
  for (const [k, v] of Object.entries(miscFilters)) {
    if (typeof v === 'boolean') {
      warnings.push(`misc_filters.filters.${k} was boolean (${v}); auto-converted to { "option": "${v}" }.`);
      miscFilters[k] = { option: String(v) };
    }
  }

  for (const [groupKey, groupObj] of Object.entries(filters)) {
    if (groupKey === 'type_filters') continue;
    const inner = groupObj?.filters || {};
    complexity += Object.keys(inner).length * 3;
  }

  let hasWeightGroup = false;
  let pseudoWarningShown = false;
  for (let gi = 0; gi < (q.stats || []).length; gi++) {
    const grp = q.stats[gi];
    if (!VALID_STAT_GROUP_TYPES.has(grp.type)) {
      errors.push(`stats[${gi}].type "${grp.type}" is invalid. Valid: ${[...VALID_STAT_GROUP_TYPES].join(', ')}`);
    }
    if (grp.type === 'weight' || grp.type === 'weight2') {
      hasWeightGroup = true;
      complexity += 54;
    } else {
      complexity += 4;
    }

    const groupSummary = { groupIndex: gi, type: grp.type, value: grp.value, stats: [] };
    for (const f of (grp.filters || [])) {
      if (f.disabled) continue;
      complexity += 4;
      const lookupId = f.value?.option !== undefined ? `${f.id}|${f.value.option}` : f.id;
      const exact = statsDb.byId.get(lookupId) || statsDb.byId.get(f.id);
      if (!exact && !statsDb.baseIdSet.has(f.id)) {
        errors.push(`Unknown PoE2 trade stat ID: "${f.id}" (not found in TradeSiteStats.lua). Run search-stats first!`);
      } else {
        const text = exact ? exact.text : f.id;
        const zh = exact ? (zhMap.get(normalizeStatPattern(exact.text)) || '') : '';
        groupSummary.stats.push({ id: f.id, text, zh: zh || undefined, value: f.value });
      }
      if (
        !pseudoWarningShown &&
        typeof f.id === 'string' &&
        f.id.startsWith('pseudo.') &&
        !f.id.includes('empty_') &&
        !f.id.includes('crafted') &&
        !f.id.includes('desecrated')
      ) {
        pseudoWarningShown = true;
        warnings.push(
          'Used a numeric pseudo stat: PoE2 trade site includes socketed runes/augments in pseudo totals. Prefer explicit Weighted Sum for pure un-augmented rolls.',
        );
      }
    }
    statSummary.push(groupSummary);
  }

  if (complexity > 200) {
    errors.push(`Estimated query complexity (${complexity}) exceeds PoE2 trade site limit of 200! Reduce stat filters.`);
  } else if (complexity > 175) {
    warnings.push(`Query complexity (${complexity}/200) is close to the PoE2 limit.`);
  }

  if (hasWeightGroup && !payload.sort) {
    payload.sort = { 'statgroup.0': 'desc' };
  } else if (!payload.sort) {
    payload.sort = { price: 'asc' };
  }

  return { valid: errors.length === 0, errors, warnings, complexity, statSummary };
}

function cmdValidate(args) {
  const input = readJsonInput(args[0]);
  const payload = normalizePayload(input);
  const statsDb = parseLuaStats();
  const zhMap = loadZhTranslations();
  const res = validatePayload(payload, statsDb, zhMap);
  console.log(JSON.stringify(res, null, 2));
  if (!res.valid) process.exit(2);
}

function cmdBuildUrl(args) {
  let league = DEFAULT_LEAGUE;
  let site = 'both';
  let fileArg = null;

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--league' && args[i + 1]) league = args[++i];
    else if (a === '--site' && args[i + 1]) site = args[++i].toLowerCase();
    else if (!fileArg) fileArg = a;
  }

  const input = readJsonInput(fileArg);
  const payload = normalizePayload(input);
  const statsDb = parseLuaStats();
  const zhMap = loadZhTranslations();
  const validation = validatePayload(payload, statsDb, zhMap);

  if (!validation.valid) {
    console.error(JSON.stringify({ valid: false, errors: validation.errors, warnings: validation.warnings }, null, 2));
    process.exit(2);
  }

  const queryId = encodeTradeQueryId(payload.query);
  const urls = buildTradeUrls(league, queryId, site);

  console.log(JSON.stringify({
    valid: true,
    league,
    complexity: `${validation.complexity}/200`,
    warnings: validation.warnings,
    urls,
    statSummary: validation.statSummary,
  }, null, 2));
}

// ---------- Rate-limited Live Search (OAuth `account:trade`) ----------

function loadRateLimitState() {
  try {
    if (fs.existsSync(RATE_LIMIT_STATE_PATH)) {
      return JSON.parse(fs.readFileSync(RATE_LIMIT_STATE_PATH, 'utf8'));
    }
  } catch {
    // ignore corrupt state file
  }
  return { search: { lastAt: 0, blockedUntil: 0 }, fetch: { lastAt: 0, blockedUntil: 0 } };
}

function saveRateLimitState(state) {
  try {
    fs.mkdirSync(path.dirname(RATE_LIMIT_STATE_PATH), { recursive: true });
    fs.writeFileSync(RATE_LIMIT_STATE_PATH, JSON.stringify(state, null, 2));
  } catch {
    // non-fatal
  }
}

function parseRateLimitWaitMs(headers) {
  let maxWaitSec = 0;
  const retryAfter = Number(headers.get('retry-after') || 0);
  if (retryAfter > 0) maxWaitSec = Math.max(maxWaitSec, retryAfter);

  const rulesRaw = headers.get('x-rate-limit-rules') || '';
  for (const rule of rulesRaw.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean)) {
    const limits = (headers.get(`x-rate-limit-${rule}`) || '').split(',').filter(Boolean);
    const states = (headers.get(`x-rate-limit-${rule}-state`) || '').split(',').filter(Boolean);
    for (let i = 0; i < Math.min(limits.length, states.length); i++) {
      const [maxHits, periodSec] = limits[i].split(':').map(Number);
      const [curHits, , penaltySec] = states[i].split(':').map(Number);
      if (penaltySec > 0) maxWaitSec = Math.max(maxWaitSec, penaltySec + 1);
      // Safety margin: if within 1 hit of window cap, wait for window reset
      if (maxHits > 0 && curHits >= Math.max(1, maxHits - 1)) {
        maxWaitSec = Math.max(maxWaitSec, Math.min(periodSec + 1, 65));
      }
    }
  }
  return maxWaitSec * 1000;
}

async function waitForRateLimitSlot(bucket) {
  const minIntervalMs = bucket === 'search' ? 2200 : 1200;
  const state = loadRateLimitState();
  const slot = state[bucket] || { lastAt: 0, blockedUntil: 0 };
  const now = Date.now();

  if (slot.blockedUntil && slot.blockedUntil > now) {
    const remainSec = Math.ceil((slot.blockedUntil - now) / 1000);
    if (remainSec > 15) {
      throw new Error(`Trade API rate-limit cooldown active for "${bucket}" (${remainSec}s remaining). Refusing to send request to protect your account.`);
    }
    await sleep(slot.blockedUntil - now);
  }

  const sinceLast = Date.now() - (slot.lastAt || 0);
  if (sinceLast < minIntervalMs) {
    await sleep(minIntervalMs - sinceLast);
  }
}

function recordRateLimitResponse(bucket, res) {
  const state = loadRateLimitState();
  const now = Date.now();
  const waitMs = parseRateLimitWaitMs(res.headers);
  const blockedUntil = res.status === 429
    ? now + Math.max(waitMs, 60_000)
    : (waitMs > 0 ? now + waitMs : 0);
  state[bucket] = { lastAt: now, blockedUntil };
  saveRateLimitState(state);
}

async function getValidAccessToken() {
  if (!fs.existsSync(AUTH_PATH)) {
    throw new Error('Not logged into PoE2 OAuth (`data/auth.json` missing). Please click "官方登录" in poe2ai web UI (http://localhost:5173) first.');
  }
  const auth = JSON.parse(fs.readFileSync(AUTH_PATH, 'utf8'));
  if (!auth.accessToken) {
    throw new Error('Invalid `data/auth.json`: missing accessToken. Please re-login in poe2ai.');
  }

  // Auto-refresh if expiring within 60s
  if (auth.expiresAt && Date.now() + 60_000 >= auth.expiresAt && auth.refreshToken) {
    const form = new URLSearchParams({
      client_id: POE_OAUTH_CLIENT_ID,
      grant_type: 'refresh_token',
      refresh_token: auth.refreshToken,
    });
    const res = await fetch(POE_TOKEN_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent': POE_USER_AGENT,
      },
      body: form.toString(),
    });
    if (!res.ok) {
      throw new Error(`OAuth token expired and refresh failed (HTTP ${res.status}). Please re-login in poe2ai web UI.`);
    }
    const body = await res.json();
    auth.accessToken = body.access_token;
    if (body.refresh_token) auth.refreshToken = body.refresh_token;
    auth.expiresAt = Date.now() + Number(body.expires_in || 3600) * 1000;
    const tmpPath = `${AUTH_PATH}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(auth, null, 2));
    fs.renameSync(tmpPath, AUTH_PATH);
  }
  return auth.accessToken;
}

function extractModText(modObj) {
  if (typeof modObj === 'string') return escapeGGGString(modObj);
  return escapeGGGString(modObj?.description || '');
}

function extractModFlagsPrefix(modObj) {
  if (!modObj || typeof modObj !== 'object' || !modObj.flags) return '';
  let prefix = '';
  for (const [flagName, enabled] of Object.entries(modObj.flags)) {
    if (enabled) prefix += `{${flagName}}`;
  }
  return prefix;
}

function convertTradeEntry(entry, baseQuery, league, site, zhMap) {
  const item = entry.item || {};
  const listing = entry.listing || {};
  const props = {};
  for (const p of (item.properties || [])) {
    const cleanName = escapeGGGString(p.name);
    const val = p.values?.[0]?.[0];
    if (cleanName && val !== undefined) props[cleanName] = String(val);
  }

  const reqs = {};
  for (const r of (item.requirements || [])) {
    const cleanName = escapeGGGString(r.name);
    const val = r.values?.[0]?.[0];
    if (cleanName && val !== undefined) reqs[cleanName] = Number(val) || val;
  }

  // Build PoB2-compatible itemString (mirrors TradeQueryRequests.lua)
  const rawLines = [];
  rawLines.push(`Rarity: ${item.rarity || 'Rare'}`);
  if (item.name) rawLines.push(escapeGGGString(item.name));
  rawLines.push(escapeGGGString(item.typeLine || item.baseType || ''));

  const propMap = [
    ['Charm Slots', 'Charm Slots'],
    ['Spirit', 'Spirit'],
    ['Armour', 'Armour'],
    ['Evasion Rating', 'Evasion'],
    ['Energy Shield', 'Energy Shield'],
    ['Block chance', 'Block'],
    ['Physical Damage', 'Physical Damage'],
    ['Elemental Damage', 'Elemental Damage'],
    ['Critical Hit Chance', 'Critical Strike Chance'],
    ['Attacks per Second', 'Attacks per Second'],
  ];
  for (const [srcKey, pobKey] of propMap) {
    if (props[srcKey] !== undefined) rawLines.push(`${pobKey}: ${props[srcKey]}`);
  }
  if (item.ilvl) rawLines.push(`Item Level: ${item.ilvl}`);
  if (props.Quality) rawLines.push(`Quality: ${props.Quality.replace(/^\+|%$/g, '')}`);
  if (Array.isArray(item.sockets) && item.sockets.length > 0) {
    rawLines.push(`Sockets: ${item.sockets.map(() => 'S').join(' ')}`);
  }
  if (reqs.Level) rawLines.push(`LevelReq: ${reqs.Level}`);

  const enchantMods = item.enchantMods || [];
  const runeMods = item.runeMods || [];
  const implicitMods = item.implicitMods || [];
  const fracturedMods = item.fracturedMods || [];
  const explicitMods = item.explicitMods || [];
  const desecratedMods = item.desecratedMods || [];
  const craftedMods = item.craftedMods || [];

  rawLines.push(`Implicits: ${enchantMods.length + runeMods.length + implicitMods.length}`);
  for (const m of enchantMods) rawLines.push(`{enchant}${extractModFlagsPrefix(m)}${extractModText(m)}`);
  for (const m of runeMods) rawLines.push(`{enchant}{rune}${extractModFlagsPrefix(m)}${extractModText(m)}`);
  for (const m of implicitMods) rawLines.push(`${extractModFlagsPrefix(m)}${extractModText(m)}`);
  for (const m of fracturedMods) rawLines.push(`{fractured}${extractModText(m)}`);
  for (const m of explicitMods) rawLines.push(`${extractModFlagsPrefix(m)}${extractModText(m)}`);
  for (const m of desecratedMods) rawLines.push(`${extractModFlagsPrefix(m)}${extractModText(m)}`);
  for (const m of craftedMods) rawLines.push(`{crafted}${extractModText(m)}`);

  if (item.mirrored) rawLines.push('Mirrored');
  if (item.doubleCorrupted) rawLines.push('Twice Corrupted');
  else if (item.corrupted) rawLines.push('Corrupted');
  if (item.sanctified) rawLines.push('Sanctified');

  // Count Prefix / Suffix tiers on Rare items to estimate open crafting slots
  let prefixCount = 0;
  let suffixCount = 0;
  const seenModNames = new Set();
  const readableMods = [];
  for (const [kind, list] of [
    ['enchant', enchantMods],
    ['rune', runeMods],
    ['implicit', implicitMods],
    ['fractured', fracturedMods],
    ['explicit', explicitMods],
    ['desecrated', desecratedMods],
    ['crafted', craftedMods],
  ]) {
    for (const m of list) {
      const text = extractModText(m);
      const zh = translateConcreteMod(text, zhMap);
      const tiers = [];
      if (m && typeof m === 'object' && Array.isArray(m.mods)) {
        for (const sub of m.mods) {
          if (sub.tier) tiers.push(sub.tier);
          const key = `${sub.name || ''}:${sub.tier || ''}`;
          if (sub.tier && !seenModNames.has(key)) {
            seenModNames.add(key);
            if (/^P\d+/.test(sub.tier)) prefixCount += 1;
            else if (/^S\d+/.test(sub.tier)) suffixCount += 1;
          }
        }
      }
      readableMods.push({
        kind: (m && typeof m === 'object' && m.domain) ? m.domain : kind,
        text,
        zh,
        tier: tiers.length > 0 ? tiers.join('/') : undefined,
      });
    }
  }

  // Extract weighted sum score if present
  let weightSum = null;
  for (const pm of (item.pseudoMods || [])) {
    const txt = extractModText(pm);
    const wm = txt.match(/Sum:\s*([+-]?\d+(?:\.\d+)?)/i);
    if (wm) {
      weightSum = Number(wm[1]);
      break;
    }
  }

  // Build zero-extra-API-call per-item direct link narrowing to seller + baseType + ilvl + weight
  const directQuery = structuredClone(baseQuery);
  directQuery.filters = directQuery.filters || {};
  directQuery.filters.trade_filters = directQuery.filters.trade_filters || { filters: {} };
  directQuery.filters.trade_filters.filters = directQuery.filters.trade_filters.filters || {};
  if (listing.account?.name) {
    directQuery.filters.trade_filters.filters.account = { input: listing.account.name };
  }
  if (item.rarity === 'Unique' && item.name) {
    directQuery.name = escapeGGGString(item.name);
  }
  if (item.baseType) {
    directQuery.type = escapeGGGString(item.baseType);
  }
  if (item.ilvl) {
    directQuery.filters.type_filters = directQuery.filters.type_filters || { filters: {} };
    directQuery.filters.type_filters.filters = directQuery.filters.type_filters.filters || {};
    directQuery.filters.type_filters.filters.ilvl = { min: item.ilvl, max: item.ilvl };
  }
  if (weightSum !== null && Array.isArray(directQuery.stats)) {
    const wg = directQuery.stats.find((g) => g.type === 'weight' || g.type === 'weight2');
    if (wg) {
      wg.value = { min: Math.floor(weightSum) - 1, max: Math.ceil(weightSum) + 1 };
    }
  }

  const directQueryId = encodeTradeQueryId(directQuery);
  const directUrls = buildTradeUrls(league, directQueryId, site);

  return {
    id: entry.id,
    price: listing.price
      ? { amount: listing.price.amount, currency: listing.price.currency, type: listing.price.type }
      : null,
    buyoutMethod: listing.method === 'psapi' ? 'instant_buyout' : (listing.method || 'in_person'),
    goldFee: listing.fee ?? null,
    indexed: listing.indexed || null,
    seller: listing.account?.name || null,
    rarity: item.rarity || null,
    name: escapeGGGString(item.name || ''),
    baseType: escapeGGGString(item.baseType || item.typeLine || ''),
    ilvl: item.ilvl ?? null,
    quality: props.Quality || null,
    sockets: Array.isArray(item.sockets) ? item.sockets.length : 0,
    corrupted: Boolean(item.corrupted),
    mirrored: Boolean(item.mirrored),
    fractured: Boolean(item.fractured),
    properties: props,
    requirements: reqs,
    extended: item.extended ? {
      dps: item.extended.dps,
      pdps: item.extended.pdps,
      edps: item.extended.edps,
      ar: item.extended.ar,
      ev: item.extended.ev,
      es: item.extended.es,
    } : undefined,
    affixCounts: item.rarity === 'Rare'
      ? { prefixes: prefixCount, suffixes: suffixCount, openPrefixes: Math.max(0, 3 - prefixCount), openSuffixes: Math.max(0, 3 - suffixCount) }
      : undefined,
    weightSum,
    mods: readableMods,
    directUrls,
    itemString: rawLines.join('\n'),
  };
}

async function cmdLiveSearch(args) {
  let league = DEFAULT_LEAGUE;
  let limit = 10;
  let site = 'both';
  let outFile = null;
  let fileArg = null;

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--league' && args[i + 1]) league = args[++i];
    else if (a === '--limit' && args[i + 1]) limit = Math.max(1, Math.min(20, Number(args[++i]) || 10));
    else if (a === '--site' && args[i + 1]) site = args[++i].toLowerCase();
    else if (a === '--out' && args[i + 1]) outFile = args[++i];
    else if (!fileArg) fileArg = a;
  }

  const input = readJsonInput(fileArg);
  const payload = normalizePayload(input);
  const statsDb = parseLuaStats();
  const zhMap = loadZhTranslations();
  const validation = validatePayload(payload, statsDb, zhMap);

  if (!validation.valid) {
    console.error(JSON.stringify({ valid: false, errors: validation.errors, warnings: validation.warnings }, null, 2));
    process.exit(2);
  }

  const token = await getValidAccessToken();
  const headers = {
    'Content-Type': 'application/json',
    'Authorization': `Bearer ${token}`,
    'User-Agent': POE_USER_AGENT,
  };

  // 1) POST /api/trade2/search/poe2/<League>
  await waitForRateLimitSlot('search');
  const searchUrl = `https://www.pathofexile.com/api/trade2/search/poe2/${encodeURIComponent(league)}`;
  const searchRes = await fetch(searchUrl, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  recordRateLimitResponse('search', searchRes);

  if (searchRes.status === 429) {
    throw new Error('HTTP 429 Too Many Requests on trade search. Aborting immediately and entering cooldown.');
  }
  if (searchRes.status === 401) {
    throw new Error('HTTP 401 Unauthorized on trade search. Please re-login in poe2ai web UI (http://localhost:5173).');
  }

  const searchData = await searchRes.json();
  if (!searchRes.ok || searchData.error) {
    throw new Error(`Trade search failed (HTTP ${searchRes.status}): ${JSON.stringify(searchData.error || searchData)}`);
  }

  const queryId = searchData.id || encodeTradeQueryId(payload.query);
  const searchUrls = buildTradeUrls(league, queryId, site);
  const hashes = Array.isArray(searchData.result) ? searchData.result.slice(0, limit) : [];

  // 2) Sequential GET /api/trade2/fetch/<up to 10 hashes>?query=<queryId>
  const fetchedEntries = [];
  for (let offset = 0; offset < hashes.length; offset += 10) {
    const chunk = hashes.slice(offset, offset + 10);
    await waitForRateLimitSlot('fetch');
    const fetchUrl = `https://www.pathofexile.com/api/trade2/fetch/${chunk.join(',')}?query=${encodeURIComponent(queryId)}`;
    const fetchRes = await fetch(fetchUrl, { headers });
    recordRateLimitResponse('fetch', fetchRes);

    if (fetchRes.status === 429) {
      throw new Error('HTTP 429 Too Many Requests on trade fetch. Aborting immediately and entering cooldown.');
    }
    const fetchData = await fetchRes.json();
    if (!fetchRes.ok || !Array.isArray(fetchData.result)) {
      throw new Error(`Trade fetch failed (HTTP ${fetchRes.status}): ${JSON.stringify(fetchData.error || fetchData)}`);
    }
    fetchedEntries.push(...fetchData.result);
  }

  const items = fetchedEntries.map((entry) => convertTradeEntry(entry, payload.query, league, site, zhMap));
  const output = {
    valid: true,
    league,
    complexity: `${validation.complexity}/200`,
    warnings: validation.warnings,
    totalMatches: searchData.total ?? hashes.length,
    fetchedCount: items.length,
    searchUrls,
    statSummary: validation.statSummary,
    items,
  };

  const jsonOut = JSON.stringify(output, null, 2);
  if (outFile) {
    fs.writeFileSync(outFile, jsonOut, 'utf8');
    console.log(JSON.stringify({
      savedTo: outFile,
      league,
      totalMatches: output.totalMatches,
      fetchedCount: output.fetchedCount,
      searchUrls,
    }, null, 2));
  } else {
    console.log(jsonOut);
  }
}

const [cmd, ...rest] = process.argv.slice(2);
(async () => {
  if (cmd === 'search-stats') cmdSearchStats(rest);
  else if (cmd === 'validate') cmdValidate(rest);
  else if (cmd === 'build-url') cmdBuildUrl(rest);
  else if (cmd === 'live-search') await cmdLiveSearch(rest);
  else {
    console.error('Usage: trade_helper.mjs <search-stats|validate|build-url|live-search> ...');
    process.exit(1);
  }
})().catch((err) => {
  console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
