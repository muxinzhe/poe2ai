#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

# Support running from git worktrees by falling back to the primary repository root
COMMON_GIT_DIR="$(git -C "${ROOT_DIR}" rev-parse --git-common-dir 2>/dev/null || true)"
MAIN_ROOT="${ROOT_DIR}"
if [ -n "${COMMON_GIT_DIR}" ]; then
    if [[ "${COMMON_GIT_DIR}" != /* ]]; then
        COMMON_GIT_DIR="${ROOT_DIR}/${COMMON_GIT_DIR}"
    fi
    MAIN_ROOT="$(cd "${COMMON_GIT_DIR}/.." && pwd)"
fi

RUNTIME_PREFIX="${ROOT_DIR}/.runtime/local"
if [ ! -x "${RUNTIME_PREFIX}/bin/luajit" ] && [ -x "${MAIN_ROOT}/.runtime/local/bin/luajit" ]; then
    RUNTIME_PREFIX="${MAIN_ROOT}/.runtime/local"
fi

POB_SRC="${ROOT_DIR}/thirdparty/PathOfBuilding-PoE2/src"
if [ ! -f "${POB_SRC}/HeadlessWrapper.lua" ] && [ -f "${MAIN_ROOT}/thirdparty/PathOfBuilding-PoE2/src/HeadlessWrapper.lua" ]; then
    POB_SRC="${MAIN_ROOT}/thirdparty/PathOfBuilding-PoE2/src"
fi

if [ ! -x "${RUNTIME_PREFIX}/bin/luajit" ] || [ ! -f "${RUNTIME_PREFIX}/lib/lua/5.1/lua-utf8.so" ]; then
    echo "Runtime not found. Running scripts/setup_runtime.sh first..." >&2
    "${MAIN_ROOT}/scripts/setup_runtime.sh"
    RUNTIME_PREFIX="${MAIN_ROOT}/.runtime/local"
fi

if [ $# -lt 1 ]; then
    echo "Usage: $0 <lua-script> [args...]" >&2
    exit 1
fi

SCRIPT_PATH="$1"
shift
if [[ "${SCRIPT_PATH}" != /* ]]; then
    SCRIPT_PATH="${ROOT_DIR}/${SCRIPT_PATH}"
fi

cd "${POB_SRC}"
export POE2AI_ROOT="${ROOT_DIR}"
export LUA_PATH="${ROOT_DIR}/engine/?.lua;../runtime/lua/?.lua;../runtime/lua/?/init.lua;./?.lua;;"
export LUA_CPATH="${RUNTIME_PREFIX}/lib/lua/5.1/?.so;;"
exec "${RUNTIME_PREFIX}/bin/luajit" "${SCRIPT_PATH}" "$@"
