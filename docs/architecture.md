# poe2ai Architecture & Contracts

## Overview

`poe2ai` is a Path of Exile 2 (PoE2) build planner, character library, and DPS/defence calculator web application backed by headless `PathOfBuilding-PoE2` (`thirdparty/PathOfBuilding-PoE2/src/HeadlessWrapper.lua`).

```text
poe2ai/
├── shared/types.ts              # Shared TypeScript contracts (server & web)
├── engine/
│   ├── worker.lua               # Persistent PoB-PoE2 headless JSON-RPC worker (stdin/stdout NDJSON)
│   └── test_worker.lua          # Engine verification tests
├── server/                      # Express + TypeScript backend API (port 3001)
│   └── src/
│       ├── index.ts             # Express app & startup
│       ├── engine/pobClient.ts  # Child-process manager for engine/worker.lua
│       ├── services/
│       │   ├── storage.ts       # Multi-build persistent storage (data/builds.json + data/builds/*.xml)
│       │   ├── poeAuth.ts       # PoB-PoE2 OAuth 2.0 PKCE login (client_id=pob, localhost:49082-49084), token refresh & character API
│       │   ├── importers.ts     # poe.ninja / pobb.in / maxroll / pob.codes / poe2db / pastebin / rentry / PoB code / XML / .build
│       │   └── poe2db.ts        # poe2db.tw metadata/icon/description enrichment & disk cache
│       └── routes/              # REST API routes (/api/health, /api/auth, /api/builds, /api/tree, /api/poe2db, /api/gems)
├── web/                         # Vite + React + TypeScript + Tailwind frontend (port 5173, proxies /api -> 3001)
│   └── src/
│       ├── api/client.ts        # Typed HTTP client for all /api/* routes
│       ├── App.tsx              # Main app shell, state coordination, top bar & tabs
│       └── components/
│           ├── BuildSidebar.tsx        # Multi-character/build library & CRUD + PoE refresh
│           ├── ImportExportModal.tsx   # PoE OAuth login, external URL/code import, XML & .build import/export
│           ├── StatsPanel.tsx          # Live Offence/Defence/Pool/EHP stats + item diff delta preview
│           └── views/
│               ├── PassiveTreeView.tsx # Canvas 2D interactive PoE2 passive tree
│               ├── SkillsView.tsx      # Socket groups, active/support gems, poe2db enrichment
│               └── EquipmentView.tsx   # Paper-doll slots, item cards, one-click item import + DPS diff
└── thirdparty/PathOfBuilding-PoE2/     # Upstream git submodule (do NOT edit)
```

---

## 1. Engine JSON-RPC Protocol (`engine/worker.lua`)

Spawned via `./scripts/run_headless.sh engine/worker.lua` (cwd inside `thirdparty/PathOfBuilding-PoE2/src`).
- Suppresses/redirects startup `print()` / `ConPrintf` noise to `io.stderr` so `io.stdout` carries **strictly** one JSON object per line (NDJSON).
- Emits ready handshake on stdout once `HeadlessWrapper.lua` initializes:
  `{"event":"ready","treeVersion":"1_0"}`
- Request format (stdin, 1 line JSON):
  `{"id": 1, "cmd": "<command>", "params": { ... }}`
- Response format (stdout, 1 line JSON):
  `{"id": 1, "ok": true, "result": ...}` or `{"id": 1, "ok": false, "error": "..."}`

### Supported Commands
| Command | Params | Result |
|---|---|---|
| `ping` | `{}` | `{ pong: true, treeVersion }` |
| `new_build` | `{ name?, classId?, ascendClassId?, level? }` | `{ state: BuildState, xml: string }` |
| `load_xml` | `{ xml: string, name?: string }` | `{ state: BuildState, xml: string }` |
| `import_character_json` | `{ json: string, name?: string }` | `{ state: BuildState, xml: string }` |
| `import_build_file` | `{ json: string, name?: string }` | `{ state: BuildState, xml: string, warnings: string[] }` |
| `export_xml` | `{}` | `{ xml: string }` |
| `export_build_file` | `{ name?, author?, description? }` | `{ json: string, filename: string, defaultDir: string }` |
| `get_state` | `{ includeXml?: boolean }` | `BuildState` |
| `set_level` | `{ level: number }` | `{ state: BuildState, xml: string }` |
| `set_main_skill` | `{ index: number }` | `{ state: BuildState, xml: string }` |
| `toggle_passive` | `{ nodeId: number }` | `{ state: BuildState, xml: string }` |
| `import_item` | `{ rawText: string, slotName?: string, equip?: boolean }` | `{ item: ItemInfo, equippedSlot: string, state: BuildState, before: BuildStatsSummary, after: BuildStatsSummary, delta: StatDelta, xml: string }` |
| `equip_item` | `{ itemId: number, slotName?: string }` | `{ state: BuildState, xml: string }` |
| `remove_item` | `{ itemId: number }` | `{ state: BuildState, xml: string }` |
| `toggle_skill_group` | `{ index: number, enabled: boolean }` | `{ state: BuildState, xml: string }` |
| `toggle_gem` | `{ groupIndex: number, gemIndex: number, enabled: boolean }` | `{ state: BuildState, xml: string }` |
| `add_socket_group` | `{ pasteText: string }` | `{ state: BuildState, xml: string }` |
| `get_tree_data` | `{}` | `PassiveTreeData` |
| `get_gem_catalog` | `{ query?: string, limit?: number }` | `GemCatalogEntry[]` |

---

## 2. REST API Contract (`server/` <-> `web/`)

Base URL: `/api`

### Health & Metadata
- `GET /api/health` -> `{ ok: true, engineReady: boolean, treeVersion: string }`
- `GET /api/tree` -> `PassiveTreeData` (cached in memory after first fetch from worker)
- `GET /api/gems?q=<query>&limit=<n>` -> `GemCatalogEntry[]`
- `GET /api/poe2db/lookup?kind=gem|item|passive&name=<name>` -> `Poe2DbEnrichment`
- `POST /api/poe2db/batch` -> `{ items: Array<{ kind: 'gem'|'item'|'passive'; name: string }> }` -> `Record<string, Poe2DbEnrichment>`

### PoE Official OAuth & Characters
- `GET /api/auth/poe/status` -> `PoeAuthStatus`
- `POST /api/auth/poe/login` -> Starts local callback listener on `localhost:49082` (fallback `49083`/`49084`), returns `{ authorizeUrl: string, port: number }`
- `POST /api/auth/poe/logout` -> Clears persisted tokens, returns `{ ok: true }`
- `POST /api/auth/poe/refresh` -> Forces token refresh using persisted `refresh_token`, returns `PoeAuthStatus`
- `GET /api/auth/poe/characters?realm=poe2` -> `{ characters: PoeCharacterSummary[] }`
- `POST /api/auth/poe/import` -> `{ characterName: string, realm?: string, existingBuildId?: string }` -> `StoredBuildDetail` (imports or refreshes character in place!)

### Builds / Character Library (Multi-Character Storage)
- `GET /api/builds` -> `{ builds: StoredBuildMeta[] }`
- `POST /api/builds` -> `{ name?: string, classId?: number, level?: number }` -> `StoredBuildDetail`
- `GET /api/builds/:id` -> `StoredBuildDetail`
- `PATCH /api/builds/:id` -> `{ name?, notes?, tags? }` -> `StoredBuildMeta`
- `DELETE /api/builds/:id` -> `{ ok: true }`
- `POST /api/builds/:id/duplicate` -> `StoredBuildDetail`
- `POST /api/builds/:id/refresh-poe` -> Refreshes a PoE OAuth-imported build from official API -> `StoredBuildDetail`

### Imports & Exports
- `POST /api/builds/import/url` -> `{ url: string, name?: string }` -> `StoredBuildDetail` (supports poe.ninja, pobb.in, maxroll, pob.codes, poe2db, pastebin, rentry, `pob2://`)
- `POST /api/builds/import/code` -> `{ code: string, name?: string }` -> `StoredBuildDetail` (PoB base64+zlib code or raw XML)
- `POST /api/builds/import/build-file` -> `{ content: string, name?: string }` -> `StoredBuildDetail & { warnings: string[] }` (PoE2 in-game `.build` JSON)
- `GET /api/builds/:id/export/xml` -> `{ xml: string, filename: string }`
- `GET /api/builds/:id/export/code` -> `{ code: string }`
- `POST /api/builds/:id/export/build-file` -> `{ author?, description?, saveToGameDir?: boolean, targetPath?: string }` -> `{ json: string, filename: string, defaultDir: string, savedPath?: string }`

### Build Mutations & Recalculation
- `POST /api/builds/:id/level` -> `{ level: number }` -> `StoredBuildDetail`
- `POST /api/builds/:id/main-skill` -> `{ index: number }` -> `StoredBuildDetail`
- `POST /api/builds/:id/passives/toggle` -> `{ nodeId: number }` -> `StoredBuildDetail`
- `POST /api/builds/:id/skills/toggle-group` -> `{ index: number, enabled: boolean }` -> `StoredBuildDetail`
- `POST /api/builds/:id/skills/toggle-gem` -> `{ groupIndex: number, gemIndex: number, enabled: boolean }` -> `StoredBuildDetail`
- `POST /api/builds/:id/skills/add` -> `{ pasteText: string }` -> `StoredBuildDetail`
- `POST /api/builds/:id/items/import` -> `{ rawText: string, slotName?: string, equip?: boolean }` -> `ImportItemResult & { build: StoredBuildDetail }`
- `POST /api/builds/:id/items/equip` -> `{ itemId: number, slotName?: string }` -> `StoredBuildDetail`
- `DELETE /api/builds/:id/items/:itemId` -> `StoredBuildDetail`
