# PoE2 官方市集（Trade2）查询结构与离线工具参考

本文件基于 `thirdparty/PathOfBuilding-PoE2/src/Data/TradeSiteStats.lua`、`TradeQueryGenerator.lua` 与 PoE2 官方 `api/trade2/data/filters` 核实，**禁止套用 PoE1 过时字段或凭空编造 Stat ID**。

---

## 1. 离线辅助脚本（`scripts/trade_helper.mjs`）

严禁凭记忆猜词条 ID。构造任何查询前，先用脚本查真实 ID 并校验 URL：

```bash
# 1) 中/英文模糊查词条真实 ID（完全离线，只读本地 TradeSiteStats.lua + PoeCharm2 词典）
node .agents/skills/poe2-trade-search/scripts/trade_helper.mjs search-stats "闪电 法术 等级" --limit 10
node .agents/skills/poe2-trade-search/scripts/trade_helper.mjs search-stats "移速" --type explicit --limit 5
node .agents/skills/poe2-trade-search/scripts/trade_helper.mjs search-stats "空 前缀" --limit 5

# 2) 校验 JSON（检查所有 stat ID、category、status、复杂度 <= 200）
node .agents/skills/poe2-trade-search/scripts/trade_helper.mjs validate /tmp/query.json

# 3) 校验并生成国际服 + 台服离线直达链接（0 网络请求）
node .agents/skills/poe2-trade-search/scripts/trade_helper.mjs build-url /tmp/query.json \
  --league "Conquerors of Wraeclast" \
  --site both

# 4) 限速实查市集在售结果（复用 data/auth.json 官方 OAuth，拉取前 N 件 + 单件直达链接 + PoB itemString）
node .agents/skills/poe2-trade-search/scripts/trade_helper.mjs live-search /tmp/query.json \
  --league "Conquerors of Wraeclast" \
  --limit 10 \
  --site both \
  --out /tmp/trade-results.json
```

### `live-search` 内置防封限流保护
- 严格串行请求，绝不并发；`search` 间隔 ≥ 2.2s，`fetch` 间隔 ≥ 1.2s；
- 自动解析 GGG 响应头 `x-rate-limit-account` / `x-rate-limit-ip` 并将冷却状态持久化在 `data/.trade-ratelimit.json`（已被 `.gitignore` 忽略）；
- 单次调用硬上限 `--limit 20`（默认 `10`，仅发 1 次 search + 1 次 fetch = 2 次 HTTP 请求）；
- 遇 HTTP `429` 立即中止并写入冷却期，绝不死循环重试。
- OAuth token 过期时自动使用 `refresh_token` 续期；缺失时提示玩家在 `http://localhost:5173` 点一次「官方登录」。

- `--type` 可选：`all`（默认）、`explicit`、`implicit`、`pseudo`、`enchant`、`rune`（游戏内显示为 Augment）、`desecrated`、`fractured`、`crafted`、`skill`、`sanctum`。
- `--site` 可选：`both`（默认，输出国际服 `www.pathofexile.com` 与台服 `pathofexile.tw`）、`intl`、`tw`。
- `--league`：玩家未指定赛季时，优先参考角色所属赛季或当前主赛季；URL 采用 PoE2 官方原生 Base64URL-Gzip 路径格式（`/trade2/search/poe2/<League>/<queryId>`），简洁且国际服/台服通用。

### `sort` 排序坑点（已实测核实）
- GGG Trade2 API 要求按加权总分排序时，**必须把主 `weight` 组放在 `stats[0]` 并用 `"sort": { "statgroup.0": "desc" }`**（若放 `stats[1]` 传 `statgroup.1` 会报 `Unknown sort key`）。`trade_helper.mjs` 会自动重排并修正。

---

## 2. 查询 JSON 顶层结构

```json
{
  "query": {
    "status": { "option": "securable" },
    "name": "可选：暗金英文名（查暗金时用）",
    "type": "可选：特定底材英文名（查特定底材时用）",
    "filters": {
      "type_filters": { "filters": { ... } },
      "equipment_filters": { "filters": { ... } },
      "req_filters": { "filters": { ... } },
      "misc_filters": { "filters": { ... } },
      "trade_filters": { "filters": { ... } }
    },
    "stats": [
      { "type": "and", "filters": [ ... ] },
      { "type": "weight", "value": { "min": 60 }, "filters": [ ... ] },
      { "type": "count", "value": { "min": 2 }, "filters": [ ... ] },
      { "type": "not", "filters": [ ... ] }
    ]
  },
  "sort": { "statgroup.1": "desc" }
}
```

### 排序 `sort`
- 有 `Weighted Sum` 分组（位于 `stats[i]`）且希望同预算内买最强装备：**`"sort": { "statgroup.<i>": "desc" }`**（例如 `weight` 在 `stats[0]` 则 `"statgroup.0": "desc"`）。
- 刚需达标前提下找最便宜：**`"sort": { "price": "asc" }`**。

---

## 3. 交易状态 `query.status.option`（PoE2 重点）

| option | 含义 | 使用场景 |
| --- | --- | --- |
| `securable` | **即时直购（Instant Buyout / 异步交易）** | **默认首选**：离线秒买，不用密语等卖家回复 |
| `available` | 即时直购 + 在线面交 | 货源偏少、想同时看到面交便宜货时 |
| `onlineleague` | 仅当前赛季在线面交 | 仅看在线玩家面交 |
| `online` | 任意赛季在线面交 | 较少单独用 |
| `any` | 包含离线 | 极罕见毕业装 / 查市场参考价 / 开 Live Search 前摸底 |

---

## 4. 过滤器字段全表（已按 PoE2 Trade2 核实）

### 4.1 `type_filters.filters`
- `category`: `{ "option": "<category_id>" }`
  - **武器**：`weapon`、`weapon.caster`、`weapon.wand`、`weapon.sceptre`、`weapon.staff`、`weapon.warstaff`（细杖/Quarterstaff）、`weapon.bow`、`weapon.crossbow`、`weapon.spear`、`weapon.flail`、`weapon.talisman`、`weapon.oneaxe`、`weapon.onemace`、`weapon.onesword`、`weapon.dagger`、`weapon.claw`、`weapon.twoaxe`、`weapon.twomace`、`weapon.twosword`、`weapon.onemelee`、`weapon.twomelee`、`weapon.ranged`
  - **防具/副手**：`armour`、`armour.helmet`、`armour.chest`、`armour.gloves`、`armour.boots`、`armour.focus`（聚能器）、`armour.quiver`（箭袋）、`armour.shield`、`armour.towershield`、`armour.targe`、`armour.crestshield`、`armour.buckler`
  - **饰品**：`accessory`、`accessory.amulet`、`accessory.ring`、`accessory.belt`
  - **其他**：`jewel`、`flask.life`、`flask.mana`、`flask.charm`、`gem.activegem`、`gem.supportgem`、`gem.metagem`
- `rarity`: `{ "option": "nonunique" | "rare" | "magic" | "normal" | "unique" | "uniquefoil" }`
- `ilvl`: `{ "min": 78, "max": 82 }`（物品等级）
- `quality`: `{ "min": 20 }`

### 4.2 `equipment_filters.filters`（PoE2 专属统一装备白值面板）
- **武器**：`dps`（总 DPS）、`pdps`（物理 DPS）、`edps`（元素 DPS）、`damage`、`aps`（攻速）、`crit`（基础暴率）、`reload_time`（弩装填时间）
- **防具/副手**：`ar`（护甲）、`ev`（闪避）、`es`（能量护盾）、`ward`（符文结界）、`block`（格挡率）
- **PoE2 核心字段**：
  - `spirit`: `{ "min": 40 }`（胸甲/项链/权杖/盾牌等自带精魂）
  - `rune_sockets`: `{ "min": 2 }`（可插符文/魂核孔数）
  - `total_augment_sockets`: `{ "min": 2 }`（总镶嵌孔数）

### 4.3 `req_filters.filters`（穿戴需求上限，防买回穿不上！）
- `lvl`: `{ "max": 52 }`（低级/开荒过渡搜装必加！）
- `str` / `dex` / `int`: `{ "max": 120 }`（避免买到属性超标穿不上的装备）

### 4.4 `misc_filters.filters`
> 注意：布尔型选项必须用字符串 `{ "option": "false" }` 或 `{ "option": "true" }`。
- `corrupted`: `{ "option": "false" }`（未腐化：需要自己打品质/打孔/涂油/拍崇高时必选）
- `mirrored`: `{ "option": "false" }`（排除复制品）
- `fractured_item`: `{ "option": "true" }`（锁词底子）
- `sanctified` / `twice_corrupted` / `desecrated` / `veiled` / `crafted` / `identified`
- `gem_level` / `gem_sockets`

### 4.5 `trade_filters.filters`
- `price`: `{ "option": "divine", "max": 2 }`
  - `option` 省略（推荐多数预算搜索）= **Exalted Orb Equivalent（崇高石等值换算，不会漏掉用其他通货标价的好货）**
  - `option: "exalted_divine"` = 仅崇高或神圣标价
  - `option: "divine"` / `"exalted"` / `"chaos"` = 限定单一币种
- `indexed`: `{ "option": "3days" }`（`1hour` / `3hours` / `12hours` / `1day` / `3days` / `1week` / `2weeks` / `1month`；面交防死尸挂单常用 `1day` 或 `3days`）
- `sale_type`: `{ "option": "priced_with_info" }` 等（默认不填即含一口价）
- `collapse`: `{ "option": "true" }`（折叠同一卖家刷屏货）

---

## 5. Stat 分组与 PoE2 关键避坑

### 5.1 五种词条分组
1. **`and`**：组内所有词条必须同时满足。**只放 1–3 条不可妥协的硬门槛**。
2. **`weight`（Weighted Sum）**：每条词条设 `{ "id": "...", "value": { "weight": 1.5 } }`，组级设 `"value": { "min": 80 }`。市集按 `Σ(数值 × 权重) >= min` 过滤并可按总分降序排列。
3. **`count`**：组级设 `"value": { "min": 2, "max": 4 }`，组内候选词条满足至少 `min` 条即可（适合“多选二”捡漏）。
4. **`not`**：排除任何命中词条的装备（避坑、排毒词缀）。
5. **`if`**：条件生效组（高阶场景使用）。

### 5.2 带选项的词条（如项链涂油 `Allocates ...`）
`search-stats` 返回含 `option` 字段时（源自 `TradeSiteStats.lua` 的 `id|option`），JSON 中写成：
```json
{ "id": "enchant.stat_2954116742", "value": { "option": 47569 } }
```

### 5.3 PoE2 两大硬限制 / 陷阱
1. **复杂度上限 = 200**：
   - `weight` 组基础开销约 54，`and`/`count`/`not` 组约 4，每条词条约 4，每个基础过滤字段约 3。
   - **严禁堆超过 ~25–30 条词条**，否则市集直接报错。`trade_helper.mjs` 会自动核算并拦截超限查询。
2. **Pseudo 词条陷阱**：
   - PoE2 市集的数值型 `pseudo` 词条（如伪总元素抗性、伪能量护盾）会把**已插进去的符文（Augment）**一起算进去，容易把插满抗性符文的低底子伪装成高抗装！
   - **建议**：查纯底子词缀时，优先用 **`explicit` 的 `weight` 加权总和**（例如火抗=1、冰抗=1、电抗=1、全抗=3）；但结构型 `pseudo` 词条不受符文干扰，强烈推荐用于找半成品：
     - `pseudo.pseudo_number_of_empty_prefix_mods`（空前缀数）
     - `pseudo.pseudo_number_of_empty_suffix_mods`（空后缀数）
     - `pseudo.pseudo_number_of_empty_affix_mods`（空词缀总数）
3. **`explicit` 已自动包含 `fractured`（锁词）与 `desecrated`（亵渎）**：
   - 在同一个 `weight` 分组里，**切勿把 `explicit.stat_xxx` 与 `fractured.stat_xxx` / `desecrated.stat_xxx` 同时写进去**，否则锁词/亵渎词缀会被双倍计分！
   - 查「基底 + 显性」合计精魂（如太阳项链）时，只需写 `implicit.stat_3981240776`（weight=1）+ `explicit.stat_3981240776`（weight=1）即可。
