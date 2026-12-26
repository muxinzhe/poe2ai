# AGENTS.md

## Task Modes & Boundaries

- **PoE2 gameplay/analysis tasks** (BD tuning, trade search, crafting plans): follow the matching skill under `.agents/skills/` (`poe2-bd-copilot`, `poe2-trade-search`, `poe2-crafting-advisor`). Do **not** modify application source code (`engine/`, `server/`, `web/`, `shared/`).
- **Engineering tasks** (features, bug fixes, refactors): edit source code and run the matching verification commands below before reporting done.
- **Read-only upstream submodules**: never edit `thirdparty/*` (`PathOfBuilding-PoE2`, `PoeCharm2`, `Exiled-Exchange-2`); use them only as read-only game data / translation references.
- **Ignored runtime directories**: never commit or hand-clean user data in `data/`, `.runtime/`, or `.tmp/`.

## Hard Safety & Data Rules

- **Never hand-edit `data/builds/*.xml` or `data/builds.json`**: `server/` owns build persistence, constant `engine/worker.lua` validation, and SSE UI sync. Any build mutation must go through the backend HTTP API (`http://localhost:3001/api/builds/:id/xml` or mutation endpoints).
- **Never expose `data/auth.json`**: it stores the user's official PoE OAuth token. Never print, log, transmit, or commit it.
- **Always run Lua via `./scripts/run_headless.sh`**: never invoke system `lua`/`luajit` directly; the repo relies on pinned LuaJIT 2.1 + `lua-utf8` in `.runtime/`.
- **Respect official Trade2 rate limits**: only access `pathofexile.com/api/trade2` through `.agents/skills/poe2-trade-search/scripts/trade_helper.mjs`; never bypass its rate-limit state or run concurrent/bulk queries.
- **Never guess PoE2 numbers or mechanics**: verify calculations via `engine/lab.lua` and game/mod data via `thirdparty/PathOfBuilding-PoE2/src/` or `.agents/skills/poe2-crafting-advisor/scripts/craft_data.mjs`. Do not carry over PoE1 assumptions.
- **Scratch files**: place temporary scripts/JSON under `/tmp/` and delete them when finished.

## Engineering Conventions

- **Stack**: Node ESM + TypeScript npm workspaces (`server/`, `web/`) sharing types in `shared/`; Lua headless PoB engine in `engine/`.
- **Ports**: backend `http://localhost:3001` (`npm run dev:server`), frontend `http://localhost:5173` (`npm run dev:web`, proxies `/api -> 3001`).
- **UI localization policy**: display Chinese-only (`zh-rTW`) whenever a translation exists, falling back to English only when untranslated (see `shared/gemPresentation.ts`, `docs/localization.md`). Never auto-fetch `poe2db.tw` in background UI renders; external lookups must be user-triggered.
- **Commits**: use Conventional Commits (`feat(ui): ...`, `fix(skill): ...`, `docs: ...`).

## Language Policy

- Communicate analysis, workflows, and tables in **Simplified Chinese**.
- Use **official in-game Chinese names** for PoE2 currencies, omens, essences, bases, skills, and affixes (verified against `data/localization/zh-rTW.json`, `thirdparty/PoeCharm2/`, or `poe2db.tw/tw/`); avoid mixed Chinese-English prose unless the user asks for English names.
- Text written to build `<Notes>` (rendered in the web UI) uses **Traditional Chinese (`zh-rTW`)**.

## Verification Commands

Run the commands covering your changes before finishing:

| Changed area | Commands |
| --- | --- |
| `server/`, `web/`, `shared/` | `npm run typecheck` && `npm run test` && `npm run build` |
| `engine/` (worker / lab) | `./scripts/run_headless.sh engine/test_worker.lua` && `./scripts/run_headless.sh engine/test_lab.lua` |
| Localization / `scripts/*i18n*` | `npm run test:localization` |
| `.agents/skills/*/scripts/` | Run the modified CLI command(s) end-to-end against real/sample inputs |
