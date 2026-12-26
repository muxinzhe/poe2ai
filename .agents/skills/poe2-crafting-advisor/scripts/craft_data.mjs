#!/usr/bin/env node
/**
 * PoE2 Crafting Data & Price Helper (poe2-crafting-advisor)
 *
 * Subcommands:
 *   slots                                List supported item slot slugs and aliases
 *   mods <slot> [options]                Query mod pool with real poe2db weights, ilvl, groups, tags
 *   essences <slot> [--json]             List all normal/greater/perfect/corrupted essence mods for a slot
 *   desecrated <slot> [--json]           List all Abyssal desecrated mods for a slot
 *   prices [query...] [options]          Fetch live currency/omen/essence/abyss prices via poe.ninja PoE2 API
 *   parse-item [file] [--slot <slot>]    Parse Ctrl+C copied in-game PoE2 item text & inspect affixes
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, "../../../..");
const CACHE_DIR = path.join(REPO_ROOT, "data", "crafting-cache");
const BUILDS_JSON = path.join(REPO_ROOT, "data", "builds.json");
const POB_DATA_DIR = path.join(REPO_ROOT, "thirdparty", "PathOfBuilding-PoE2", "src", "Data");

const USER_AGENT = "poe2ai-crafting-advisor/1.0";
const MOD_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const PRICE_CACHE_TTL_MS = 60 * 60 * 1000; // 60 minutes

const KNOWN_SLUGS = [
  "Claws", "Daggers", "Wands", "One_Hand_Swords", "One_Hand_Axes", "One_Hand_Maces",
  "Sceptres", "Spears", "Flails",
  "Bows", "Staves", "Two_Hand_Swords", "Two_Hand_Axes", "Two_Hand_Maces",
  "Quarterstaves", "Crossbows", "Traps", "Talismans",
  "Amulets", "Rings", "Belts",
  "Gloves_str", "Gloves_dex", "Gloves_int", "Gloves_str_dex", "Gloves_str_int", "Gloves_dex_int",
  "Boots_str", "Boots_dex", "Boots_int", "Boots_str_dex", "Boots_str_int", "Boots_dex_int",
  "Body_Armours_str", "Body_Armours_dex", "Body_Armours_int",
  "Body_Armours_str_dex", "Body_Armours_str_int", "Body_Armours_dex_int", "Body_Armours_str_dex_int",
  "Helmets_str", "Helmets_dex", "Helmets_int", "Helmets_str_dex", "Helmets_str_int", "Helmets_dex_int",
  "Quivers", "Tower_Shields", "Targes", "Bucklers", "Crest_Shields", "Foci",
  "Ruby", "Emerald", "Sapphire", "Diamond",
  "Life_Flasks", "Mana_Flasks", "Charms",
];

const SLOT_ALIASES = {
  // Weapons
  wand: "Wands", wands: "Wands", "法杖": "Wands",
  staff: "Staves", staves: "Staves", "长杖": "Staves", "長杖": "Staves",
  quarterstaff: "Quarterstaves", quarterstaves: "Quarterstaves", warstaff: "Quarterstaves", "细杖": "Quarterstaves", "細杖": "Quarterstaves",
  bow: "Bows", bows: "Bows", "弓": "Bows",
  crossbow: "Crossbows", crossbows: "Crossbows", "弩": "Crossbows",
  sceptre: "Sceptres", sceptres: "Sceptres", "权杖": "Sceptres", "權杖": "Sceptres",
  spear: "Spears", spears: "Spears", "长矛": "Spears", "長矛": "Spears",
  claw: "Claws", claws: "Claws", "爪": "Claws",
  dagger: "Daggers", daggers: "Daggers", "匕首": "Daggers",
  flail: "Flails", flails: "Flails", "链锤": "Flails",
  talisman: "Talismans", talismans: "Talismans", "护符": "Talismans",
  onehandmace: "One_Hand_Maces", "1hmace": "One_Hand_Maces", "单手锤": "One_Hand_Maces",
  twohandmace: "Two_Hand_Maces", "2hmace": "Two_Hand_Maces", "双手锤": "Two_Hand_Maces",
  onehandsword: "One_Hand_Swords", "1hsword": "One_Hand_Swords", "单手剑": "One_Hand_Swords",
  twohandsword: "Two_Hand_Swords", "2hsword": "Two_Hand_Swords", "双手剑": "Two_Hand_Swords",
  onehandaxe: "One_Hand_Axes", "1haxe": "One_Hand_Axes", "单手斧": "One_Hand_Axes",
  twohandaxe: "Two_Hand_Axes", "2haxe": "Two_Hand_Axes", "双手斧": "Two_Hand_Axes",
  // Offhands
  focus: "Foci", foci: "Foci", "法器": "Foci",
  quiver: "Quivers", quivers: "Quivers", "箭袋": "Quivers",
  buckler: "Bucklers", bucklers: "Bucklers", "轻盾": "Bucklers", "輕盾": "Bucklers",
  towershield: "Tower_Shields", shield_str: "Tower_Shields", "塔盾": "Tower_Shields",
  targe: "Targes", shield_str_dex: "Targes", "圆盾": "Targes",
  crestshield: "Crest_Shields", shield_str_int: "Crest_Shields", "纹章盾": "Crest_Shields", "紋章盾": "Crest_Shields",
  // Jewellery
  amulet: "Amulets", amulets: "Amulets", "项链": "Amulets", "項鍊": "Amulets",
  ring: "Rings", rings: "Rings", "戒指": "Rings",
  belt: "Belts", belts: "Belts", "腰带": "Belts", "腰帶": "Belts",
  // Armour shortcuts
  body_int: "Body_Armours_int", body_es: "Body_Armours_int", "法袍": "Body_Armours_int", "护盾衣": "Body_Armours_int", "胸甲int": "Body_Armours_int",
  body_str: "Body_Armours_str", body_ar: "Body_Armours_str", "护甲衣": "Body_Armours_str",
  body_dex: "Body_Armours_dex", body_ev: "Body_Armours_dex", "闪避衣": "Body_Armours_dex",
  body_str_int: "Body_Armours_str_int", body_dex_int: "Body_Armours_dex_int", body_str_dex: "Body_Armours_str_dex", body_str_dex_int: "Body_Armours_str_dex_int",
  helmet_int: "Helmets_int", helm_int: "Helmets_int", helm_es: "Helmets_int", "护盾头": "Helmets_int",
  helmet_str: "Helmets_str", helm_str: "Helmets_str", "护甲头": "Helmets_str",
  helmet_dex: "Helmets_dex", helm_dex: "Helmets_dex", "闪避头": "Helmets_dex",
  helmet_str_int: "Helmets_str_int", helmet_dex_int: "Helmets_dex_int", helmet_str_dex: "Helmets_str_dex",
  gloves_int: "Gloves_int", glove_es: "Gloves_int", "护盾手": "Gloves_int",
  gloves_str: "Gloves_str", "护甲手": "Gloves_str",
  gloves_dex: "Gloves_dex", "闪避手": "Gloves_dex",
  gloves_str_int: "Gloves_str_int", gloves_dex_int: "Gloves_dex_int", gloves_str_dex: "Gloves_str_dex",
  boots_int: "Boots_int", boot_es: "Boots_int", "护盾鞋": "Boots_int",
  boots_str: "Boots_str", "护甲鞋": "Boots_str",
  boots_dex: "Boots_dex", "闪避鞋": "Boots_dex",
  boots_str_int: "Boots_str_int", boots_dex_int: "Boots_dex_int", boots_str_dex: "Boots_str_dex",
  // Jewels
  ruby: "Ruby", "红玉": "Ruby",
  emerald: "Emerald", "翠绿": "Emerald",
  sapphire: "Sapphire", "蓝玉": "Sapphire",
  diamond: "Diamond", "钻石": "Diamond",
};

const PRICE_CATEGORIES = ["Currency", "Essences", "Ritual", "Abyss", "Breach", "Delirium", "Expedition", "SoulCores", "Runes", "Idols", "Fragments"];

function ensureCacheDir() {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
}

export function resolveSlotSlug(input) {
  if (!input) return null;
  const raw = String(input).trim();
  const exact = KNOWN_SLUGS.find((s) => s.toLowerCase() === raw.toLowerCase());
  if (exact) return exact;
  const norm = raw.toLowerCase().replace(/[\s\-()（）]/g, "");
  if (SLOT_ALIASES[norm]) return SLOT_ALIASES[norm];
  const normUnderscore = raw.toLowerCase().replace(/[\s\-]+/g, "_");
  if (SLOT_ALIASES[normUnderscore]) return SLOT_ALIASES[normUnderscore];
  const fuzzy = KNOWN_SLUGS.find((s) => s.toLowerCase().replace(/_/g, "") === norm);
  return fuzzy || null;
}

function stripHtml(html) {
  if (!html) return "";
  return String(html)
    .replace(/<br\s*\/?>/gi, " / ")
    .replace(/<span class="ndash">[^<]*<\/span>/gi, "-")
    .replace(/<[^>]+>/g, "")
    .replace(/&ndash;/g, "-")
    .replace(/&mdash;/g, "-")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#039;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, " ")
    .trim();
}

function extractEssenceName(html) {
  if (!html) return "";
  // Extract anchor text cleanly
  const m = String(html).match(/>([^<]+)<\/a>/);
  if (m) return m[1].trim();
  return stripHtml(html);
}

function normalizeTierTemplate(text) {
  return String(text || "")
    .replace(/\(\s*\d+(?:\.\d+)?\s*-\s*\d+(?:\.\d+)?\s*\)/g, "#")
    .replace(/\b\d+(?:\.\d+)?\b/g, "#")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function normalizeModEntry(raw, sourceName) {
  const genId = String(raw.ModGenerationTypeID ?? "");
  const type = genId === "1" ? "Prefix" : genId === "2" ? "Suffix" : genId === "5" ? "Corrupted" : "Other";
  const weight = Number(raw.DropChance ?? 0) || 0;
  const level = Number(raw.Level ?? 1) || 1;
  const families = Array.isArray(raw.ModFamilyList) ? raw.ModFamilyList.filter(Boolean) : [];
  const tags = Array.isArray(raw.fossil_no) ? raw.fossil_no.filter(Boolean) : [];
  const spawnTags = Array.isArray(raw.spawn_no) ? raw.spawn_no.filter(Boolean) : [];
  const addsTags = Array.isArray(raw.adds_no) ? raw.adds_no.filter(Boolean) : [];
  const text = stripHtml(raw.str || "");
  const isEssence = sourceName === "essence" || sourceName === "perfect_essence";
  const name = isEssence ? extractEssenceName(raw.Name) : stripHtml(raw.Name || "");

  let lord = null;
  if (sourceName === "desecrated") {
    if (tags.includes("ulaman_mod") || spawnTags.includes("ulaman_mod") || /Ulaman/i.test(name)) lord = "Ulaman";
    else if (tags.includes("amanamu_mod") || spawnTags.includes("amanamu_mod") || /Amanamu/i.test(name)) lord = "Amanamu";
    else if (tags.includes("kurgal_mod") || spawnTags.includes("kurgal_mod") || /Kurgal/i.test(name)) lord = "Kurgal";
  }

  return {
    source: sourceName,
    type,
    name,
    text,
    level,
    weight,
    families,
    tags,
    spawnTags,
    addsTags,
    lord,
    removes: Boolean(raw.Removes),
    isPerfect: raw.IsPerfect === "1" || raw.IsPerfect === true,
  };
}

function extractModsViewJson(html) {
  const marker = "new ModsView(";
  const idx = html.indexOf(marker);
  if (idx === -1) throw new Error("Could not find `new ModsView(` payload in poe2db HTML.");
  const start = html.indexOf("{", idx + marker.length);
  if (start === -1) throw new Error("Could not find JSON object start after `new ModsView(`.");

  let depth = 0;
  let inStr = false;
  let escape = false;
  let end = -1;
  for (let i = start; i < html.length; i++) {
    const ch = html[i];
    if (inStr) {
      if (escape) escape = false;
      else if (ch === "\\") escape = true;
      else if (ch === '"') inStr = false;
    } else {
      if (ch === '"') inStr = true;
      else if (ch === "{") depth++;
      else if (ch === "}") {
        depth--;
        if (depth === 0) {
          end = i + 1;
          break;
        }
      }
    }
  }
  if (end === -1) throw new Error("Unbalanced JSON object in `new ModsView(`.");
  return JSON.parse(html.slice(start, end));
}

export async function loadSlotMods(slotInput, { refresh = false } = {}) {
  const slug = resolveSlotSlug(slotInput);
  if (!slug) {
    throw new Error(`Unknown slot "${slotInput}". Run \`craft_data.mjs slots\` to see valid slugs.`);
  }
  ensureCacheDir();
  const cachePath = path.join(CACHE_DIR, `mods-${slug}.json`);
  if (!refresh && fs.existsSync(cachePath)) {
    try {
      const cached = JSON.parse(fs.readFileSync(cachePath, "utf8"));
      if (cached.fetchedAt && Date.now() - new Date(cached.fetchedAt).getTime() < MOD_CACHE_TTL_MS) {
        return cached;
      }
    } catch {
      // fall through and re-fetch
    }
  }

  const url = `https://poe2db.tw/us/${slug}`;
  const res = await fetch(url, { headers: { "User-Agent": USER_AGENT } });
  if (!res.ok) {
    if (fs.existsSync(cachePath)) {
      return JSON.parse(fs.readFileSync(cachePath, "utf8"));
    }
    throw new Error(`Failed to fetch ${url}: HTTP ${res.status}`);
  }
  const html = await res.text();
  const raw = extractModsViewJson(html);

  const SPECIAL_BUCKET_KEYS = [
    "breach_caster", "breach_minion", "breach_otherworldly",
    "corruption_upgrade", "rotmother", "destruction",
    "chronomancy", "marksman", "decay", "soul", "berserking", "liquid", "veiled",
  ];

  const buckets = {
    normal: (raw.normal || []).map((m) => normalizeModEntry(m, "normal")),
    essence: (raw.essence || []).map((m) => normalizeModEntry(m, "essence")),
    perfect_essence: (raw.perfect_essence || []).map((m) => normalizeModEntry(m, "perfect_essence")),
    desecrated: (raw.desecrated || []).map((m) => normalizeModEntry(m, "desecrated")),
    corrupted: (raw.corrupted || []).map((m) => normalizeModEntry(m, "corrupted")),
    bloodmark: (raw.bloodmark || []).map((m) => normalizeModEntry(m, "bloodmark")),
  };
  for (const key of SPECIAL_BUCKET_KEYS) {
    if (Array.isArray(raw[key]) && raw[key].length > 0) {
      buckets[key] = raw[key].map((m) => normalizeModEntry(m, key));
    }
  }

  // Detect poe2db hidden/placeholder weights (weight === 1 when the pool uses real weights >= 10)
  const hasRealWeights = buckets.normal.some((m) => m.weight >= 10);
  if (hasRealWeights) {
    for (const m of buckets.normal) {
      m.weightUnknown = m.weight === 1;
    }
  } else {
    for (const m of buckets.normal) {
      m.weightUnknown = false;
    }
  }

  // Compute tier index within each (type + familyKey + statTemplate) for normal mods (T1 = highest level)
  const byStatGroup = new Map();
  for (const mod of buckets.normal) {
    const fkey = `${mod.type}::${mod.families.join("+")}::${normalizeTierTemplate(mod.text)}`;
    if (!byStatGroup.has(fkey)) byStatGroup.set(fkey, []);
    byStatGroup.get(fkey).push(mod);
  }
  for (const list of byStatGroup.values()) {
    list.sort((a, b) => b.level - a.level);
    list.forEach((m, idx) => {
      m.tier = idx + 1;
      m.maxTier = list.length;
    });
  }

  const payload = {
    slug,
    url,
    fetchedAt: new Date().toISOString(),
    itemTags: raw.opt?.tags || [],
    counts: Object.fromEntries(Object.entries(buckets).map(([k, v]) => [k, v.length])),
    mods: buckets,
  };
  fs.writeFileSync(cachePath, JSON.stringify(payload, null, 2), "utf8");
  return payload;
}

export function detectDefaultLeague() {
  try {
    if (fs.existsSync(BUILDS_JSON)) {
      const builds = JSON.parse(fs.readFileSync(BUILDS_JSON, "utf8"));
      const withLeague = builds
        .filter((b) => b?.source?.league && !/^Standard$/i.test(b.source.league))
        .sort((a, b) => new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0));
      if (withLeague[0]?.source?.league) return withLeague[0].source.league;
    }
  } catch {
    // ignore
  }
  return "Conquerors of Wraeclast";
}

export async function loadPrices({ league, refresh = false } = {}) {
  const targetLeague = league || detectDefaultLeague();
  ensureCacheDir();
  const safeLeague = targetLeague.replace(/[^a-zA-Z0-9_-]/g, "_");
  const cachePath = path.join(CACHE_DIR, `prices-${safeLeague}.json`);

  let prevCached = null;
  if (fs.existsSync(cachePath)) {
    try {
      prevCached = JSON.parse(fs.readFileSync(cachePath, "utf8"));
      if (!refresh && prevCached.fetchedAt && Date.now() - new Date(prevCached.fetchedAt).getTime() < PRICE_CACHE_TTL_MS) {
        return prevCached;
      }
    } catch {
      prevCached = null;
    }
  }

  const items = {};
  let coreRates = prevCached?.rates || { exalted: 100, chaos: 10 };
  const categoryStats = {};
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  for (const category of PRICE_CATEGORIES) {
    const url = `https://poe.ninja/poe2/api/economy/exchange/current/overview?league=${encodeURIComponent(targetLeague)}&type=${encodeURIComponent(category)}`;
    let fetched = false;
    let lastErr = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        if (attempt > 0) await sleep(350);
        const res = await fetch(url, { headers: { "User-Agent": USER_AGENT } });
        if (!res.ok) {
          lastErr = `HTTP ${res.status}`;
          continue;
        }
        const data = await res.json();
        if (data.core?.rates?.exalted) {
          coreRates = data.core.rates;
        }
        const idToMeta = new Map((data.items || []).map((i) => [i.id, i]));
        for (const ci of data.core?.items || []) {
          if (!idToMeta.has(ci.id)) idToMeta.set(ci.id, ci);
        }
        let count = 0;
        for (const line of data.lines || []) {
          const meta = idToMeta.get(line.id);
          const name = meta?.name || line.id;
          const divValue = Number(line.primaryValue ?? 0);
          items[name] = {
            id: line.id,
            name,
            category,
            divine: divValue,
            exalted: Number((divValue * (coreRates.exalted || 1)).toFixed(2)),
            chaos: Number((divValue * (coreRates.chaos || 1)).toFixed(2)),
            volume: Number(line.volumePrimaryValue ?? 0),
          };
          count++;
        }
        categoryStats[category] = { ok: true, count };
        fetched = true;
        break;
      } catch (err) {
        lastErr = err.message;
      }
    }
    if (!fetched) {
      // Preserve previous cached entries for this category instead of wiping them
      let preserved = 0;
      if (prevCached?.items) {
        for (const [k, v] of Object.entries(prevCached.items)) {
          if (v?.category === category) {
            items[k] = v;
            preserved++;
          }
        }
      }
      categoryStats[category] = { ok: false, error: lastErr, preserved };
    }
    await sleep(100);
  }

  // Ensure Divine Orb is explicitly present
  if (!items["Divine Orb"]) {
    items["Divine Orb"] = {
      id: "divine",
      name: "Divine Orb",
      category: "Currency",
      divine: 1,
      exalted: Number((coreRates.exalted || 1).toFixed(2)),
      chaos: Number((coreRates.chaos || 1).toFixed(2)),
      volume: 0,
    };
  }

  const payload = {
    league: targetLeague,
    fetchedAt: new Date().toISOString(),
    rates: coreRates,
    categoryStats,
    totalItems: Object.keys(items).length,
    items,
  };
  fs.writeFileSync(cachePath, JSON.stringify(payload, null, 2), "utf8");
  return payload;
}

export function findPrice(priceData, nameOrQuery) {
  if (!priceData?.items) return null;
  const q = String(nameOrQuery || "").trim();
  if (!q) return null;
  if (priceData.items[q]) return priceData.items[q];
  const lower = q.toLowerCase();
  const entries = Object.values(priceData.items);
  const exact = entries.find((e) => e.name.toLowerCase() === lower || e.id.toLowerCase() === lower);
  if (exact) return exact;
  // Common shorthand aliases
  const SHORTHAND = {
    div: "Divine Orb", divine: "Divine Orb", d: "Divine Orb",
    ex: "Exalted Orb", exalt: "Exalted Orb", exalted: "Exalted Orb", e: "Exalted Orb",
    chaos: "Chaos Orb", c: "Chaos Orb",
    alch: "Orb of Alchemy", alchemy: "Orb of Alchemy",
    regal: "Regal Orb",
    annul: "Orb of Annulment",
    transmute: "Orb of Transmutation",
    aug: "Orb of Augmentation",
    vaal: "Vaal Orb",
    fracture: "Fracturing Orb",
    greater_exalt: "Greater Exalted Orb",
    perfect_exalt: "Perfect Exalted Orb",
    greater_chaos: "Greater Chaos Orb",
    perfect_chaos: "Perfect Chaos Orb",
    greater_regal: "Greater Regal Orb",
    perfect_regal: "Perfect Regal Orb",
    greater_transmute: "Greater Orb of Transmutation",
    perfect_transmute: "Perfect Orb of Transmutation",
    greater_aug: "Greater Orb of Augmentation",
    perfect_aug: "Perfect Orb of Augmentation",
    whittling: "Omen of Whittling",
    sinistral_crystallisation: "Omen of Sinistral Crystallisation",
    dextral_crystallisation: "Omen of Dextral Crystallisation",
    sinistral_annulment: "Omen of Sinistral Annulment",
    dextral_annulment: "Omen of Dextral Annulment",
    sinistral_exaltation: "Omen of Sinistral Exaltation",
    dextral_exaltation: "Omen of Dextral Exaltation",
    sinistral_erasure: "Omen of Sinistral Erasure",
    dextral_erasure: "Omen of Dextral Erasure",
    sinistral_necromancy: "Omen of Sinistral Necromancy",
    dextral_necromancy: "Omen of Dextral Necromancy",
    abyssal_echoes: "Omen of Abyssal Echoes",
    homogenising_exaltation: "Omen of Homogenising Exaltation",
    homogenising_coronation: "Omen of Homogenising Coronation",
    omen_of_light: "Omen of Light",
    sovereign: "Omen of the Sovereign",
    liege: "Omen of the Liege",
    blackblooded: "Omen of the Blackblooded",
  };
  const key = lower.replace(/[\s-]+/g, "_");
  if (SHORTHAND[key] && priceData.items[SHORTHAND[key]]) {
    return priceData.items[SHORTHAND[key]];
  }
  const partial = entries.filter((e) => e.name.toLowerCase().includes(lower));
  if (partial.length === 1) return partial[0];
  return null;
}

export function filterModPool(mods, {
  ilvl = 82,
  minModLevel = 1,
  type = "all",
  tags = [],
  excludeFamilies = [],
  excludeModTags = [],
  search = "",
} = {}) {
  const typeLower = String(type || "all").toLowerCase();
  const tagSet = new Set(tags.map((t) => t.toLowerCase()));
  const exclFam = new Set(excludeFamilies.map((f) => f.toLowerCase()));
  const exclTag = new Set(excludeModTags.map((t) => t.toLowerCase()));
  const searchLower = String(search || "").toLowerCase();

  return mods.filter((m) => {
    if (m.level > ilvl) return false;
    if (m.level < minModLevel) return false;
    if (typeLower === "prefix" && m.type !== "Prefix") return false;
    if (typeLower === "suffix" && m.type !== "Suffix") return false;
    if (exclFam.size > 0 && m.families.some((f) => exclFam.has(f.toLowerCase()))) return false;
    if (exclTag.size > 0 && m.tags.some((t) => exclTag.has(t.toLowerCase()))) return false;
    if (tagSet.size > 0 && !m.tags.some((t) => tagSet.has(t.toLowerCase()))) return false;
    if (searchLower) {
      const hay = `${m.name} ${m.text} ${m.families.join(" ")} ${m.tags.join(" ")}`.toLowerCase();
      if (!hay.includes(searchLower)) return false;
    }
    return true;
  });
}

function matchTemplateWithValues(template, actualLine) {
  // Parse "(42-46)" ranges and fixed numbers from template, and capture numbers from actualLine
  const ranges = [];
  const escaped = template.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // Match escaped range tokens: \(12-34\) or \(1\.5-2\.5\)
  const pattern = escaped
    .replace(/\\\(\d+(?:\\\.\d+)?-\d+(?:\\\.\d+)?\\\)/g, (tok) => {
      const m = tok.match(/\\\((\d+(?:\\\.\d+)?)-(\d+(?:\\\.\d+)?)\\\)/);
      const lo = Number(m[1].replace(/\\\./g, "."));
      const hi = Number(m[2].replace(/\\\./g, "."));
      ranges.push({ lo: Math.min(lo, hi), hi: Math.max(lo, hi) });
      return "([0-9]+(?:\\.[0-9]+)?)";
    });
  const re = new RegExp(`^${pattern}$`, "i");
  const m = actualLine.match(re);
  if (!m) return { matched: false, inRange: false };
  let inRange = true;
  for (let i = 0; i < ranges.length; i++) {
    const val = Number(m[i + 1]);
    if (val < ranges[i].lo - 1e-6 || val > ranges[i].hi + 1e-6) {
      inRange = false;
      break;
    }
  }
  return { matched: true, inRange };
}

function parseItemText(rawText) {
  const blocks = rawText
    .replace(/\r/g, "")
    .split(/^-{4,}$/m)
    .map((b) => b.trim())
    .filter(Boolean);

  const info = {
    itemClass: null,
    rarity: null,
    name: null,
    baseType: null,
    ilvl: null,
    corrupted: false,
    sockets: 0,
    quality: 0,
    implicits: [],
    explicits: [],
    rawBlocks: blocks.length,
  };

  if (blocks.length > 0) {
    const headerLines = blocks[0].split("\n").map((l) => l.trim()).filter(Boolean);
    for (const line of headerLines) {
      if (line.startsWith("Item Class:")) info.itemClass = line.replace("Item Class:", "").trim();
      else if (line.startsWith("Rarity:")) info.rarity = line.replace("Rarity:", "").trim();
    }
    const nameLines = headerLines.filter((l) => !l.startsWith("Item Class:") && !l.startsWith("Rarity:"));
    if (nameLines.length >= 2) {
      info.name = nameLines[0];
      info.baseType = nameLines[1];
    } else if (nameLines.length === 1) {
      info.baseType = nameLines[0];
    }
  }

  for (const block of blocks.slice(1)) {
    const lines = block.split("\n").map((l) => l.trim()).filter(Boolean);
    if (lines.length === 0) continue;
    if (lines.length === 1 && /^Corrupted$/i.test(lines[0])) {
      info.corrupted = true;
      continue;
    }
    if (lines.some((l) => /^Item Level:/i.test(l))) {
      for (const l of lines) {
        const m = l.match(/^Item Level:\s*(\d+)/i);
        if (m) info.ilvl = Number(m[1]);
      }
      continue;
    }
    if (lines.some((l) => /^(Requirements:|Sockets:|Quality:|Physical Damage:|Energy Shield:|Armour:|Evasion Rating:|Critical Hit Chance:|Attacks per Second:|Spirit:)/i.test(l))) {
      for (const l of lines) {
        const q = l.match(/^Quality:\s*\+?(\d+)%/i);
        if (q) info.quality = Number(q[1]);
        const s = l.match(/^Sockets:\s*(.+)/i);
        if (s) info.sockets = (s[1].match(/[SRGBW]/gi) || []).length;
      }
      continue;
    }
    if (lines.every((l) => /\(implicit\)|\(enchant\)|\(rune\)|^Grants Skill:/i.test(l))) {
      info.implicits.push(...lines);
      continue;
    }
    // Likely explicit/fractured/desecrated modifiers
    if (lines.some((l) => /^Place into|^Right click|^Note:/i.test(l))) continue;
    for (const l of lines) {
      if (/^\{/.test(l)) continue; // Advanced mod description header line if present
      if (/\(rune\)|\(implicit\)|\(enchant\)/i.test(l)) {
        info.implicits.push(l);
      } else {
        info.explicits.push({
          raw: l,
          clean: l.replace(/\s*\((fractured|desecrated|crafted|explicit)\)\s*/gi, "").trim(),
          fractured: /\(fractured\)/i.test(l),
          desecrated: /\(desecrated\)/i.test(l),
        });
      }
    }
  }
  return info;
}

function parseCliArgs(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const eq = a.indexOf("=");
      if (eq !== -1) {
        flags[a.slice(2, eq)] = a.slice(eq + 1);
      } else if (i + 1 < argv.length && !argv[i + 1].startsWith("--")) {
        flags[a.slice(2)] = argv[++i];
      } else {
        flags[a.slice(2)] = true;
      }
    } else {
      positional.push(a);
    }
  }
  return { positional, flags };
}

function formatDiv(val, exRate) {
  if (val == null || Number.isNaN(val)) return "-";
  if (val >= 0.5) return `${val.toFixed(2)} D (${Math.round(val * exRate)} E)`;
  const ex = val * exRate;
  if (ex >= 1) return `${ex.toFixed(1)} E (${val.toFixed(4)} D)`;
  return `${ex.toFixed(2)} E`;
}

async function cmdSlots(flags) {
  if (flags.json) {
    console.log(JSON.stringify({ slugs: KNOWN_SLUGS, aliases: SLOT_ALIASES }, null, 2));
    return;
  }
  console.log("Supported PoE2 item slots (poe2db slugs):");
  console.log(KNOWN_SLUGS.join(", "));
  console.log("\nChinese / short aliases also work, e.g.: 法杖, 项链, 戒指, 护盾衣, 护盾鞋, wand, amulet, focus, body_int");
}

async function cmdMods(positional, flags) {
  const slotInput = positional[0];
  if (!slotInput) {
    console.error("Usage: craft_data.mjs mods <slot> [--ilvl 82] [--min-mod-level 1] [--type prefix|suffix|all] [--source normal|essence|perfect_essence|desecrated|all] [--tag t1,t2] [--exclude-groups g1,g2] [--search kw] [--refresh] [--json]");
    process.exit(1);
  }
  const data = await loadSlotMods(slotInput, { refresh: Boolean(flags.refresh) });
  const ilvl = Number(flags.ilvl ?? 82);
  const minModLevel = Number(flags["min-mod-level"] ?? 1);
  const type = String(flags.type ?? "all");
  const source = String(flags.source ?? "normal");
  const tags = flags.tag ? String(flags.tag).split(",").map((s) => s.trim()).filter(Boolean) : [];
  const excludeFamilies = flags["exclude-groups"] ? String(flags["exclude-groups"]).split(",").map((s) => s.trim()).filter(Boolean) : [];
  const search = String(flags.search ?? "");

  let rawPool = [];
  if (source === "all") {
    for (const [bKey, bList] of Object.entries(data.mods)) {
      if (bKey === "corrupted") continue;
      if (Array.isArray(bList)) rawPool.push(...bList);
    }
  } else if (data.mods[source]) {
    rawPool = data.mods[source];
  } else {
    throw new Error(`Unknown --source "${source}". Available: ${Object.keys(data.mods).join("|")}|all`);
  }

  // Compute full eligible pool (before --search) so probabilities are accurate against the real roll pool
  const fullPool = filterModPool(rawPool, { ilvl, minModLevel, type, tags, excludeFamilies });
  const totalWeightPrefix = fullPool.filter((m) => m.type === "Prefix").reduce((s, m) => s + m.weight, 0);
  const totalWeightSuffix = fullPool.filter((m) => m.type === "Suffix").reduce((s, m) => s + m.weight, 0);
  const totalWeightAll = totalWeightPrefix + totalWeightSuffix;

  const matched = search
    ? filterModPool(fullPool, { ilvl, minModLevel, type, tags, excludeFamilies, search })
    : fullPool;

  const enriched = matched.map((m) => {
    const sideTotal = m.type === "Prefix" ? totalWeightPrefix : m.type === "Suffix" ? totalWeightSuffix : totalWeightAll;
    return {
      ...m,
      sideChancePct: sideTotal > 0 ? Number(((m.weight / sideTotal) * 100).toFixed(3)) : 0,
      allChancePct: totalWeightAll > 0 ? Number(((m.weight / totalWeightAll) * 100).toFixed(3)) : 0,
    };
  });

  // Also detect higher-ilvl mods that were locked out by --ilvl (useful to warn user!)
  const lockedHigher = search
    ? rawPool.filter((m) => m.level > ilvl && `${m.name} ${m.text} ${m.families.join(" ")}`.toLowerCase().includes(search.toLowerCase()))
    : [];

  const unknownInPool = fullPool.filter((m) => m.weightUnknown).length;
  const unknownInMatched = enriched.filter((m) => m.weightUnknown).length;

  if (flags.json) {
    console.log(JSON.stringify({
      slug: data.slug,
      ilvl,
      minModLevel,
      type,
      source,
      tags,
      excludeFamilies,
      totalWeightPrefix,
      totalWeightSuffix,
      totalWeightAll,
      unknownWeightCountInPool: unknownInPool,
      unknownWeightCountInMatched: unknownInMatched,
      matchedCount: enriched.length,
      matchedWeightSum: enriched.reduce((s, m) => s + m.weight, 0),
      matchedSideChancePct: (() => {
        const pSum = enriched.filter((m) => m.type === "Prefix").reduce((s, m) => s + m.weight, 0);
        const sSum = enriched.filter((m) => m.type === "Suffix").reduce((s, m) => s + m.weight, 0);
        return {
          prefixPct: totalWeightPrefix > 0 ? Number(((pSum / totalWeightPrefix) * 100).toFixed(3)) : 0,
          suffixPct: totalWeightSuffix > 0 ? Number(((sSum / totalWeightSuffix) * 100).toFixed(3)) : 0,
          overallPct: totalWeightAll > 0 ? Number((((pSum + sSum) / totalWeightAll) * 100).toFixed(3)) : 0,
        };
      })(),
      lockedHigherCount: lockedHigher.length,
      lockedHigher: lockedHigher.slice(0, 10),
      mods: enriched,
    }, null, 2));
    return;
  }

  console.log(`Slot: ${data.slug} | Source: ${source} | ilvl <= ${ilvl} | minModLevel >= ${minModLevel} | type: ${type}`);
  if (tags.length) console.log(`Tag filter (Homogenising): ${tags.join(", ")}`);
  if (excludeFamilies.length) console.log(`Excluded groups: ${excludeFamilies.join(", ")}`);
  console.log(`Pool Weight: Prefix=${totalWeightPrefix}, Suffix=${totalWeightSuffix}, Total=${totalWeightAll} | Matched: ${enriched.length} mods`);
  if (unknownInPool > 0) {
    console.log(`[Warning] ${unknownInPool} mod(s) in this pool (${unknownInMatched} in matches) have hidden server-side weights (placeholder w=1 on poe2db). Odds involving them are approximate unless weightOverrides are supplied.`);
  }
  if (search) {
    const pSum = enriched.filter((m) => m.type === "Prefix").reduce((s, m) => s + m.weight, 0);
    const sSum = enriched.filter((m) => m.type === "Suffix").reduce((s, m) => s + m.weight, 0);
    const pPct = totalWeightPrefix > 0 ? ((pSum / totalWeightPrefix) * 100).toFixed(2) : "0.00";
    const sPct = totalWeightSuffix > 0 ? ((sSum / totalWeightSuffix) * 100).toFixed(2) : "0.00";
    const aPct = totalWeightAll > 0 ? (((pSum + sSum) / totalWeightAll) * 100).toFixed(2) : "0.00";
    console.log(`Search "${search}" hit chance: Prefix=${pPct}% (${pSum}/${totalWeightPrefix}), Suffix=${sPct}% (${sSum}/${totalWeightSuffix}), Combined=${aPct}%`);
  }
  console.log("");

  const limit = Number(flags.limit ?? 60);
  for (const m of enriched.slice(0, limit)) {
    const tierStr = m.tier ? `T${m.tier}/${m.maxTier}` : m.source;
    const fam = m.families.join(",");
    const tgs = m.tags.join(",");
    const wStr = m.weightUnknown ? "?(1)" : String(m.weight).padStart(4);
    const pctStr = m.weightUnknown ? "  ~?% " : `${String(m.sideChancePct).padStart(5)}%`;
    console.log(`[${m.type.padEnd(6)}] ${tierStr.padEnd(7)} ilvl:${String(m.level).padStart(2)} w:${wStr} (${pctStr}) | ${m.text}  {group:${fam}${tgs ? ` | tags:${tgs}` : ""}}`);
  }
  if (enriched.length > limit) {
    console.log(`... (${enriched.length - limit} more mods; pass --limit ${enriched.length} or --search <kw>)`);
  }
  if (lockedHigher.length > 0) {
    console.log(`\n[Note] ${lockedHigher.length} higher-tier matching mods require ilvl > ${ilvl}:`);
    for (const m of lockedHigher.slice(0, 6)) {
      console.log(`  - [${m.type}] ilvl:${m.level} w:${m.weight} | ${m.text}`);
    }
  }
}

async function cmdEssences(positional, flags) {
  const slotInput = positional[0];
  if (!slotInput) {
    console.error("Usage: craft_data.mjs essences <slot> [--refresh] [--json]");
    process.exit(1);
  }
  const data = await loadSlotMods(slotInput, { refresh: Boolean(flags.refresh) });
  const normalEss = data.mods.essence || [];
  const perfectEss = data.mods.perfect_essence || [];
  if (flags.json) {
    console.log(JSON.stringify({ slug: data.slug, essence: normalEss, perfect_essence: perfectEss }, null, 2));
    return;
  }
  console.log(`=== ${data.slug}: Perfect / Corrupted / Special Essences (${perfectEss.length}) [Rare -> Removes 1 mod + Guarantees mod] ===`);
  for (const m of perfectEss) {
    console.log(`- [${m.type.padEnd(6)}] ${m.name.padEnd(36)} ilvl:${String(m.level).padStart(2)} | ${m.text}  {group:${m.families.join(",")}${m.tags.length ? ` | tags:${m.tags.join(",")}` : ""}}`);
  }
  console.log(`\n=== ${data.slug}: Lesser / Normal / Greater Essences (${normalEss.length}) [Magic -> Rare + Guarantees mod] ===`);
  for (const m of normalEss) {
    console.log(`- [${m.type.padEnd(6)}] ${m.name.padEnd(36)} ilvl:${String(m.level).padStart(2)} | ${m.text}  {group:${m.families.join(",")}}`);
  }
}

async function cmdDesecrated(positional, flags) {
  const slotInput = positional[0];
  if (!slotInput) {
    console.error("Usage: craft_data.mjs desecrated <slot> [--refresh] [--json]");
    process.exit(1);
  }
  const data = await loadSlotMods(slotInput, { refresh: Boolean(flags.refresh) });
  const list = data.mods.desecrated || [];
  if (flags.json) {
    console.log(JSON.stringify({ slug: data.slug, count: list.length, desecrated: list }, null, 2));
    return;
  }
  console.log(`=== ${data.slug}: Desecrated (Abyssal) Modifiers (${list.length}) ===`);
  for (const m of list) {
    const lordStr = m.lord ? `${m.lord.padEnd(8)}` : "General ";
    console.log(`- [${m.type.padEnd(6)}] [${lordStr}] ilvl:${String(m.level).padStart(2)} | ${m.text}  {group:${m.families.join(",")}${m.tags.length ? ` | tags:${m.tags.join(",")}` : ""}}`);
  }
}

async function cmdPrices(positional, flags) {
  const priceData = await loadPrices({ league: flags.league, refresh: Boolean(flags.refresh) });
  const exRate = priceData.rates?.exalted || 1;
  const chaosRate = priceData.rates?.chaos || 1;

  let queries = [];
  if (flags.list) {
    queries = String(flags.list).split(",").map((s) => s.trim()).filter(Boolean);
  } else if (positional.length > 0) {
    queries = [positional.join(" ")];
  }

  let results = [];
  if (queries.length === 0) {
    // Default overview of key crafting currencies & omens
    const defaults = [
      "Divine Orb", "Exalted Orb", "Greater Exalted Orb", "Perfect Exalted Orb",
      "Chaos Orb", "Greater Chaos Orb", "Perfect Chaos Orb",
      "Regal Orb", "Greater Regal Orb", "Perfect Regal Orb",
      "Orb of Annulment", "Fracturing Orb", "Vaal Orb",
      "Omen of Whittling", "Omen of Sinistral Crystallisation", "Omen of Dextral Crystallisation",
      "Omen of Sinistral Annulment", "Omen of Dextral Annulment",
      "Omen of Sinistral Erasure", "Omen of Dextral Erasure",
      "Omen of Sinistral Exaltation", "Omen of Dextral Exaltation",
      "Omen of Homogenising Exaltation", "Omen of Abyssal Echoes",
      "Omen of Sinistral Necromancy", "Omen of Dextral Necromancy",
      "Omen of Light", "Omen of the Sovereign", "Omen of the Liege", "Omen of the Blackblooded",
      "Preserved Jawbone", "Ancient Jawbone", "Preserved Rib", "Ancient Rib",
      "Preserved Collarbone", "Ancient Collarbone", "Essence of the Abyss",
    ];
    for (const d of defaults) {
      const hit = findPrice(priceData, d);
      if (hit) results.push(hit);
    }
  } else if (flags.list) {
    for (const q of queries) {
      const hit = findPrice(priceData, q);
      if (hit) results.push(hit);
      else results.push({ name: q, notFound: true });
    }
  } else {
    const q = queries[0].toLowerCase();
    const exact = findPrice(priceData, queries[0]);
    if (exact) results.push(exact);
    for (const item of Object.values(priceData.items)) {
      if (item.name.toLowerCase().includes(q) && !results.some((r) => r.name === item.name)) {
        results.push(item);
      }
    }
    results.sort((a, b) => (b.divine || 0) - (a.divine || 0));
  }

  if (flags.json) {
    console.log(JSON.stringify({
      league: priceData.league,
      fetchedAt: priceData.fetchedAt,
      rates: priceData.rates,
      results,
    }, null, 2));
    return;
  }

  console.log(`League: ${priceData.league} | 1 Divine = ${exRate} Exalted = ${chaosRate} Chaos | Fetched: ${priceData.fetchedAt}`);
  console.log("");
  for (const r of results.slice(0, 60)) {
    if (r.notFound) {
      console.log(`- ${r.name.padEnd(40)} : NOT FOUND`);
    } else {
      console.log(`- [${r.category.padEnd(9)}] ${r.name.padEnd(38)} : ${formatDiv(r.divine, exRate)}`);
    }
  }
}

async function cmdParseItem(positional, flags) {
  let rawText = "";
  if (positional[0] && fs.existsSync(positional[0])) {
    rawText = fs.readFileSync(positional[0], "utf8");
  } else if (!process.stdin.isTTY) {
    rawText = fs.readFileSync(0, "utf8");
  } else {
    console.error("Usage: craft_data.mjs parse-item <item.txt> [--slot Wands] [--json]  (or pipe via stdin)");
    process.exit(1);
  }

  const parsed = parseItemText(rawText);
  let slotSlug = flags.slot ? resolveSlotSlug(flags.slot) : null;
  if (!slotSlug && parsed.itemClass) {
    slotSlug = resolveSlotSlug(parsed.itemClass);
  }

  let matchedExplicits = parsed.explicits.map((e) => ({ ...e, match: null }));
  if (slotSlug) {
    const modData = await loadSlotMods(slotSlug, { refresh: false });
    const allPools = [];
    for (const [bKey, bList] of Object.entries(modData.mods)) {
      if (bKey === "corrupted") continue;
      if (Array.isArray(bList)) allPools.push(...bList);
    }
    const ilvl = parsed.ilvl || 100;
    matchedExplicits = parsed.explicits.map((e) => {
      const hits = [];
      for (const m of allPools) {
        // Check single-line match or sub-line match for hybrid mods
        const res = matchTemplateWithValues(m.text, e.clean);
        if (res.matched) {
          hits.push({ mod: m, inRange: res.inRange, hybrid: false });
        } else if (m.text.includes(" / ")) {
          const parts = m.text.split(" / ");
          for (const p of parts) {
            const pr = matchTemplateWithValues(p.trim(), e.clean);
            if (pr.matched) {
              hits.push({ mod: m, inRange: pr.inRange, hybrid: true });
              break;
            }
          }
        }
      }
      // Rank: exact non-hybrid in-range & ilvl-eligible > in-range > normal source > higher level
      hits.sort((a, b) => {
        if (a.hybrid !== b.hybrid) return a.hybrid ? 1 : -1;
        if (a.inRange !== b.inRange) return a.inRange ? -1 : 1;
        const aElig = a.mod.level <= ilvl;
        const bElig = b.mod.level <= ilvl;
        if (aElig !== bElig) return aElig ? -1 : 1;
        const aNorm = a.mod.source === "normal" ? 0 : 1;
        const bNorm = b.mod.source === "normal" ? 0 : 1;
        if (aNorm !== bNorm) return aNorm - bNorm;
        return b.mod.level - a.mod.level;
      });
      return { ...e, match: hits[0]?.mod || null };
    });
  }

  const prefixes = matchedExplicits.filter((e) => e.match?.type === "Prefix");
  const suffixes = matchedExplicits.filter((e) => e.match?.type === "Suffix");
  const unknown = matchedExplicits.filter((e) => !e.match);
  const maxPerSide = parsed.rarity === "Magic" ? 1 : 3;

  const output = {
    ...parsed,
    slotSlug,
    affixSummary: {
      prefixes: prefixes.length,
      suffixes: suffixes.length,
      unknown: unknown.length,
      openPrefixes: Math.max(0, maxPerSide - prefixes.length),
      openSuffixes: Math.max(0, maxPerSide - suffixes.length),
      hasFractured: matchedExplicits.some((e) => e.fractured),
      hasDesecrated: matchedExplicits.some((e) => e.desecrated || e.match?.source === "desecrated"),
    },
    explicits: matchedExplicits.map((e) => ({
      raw: e.raw,
      fractured: e.fractured,
      desecrated: e.desecrated,
      type: e.match?.type || "Unknown",
      source: e.match?.source || "Unknown",
      tier: e.match?.tier ? `T${e.match.tier}/${e.match.maxTier}` : null,
      modLevel: e.match?.level ?? null,
      families: e.match?.families || [],
      tags: e.match?.tags || [],
    })),
  };

  if (flags.json) {
    console.log(JSON.stringify(output, null, 2));
    return;
  }

  console.log(`Item: ${output.name ? `${output.name} (${output.baseType})` : output.baseType || "Unknown"}`);
  console.log(`Class: ${output.itemClass || "?"} (slot: ${slotSlug || "pass --slot"}) | Rarity: ${output.rarity || "?"} | ilvl: ${output.ilvl ?? "?"} | Corrupted: ${output.corrupted}`);
  console.log(`Affixes: ${prefixes.length}P / ${suffixes.length}S (Open: ${output.affixSummary.openPrefixes}P / ${output.affixSummary.openSuffixes}S, Unknown: ${unknown.length})`);
  console.log("");
  for (const e of output.explicits) {
    const flagsStr = [e.fractured ? "FRACTURED" : "", e.desecrated ? "DESECRATED" : ""].filter(Boolean).join(",");
    console.log(`- [${e.type.padEnd(7)}] ${String(e.tier || e.source).padEnd(10)} lvl:${String(e.modLevel ?? "?").padStart(2)} ${flagsStr ? `[${flagsStr}] ` : ""}| ${e.raw}  {group:${e.families.join(",")} | tags:${e.tags.join(",")}}`);
  }
}

async function main() {
  const argv = process.argv.slice(2);
  const cmd = argv[0];
  const { positional, flags } = parseCliArgs(argv.slice(1));

  if (!cmd || cmd === "--help" || cmd === "-h") {
    console.log(`Usage: craft_data.mjs <slots|mods|essences|desecrated|prices|parse-item> ...`);
    process.exit(0);
  }

  switch (cmd) {
    case "slots":
      await cmdSlots(flags);
      break;
    case "mods":
      await cmdMods(positional, flags);
      break;
    case "essences":
      await cmdEssences(positional, flags);
      break;
    case "desecrated":
      await cmdDesecrated(positional, flags);
      break;
    case "prices":
      await cmdPrices(positional, flags);
      break;
    case "parse-item":
      await cmdParseItem(positional, flags);
      break;
    default:
      console.error(`Unknown subcommand: ${cmd}`);
      process.exit(1);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename)) {
  main().catch((err) => {
    console.error(`Error: ${err.message}`);
    process.exit(1);
  });
}
