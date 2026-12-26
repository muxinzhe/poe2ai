# `engine/lab.lua` 沙箱接口与写回速查

在仓库根目录执行临时 Lua 实验脚本：
```bash
./scripts/run_headless.sh /tmp/poe2_exp.lua
```
脚本内 `local lab = require("lab")` 会启动一次 Headless PoB2（约 2.5 秒），PoB 启动日志自动重定向到 `stderr`，`stdout` 保持干净输出。

---

## 1. HTTP 快速读取与最终写回

```bash
# 查看角色列表（id、名字、职业、升华、等级、面板摘要）
curl -sS http://localhost:3001/api/builds

# 最终定稿 XML 单次写回指定角色（校验重算、更新 builds.json、SSE 实时刷新浏览器）
curl -sS -X PUT -H "Content-Type: application/xml" \
  --data-binary @/tmp/final-build.xml \
  "http://localhost:3001/api/builds/${BUILD_ID}/xml"

# 仅更新装备页底部的词条优先级与备注（原生 <Notes>，UI 内容用繁体中文）
curl -sS -X PUT -H "Content-Type: application/json" \
  -d '{"notes":"### 手套\n- **P0 必選**：混沌抗性 ≥ 25%"}' \
  "http://localhost:3001/api/builds/${BUILD_ID}/notes"
```

---

## 2. `engine/lab.lua` 函数列表

### 加载与导出
- `lab.listBuilds()` → 读取 `data/builds.json` 角色列表
- `lab.loadBuild(idOrName)` → 按 ID 或名称加载 `data/builds/<id>.xml` 并重算
- `lab.loadXml(xmlString, name?)` / `lab.loadXmlFile(path, name?)`
- `lab.exportXml()` → 导出规范 PoB XML 字符串
- `lab.writeXmlFile(path)` → 将导出 XML 写入指定路径（如 `"/tmp/final-build.xml"`）

### 快照与高速回滚
- `lab.snapshotPassives()` / `lab.restorePassives(snap, skipRecalc?)` → **极速纯内存快照**（适合上百次天赋循环试算）
- `lab.snapshotXml()` / `lab.restoreXml(snap)` → 完整角色快照（含技能、装备、天赋、配置）

### 数值诊断与底层读取
- `lab.stats()` → 返回核心数值表：`level`、`className`、`ascendClassName`、`allocatedCount`、`weaponSet1Count`、`weaponSet2Count`、`combinedDPS`、`totalDPS`、`fullDPS`、`averageDamage`、`speed`、`critChance`、`critMultiplier`、`hitChance`、`manaCost`、`life`、`lifeUnreserved`、`energyShield`、`mana`、`manaUnreserved`、`spirit`、`spiritUnreserved`、`armour`、`evasion`、`blockChance`、`totalEHP`、`physicalMaxHit`、`fireMaxHit`、`coldMaxHit`、`lightningMaxHit`、`chaosMaxHit`、`fireResist`、`coldResist`、`lightningResist`、`chaosResist`、`*ResistOverCap`、`str/dex/int`、`reqStr/reqDex/reqInt`
- `lab.diffStats(before, after, threshold?)` → 返回所有发生变化的数值项 `{ before, after, delta, pct }`
- `lab.summary()` → 返回精简全貌 `{ stats, skillGroups, equipped, poolCount, keystones, notables, notes }`
- `lab.calcs()` → 返回 `{ env, output, player, enemy }`，直读 PoB 内部 `mainEnv` 与 `mainOutput`
- `lab.build()` / `lab.data()` / `lab.recalc()`

### 角色与战斗配置
- `lab.setLevel(level)` → 设置角色等级（1~100）
- `lab.setAscendancy(nameOrId)` → 切换升华（如 `"Stormweaver"`、`"Invoker"`、`"Blood Mage"` 或索引号）
- `lab.getConfig()` / `lab.setConfig(key, value)` → 读写战斗配置（如 `lab.setConfig("enemyIsBoss", "Pinnacle")`）

### 天赋树（支持普通 `0`、武器组1 `1`、武器组2 `2`）
- `lab.getAllocatedNodes()` → 返回 `(idsArray, modesMap)`
- `lab.findNodes(query, { type?, allocated?, limit? })` → 按名称或词缀搜索节点，按 `pathDist` 由近到远排序（`type` 如 `"Notable"` / `"Keystone"`）
- `lab.shortestPathTo(nodeId)` → 复用 PoB 内置寻路，返回 `{ distance, path }`
- `lab.allocateNode(nodeId, allocMode?, attrIndex?, skipRecalc?)`（属性过路点 `attrIndex`：`1=力量, 2=敏捷, 3=智慧`）
- `lab.deallocateNode(nodeId, skipRecalc?)`
- `lab.addPassives(nodeIds, allocMode?, attrIndex?)` / `lab.removePassives(nodeIds)`
- `lab.setPassives(nodeIds, modesMap?)` → 批量覆盖整棵已点天赋

### 技能与宝石
- `lab.getSkillGroups()`
- `lab.setMainSkill(groupIndex, activeSkillIndex?)`
- `lab.findGems(query, { supportOnly?, activeOnly?, limit? })`
- `lab.addGem(groupIndex, nameOrSkillId, { level?, quality?, enabled? })`
- `lab.replaceGem(groupIndex, gemIndex, nameOrSkillId, { level?, quality?, enabled? })`
- `lab.setGem(groupIndex, gemIndex, { level?, quality?, enabled?, count? })`
- `lab.removeGem(groupIndex, gemIndex)`
- `lab.addSocketGroup({ label?, enabled?, includeInFullDPS?, slot?, gems = { ... } })`
- `lab.removeSocketGroup(groupIndex)`

### 装备与原生 `<Notes>`
- `lab.getEquipment()` → 返回 `{ equipped, pool }`
- `lab.importItem(englishRawText, { equip?, slotName? })` → 返回 `(itemId, equippedSlot)`
- `lab.equipItem(itemId, slotName?)` / `lab.unequipSlot(slotName)` / `lab.removeItem(itemId)`
- `lab.compareItem(englishRawTextOrItemId, slotName?)` → 无副作用对比并自动回滚，返回 `{ itemId, targetSlot, before, after, diff }`
- `lab.getNotes()` / `lab.setNotes(text)`

---

## 3. 常用批量实验脚本范例

### 范例 A：评估周边大点的单点 DPS / EHP 性价比
```lua
local lab = require("lab")
lab.loadBuild("YOUR_BUILD_ID")

local base = lab.stats()
local snap = lab.snapshotPassives()
local candidates = lab.findNodes("", { allocated = false, type = "Notable", limit = 120 })
local ranked = {}

for _, node in ipairs(candidates) do
  if node.pathDist and node.pathDist > 0 and node.pathDist <= 8 then
    if lab.allocateNode(node.id, 0) then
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
  print(string.format("%2d. %-28s id=%d 花费=%d点 DPS=%+.1f%% (%.2f%%/点) EHP=%+.1f%% (%.2f%%/点)",
    i, r.name, r.id, r.cost, r.dpsPct, r.dpsPerPt, r.ehpPct, r.ehpPerPt))
end
```

### 范例 B：全量遍历辅助宝石排序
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
  print(string.format("%2d. %-30s DPS=%+.1f%% 蓝耗=%+.0f 精魂=%+.0f",
    i, r.name, r.dpsPct, r.manaDelta, r.spiritDelta))
end
```

### 范例 C：测算单条词缀边际收益（用于生成 P1 词条优先级）
```lua
local lab = require("lab")
lab.loadBuild("YOUR_BUILD_ID")

local probes = {
  { label = "+1 法术技能等级", mod = "+1 to Level of all Spell Skills" },
  { label = "+30% 法术伤害", mod = "30% increased Spell Damage" },
  { label = "+30% 法术暴击率", mod = "30% increased Critical Hit Chance for Spells" },
  { label = "+20% 暴击伤害加成", mod = "+20% to Critical Damage Bonus" },
  { label = "+15% 施法速度", mod = "15% increased Cast Speed" },
  { label = "+100 最大能量护盾", mod = "+100 to maximum Energy Shield" },
  { label = "+100 最大生命", mod = "+100 to maximum Life" },
}

for _, p in ipairs(probes) do
  local raw = "Rarity: RARE\nProbe\nGold Ring\nImplicits: 0\n" .. p.mod
  local cmp = lab.compareItem(raw, "Ring 2")
  local dps = cmp.diff.combinedDPS and cmp.diff.combinedDPS.pct or 0
  local ehp = cmp.diff.totalEHP and cmp.diff.totalEHP.pct or 0
  print(string.format("%-18s -> DPS %+.2f%% | EHP %+.2f%%", p.label, dps, ehp))
end
```
