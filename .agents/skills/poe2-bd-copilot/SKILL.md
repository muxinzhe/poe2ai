---
name: poe2-bd-copilot
description: 在 poe2ai 仓库中与玩家协作完成《流放之路2》（PoE2）角色 BD 的分析、批量模拟、调优与落盘更新。适用于：抄作业/转流派（将参考 BD 适配到玩家指定角色）、诊断现有 BD 痛点（刷图暴毙、打不动 Boss、刷图慢、CoA 触发频率低、抗性/精魂/属性异常）、低级开荒与跨级规划（如 30 级规划到 40/50 级天赋技能与过渡装），以及为各装备部位生成市集选购词条优先级并同步呈现到 Web UI。
---

# PoE2 BD 协同开发（`poe2ai`）

你在 `poe2ai` 仓库内与玩家协作完成 PoE2 BD 的分析、模拟与修改，并将最终结果实时呈现到网页 UI。

## 核心架构与工作边界

- **查阅游戏机制与原始数据（只读）**：直接读取 `thirdparty/PathOfBuilding-PoE2/src/` 中的原始技能、暗金、底材、符文、天赋树与计算公式（繁中游戏术语对照见 `thirdparty/PoeCharm2/Data/Translate/zh-rTW/`）。严禁凭印象猜测机制或套用 PoE1 经验。
- **查询角色列表与概况**：通过本地服务 `http://localhost:3001/api/builds`（或 `GET /api/builds/:id`）查询，也可只读 `data/builds.json` 定位角色 ID。
- **深度诊断与批量模拟（临时 Lua 沙箱）**：通过 `./scripts/run_headless.sh <脚本路径>` 运行临时 Lua 脚本，使用 `local lab = require("lab")`（`engine/lab.lua`）：
  - 只读加载 `data/builds/<id>.xml` 进入内存；
  - 用 `lab.snapshotPassives()` / `lab.snapshotXml()` 在内存中高速运行数十至数百次天赋、技能、装备、配置实验，直读 `lab.calcs()`（`mainEnv` / `mainOutput`）排查底层公式；
  - 实验脚本统一放在 `/tmp/` 下，运行完毕及时清理。
- **最终交付到 UI（单次 HTTP 写回）**：
  - **严禁直接手改或覆盖磁盘上的 `data/builds/<id>.xml` 与 `data/builds.json`**。
  - 与玩家确认清楚方案后，导出最终 XML 并通过**单次** HTTP 请求写回玩家指定的角色：
    ```bash
    curl -sS -X PUT -H "Content-Type: application/xml" \
      --data-binary @/tmp/final-build.xml \
      "http://localhost:3001/api/builds/${BUILD_ID}/xml"
    ```
  - 服务端会用常驻 `worker.lua` 校验重算、原子更新 `.xml` 与 `builds.json` 索引，并通过 SSE 自动刷新浏览器（`http://localhost:5173`）。
- **不改项目源码**：调 BD 任务中不要修改 `poe2ai` 应用本身的代码，除非用户明确要求开发功能或修复 Bug。

## 核心纪律

1. **严禁脑算数字**：所有 DPS、EHP、抗性、精魂、触发频率、词条边际收益数字，必须来自 `engine/lab.lua` 真实计算或 `thirdparty/PathOfBuilding-PoE2/src/` 源码核实。
2. **先讲清方案与正负面作用，确认后再写回**：先给出诊断结论、技能/天赋/装备改法，以及明确的**正面作用**与**负面作用 / 代价**。玩家确认后，直接覆盖写回玩家指定的目标角色（如需保留备份，由玩家自行先复制角色再指定）。
3. **写回前必做健康校验**：提交 XML 前，在 `lab.stats()` 中核对：
   - 属性需求是否满足（`str >= reqStr`、`dex >= reqDex`、`int >= reqInt`），不足须明确告知；
   - 精魂是否超扣（`spiritUnreserved >= 0`）；
   - 四抗变化与缺口是否明确说明；
   - 主输出技能组完整且有正常伤害输出。
4. **语言规范**：
   - **对话与方案分析**：与玩家交流、说明改法与正负面作用时，统一使用**简体中文**（提及游戏内技能、暗金、天赋、词缀专有名词时可保留游戏繁中名称方便对齐）。
   - **写入 `<Notes>` 的词条优先级**：该内容直接呈现在装备页 UI 底部，属于 UI 的一部分，统一使用游戏**繁体中文（`zh-rTW`）**书写（如 `P0 必選`、`P1 核心`、`P2 補強`、`避坑`）。

---

## 三大核心场景标准流程

### 场景 1：抄作业 / 转流派（参考 BD → 我的角色）
1. 通过 `GET http://localhost:3001/api/builds` 定位参考 BD 与目标角色 ID。
2. 在同一次 Lua 沙箱脚本中分别加载两个角色（`lab.loadBuild`），对比职业/升华、等级、核心大点与武器组天赋、技能连法、暗金与稀有装备、精魂占用及战斗配置。
3. 到 `thirdparty/PathOfBuilding-PoE2/src/` 核实玩法运转的核心机制与硬门槛（不可替代暗金、触发阈值、伤害转化顺序、精魂消耗等）。
4. 结合目标角色的等级与条件，在内存中配好可落地的技能、天赋与装备方案：
   - 实测关键属性的边际收益（如 `+1 技能等级`、暴击率、施法速度、最大护盾、抗性），作为各部位词条优先级的量化依据；
   - 必要时将核心暗金或“达标参考黄装”放入目标角色的**装备库**（`lab.importItem(rawText, { equip = false })`），方便玩家在装备页点「对比」。
5. 按 `references/gear-priority-format.md` 格式，把各部位市集选购词条优先级写入角色原生 `<Notes>`（`lab.setNotes(...)`，会直接展示在装备页最下方）。
6. 向玩家说明转流派要点、正负面代价与采购优先级；确认后通过 `PUT /api/builds/:id/xml` 写回。

### 场景 2：现有 BD 痛点诊断与迭代
常见痛点：「刷图总是死」「打不动 Boss」「刷图太慢」「CoA / 异常触发频率太低」。
1. 用 `lab` 加载目标角色，检查 `lab.summary()`、`lab.stats()` 与 `lab.calcs()`：
   - **总是死**：检查混抗与三元素抗性、物理/元素/混沌最大一击承伤、生命/护盾/护甲/闪避/格挡、回复手段及异常/晕眩风险。
   - **打不动 Boss**：检查主技能综合 DPS、单次均伤、攻速/施法速度、暴率/暴伤、命中率、Boss 战斗配置（`enemyIsBoss`）、减抗/穿透/诅咒覆盖以及低效辅助宝石。
   - **刷图太慢**：检查范围/投射物/连锁/分裂/清图辅助、移动速度、攻速/施法速度、捷/爆炸机制以及武器组 1/2 分工空间。
   - **特定触发机制（如 CoA 频率低）**：先查 `thirdparty/PathOfBuilding-PoE2/src/Data/Skills/` 与 `Modules/Calc*.lua` 核实真实公式，再检查 `lab.calcs().env` 找到真实瓶颈（能量获取、异常强度/几率、触发技能基础施法时间、精魂、冷却）。
2. 在 Lua 内存中批量试算**技能**（遍历候选辅助/主动宝石）、**天赋**（用 `lab.shortestPathTo` + `lab.snapshotPassives` 评估周边节点性价比）和**装备**（`lab.compareItem`）。
3. 分「技能 / 天赋 / 装备」给出具体改法，并明确列出**正面作用**与**负面作用 / 代价**（例如伤害提升 vs 蓝耗/移速/生存/属性要求）。
4. 确认后写回目标角色，如有换装建议则同步更新 `<Notes>` 词条优先级。

### 场景 3：低级开荒 / 跨级规划（如 Lv30 → Lv40 / Lv50）
1. 加载低等级目标角色，确认当前等级、已点天赋、职业/升华、属性与精魂余量。
2. 在内存中将等级调至目标阶段（`lab.setLevel(targetLevel)`），核对对应等级可解锁的技能宝石与属性门槛，从当前已点节点出发规划最短最优天赋路径（`lab.shortestPathTo` + 批量评估）。
3. 清晰告知玩家：
   - 接下来优先点哪些天赋节点及顺序；
   - 目标等级该解锁或替换哪些主动/辅助宝石；
   - 过渡期装备该优先抓哪些词条（需要时精简写入 `<Notes>`）。
4. 确认后将规划好的角色状态通过 `PUT /api/builds/:id/xml` 写回玩家指定的角色。

---

## 参考资料

- `references/lab-api.md`：`engine/lab.lua` 完整接口、批量试算脚本范例与 HTTP 写回命令。
- `references/gear-priority-format.md`：写入 `<Notes>` 的各部位词条优先级简洁格式（对应装备页底部卡片渲染规则）。
- `references/poe2-mechanics.md`：`thirdparty/PathOfBuilding-PoE2/src/` 中 PoE2 机制与原始数据的查阅索引。
