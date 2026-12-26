#!/usr/bin/env node
/**
 * PoE2 Crafting Monte Carlo Simulator (poe2-crafting-advisor)
 *
 * Usage:
 *   node craft_sim.mjs <plan.json> [--iterations 10000] [--league "..."] [--seed 42] [--json]
 *
 * Simulates a step-by-step PoE2 crafting decision tree against real poe2db mod pools
 * and live poe.ninja currency/omen/essence/abyss prices.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadSlotMods, loadPrices, findPrice } from "./craft_data.mjs";

const __filename = fileURLToPath(import.meta.url);

// Fast deterministic PRNG (Mulberry32)
function makeRng(seed) {
  let a = seed >>> 0;
  return function rng() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const TIER_MIN_MOD_LEVEL = {
  transmute: { normal: 1, greater: 44, perfect: 70 },
  augment: { normal: 1, greater: 44, perfect: 70 },
  regal: { normal: 1, greater: 35, perfect: 50 },
  exalt: { normal: 1, greater: 35, perfect: 50 },
  chaos: { normal: 1, greater: 35, perfect: 50 },
};

const DEFAULT_CURRENCY_NAMES = {
  transmute: { normal: "Orb of Transmutation", greater: "Greater Orb of Transmutation", perfect: "Perfect Orb of Transmutation" },
  augment: { normal: "Orb of Augmentation", greater: "Greater Orb of Augmentation", perfect: "Perfect Orb of Augmentation" },
  regal: { normal: "Regal Orb", greater: "Greater Regal Orb", perfect: "Perfect Regal Orb" },
  exalt: { normal: "Exalted Orb", greater: "Greater Exalted Orb", perfect: "Perfect Exalted Orb" },
  chaos: { normal: "Chaos Orb", greater: "Greater Chaos Orb", perfect: "Perfect Chaos Orb" },
  annul: "Orb of Annulment",
  fracture: "Fracturing Orb",
};

const OMEN_NAME_MAP = {
  sinistral_coronation: "Omen of Sinistral Coronation",
  dextral_coronation: "Omen of Dextral Coronation",
  homogenising_coronation: "Omen of Homogenising Coronation",
  sinistral_exaltation: "Omen of Sinistral Exaltation",
  dextral_exaltation: "Omen of Dextral Exaltation",
  greater_exaltation: "Omen of Greater Exaltation",
  homogenising_exaltation: "Omen of Homogenising Exaltation",
  whittling: "Omen of Whittling",
  sinistral_erasure: "Omen of Sinistral Erasure",
  dextral_erasure: "Omen of Dextral Erasure",
  sinistral_annulment: "Omen of Sinistral Annulment",
  dextral_annulment: "Omen of Dextral Annulment",
  greater_annulment: "Omen of Greater Annulment",
  light: "Omen of Light",
  sinistral_crystallisation: "Omen of Sinistral Crystallisation",
  dextral_crystallisation: "Omen of Dextral Crystallisation",
  sinistral_necromancy: "Omen of Sinistral Necromancy",
  dextral_necromancy: "Omen of Dextral Necromancy",
  abyssal_echoes: "Omen of Abyssal Echoes",
  sovereign: "Omen of the Sovereign",
  liege: "Omen of the Liege",
  blackblooded: "Omen of the Blackblooded",
};

function normalizeOmenKey(o) {
  return String(o || "")
    .toLowerCase()
    .replace(/^omen of (the )?/i, "")
    .replace(/[\s-]+/g, "_");
}

function getMedian(nums) {
  if (!nums.length) return 500;
  const sorted = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function quantile(sorted, q) {
  if (!sorted.length) return 0;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

function makeModInstance(modDef, overrides = {}) {
  return {
    type: modDef.type,
    name: modDef.name || "",
    text: modDef.text || "",
    level: Number(modDef.level ?? 1),
    tier: modDef.tier ?? null,
    maxTier: modDef.maxTier ?? null,
    families: [...(modDef.families || [])],
    tags: [...(modDef.tags || [])],
    source: modDef.source || "normal",
    lord: modDef.lord || null,
    fractured: Boolean(overrides.fractured),
    desecrated: Boolean(overrides.desecrated || modDef.source === "desecrated"),
  };
}

function allMods(item) {
  return [...item.prefixes, ...item.suffixes];
}

function maxPerSide(item) {
  return item.rarity === "magic" ? 1 : item.rarity === "normal" ? 0 : 3;
}

function matchesSingleMod(mod, cond) {
  if (!cond) return true;
  if (cond.type && mod.type.toLowerCase() !== cond.type.toLowerCase()) return false;
  if (cond.source && mod.source.toLowerCase() !== cond.source.toLowerCase()) return false;
  if (cond.fractured !== undefined && Boolean(mod.fractured) !== Boolean(cond.fractured)) return false;
  if (cond.desecrated !== undefined && Boolean(mod.desecrated) !== Boolean(cond.desecrated)) return false;
  if (cond.minLevel !== undefined && mod.level < cond.minLevel) return false;
  if (cond.maxLevel !== undefined && mod.level > cond.maxLevel) return false;
  if (cond.maxTier !== undefined && (mod.tier == null || mod.tier > cond.maxTier)) return false;
  if (cond.family) {
    const fams = Array.isArray(cond.family) ? cond.family : [cond.family];
    const ok = fams.some((f) => mod.families.some((mf) => mf.toLowerCase() === f.toLowerCase()));
    if (!ok) return false;
  }
  if (cond.tag) {
    const tgs = Array.isArray(cond.tag) ? cond.tag : [cond.tag];
    const ok = tgs.some((t) => mod.tags.some((mt) => mt.toLowerCase() === t.toLowerCase()));
    if (!ok) return false;
  }
  if (cond.textIncludes) {
    const kws = Array.isArray(cond.textIncludes) ? cond.textIncludes : [cond.textIncludes];
    const hay = `${mod.name} ${mod.text}`.toLowerCase();
    if (!kws.some((kw) => hay.includes(kw.toLowerCase()))) return false;
  }
  if (cond.textRegex) {
    const re = new RegExp(cond.textRegex, "i");
    if (!re.test(mod.text)) return false;
  }
  return true;
}

function evalRange(val, spec) {
  if (typeof spec === "number") return val === spec;
  if (spec.eq !== undefined && val !== spec.eq) return false;
  if (spec.min !== undefined && val < spec.min) return false;
  if (spec.max !== undefined && val > spec.max) return false;
  return true;
}

function evaluateCheck(item, check) {
  if (!check) return true;
  if (check.allOf) return check.allOf.every((c) => evaluateCheck(item, c));
  if (check.anyOf) return check.anyOf.some((c) => evaluateCheck(item, c));
  if (check.not) return !evaluateCheck(item, check.not);

  if (check.rarity && item.rarity !== check.rarity.toLowerCase()) return false;
  const maxS = maxPerSide(item);
  if (check.prefixCount !== undefined && !evalRange(item.prefixes.length, check.prefixCount)) return false;
  if (check.suffixCount !== undefined && !evalRange(item.suffixes.length, check.suffixCount)) return false;
  if (check.totalMods !== undefined && !evalRange(item.prefixes.length + item.suffixes.length, check.totalMods)) return false;
  if (check.openPrefixes !== undefined && !evalRange(Math.max(0, maxS - item.prefixes.length), check.openPrefixes)) return false;
  if (check.openSuffixes !== undefined && !evalRange(Math.max(0, maxS - item.suffixes.length), check.openSuffixes)) return false;

  if (check.hasMod) {
    const mods = allMods(item);
    if (!mods.some((m) => matchesSingleMod(m, check.hasMod))) return false;
  }
  if (check.countMods) {
    const mods = allMods(item).filter((m) => matchesSingleMod(m, check.countMods.match));
    if (!evalRange(mods.length, check.countMods.count)) return false;
  }
  return true;
}

function buildEffectivePool(rawNormalMods, weightOverrides = {}, warningsSet) {
  const realPrefixWeights = rawNormalMods.filter((m) => m.type === "Prefix" && !m.weightUnknown && m.weight > 0).map((m) => m.weight);
  const realSuffixWeights = rawNormalMods.filter((m) => m.type === "Suffix" && !m.weightUnknown && m.weight > 0).map((m) => m.weight);
  const medianPrefix = getMedian(realPrefixWeights);
  const medianSuffix = getMedian(realSuffixWeights);

  return rawNormalMods.map((m) => {
    let effWeight = m.weight;
    let usedFallback = false;
    // Check explicit weightOverrides (by family or text substring)
    let overridden = false;
    for (const [k, w] of Object.entries(weightOverrides || {})) {
      if (m.families.some((f) => f.toLowerCase() === k.toLowerCase()) || m.text.toLowerCase().includes(k.toLowerCase())) {
        effWeight = Number(w);
        overridden = true;
        break;
      }
    }
    if (!overridden && m.weightUnknown) {
      effWeight = m.type === "Prefix" ? medianPrefix : medianSuffix;
      usedFallback = true;
    }
    return { ...m, effWeight, usedFallback };
  });
}

function weightedPick(pool, rng, warningsSet) {
  let total = 0;
  for (const m of pool) total += m.effWeight;
  if (total <= 0) return null;
  let r = rng() * total;
  for (const m of pool) {
    if (m.usedFallback && warningsSet) {
      warningsSet.add(`Hidden weight fallback used in pool for family: ${m.families.join(",") || m.text}`);
    }
    r -= m.effWeight;
    if (r <= 0) return m;
  }
  return pool[pool.length - 1];
}

function getEligibleRollPool(item, normalPool, { minModLevel = 1, side = "any", homogenising = false, baseExcludeTags = [] } = {}) {
  const maxS = maxPerSide(item);
  const canP = (side === "any" || side === "prefix") && item.prefixes.length < maxS;
  const canS = (side === "any" || side === "suffix") && item.suffixes.length < maxS;
  if (!canP && !canS) return [];

  const existing = allMods(item);
  const existingFamilies = new Set();
  const existingTags = new Set();
  for (const em of existing) {
    for (const f of em.families) existingFamilies.add(f.toLowerCase());
    for (const t of em.tags) existingTags.add(t.toLowerCase());
  }
  const exclBase = new Set(baseExcludeTags.map((t) => t.toLowerCase()));

  return normalPool.filter((m) => {
    if (m.effWeight <= 0) return false;
    if (m.level > item.ilvl) return false;
    if (m.level < minModLevel) return false;
    if (m.type === "Prefix" && !canP) return false;
    if (m.type === "Suffix" && !canS) return false;
    if (m.families.some((f) => existingFamilies.has(f.toLowerCase()))) return false;
    if (exclBase.size > 0 && m.spawnTags.some((st) => exclBase.has(st.toLowerCase()))) return false;
    if (homogenising && existingTags.size > 0) {
      if (!m.tags.some((t) => existingTags.has(t.toLowerCase()))) return false;
    }
    return true;
  });
}

function addModToItem(item, modInstance) {
  const maxS = maxPerSide(item);
  if (modInstance.type === "Prefix") {
    if (item.prefixes.length >= maxS) return false;
    item.prefixes.push(modInstance);
    return true;
  }
  if (modInstance.type === "Suffix") {
    if (item.suffixes.length >= maxS) return false;
    item.suffixes.push(modInstance);
    return true;
  }
  return false;
}

function removeModFromItem(item, { side = "any", lowestLevel = false, onlyDesecrated = false } = {}, rng) {
  let candidates = [];
  if (side === "any" || side === "prefix") {
    item.prefixes.forEach((m, idx) => {
      if (!m.fractured && (!onlyDesecrated || m.desecrated)) candidates.push({ arr: item.prefixes, idx, mod: m });
    });
  }
  if (side === "any" || side === "suffix") {
    item.suffixes.forEach((m, idx) => {
      if (!m.fractured && (!onlyDesecrated || m.desecrated)) candidates.push({ arr: item.suffixes, idx, mod: m });
    });
  }
  if (candidates.length === 0) return null;

  if (lowestLevel) {
    const minLvl = Math.min(...candidates.map((c) => c.mod.level));
    candidates = candidates.filter((c) => c.mod.level === minLvl);
  }
  const chosen = candidates[Math.floor(rng() * candidates.length)];
  chosen.arr.splice(chosen.idx, 1);
  return chosen.mod;
}

function findModTemplate(pool, spec) {
  if (typeof spec === "string") {
    const lower = spec.toLowerCase();
    return pool.find((m) => m.text.toLowerCase().includes(lower) || m.name.toLowerCase().includes(lower)) || null;
  }
  const matches = pool.filter((m) => matchesSingleMod(m, spec));
  if (!matches.length) return null;
  // Prefer highest tier / level
  matches.sort((a, b) => b.level - a.level);
  return matches[0];
}

function createStartingItem(startBase, slotData, allNormalPool, rng) {
  const ilvl = Number(startBase.ilvl ?? 82);
  const rarity = String(startBase.rarity ?? "rare").toLowerCase();
  const item = { rarity, ilvl, prefixes: [], suffixes: [] };

  const allLookup = [...allNormalPool];
  for (const [bKey, bList] of Object.entries(slotData.mods || {})) {
    if (bKey === "normal" || bKey === "corrupted") continue;
    if (Array.isArray(bList)) allLookup.push(...bList);
  }

  for (const mSpec of startBase.mods || []) {
    if (mSpec.custom) {
      addModToItem(item, {
        type: mSpec.type || "Prefix",
        name: mSpec.name || "Custom",
        text: mSpec.text || mSpec.name || "Custom Mod",
        level: Number(mSpec.level ?? ilvl),
        tier: mSpec.tier ?? 1,
        maxTier: mSpec.maxTier ?? 1,
        families: mSpec.families || (mSpec.family ? [mSpec.family] : []),
        tags: mSpec.tags || [],
        source: mSpec.source || "normal",
        fractured: Boolean(mSpec.fractured),
        desecrated: Boolean(mSpec.desecrated),
      });
    } else {
      const found = findModTemplate(allLookup, mSpec);
      if (!found) {
        throw new Error(`Could not resolve starting base mod: ${JSON.stringify(mSpec)}`);
      }
      addModToItem(item, makeModInstance(found, { fractured: mSpec.fractured, desecrated: mSpec.desecrated }));
    }
  }

  // Optionally fill random filler mods on starting base (e.g. "2 random junk prefixes")
  const fillerP = Number(startBase.randomFillerPrefixes ?? 0);
  const fillerS = Number(startBase.randomFillerSuffixes ?? 0);
  for (let i = 0; i < fillerP; i++) {
    const pool = getEligibleRollPool(item, allNormalPool, { side: "prefix", baseExcludeTags: startBase.baseExcludeTags || [] });
    const picked = weightedPick(pool, rng);
    if (picked) addModToItem(item, makeModInstance(picked));
  }
  for (let i = 0; i < fillerS; i++) {
    const pool = getEligibleRollPool(item, allNormalPool, { side: "suffix", baseExcludeTags: startBase.baseExcludeTags || [] });
    const picked = weightedPick(pool, rng);
    if (picked) addModToItem(item, makeModInstance(picked));
  }

  return item;
}

function getStepDefaultCostItems(step) {
  if (Array.isArray(step.costItems)) return step.costItems;
  const items = [];
  const tier = String(step.tier ?? "normal").toLowerCase();
  const omens = (step.omens || []).map(normalizeOmenKey);

  if (["transmute", "augment", "regal", "exalt", "chaos"].includes(step.action)) {
    const cname = DEFAULT_CURRENCY_NAMES[step.action]?.[tier];
    if (cname) items.push(cname);
  } else if (step.action === "annul") {
    items.push(DEFAULT_CURRENCY_NAMES.annul);
  } else if (step.action === "fracture") {
    items.push(DEFAULT_CURRENCY_NAMES.fracture);
  } else if (step.action === "essence" && step.essenceName) {
    items.push(step.essenceName);
  } else if (step.action === "desecrate") {
    items.push(step.bone || "Preserved Jawbone");
    if (step.lord) {
      const lordOmen = step.lord.toLowerCase() === "ulaman" ? "sovereign"
        : step.lord.toLowerCase() === "amanamu" ? "liege"
        : step.lord.toLowerCase() === "kurgal" ? "blackblooded" : null;
      if (lordOmen && !omens.includes(lordOmen)) omens.push(lordOmen);
    }
  }

  for (const o of omens) {
    const mapped = OMEN_NAME_MAP[o] || o;
    items.push(mapped);
  }
  return items;
}

function executeAction(item, step, { slotData, normalPool, baseExcludeTags, rng, warningsSet }) {
  const action = step.action;
  const tier = String(step.tier ?? "normal").toLowerCase();
  const omens = new Set((step.omens || []).map(normalizeOmenKey));
  const minModLevel = step.minModLevel ?? (TIER_MIN_MOD_LEVEL[action]?.[tier] ?? 1);

  if (action === "check_only") {
    return { executed: true };
  }

  if (action === "custom") {
    const rate = Number(step.successRate ?? 1);
    const ok = rng() < rate;
    return { executed: true, customPassed: ok };
  }

  if (action === "transmute") {
    if (item.rarity !== "normal") return { executed: false };
    item.rarity = "magic";
    const pool = getEligibleRollPool(item, normalPool, { minModLevel, side: "any", baseExcludeTags });
    const picked = weightedPick(pool, rng, warningsSet);
    if (!picked) return { executed: false };
    addModToItem(item, makeModInstance(picked));
    return { executed: true };
  }

  if (action === "augment") {
    if (item.rarity !== "magic") return { executed: false };
    const pool = getEligibleRollPool(item, normalPool, { minModLevel, side: "any", baseExcludeTags });
    const picked = weightedPick(pool, rng, warningsSet);
    if (!picked) return { executed: false };
    addModToItem(item, makeModInstance(picked));
    return { executed: true };
  }

  if (action === "regal") {
    if (item.rarity !== "magic") return { executed: false };
    item.rarity = "rare";
    const side = omens.has("sinistral_coronation") ? "prefix" : omens.has("dextral_coronation") ? "suffix" : "any";
    const homogenising = omens.has("homogenising_coronation");
    const pool = getEligibleRollPool(item, normalPool, { minModLevel, side, homogenising, baseExcludeTags });
    const picked = weightedPick(pool, rng, warningsSet);
    if (!picked) return { executed: false };
    addModToItem(item, makeModInstance(picked));
    return { executed: true };
  }

  if (action === "exalt") {
    if (item.rarity !== "rare") return { executed: false };
    const side = omens.has("sinistral_exaltation") ? "prefix" : omens.has("dextral_exaltation") ? "suffix" : "any";
    const homogenising = omens.has("homogenising_exaltation");
    const count = omens.has("greater_exaltation") ? 2 : 1;
    let added = 0;
    for (let i = 0; i < count; i++) {
      const pool = getEligibleRollPool(item, normalPool, { minModLevel, side, homogenising, baseExcludeTags });
      const picked = weightedPick(pool, rng, warningsSet);
      if (!picked) break;
      addModToItem(item, makeModInstance(picked));
      added++;
    }
    return { executed: added > 0 };
  }

  if (action === "chaos") {
    if (item.rarity !== "rare") return { executed: false };
    const removeSide = omens.has("sinistral_erasure") ? "prefix" : omens.has("dextral_erasure") ? "suffix" : "any";
    const lowestLevel = omens.has("whittling");
    const removed = removeModFromItem(item, { side: removeSide, lowestLevel }, rng);
    if (!removed) return { executed: false };
    const pool = getEligibleRollPool(item, normalPool, { minModLevel, side: "any", baseExcludeTags });
    const picked = weightedPick(pool, rng, warningsSet);
    if (!picked) return { executed: false };
    addModToItem(item, makeModInstance(picked));
    return { executed: true };
  }

  if (action === "annul") {
    const side = omens.has("sinistral_annulment") ? "prefix" : omens.has("dextral_annulment") ? "suffix" : "any";
    const onlyDesecrated = omens.has("light");
    const count = omens.has("greater_annulment") ? 2 : 1;
    let removedCount = 0;
    for (let i = 0; i < count; i++) {
      const removed = removeModFromItem(item, { side, onlyDesecrated }, rng);
      if (!removed) break;
      removedCount++;
    }
    return { executed: removedCount > 0 };
  }

  if (action === "fracture") {
    if (item.rarity !== "rare") return { executed: false };
    const candidates = allMods(item).filter((m) => !m.fractured);
    if (candidates.length < 4) return { executed: false };
    const picked = candidates[Math.floor(rng() * candidates.length)];
    picked.fractured = true;
    return { executed: true };
  }

  if (action === "essence") {
    const essName = String(step.essenceName || "");
    const allEss = [...(slotData.mods.perfect_essence || []), ...(slotData.mods.essence || [])];
    const matches = allEss.filter((e) => e.name.toLowerCase() === essName.toLowerCase());
    if (matches.length === 0) {
      throw new Error(`Essence "${essName}" not found for slot ${slotData.slug}. Check \`craft_data.mjs essences ${slotData.slug}\`.`);
    }
    // If multiple (e.g. Essence of the Infinite str/dex/int or Abyss prefix/suffix), pick eligible one
    const targetEss = matches[Math.floor(rng() * matches.length)];

    if (targetEss.source === "essence" && !targetEss.removes) {
      // Lesser / Normal / Greater Essence: Magic -> Rare, adds guaranteed mod
      if (item.rarity !== "magic") return { executed: false };
      const existingFams = new Set(allMods(item).flatMap((m) => m.families.map((f) => f.toLowerCase())));
      if (targetEss.families.some((f) => existingFams.has(f.toLowerCase()))) return { executed: false };
      item.rarity = "rare";
      addModToItem(item, makeModInstance(targetEss));
      return { executed: true };
    } else {
      // Perfect / Corrupted / Alloy Essence: Rare -> removes 1 random mod (or sinistral/dextral with Crystallisation omen) + adds guaranteed mod
      if (item.rarity !== "rare") return { executed: false };
      let removeSide = omens.has("sinistral_crystallisation") ? "prefix"
        : omens.has("dextral_crystallisation") ? "suffix" : "any";

      // If target mod side is already full (3/3), PoE2 requires removing from that side (or crystallisation matching it)
      const targetSideFull = (targetEss.type === "Prefix" && item.prefixes.length >= 3) || (targetEss.type === "Suffix" && item.suffixes.length >= 3);
      if (targetSideFull && removeSide === "any") {
        // Removing from the wrong side wouldn't leave room; in PoE2 it can only remove from the full side or must be prevented.
        removeSide = targetEss.type.toLowerCase();
      } else if (targetSideFull && removeSide !== targetEss.type.toLowerCase()) {
        // Cannot add a Prefix if 3 Prefixes exist and Dextral Crystallisation only removes a Suffix
        return { executed: false };
      }

      const removed = removeModFromItem(item, { side: removeSide }, rng);
      if (!removed) return { executed: false };

      const existingFams = new Set(allMods(item).flatMap((m) => m.families.map((f) => f.toLowerCase())));
      if (targetEss.families.some((f) => existingFams.has(f.toLowerCase()))) {
        // Group collision with an unremoved mod -> put removed mod back and fail execution
        addModToItem(item, removed);
        return { executed: false };
      }
      addModToItem(item, makeModInstance(targetEss));
      return { executed: true };
    }
  }

  if (action === "desecrate") {
    if (item.rarity !== "rare") return { executed: false };
    // Item can only have 1 desecrated mod at a time
    if (allMods(item).some((m) => m.desecrated)) return { executed: false };

    const boneLower = String(step.bone || "Preserved").toLowerCase();
    const minLvl = step.minModLevel ?? (boneLower.includes("ancient") ? 40 : 1);
    const side = omens.has("sinistral_necromancy") ? "prefix" : omens.has("dextral_necromancy") ? "suffix" : "any";
    const echoes = omens.has("abyssal_echoes");
    const lord = step.lord
      ? String(step.lord).toLowerCase()
      : omens.has("sovereign") ? "ulaman"
      : omens.has("liege") ? "amanamu"
      : omens.has("blackblooded") ? "kurgal" : null;

    // If item is 6/6 full, desecration removes 1 random non-fractured mod first (respecting sinistral/dextral necromancy)
    if (item.prefixes.length + item.suffixes.length >= 6) {
      const rem = removeModFromItem(item, { side }, rng);
      if (!rem) return { executed: false };
    } else if (side === "prefix" && item.prefixes.length >= 3) {
      const rem = removeModFromItem(item, { side: "prefix" }, rng);
      if (!rem) return { executed: false };
    } else if (side === "suffix" && item.suffixes.length >= 3) {
      const rem = removeModFromItem(item, { side: "suffix" }, rng);
      if (!rem) return { executed: false };
    }

    const existingFams = new Set(allMods(item).flatMap((m) => m.families.map((f) => f.toLowerCase())));
    const canP = (side === "any" || side === "prefix") && item.prefixes.length < 3;
    const canS = (side === "any" || side === "suffix") && item.suffixes.length < 3;

    // Desecrated reveal pool: exclusive desecrated mods + eligible normal mods
    const desecratedExclusive = (slotData.mods.desecrated || [])
      .filter((m) => {
        if (m.level > item.ilvl || m.level < minLvl) return false;
        if (m.type === "Prefix" && !canP) return false;
        if (m.type === "Suffix" && !canS) return false;
        if (m.families.some((f) => existingFams.has(f.toLowerCase()))) return false;
        return true;
      })
      .map((m) => ({ ...m, effWeight: Number(step.desecratedModWeight ?? 1000), usedFallback: false }));

    const lordPool = lord
      ? desecratedExclusive.filter((m) => m.lord && m.lord.toLowerCase() === lord)
      : [];

    const normalCandidates = step.exclusiveOnly
      ? []
      : getEligibleRollPool(item, normalPool, { minModLevel: minLvl, side, baseExcludeTags });

    const combinedPool = [...desecratedExclusive, ...normalCandidates];
    if (combinedPool.length === 0) return { executed: false };

    function sample3Options() {
      const chosen = [];
      const usedFams = new Set();
      let poolCopy = [...combinedPool];

      // If a Lord Omen is active, guarantee slot 1 from that Lord's pool if available
      if (lordPool.length > 0) {
        const lp = lordPool[Math.floor(rng() * lordPool.length)];
        chosen.push(lp);
        lp.families.forEach((f) => usedFams.add(f.toLowerCase()));
      }

      while (chosen.length < 3 && poolCopy.length > 0) {
        poolCopy = poolCopy.filter((m) => !m.families.some((f) => usedFams.has(f.toLowerCase())));
        if (poolCopy.length === 0) break;
        const pick = weightedPick(poolCopy, rng, warningsSet);
        if (!pick) break;
        chosen.push(pick);
        pick.families.forEach((f) => usedFams.add(f.toLowerCase()));
      }
      return chosen;
    }

    const preferList = Array.isArray(step.prefer) ? step.prefer : step.prefer ? [step.prefer] : [];
    function pickBest(options) {
      for (const pref of preferList) {
        const hit = options.find((o) => matchesSingleMod(o, pref));
        if (hit) return { mod: hit, matchedPrefer: true };
      }
      return { mod: options[0], matchedPrefer: false };
    }

    let options = sample3Options();
    let selection = pickBest(options);
    if (echoes && !selection.matchedPrefer) {
      // Reroll once with Omen of Abyssal Echoes
      options = sample3Options();
      selection = pickBest(options);
    }
    if (!selection.mod) return { executed: false };
    addModToItem(item, makeModInstance(selection.mod, { desecrated: true }));
    return { executed: true };
  }

  throw new Error(`Unsupported step action: "${action}"`);
}

function resolvePriceDiv(name, priceData, priceOverrides, missingPricesSet) {
  if (priceOverrides && priceOverrides[name] !== undefined) {
    return Number(priceOverrides[name]);
  }
  const hit = findPrice(priceData, name);
  if (hit) return Number(hit.divine);
  if (missingPricesSet) missingPricesSet.add(name);
  return 0;
}

function parseCliArgs(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const eq = a.indexOf("=");
      if (eq !== -1) flags[a.slice(2, eq)] = a.slice(eq + 1);
      else if (i + 1 < argv.length && !argv[i + 1].startsWith("--")) flags[a.slice(2)] = argv[++i];
      else flags[a.slice(2)] = true;
    } else positional.push(a);
  }
  return { positional, flags };
}

function fmtDiv(d, exRate) {
  if (d >= 1) return `${d.toFixed(2)} D (${Math.round(d * exRate)} E)`;
  const ex = d * exRate;
  return `${d.toFixed(3)} D (${ex.toFixed(1)} E)`;
}

async function runSimulation(plan, { iterations = 10000, league, seed = 20260401 } = {}) {
  const slotData = await loadSlotMods(plan.slot, { refresh: false });
  const priceData = await loadPrices({ league: league || plan.league, refresh: false });
  const exRate = priceData.rates?.exalted || 100;

  const warningsSet = new Set();
  const missingPricesSet = new Set();
  const normalPool = buildEffectivePool(slotData.mods.normal, plan.weightOverrides || {}, warningsSet);

  const stepMap = new Map();
  for (const s of plan.steps || []) stepMap.set(s.id, s);
  if (!plan.steps || plan.steps.length === 0) {
    throw new Error("Plan must contain a non-empty `steps` array.");
  }

  const startBase = plan.startBase || { rarity: "rare", ilvl: 82, mods: [], costDiv: 0 };
  const baseCostDiv = Number(startBase.costDiv ?? plan.priceOverrides?.["Base Item"] ?? 0);
  const baseExcludeTags = startBase.baseExcludeTags || [];
  const rng = makeRng(seed);

  // Per-step telemetry
  const stepStats = {};
  for (const s of plan.steps) {
    stepStats[s.id] = { id: s.id, label: s.label || s.id, entered: 0, passed: 0, failed: 0, notExecutable: 0 };
  }

  // Pass 1: Run `iterations` single-base attempts (each starts with 1 base, ends in SUCCESS / SALVAGE / FAIL)
  const attempts = [];
  let successCount = 0;
  let salvageCount = 0;
  let failCount = 0;
  let bestCaseCostDiv = Infinity;
  let bestCaseItems = null;
  const totalUsageAllAttempts = {};

  const MAX_ACTIONS_PER_ATTEMPT = 200;

  for (let iter = 0; iter < iterations; iter++) {
    const item = createStartingItem(startBase, slotData, normalPool, rng);
    const usedItems = { "Base Item": 1 };
    let costDiv = baseCostDiv;
    let curId = plan.steps[0].id;
    let outcome = "FAIL";
    let stepsRun = 0;

    while (curId && stepsRun < MAX_ACTIONS_PER_ATTEMPT) {
      if (curId === "SUCCESS" || curId === "SALVAGE" || curId === "FAIL" || curId === "RETRY_BASE") {
        outcome = curId === "RETRY_BASE" ? "FAIL" : curId;
        break;
      }
      const step = stepMap.get(curId);
      if (!step) throw new Error(`Step id "${curId}" not found in plan.steps.`);
      stepsRun++;
      stepStats[curId].entered++;

      // Pay step material costs before/on execution
      const costItemNames = getStepDefaultCostItems(step);
      const res = executeAction(item, step, { slotData, normalPool, baseExcludeTags, rng, warningsSet });

      if (!res.executed) {
        stepStats[curId].notExecutable++;
        curId = step.onNotExecutable || step.onFail || "FAIL";
        continue;
      }

      for (const cname of costItemNames) {
        usedItems[cname] = (usedItems[cname] || 0) + 1;
        costDiv += resolvePriceDiv(cname, priceData, plan.priceOverrides, missingPricesSet);
      }

      let passed = true;
      if (step.action === "custom") {
        passed = Boolean(res.customPassed);
      }
      if (passed && step.check) {
        passed = evaluateCheck(item, step.check);
      }

      if (passed) {
        stepStats[curId].passed++;
        curId = step.onPass || "SUCCESS";
      } else {
        stepStats[curId].failed++;
        curId = step.onFail || "FAIL";
      }
    }

    if (outcome === "SUCCESS") {
      successCount++;
      if (costDiv < bestCaseCostDiv) {
        bestCaseCostDiv = costDiv;
        bestCaseItems = { ...usedItems };
      }
    } else if (outcome === "SALVAGE") {
      salvageCount++;
    } else {
      failCount++;
    }

    for (const [k, v] of Object.entries(usedItems)) {
      totalUsageAllAttempts[k] = (totalUsageAllAttempts[k] || 0) + v;
    }
    attempts.push({ outcome, costDiv, usedItems });
  }

  const pSuccess = successCount / iterations;
  const pSalvage = salvageCount / iterations;
  const pFail = failCount / iterations;
  const avgSingleAttemptCostDiv = attempts.reduce((s, a) => s + a.costDiv, 0) / iterations;

  // Pass 2: Compute "Expected Cost to Complete 1 Target Item" via exact expectation + bootstrap quantiles
  const targetValueDiv = Number(plan.economics?.targetValueDiv ?? 0);
  const salvageValueDiv = Number(plan.economics?.salvageValueDiv ?? 0);

  let expectedBasesPerSuccess = pSuccess > 0 ? 1 / pSuccess : Infinity;
  let expectedGrossCostDiv = pSuccess > 0 ? avgSingleAttemptCostDiv / pSuccess : Infinity;
  let expectedSalvageRevenueDiv = pSuccess > 0 ? (pSalvage / pSuccess) * salvageValueDiv : 0;
  let expectedNetCostDiv = expectedGrossCostDiv - expectedSalvageRevenueDiv;

  const expectedMaterials = {};
  if (pSuccess > 0) {
    for (const [name, totalCnt] of Object.entries(totalUsageAllAttempts)) {
      const avgQty = totalCnt / successCount;
      const unitDiv = name === "Base Item" ? baseCostDiv : resolvePriceDiv(name, priceData, plan.priceOverrides, null);
      expectedMaterials[name] = {
        avgQty: Number(avgQty.toFixed(3)),
        unitDiv: Number(unitDiv.toFixed(4)),
        expectedCostDiv: Number((avgQty * unitDiv).toFixed(4)),
      };
    }
  }

  // Bootstrap 2000 full "craft until 1 SUCCESS" campaigns to get P50 / P75 / P90 budget percentiles
  const campaignGrossCosts = [];
  const campaignNetCosts = [];
  if (pSuccess > 0) {
    const numCampaigns = 2000;
    const maxAttemptsPerCampaign = Math.min(2000, Math.ceil(25 / pSuccess));
    for (let c = 0; c < numCampaigns; c++) {
      let gross = 0;
      let salvageRev = 0;
      for (let t = 0; t < maxAttemptsPerCampaign; t++) {
        const sample = attempts[Math.floor(rng() * attempts.length)];
        gross += sample.costDiv;
        if (sample.outcome === "SALVAGE") salvageRev += salvageValueDiv;
        if (sample.outcome === "SUCCESS") break;
      }
      campaignGrossCosts.push(gross);
      campaignNetCosts.push(gross - salvageRev);
    }
    campaignGrossCosts.sort((a, b) => a - b);
    campaignNetCosts.sort((a, b) => a - b);
  }

  const expectedProfitDiv = targetValueDiv > 0 && Number.isFinite(expectedNetCostDiv)
    ? targetValueDiv - expectedNetCostDiv
    : null;
  const roiPct = expectedProfitDiv !== null && expectedGrossCostDiv > 0
    ? (expectedProfitDiv / expectedGrossCostDiv) * 100
    : null;

  return {
    name: plan.name || "Unnamed Craft Plan",
    slot: slotData.slug,
    league: priceData.league,
    rates: priceData.rates,
    iterations,
    singleAttempt: {
      successRatePct: Number((pSuccess * 100).toFixed(2)),
      salvageRatePct: Number((pSalvage * 100).toFixed(2)),
      failRatePct: Number((pFail * 100).toFixed(2)),
      avgCostDiv: Number(avgSingleAttemptCostDiv.toFixed(4)),
      bestCaseCostDiv: Number.isFinite(bestCaseCostDiv) ? Number(bestCaseCostDiv.toFixed(4)) : null,
      bestCaseItems,
    },
    toCompleteOne: {
      expectedBases: Number.isFinite(expectedBasesPerSuccess) ? Number(expectedBasesPerSuccess.toFixed(2)) : null,
      expectedGrossCostDiv: Number.isFinite(expectedGrossCostDiv) ? Number(expectedGrossCostDiv.toFixed(3)) : null,
      expectedSalvageRevenueDiv: Number(expectedSalvageRevenueDiv.toFixed(3)),
      expectedNetCostDiv: Number.isFinite(expectedNetCostDiv) ? Number(expectedNetCostDiv.toFixed(3)) : null,
      percentilesGrossDiv: campaignGrossCosts.length ? {
        p50: Number(quantile(campaignGrossCosts, 0.5).toFixed(2)),
        p75: Number(quantile(campaignGrossCosts, 0.75).toFixed(2)),
        p90: Number(quantile(campaignGrossCosts, 0.9).toFixed(2)),
      } : null,
      percentilesNetDiv: campaignNetCosts.length ? {
        p50: Number(quantile(campaignNetCosts, 0.5).toFixed(2)),
        p75: Number(quantile(campaignNetCosts, 0.75).toFixed(2)),
        p90: Number(quantile(campaignNetCosts, 0.9).toFixed(2)),
      } : null,
      materials: expectedMaterials,
    },
    economics: {
      targetValueDiv: targetValueDiv || null,
      salvageValueDiv: salvageValueDiv || null,
      expectedProfitDiv: expectedProfitDiv !== null ? Number(expectedProfitDiv.toFixed(2)) : null,
      roiPct: roiPct !== null ? Number(roiPct.toFixed(1)) : null,
    },
    stepStats: Object.values(stepStats).map((s) => ({
      ...s,
      enterRatePct: Number(((s.entered / iterations) * 100).toFixed(1)),
      passRateOfEnteredPct: s.entered > 0 ? Number(((s.passed / s.entered) * 100).toFixed(1)) : 0,
    })),
    warnings: [...warningsSet],
    missingPrices: [...missingPricesSet],
  };
}

async function main() {
  const { positional, flags } = parseCliArgs(process.argv.slice(2));
  const planPath = positional[0];
  if (!planPath || flags.help || flags.h) {
    console.log("Usage: craft_sim.mjs <plan.json> [--iterations 10000] [--league \"...\"] [--seed 20260401] [--json]");
    process.exit(0);
  }
  const plan = JSON.parse(fs.readFileSync(planPath, "utf8"));
  const result = await runSimulation(plan, {
    iterations: Number(flags.iterations ?? 10000),
    league: flags.league,
    seed: Number(flags.seed ?? 20260401),
  });

  if (flags.json) {
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  const exRate = result.rates?.exalted || 100;
  console.log(`=== Craft Simulation: ${result.name} ===`);
  console.log(`Slot: ${result.slot} | League: ${result.league} (1 D = ${exRate} E) | Iterations: ${result.iterations}`);
  console.log("");
  console.log(`[1] Single-Base Outcomes:`);
  console.log(`    Success (Target) : ${result.singleAttempt.successRatePct}%`);
  if (result.singleAttempt.salvageRatePct > 0) {
    console.log(`    Salvage (Sell)   : ${result.singleAttempt.salvageRatePct}%`);
  }
  console.log(`    Fail (Brick)     : ${result.singleAttempt.failRatePct}%`);
  if (result.singleAttempt.bestCaseCostDiv !== null) {
    console.log(`    Lucky 1-Tap Cost : ${fmtDiv(result.singleAttempt.bestCaseCostDiv, exRate)}`);
  }

  console.log("");
  console.log(`[2] Expected Cost to Craft 1 Target Item:`);
  if (result.toCompleteOne.expectedBases !== null) {
    console.log(`    Expected Bases   : ${result.toCompleteOne.expectedBases}x`);
    console.log(`    Gross Expected   : ${fmtDiv(result.toCompleteOne.expectedGrossCostDiv, exRate)}`);
    if (result.toCompleteOne.expectedSalvageRevenueDiv > 0) {
      console.log(`    Salvage Recovery : -${fmtDiv(result.toCompleteOne.expectedSalvageRevenueDiv, exRate)}`);
      console.log(`    Net Expected     : ${fmtDiv(result.toCompleteOne.expectedNetCostDiv, exRate)}`);
    }
    const p = result.toCompleteOne.percentilesGrossDiv;
    if (p) {
      console.log(`    Budget Quantiles : P50 (Median) = ${p.p50} D | P75 = ${p.p75} D | P90 (Unlucky) = ${p.p90} D`);
    }
  } else {
    console.log(`    [!] 0 successes in ${result.iterations} runs — check step rules or probabilities!`);
  }

  if (result.economics.targetValueDiv) {
    console.log("");
    console.log(`[3] Market Economics:`);
    console.log(`    Est. Target Value: ${result.economics.targetValueDiv} D`);
    console.log(`    Expected Profit  : ${result.economics.expectedProfitDiv >= 0 ? "+" : ""}${result.economics.expectedProfitDiv} D (ROI: ${result.economics.roiPct}%)`);
  }

  console.log("");
  console.log(`[4] Step Funnel:`);
  for (const s of result.stepStats) {
    console.log(`    - ${s.id.padEnd(20)} | Entered: ${String(s.enterRatePct).padStart(5)}% | Step Pass: ${String(s.passRateOfEnteredPct).padStart(5)}% | ${s.label}`);
  }

  console.log("");
  console.log(`[5] Expected Material Breakdown (per 1 completed target):`);
  const sortedMats = Object.entries(result.toCompleteOne.materials)
    .sort((a, b) => b[1].expectedCostDiv - a[1].expectedCostDiv);
  for (const [name, m] of sortedMats) {
    console.log(`    - ${name.padEnd(36)} : avg ${String(m.avgQty).padStart(6)}x @ ${fmtDiv(m.unitDiv, exRate).padEnd(22)} = ${fmtDiv(m.expectedCostDiv, exRate)}`);
  }

  if (result.warnings.length > 0) {
    console.log("");
    console.log(`[Warnings]:`);
    for (const w of result.warnings.slice(0, 8)) console.log(`    ! ${w}`);
  }
  if (result.missingPrices.length > 0) {
    console.log("");
    console.log(`[Missing Prices (treated as 0 D; pass priceOverrides)]: ${result.missingPrices.join(", ")}`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename)) {
  main().catch((err) => {
    console.error(`Error: ${err.message}`);
    process.exit(1);
  });
}
