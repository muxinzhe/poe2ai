# `engine/lab.lua` Sandbox API & HTTP Commit Reference

Run any temporary Lua script from the repository root with:
```bash
./scripts/run_headless.sh /tmp/poe2_exp.lua
```
Inside the script, `local lab = require("lab")` boots Headless PoB2 once (~2.5s), redirects PoB startup logs to `stderr`, and keeps `stdout` clean for your output.

---

## 1. Quick HTTP Read & Final Write-Back

```bash
# List builds (id, name, className, ascendClassName, level, statsPreview)
curl -sS http://localhost:3001/api/builds

# Commit finalized XML back to target build (validates, updates builds.json, refreshes browser via SSE)
curl -sS -X PUT -H "Content-Type: application/xml" \
  --data-binary @/tmp/final-build.xml \
  "http://localhost:3001/api/builds/${BUILD_ID}/xml"

# Update only <Notes> (gear affix priority section at bottom of Equipment page)
curl -sS -X PUT -H "Content-Type: application/json" \
  -d '{"notes":"### 手套\n- **P0 必选**：混沌抗性 ≥ 25%"}' \
  "http://localhost:3001/api/builds/${BUILD_ID}/notes"
```

---

## 2. `engine/lab.lua` Function Reference

### Build Loading & Export
- `lab.listBuilds()` -> array from `data/builds.json`
- `lab.loadBuild(idOrName)` -> loads `data/builds/<id>.xml` (matches exact id or case-insensitive name), recalcs, returns meta
- `lab.loadXml(xmlString, name?)` / `lab.loadXmlFile(path, name?)`
- `lab.exportXml()` -> canonical PoB XML string
- `lab.writeXmlFile(path)` -> writes XML to `path` (e.g. `"/tmp/final-build.xml"`)

### Snapshots & Fast Rollback
- `lab.snapshotPassives()` / `lab.restorePassives(snap, skipRecalc?)` — **fastest** (in-memory only, ideal for 100+ passive trials)
- `lab.snapshotXml()` / `lab.restoreXml(snap)` — full build rollback (skills + items + passives + config)

### Diagnostics & Inspection
- `lab.stats()` -> `{ level, className, ascendClassName, allocatedCount, weaponSet1Count, weaponSet2Count, combinedDPS, totalDPS, fullDPS, averageDamage, speed, critChance, critMultiplier, hitChance, manaCost, life, lifeUnreserved, energyShield, mana, manaUnreserved, spirit, spiritUnreserved, armour, evasion, blockChance, totalEHP, physicalMaxHit, fireMaxHit, coldMaxHit, lightningMaxHit, chaosMaxHit, fireResist, coldResist, lightningResist, chaosResist, fireResistOverCap, ..., str, dex, int, reqStr, reqDex, reqInt }`
- `lab.diffStats(before, after, threshold?)` -> table of changed numeric metrics `{ before, after, delta, pct }`
- `lab.summary()` -> compact `{ stats, skillGroups, equipped, poolCount, keystones, notables, notes }`
- `lab.calcs()` -> `{ env, output, player, enemy }` (direct access to PoB `mainEnv` & `mainOutput`)
- `lab.build()` / `lab.data()` / `lab.recalc()`

### Character & Config
- `lab.setLevel(level)` -> 1..100
- `lab.setAscendancy(nameOrId)` -> e.g. `"Stormweaver"`, `"Invoker"`, `"Blood Mage"`, or numeric index
- `lab.getConfig()` / `lab.setConfig(key, value)` -> e.g. `lab.setConfig("enemyIsBoss", "Pinnacle")`

### Passive Tree (supports Normal `0`, Weapon Set 1 `1`, Weapon Set 2 `2`)
- `lab.getAllocatedNodes()` -> `(idsArray, modesMap)`
- `lab.findNodes(query, { type?, allocated?, limit? })` -> sorted by `pathDist` (e.g. `type = "Notable"` or `"Keystone"`)
- `lab.shortestPathTo(nodeId)` -> `{ distance, path }` using PoB's exact pathfinder
- `lab.allocateNode(nodeId, allocMode?, attrIndex?, skipRecalc?)` (`attrIndex`: `1=Str, 2=Dex, 3=Int`)
- `lab.deallocateNode(nodeId, skipRecalc?)`
- `lab.addPassives(nodeIds, allocMode?, attrIndex?)` / `lab.removePassives(nodeIds)`
- `lab.setPassives(nodeIds, modesMap?)`

### Skills & Gems
- `lab.getSkillGroups()`
- `lab.setMainSkill(groupIndex, activeSkillIndex?)`
- `lab.findGems(query, { supportOnly?, activeOnly?, limit? })`
- `lab.addGem(groupIndex, nameOrSkillId, { level?, quality?, enabled? })`
- `lab.replaceGem(groupIndex, gemIndex, nameOrSkillId, { level?, quality?, enabled? })`
- `lab.setGem(groupIndex, gemIndex, { level?, quality?, enabled?, count? })`
- `lab.removeGem(groupIndex, gemIndex)`
- `lab.addSocketGroup({ label?, enabled?, includeInFullDPS?, slot?, gems = { ... } })`
- `lab.removeSocketGroup(groupIndex)`

### Equipment & Native `<Notes>`
- `lab.getEquipment()` -> `{ equipped, pool }`
- `lab.importItem(englishRawText, { equip?, slotName? })` -> `(itemId, equippedSlot)`
- `lab.equipItem(itemId, slotName?)` / `lab.unequipSlot(slotName)` / `lab.removeItem(itemId)`
- `lab.compareItem(englishRawTextOrItemId, slotName?)` -> non-mutating `{ itemId, targetSlot, before, after, diff }`
- `lab.getNotes()` / `lab.setNotes(text)`

---

## 3. Copy-Pasteable Batch Experiment Patterns

### Pattern A: Rank Top Nearby Notables by DPS% or EHP% per Passive Point
```lua
local lab = require("lab")
lab.loadBuild("YOUR_BUILD_ID")

local base = lab.stats()
local snap = lab.snapshotPassives()
local candidates = lab.findNodes("", { allocated = false, type = "Notable", limit = 120 })
local ranked = {}

for _, node in ipairs(candidates) do
  if node.pathDist and node.pathDist > 0 and node.pathDist <= 8 then
    local ok = lab.allocateNode(node.id, 0)
    if ok then
      local after = lab.stats()
      local dpsPct = base.combinedDPS > 0 and ((after.combinedDPS - base.combinedDPS) / base.combinedDPS * 100) or 0
      local ehpPct = base.totalEHP > 0 and ((after.totalEHP - base.totalEHP) / base.totalEHP * 100) or 0
      ranked[#ranked + 1] = {
        id = node.id, name = node.name, cost = node.pathDist,
        dpsPct = dpsPct, dpsPerPt = dpsPct / node.pathDist,
        ehpPct = ehpPct, ehpPerPt = ehpPct / node.pathDist,
      }
      lab.restorePassives(snap, true)
    end
  end
end

table.sort(ranked, function(a, b) return a.dpsPerPt > b.dpsPerPt end)
for i = 1, math.min(15, #ranked) do
  local r = ranked[i]
  print(string.format("%2d. %-28s id=%d pts=%d DPS=%+.1f%% (%.2f%%/pt) EHP=%+.1f%% (%.2f%%/pt)",
    i, r.name, r.id, r.cost, r.dpsPct, r.dpsPerPt, r.ehpPct, r.ehpPerPt))
end
```

### Pattern B: Rank All Support Gems for a Socket Group
```lua
local lab = require("lab")
lab.loadBuild("YOUR_BUILD_ID")

local groupIndex = 1
local base = lab.stats()
local supports = lab.findGems("", { supportOnly = true, limit = 500 })
local ranked = {}

for _, sup in ipairs(supports) do
  local ok, idx = pcall(lab.addGem, groupIndex, sup.name, { level = 1, quality = 0 })
  if ok and idx then
    local after = lab.stats()
    local dpsPct = base.combinedDPS > 0 and ((after.combinedDPS - base.combinedDPS) / base.combinedDPS * 100) or 0
    if dpsPct > 0.5 then
      ranked[#ranked + 1] = {
        name = sup.name, dpsPct = dpsPct,
        manaDelta = after.manaCost - base.manaCost,
        spiritDelta = after.spiritUnreserved - base.spiritUnreserved,
      }
    end
    lab.removeGem(groupIndex, idx)
  end
end

table.sort(ranked, function(a, b) return a.dpsPct > b.dpsPct end)
for i = 1, math.min(15, #ranked) do
  local r = ranked[i]
  print(string.format("%2d. %-30s DPS=%+.1f%% mana=%+.0f spirit=%+.0f",
    i, r.name, r.dpsPct, r.manaDelta, r.spiritDelta))
end
```

### Pattern C: Measure Marginal Stat Weights (for P1 Affix Priorities)
```lua
local lab = require("lab")
lab.loadBuild("YOUR_BUILD_ID")

local probes = {
  { label = "+1 All Spell Skills", mod = "+1 to Level of all Spell Skills" },
  { label = "+30% Spell Damage", mod = "30% increased Spell Damage" },
  { label = "+30% Crit Chance", mod = "30% increased Critical Hit Chance for Spells" },
  { label = "+20% Crit Bonus", mod = "+20% to Critical Damage Bonus" },
  { label = "+15% Cast Speed", mod = "15% increased Cast Speed" },
  { label = "+100 Max ES", mod = "+100 to maximum Energy Shield" },
  { label = "+100 Max Life", mod = "+100 to maximum Life" },
}

for _, p in ipairs(probes) do
  local raw = "Rarity: RARE\nProbe\nGold Ring\nImplicits: 0\n" .. p.mod
  local cmp = lab.compareItem(raw, "Ring 2")
  local dps = cmp.diff.combinedDPS and cmp.diff.combinedDPS.pct or 0
  local ehp = cmp.diff.totalEHP and cmp.diff.totalEHP.pct or 0
  print(string.format("%-22s -> DPS %+.2f%% | EHP %+.2f%%", p.label, dps, ehp))
end
```
