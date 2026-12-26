# poe2ai

Path of Exile 2 (PoE2) BD 构建库与数值计算平台，以无头模式运行 [PathOfBuilding-PoE2](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2) 作为底层计算引擎，并提供完整的 Web 前端。

## 核心功能

1. **PoE 官方 OAuth 登录与角色导入**：复用 PoB-PoE2 官方 OAuth 2.0 PKCE 流程（`client_id=pob`，本地回调 `localhost:49082-49084`），持久化保存登录 Token、自动刷新凭证，支持随时拉取与一键刷新我的角色。
2. **外部角色 / 构筑导入**：支持 `poe.ninja`（忍者网）、`pobb.in`、`maxroll.gg`、`pob.codes`、`poe2db.tw`、`pastebin`、`rentry`、`pob2://` 链接及原始 PoB 分享码/XML。
3. **多角色持久化管理**：本地持久化存储多个角色/构筑，支持搜索、切换、重命名、复制、删除及 PoE 官方角色一键同步刷新。
4. **构筑文件导入与导出到游戏**：支持导入/导出 PoB `.xml`、PoB 分享码，以及 PoE2 游戏内 BuildPlanner `.build` JSON 文件（支持浏览器下载或一键写入 PoE2 游戏 `BuildPlanner` 目录）。
5. **交互式天赋树与技能宝石视图**：HTML5 Canvas 2D 缩放/拖拽/搜索/分配天赋；技能和辅助宝石悬停详情。技能、装备、天赋统一使用本地 `zh-rTW` 翻译，有译文只显示译文、缺译显示原文；不自动抓取 `poe2db.tw`，外部查询仅在手动操作时进行。
6. **装备展示与一键导入重算 DPS**：PoE2 纸娃娃装备槽位与词缀展示，支持直接粘贴游戏内 `Ctrl+C` 复制的装备文本，一键导入装备并即时展示前后 DPS / 生命 / 能量护盾 / 抗性 / EHP 差值对比。
7. **AI 协同三件套（`.agents/skills/`）**：内置 `poe2-bd-copilot`（无头 PoB 批量试算调 BD 并写回 UI）、`poe2-trade-search`（限速官方市集高级搜装 + PoB 逐件验货对比）与 `poe2-crafting-advisor`（实查词缀权重/精髓/亵渎/創生之樹词缀池 + `poe.ninja` 实时通货行情 + 蒙特卡洛做装概率与期望成本模拟），详见 [docs/ai-skills.md](docs/ai-skills.md)。

## 目录结构

```text
.
├── AGENTS.md                 # AI Agent 协作总纲（目录边界、安全红线、Skill 路由与验证命令）
├── .agents/skills/           # 三大 PoE2 AI Skills（BD 调优 / 市集选货 / 做装工艺）
├── engine/                   # 无头 PoB-PoE2 JSON-RPC 引擎 (worker.lua) 与批量实验库 (lab.lua)
├── server/                   # Express + TypeScript 后端服务（OAuth / 导入导出 / 存储 / poe2db）
├── web/                      # React + Vite + Tailwind CSS 前端界面
├── shared/                   # 前后端共享 TypeScript 契约类型
├── scripts/                  # 本地 LuaJIT+lua-utf8 运行时安装与无头启动脚本
├── docs/                     # 架构、AI 技能手册、本地化与技能库文档
└── thirdparty/
    ├── PathOfBuilding-PoE2/  # 上游 PoE2 计算引擎（git submodule）
    ├── PoeCharm2/            # 繁体中文 zh-rTW 译文数据（git submodule）
    └── Exiled-Exchange-2/    # 物品与宝石图标数据（git submodule）
```

## 快速开始

```bash
# 1. 初始化本地无头运行时（固定版 LuaJIT 2.1 + lua-utf8）
npm run setup:runtime

# 2. 安装依赖并构建前后端
npm install
npm run setup:i18n
npm run build

# 3. 启动生产服务（同时托管前端页面与 API，访问 http://localhost:3001）
npm start
```

开发模式（双终端热更新）：

```bash
npm run dev:server   # 后端 API: http://localhost:3001
npm run dev:web      # 前端 Dev: http://localhost:5173 (自动代理 /api -> 3001)
```

验证命令：

```bash
npm run typecheck
npm run test
npm run test:localization
./scripts/run_headless.sh engine/test_worker.lua
./scripts/run_headless.sh engine/test_lab.lua
npm run audit:i18n   # 需先启动本地后端；报告写入忽略的 data/translation-audit.json
```

后端启动时自动检查并编译繁中模板包；也可运行 `npm run compile:i18n` 提前生成。技能描述保留 PoB 原始分支和数值格式化规则，装备使用上游词缀格式规则绑定，未映射内容仍保留文本回退。

### 文档索引

- [AGENTS.md](AGENTS.md)：AI Agent 协作规范、目录边界、红线与 Skill 路由
- [docs/ai-skills.md](docs/ai-skills.md)：三大 AI Skill 使用手册、缓存策略与防封限流机制
- [docs/architecture.md](docs/architecture.md)：后端、无头 Lua 引擎与通信协议架构
- [docs/localization.md](docs/localization.md)：繁中翻译规则、源数据限制与检查步骤
- [docs/skills.md](docs/skills.md)：Web 端技能宝石库与 DPS 计算器交互说明

## 致谢

本项目依托以下优秀的开源项目与社区资源构建，谨此致谢：

### PoE2 引擎与社区数据
- **[PathOfBuilding-PoE2](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2)**：提供底层无头构筑计算引擎、天赋树数据与贴图资源、词缀/技能描述规则及导入导出逻辑。
- **[PoeCharm2](https://github.com/chuanhsing/PoeCharm2)**：提供繁体中文（`zh-rTW`）技能、天赋、装备及词缀译文词典。
- **[Exiled-Exchange-2](https://github.com/Kvan7/Exiled-Exchange-2)**：提供物品与宝石图标索引数据（`items.ndjson`）。
- **[poe2db.tw](https://poe2db.tw/)**：提供按需查询的中文游戏资料、词缀权重及专属词缀池数据。
- **[poe.ninja](https://poe.ninja/poe2/economy)**：提供 PoE2 当前赛季通货、预兆、精髓与深渊材料实时行情数据。

### 无头运行时与资源处理
- **[LuaJIT](https://github.com/LuaJIT/LuaJIT)** & **[luautf8](https://github.com/starwing/luautf8)**：驱动无头 PoB-PoE2 Lua 引擎与 UTF-8 字符处理。
- **[Pillow](https://python-pillow.org/)** & **[Zstandard](https://github.com/facebook/zstd)**：用于将 PoB-PoE2 天赋树 `DDS.ZST` 贴图提取为浏览器可用的 WebP 雪碧图。

### 前后端框架与工具
- **[React](https://react.dev/)**、[Vite](https://vite.dev/)、[Tailwind CSS](https://tailwindcss.com/)、[Lucide](https://lucide.dev/)：前端界面框架、构建工具、样式系统与图标库。
- **[Express](https://expressjs.com/)**、[cors](https://github.com/expressjs/cors)、[TypeScript](https://www.typescriptlang.org/)、[tsx](https://github.com/privatenumber/tsx)：后端 API 服务、前后端共享类型约束与开发运行环境。

> *Path of Exile 2* 及其相关游戏数据与美术素材版权归 Grinding Gear Games 所有。本项目为独立社区工具，与 Grinding Gear Games 无官方关联。
