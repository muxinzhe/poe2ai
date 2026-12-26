# AI 协同助手手册（`.agents/skills/`）

除 Web 端角色计算平台外，`poe2ai` 内置了 3 个深度联动的 PoE2 专用 AI Skill，组成 **「调 BD → 选货 / 比价 → 做装规划」** 的完整闭环。

---

## 一、三大 Skill 能力一览

### 1. BD 协同调优（`poe2-bd-copilot`）
- **位置**：`.agents/skills/poe2-bd-copilot/`
- **适用场景**：
  - 抄作业 / 转流派（对比参考 BD 与自己角色，生成可落地的过渡方案）
  - 痛点诊断（刷图暴毙、打不动 Boss、刷图慢、触发频率低、精魂/属性/抗性异常）
  - 低级开荒与跨级规划（如 Lv30 规划到 Lv50 天赋路径与宝石解锁顺序）
  - 量化各部位词条边际权重，并将选购优先级写入角色 `<Notes>` 同步到 Web UI
- **底层依据**：在内存中通过 `./scripts/run_headless.sh` + `engine/lab.lua` 进行数十至数百次无头 PoB 实测，支持站街与实战双口径对比；经你确认后才通过 `PUT /api/builds/:id/xml` 写回并实时刷新网页。
- **怎么问**：
  - *“帮我把我的 Lv85 电法按《电球慧星法目标》调一下，优先解决刷图脆和触发慢”*
  - *“不升级的前提下，帮我看看当前天赋有没有低效点可以洗掉”*

### 2. 官方市集高级搜索与选货（`poe2-trade-search`）
- **位置**：`.agents/skills/poe2-trade-search/`
- **适用场景**：
  - 将模糊大白话需求（如“5D 以内的血盾精魂衣”“补冰抗的 30 移速护盾鞋”）转化为分层高级搜索（`And` 锁刚需 + `Weighted Sum` 算综合分 + `Count` 多选 + `Not` 排雷）
  - 限速实查官方 Trade2 在售货源，并自动将候选装送入 `engine/lab.lua` 计算相对现穿装备的真实 DPS / EHP / 四抗 / 精魂 / 属性达标变化
  - 输出候选对比表、逐件优缺点点评（空词缀潜力、腐化、金币费）与官方市集一键购买链接
- **怎么问**：
  - *“帮我给当前电法在 10D 以内挑一件提升最大的胸甲”*
  - *“搜一下 5D 以内自带 +4 全法术等级的蓝装长杖底材”*

### 3. 做装流程规划与期望成本顾问（`poe2-crafting-advisor`）
- **位置**：`.agents/skills/poe2-crafting-advisor/`
- **适用场景**：
  - **从零规划做装路线**：给定目标词缀或 BD 缺口，自动实查词缀池、真实抽卡权重、装等门槛、精髓/合金/深渊亵渎/創生之樹限定词缀，输出带失败补救分支的中文分步工艺单
  - **半成品实时救火**：直接粘贴游戏内 `Ctrl+C` 复制的装备文本，自动解析精确前后缀、Tier、词缀等级（判断削切之兆会删哪条）、空位与下一步最优操作
  - **概率与财务测算**：运行 10,000 次蒙特卡洛模拟（`craft_sim.mjs`），算出单次做成率、顺风 1 次过成本、做出 1 件的数学期望投入（含 P50 中位数 / P75 / P90 非酋预算）、次品回血净成本，并联动市集成品价裁决「自己做 vs 直接买」
- **怎么问**：
  - *“帮我做一根 +4 全法术、高法伤/额外伤、施放速度、异常状态的双手长杖，算下概率和成本”*
  - *“我刚做出这件半成品（粘贴 Ctrl+C 文本），下一步该上结晶、亵渎还是止损？”*

---

## 二、外部数据源、缓存与安全防封机制

为了既保证数据准确实时，又**绝不触发官方限流或封号风险**，各工具的外部请求均做了严格隔离与缓存控制：

| 数据源 | 调用模块 | 认证方式 | 拉取内容 | 缓存时长（Lazy TTL） | 安全与限流护栏 |
| --- | --- | --- | --- | --- | --- |
| **`poe2db.tw`** | `craft_data.mjs` | 公开只读，无账号 | 单个装备部位词缀池、真实权重、精髓/合金、深渊亵渎与創生之樹限定池 | **7 天**（`data/crafting-cache/mods-*.json`） | 按需单部位拉取，7 天内 0 请求；支持 `--refresh` 强刷，远端异常自动保留旧缓存 |
| **`poe.ninja`** | `craft_data.mjs` | 公开只读，无账号 | 当前赛季通货、预兆、精髓、深渊骨头、催化剂等实时汇率 | **60 分钟**（`data/crafting-cache/prices-*.json`） | 串行礼貌间隔，自动按赛季名隔离缓存；单分类抖动自动重试并保留旧缓存，绝不污染 |
| **`pathofexile.com/api/trade2`** | `trade_helper.mjs` | 本地官方 OAuth PKCE（`data/auth.json`） | 官方市集装备实时挂单与单件购买链接 | 无结果缓存；限速桶持久化于 `data/.trade-ratelimit.json` | 严格服从官方响应头限速桶；单次对话硬上限 ≤ 3 次搜索，严禁并发；遇 429 立即熔断改给离线链接 |
| **本地 PoB 引擎** | `engine/lab.lua`、`craft_sim.mjs` | 纯本地离线 | BD 数值模拟与 10,000 次做装蒙特卡洛计算 | 纯内存/本地磁盘 | **0 网络请求** |

> **完全不碰官方 API 的用法**：如果你希望某次搜装或做装完全不请求官方 Trade2 服务器，直接说「**别实查官方市集，给我离线搜索链接就行**」或自行报底材/成品价即可。

---

## 三、常用离线调试 CLI 速查

```bash
# 查某部位词缀池与真实权重（支持中文别名）
node .agents/skills/poe2-crafting-advisor/scripts/craft_data.mjs mods 法杖 --ilvl 82 --search "Spell Damage"

# 查某部位全部精髓 / 合金与深渊亵渎词缀
node .agents/skills/poe2-crafting-advisor/scripts/craft_data.mjs essences 戒指
node .agents/skills/poe2-crafting-advisor/scripts/craft_data.mjs desecrated 戒指

# 查当前赛季实时通货与预兆行情（--refresh 强制刷新）
node .agents/skills/poe2-crafting-advisor/scripts/craft_data.mjs prices

# 解析游戏内 Ctrl+C 复制的半成品装备
pbpaste | node .agents/skills/poe2-crafting-advisor/scripts/craft_data.mjs parse-item

# 离线查官方 Trade2 Stat ID（不发网络请求）
node .agents/skills/poe2-trade-search/scripts/trade_helper.mjs search-stats "Cast Speed" --type explicit
```
