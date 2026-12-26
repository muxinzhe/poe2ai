# 联动 `poe2ai`（`engine/lab.lua`）自动算权重与验货流程

当用户在 `poe2ai` 仓库里提到“给我的角色 / 当前 BD 找装备”时，**不要靠感觉拍权重**，直接用本地 `engine/lab.lua` 跑 1 秒钟，把真实缺口和每条词缀的边际收益算出来，再填进 PoE2 市集的 `Weighted Sum`！

---

## 1. 快速读取角色现状与缺口

先查本地服务找到角色 ID：
```bash
curl -sS http://localhost:3001/api/builds
```

再用临时 Lua 脚本（放 `/tmp/trade-weights.lua`，跑完清理）读出：
1. 当前等级、力/敏/智及需求余量（决定 `req_filters` 上限和是否需要补属性）；
2. 四抗余量（决定哪些抗性需要加权，哪些已满设权重 0）；
3. 精魂余量（决定是否需要找精魂词缀）；
4. 目标槽位当前装备概况（作为最低基线，保证搜出来的是真升级）；
5. 候选词缀在**当前角色真实配置（含诅咒/异常/Buff）**下的边际 DPS% 与 EHP% 收益！

### 边际权重测算脚本范例

```lua
-- 运行: ./scripts/run_headless.sh /tmp/trade-weights.lua
local lab = require("lab")
lab.loadBuild(os.getenv("BUILD_XML"))

local base = lab.stats()
print(string.format(
  "Lv=%d | STR=%d/%d DEX=%d/%d INT=%d/%d | Res F=%d C=%d L=%d Ch=%d | Spirit=%d/%d | DPS=%.1f EHP=%.1f",
  base.level, base.str, base.reqStr, base.dex, base.reqDex, base.int, base.reqInt,
  base.fireResist, base.coldResist, base.lightningResist, base.chaosResist,
  base.spiritUsed, base.spirit, base.combinedDPS, base.totalEHP
))

-- 用一块临时“空白测试饰品/珠宝”或克隆槽位装备叠加单条词缀，测每单位词缀的真实 % 提升
local probes = {
  { label = "+1 Lightning Spell Level", mod = "+1 to Level of all Lightning Spell Skills", unit = 1 },
  { label = "10% Spell Damage",         mod = "10% increased Spell Damage",                unit = 10 },
  { label = "10% Cast Speed",           mod = "10% increased Cast Speed",                  unit = 10 },
  { label = "10% Extra Lightning",      mod = "Gain 10% of Damage as Extra Lightning Damage", unit = 10 },
  { label = "20% Spell Crit Chance",    mod = "20% increased Critical Hit Chance for Spells", unit = 20 },
  { label = "20% Crit Damage Bonus",    mod = "+20% to Critical Damage Bonus",             unit = 20 },
  { label = "+50 Max Energy Shield",    mod = "+50 to maximum Energy Shield",              unit = 50 },
  { label = "+50 Max Life",             mod = "+50 to maximum Life",                       unit = 50 },
}

-- 在测试槽位（如导入一枚仅含该词缀的临时对比物，或叠加到现有装备副本）评估边际变化
-- 注意：如果是武器局部词缀（如局部攻速/局部点伤）或防具局部护盾%，
-- 请克隆目标槽位现有装备并在其上追加词缀，用 lab.compareItem(rawText, slotName) 实测！
local snap = lab.snapshotXml()
for _, p in ipairs(probes) do
  local fakeItem = table.concat({
    "Rarity: Rare",
    "Probe Ring",
    "Gold Ring",
    "--------",
    p.mod,
  }, "\n")
  -- 仅作为无槽位占用差异的相对缩放探测时，可在空 Ring/Jewel 槽或克隆现有装备后比较
  local cmp = lab.compareItem(fakeItem, "Ring 2")
  if cmp and cmp.delta then
    local dpsPctPerUnit = (base.combinedDPS > 0) and ((cmp.delta.combinedDPS / base.combinedDPS) * 100 / p.unit) or 0
    local ehpPctPerUnit = (base.totalEHP > 0) and ((cmp.delta.totalEHP / base.totalEHP) * 100 / p.unit) or 0
    print(string.format("%-26s -> DPS: %+.3f%%/unit | EHP: %+.3f%%/unit", p.label, dpsPctPerUnit, ehpPctPerUnit))
  end
  lab.restoreXml(snap)
end
```

> **重要**：上面示范若测 **Ring 2** 会顶掉现有 Ring 2，因此更精准的做法是：先读取目标槽位当前装备的 `raw` 文本，在其词缀末尾追加一条测试词缀，再调用 `lab.compareItem(modifiedRaw, targetSlot)`——这样得到的 `delta` 就是**纯新增该词缀的零误差边际收益**！

---

## 2. 把边际收益转换成 `Weighted Sum` 权重

1. 选一个基准单位为 `1.0`（例如 `1% Spell Damage = 1.0`，或 `1% 单项缺口抗性 = 1.0`）；
2. 其他每条输出词缀的权重 = `该词缀每单位 DPS% / 基准词缀每单位 DPS%`（保留 1 位小数即可，方便玩家在市集上看得懂、好手调）；
3. **攻防混合搜装时**（例如既要法伤又要护盾/抗性）：
   - 千万不要把“伤害权重”和“抗性权重”混进同一个 `Weighted Sum` 却没统一量纲！
   - 正确做法：**拆成两个独立分组**——例如组 1 用 `Weighted Sum` 算输出分（按此排序），组 2 用 `Weighted Sum` 设抗性最低总和（如 `min: 60`）；或者明确换算比例（如 1% DPS ≈ 10 点抗性）。

---

## 3. 批量验货 `live-search` 候选装备（自动算真实提升与性价比）

`trade_helper.mjs live-search --out /tmp/trade-results.json` 输出的每件装备都自带 PoB2 可直接识别的 `itemString`！直接写一个 20 行临时 Lua 脚本，1 秒钟把 10 件候选装全部放进真实角色里对比完：

```lua
-- 运行: BUILD_ID=<id> TRADE_JSON=/tmp/trade-results.json SLOT="Boots" ./scripts/run_headless.sh /tmp/eval-candidates.lua
local dkjson = require("dkjson")
local lab = require("lab")

lab.loadBuild(os.getenv("BUILD_ID"))
local slot = os.getenv("SLOT")
local f = assert(io.open(os.getenv("TRADE_JSON"), "r"))
local data = assert(dkjson.decode(f:read("*a")))
f:close()

for idx, it in ipairs(data.items or {}) do
  local cmp = lab.compareItem(it.itemString, slot)
  local d = cmp and cmp.diff or {}
  local a = cmp and cmp.after
  local dpsPct = d.combinedDPS and d.combinedDPS.pct or 0
  local ehpPct = d.totalEHP and d.totalEHP.pct or 0
  local esDelta = d.energyShield and d.energyShield.delta or 0
  local reqOk = a and (a.str >= a.reqStr and a.dex >= a.reqDex and a.int >= a.reqInt and a.spiritUnreserved >= 0)
  print(string.format(
    "#%d %-22s | %s %s | DPS:%+.1f%% EHP:%+.1f%% ES:%+.0f | Res F:%d C:%d L:%d Ch:%d | ReqOK:%s",
    idx,
    (it.name ~= "" and it.name or it.baseType),
    tostring(it.price and it.price.amount or "?"),
    tostring(it.price and it.price.currency or "?"),
    dpsPct, ehpPct, esDelta,
    a.fireResist, a.coldResist, a.lightningResist, a.chaosResist,
    tostring(reqOk)
  ))
end
```

配合 `it.affixCounts`（空前缀/空后缀）、`it.corrupted`、`it.buyoutMethod`、`it.goldFee` 与 `it.directUrls`，即可直接生成「收益 + 价格 + 利弊 + 一键购买链接」的完整结果表！

另外，如果玩家自己从市集复制了 `Ctrl+Alt+C` 装备文本（繁中/英文），同样可引导贴进 `poe2ai` 装备页的 **「导入装备 → 装备库 → 对比」** 或直接跑 `lab.compareItem` 验货。
