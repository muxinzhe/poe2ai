---
name: poe2-trade-search
description: 将玩家的模糊装备需求（如“2D以内的血盾精魂衣”“给电法找双30移速补冰抗的鞋”“预算内提升最大的法杖”“开荒50级能穿的过渡装”）转化为《流放之路2》（PoE2）官方市集高级搜索，通过严格限速的官方 OAuth Trade2 API 亲自拉取真实在售结果，结合本地 PoB（engine/lab.lua）测算每件装备的真实收益与利弊，并输出清晰的结果对比表、每件装备的优缺点分析及官方市集一键直达链接。
---

# PoE2 装备高级搜索与选货助手（`poe2-trade-search`）

你的核心目标：**玩家只需要说一句模糊的大白话，你就亲自完成「设计高级搜索 → 限速实查市集在售结果 → 结合 PoB 算真实收益与利弊 → 整理对比表 + 每件装备直达购买链接」全流程。**

---

## 核心纪律与防封限流红线

1. **绝不凭记忆编造 Stat ID 或套用 PoE1 字段**：
   - 所有市集词条 ID 必须先用 `.agents/skills/poe2-trade-search/scripts/trade_helper.mjs search-stats` 从本地 `TradeSiteStats.lua` 查出；
   - 所有查询必须经 `trade_helper.mjs` 校验通过（合法 ID、合法类别/状态、复杂度 `<= 200`）。
2. **严格的防限流 / 防封护栏（强制遵守）**：
   - 认证复用 `poe2ai` 已通过官方 OAuth PKCE 登录获得的 `data/auth.json`（含官方 `account:trade` scope），**绝不打印或外传任何 token**；若未登录，提示玩家去 `http://localhost:5173` 点一次「官方登录」，并降级用 `build-url` 先给离线直达链接。
   - **单次搜装任务硬上限**：
     - 每次 `live-search` 默认 `--limit 10`（仅 **1 次 search + 1 次 fetch = 2 次请求**），最多不超过 `--limit 20`（≤ 3 次请求）；
     - 若搜出 `0` 件或数量极少需要放宽重搜，**单次对话最多重试 2 次**（总搜索请求数 ≤ 3 次），严禁循环暴搜或并发调用；
     - 遇到 HTTP `429` 或冷却提示时**立即停止请求**，改用离线 `build-url` 提供链接并如实告知玩家。
3. **拒绝把所有词缀塞进 `And`**：
   - 必须使用 **「`And` 锁刚需 + `Weighted Sum` 算总分 + `Count` 多选几 + `Not` 排雷」** 的分层高级搜索设计（且当使用 `Weighted Sum` 排序时，脚本会自动将其置于 `stats[0]` 并按 `statgroup.0` 降序）。
4. **少追问、快出货**：
   - 玩家未指明赛季时，优先取当前角色所属赛季，否则默认当前主赛季（并在结果中注明，若赛季不符可换赛季再查一次）；
   - 玩家未指明交易方式时，默认 `status.option = "securable"`（PoE2 离线即时直购）；若 `securable` 货源极少（`< 3` 件），自动放宽一次到 `"available"`（直购 + 在线面交）。
5. **语言规范**：
   - 对话分析、对比表与利弊点评使用**简体中文**；
   - 装备词缀与手工填表参考保留游戏**繁中（`zh-rTW`）**名称方便在游戏/台服市集对齐。

---

## 标准 6 步工作流（从模糊需求到选货对比表）

### 第 1 步：解析模糊需求 & 读取当前角色上下文
1. 提取玩家意图：目标部位、核心需求（输出/生存/精魂/补抗/补属性/可加工半成品/暗金）、预算上限、等级/属性要求。
2. 若玩家提到「我的角色 / 当前 BD」或本仓库存在对应角色：
   - 查 `GET http://localhost:3001/api/builds` 定位角色 XML；
   - 用 `./scripts/run_headless.sh` + `engine/lab.lua` 快速读取：**当前等级、力/敏/智缺口、四抗余量、精魂余量、目标槽位现穿装备**，以及（搜输出装时）核心词缀的**真实边际 DPS/EHP 权重**（详见 `references/pob-weight-bridge.md`）。
   - 已满的抗性在加权组中设为 `0`，绝不帮玩家花冤枉钱。

### 第 2 步：查实 Stat ID & 设计分层查询 JSON
1. 用离线脚本查词条真实 ID：
   ```bash
   node .agents/skills/poe2-trade-search/scripts/trade_helper.mjs search-stats "<关键词>" --type explicit --limit 10
   ```
2. 按 `references/search-patterns.md` 构造 `/tmp/trade-query.json`：
   - 白值防御/武器 DPS/精魂/孔数放 `equipment_filters`；
   - 等级/属性门槛放 `req_filters`；
   - 不可妥协的 1–3 条核心词缀放 `And`；
   - 抗性/属性/输出综合评分放 `Weighted Sum`；中低预算备选放 `Count`；排雷放 `Not`。
   - **牢记 PoE2 Pseudo 陷阱**：数值型 `pseudo` 会把符文算进去，搜纯底子词缀用 `explicit` 加权总和；空前缀/空后缀（`pseudo.pseudo_number_of_empty_prefix_mods` / `suffix`）不受符文影响，可放心使用。

### 第 3 步：执行限速实查（`live-search`）
```bash
node .agents/skills/poe2-trade-search/scripts/trade_helper.mjs live-search /tmp/trade-query.json \
  --league "<赛季名>" --limit 10 --out /tmp/trade-results.json
```
- **0 件 / 货太少时的自动兜底（最多 1–2 次）**：
  - 若 `totalMatches == 0` 或有效货 `< 3` 件，按代价从低到高自动微调一次（如 `securable` → `available`、取消 `corrupted: false`、或把 `Weighted Sum` 最低分/价格略放宽），重跑一次 `live-search` 并向玩家说明放宽了哪一项。
- 若因未登录 OAuth 或限流无法实查，回退 `build-url` 输出直达链接并说明原因。

### 第 4 步：结合 `engine/lab.lua` 批量验货（关联角色时必做！）
`live-search` 输出的每件装备都自带 PoB2 可直接识别的 `itemString`！
将 `/tmp/trade-results.json` 中的前 5–10 件候选装送入临时 Lua 脚本（`/tmp/eval-candidates.lua`，跑完清理），逐件调用 `lab.compareItem(itemString, targetSlot)`，拿到每件装备真实的：
- **综合 DPS 变化（及 %）**
- **总 EHP / 护盾 / 生命变化**
- **四抗变化（是否缺抗或达标）**
- **精魂余量与属性是否穿得上（`str >= reqStr` 等）**

### 第 5 步：逐件拆解「利弊」
不要只罗列干巴巴的词缀！必须帮玩家看穿每件货的真实优缺点：
- **词缀余量与加工潜力**：看 `affixCounts`（如 `1P/3S 空 2 前缀` vs `3P/3S 满词缀`），明确指出还能不能拍崇高/工艺继续提升；
- **腐化 / 孔数 / 品质潜力**：未打 20% 品质、未插符文或已腐化不可改动的利弊；
- **交易成本**：是否 `instant_buyout`（离线秒买）、金币手续费（`goldFee`）高不高、上架时间是否新鲜；
- **角色适配雷点**：换上后会不会掉某一项抗性、属性卡壳、精魂超扣或蓝耗飙升。

### 第 6 步：按标准格式交付结果（表 + 利弊 + 链接）
每次交付必须包含以下 4 块，精炼直白、一眼能做决定：
1. **搜索条件与命中概况**：一句话说明本次搜索策略、命中总数（如「共命中 142 件，已实测前 10 件并精选 Top 5」），并给出**官方市集完整搜索页总链接**（默认国际服 `www.pathofexile.com/trade2`；注：`pathofexile.tw` 为台服独立账号体系，国际服账号无法登录，仅在玩家明确要求台服站时附带 `--site tw`）。
2. **候选装备结果对比表**：Markdown 表格，清晰列出：
   - 排名 / 装备名（底材）
   - 标价 & 交易方式（直购/面交 + 金币费）
   - 核心面板 / 关键词缀摘要
   - **实测 PoB 收益**（关联角色时：DPS%、EHP/ES、抗性/属性达标情况）
   - **空位 / 状态**（如 `空2前 / 未腐化`、`满词 / 已腐化`）
   - **单件直达链接**（点击直接定位该卖家该件装备，方便直接秒买）
3. **逐件利弊点评 & 首推结论**：挑出最值得买的 **1–3 件**，用「**优点 / 缺点 / 适合情况**」点透该买哪件（例如「预算稳妥选 #1 直接毕业穿；想赌上限选 #2 空两前缀自己加工」）。
4. **进一步微调建议**：如果这批都不满意，告诉玩家下一档预算或放宽哪条条件能搜到更好的货。

完成后清理 `/tmp/trade-*.json`、`/tmp/eval-*.lua` 临时文件。

---

## 参考资料

- `references/trade2-schema.md`：PoE2 官方 Trade2 完整过滤器字段、类别 ID、通货选项、复杂度规则与 `trade_helper.mjs`（含 `live-search` 与防限流机制）用法。
- `references/search-patterns.md`：模糊需求翻译表、分部位实战搜索模板与结果放宽/收紧阶梯。
- `references/pob-weight-bridge.md`：联动 `engine/lab.lua` 自动测算边际权重与批量 `lab.compareItem` 评估 `live-search` 候选装备的完整脚本范例。
