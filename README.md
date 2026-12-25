# poe2ai

Path of Exile 2 (PoE2) build (BD) library powered by [PathOfBuilding-PoE2](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2) running in headless mode (without UI).

## Directory Structure

```text
.
├── scripts/
│   ├── setup_runtime.sh      # Build pinned LuaJIT + lua-utf8 into .runtime/
│   ├── run_headless.sh       # Run a Lua script against PoB-PoE2 headless environment
│   └── verify_headless.lua   # End-to-end verification of headless calculations & XML roundtrip
└── thirdparty/
    └── PathOfBuilding-PoE2/  # Upstream PoE2 calculation engine (git submodule)
```

## Headless Runtime Notes

`thirdparty/PathOfBuilding-PoE2/src/HeadlessWrapper.lua` provides the headless entry point (stubbing out `SimpleGraphic` UI APIs via `_SimpleGraphic.def.lua`).

Two runtime requirements discovered during setup:
1. **LuaJIT version**: PoB-PoE2 uses compound assignment operators (`+=`, `-=`), which require a recent LuaJIT 2.1 build (pinned to commit `2460b3ff93a1c955de3d62cfc825de7d68dc272e`, matching upstream's `Dockerfile`). Older system/Homebrew LuaJIT builds fail to parse `Modules/Main.lua`.
2. **`lua-utf8` (`0.1.6`)**: Required by `Modules/Common.lua` and `Classes/EditControl.lua`.

## Quick Start

```bash
# 1. Build local headless LuaJIT + lua-utf8 runtime into .runtime/
./scripts/setup_runtime.sh

# 2. Verify PoB-PoE2 headless mode end-to-end
./scripts/run_headless.sh scripts/verify_headless.lua
```
