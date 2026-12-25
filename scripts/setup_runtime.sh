#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
RUNTIME_DIR="${ROOT_DIR}/.runtime"
BUILD_DIR="${RUNTIME_DIR}/build"
PREFIX="${RUNTIME_DIR}/local"

# Must match thirdparty/PathOfBuilding-PoE2/Dockerfile (includes LuaJIT v3.0 compound assignment backport)
LUAJIT_COMMIT="2460b3ff93a1c955de3d62cfc825de7d68dc272e"
LUAUTF8_TAG="0.1.6"

mkdir -p "${BUILD_DIR}" "${PREFIX}"

# 1. Build LuaJIT
if [ ! -x "${PREFIX}/bin/luajit" ]; then
    echo "==> Building LuaJIT (${LUAJIT_COMMIT})..."
    rm -rf "${BUILD_DIR}/LuaJIT"
    git clone --filter=blob:none https://github.com/LuaJIT/LuaJIT.git "${BUILD_DIR}/LuaJIT"
    git -C "${BUILD_DIR}/LuaJIT" checkout "${LUAJIT_COMMIT}"

    MAKE_ARGS=()
    if [ "$(uname -s)" = "Darwin" ]; then
        MACOS_VER="$(sw_vers -productVersion | awk -F. '{print $1 "." $2}')"
        MAKE_ARGS+=("MACOSX_DEPLOYMENT_TARGET=${MACOS_VER}")
    fi

    make -C "${BUILD_DIR}/LuaJIT" -j"$(getconf _NPROCESSORS_ONLN 2>/dev/null || sysctl -n hw.ncpu)" "${MAKE_ARGS[@]}" PREFIX="${PREFIX}"
    make -C "${BUILD_DIR}/LuaJIT" install PREFIX="${PREFIX}"
fi

# 2. Build lua-utf8 C module
LUA_CPATH_DIR="${PREFIX}/lib/lua/5.1"
mkdir -p "${LUA_CPATH_DIR}"
if [ ! -f "${LUA_CPATH_DIR}/lua-utf8.so" ]; then
    echo "==> Building lua-utf8 (${LUAUTF8_TAG})..."
    rm -rf "${BUILD_DIR}/luautf8"
    git clone --depth 1 --branch "${LUAUTF8_TAG}" https://github.com/starwing/luautf8.git "${BUILD_DIR}/luautf8"

    INC_DIR="${PREFIX}/include/luajit-2.1"
    if [ "$(uname -s)" = "Darwin" ]; then
        cc -O2 -fPIC -bundle -undefined dynamic_lookup \
            -I"${INC_DIR}" \
            "${BUILD_DIR}/luautf8/lutf8lib.c" \
            -o "${LUA_CPATH_DIR}/lua-utf8.so"
    else
        cc -O2 -fPIC -shared \
            -I"${INC_DIR}" \
            "${BUILD_DIR}/luautf8/lutf8lib.c" \
            -o "${LUA_CPATH_DIR}/lua-utf8.so"
    fi
fi

echo "==> Runtime ready:"
"${PREFIX}/bin/luajit" -v
echo "    lua-utf8: ${LUA_CPATH_DIR}/lua-utf8.so"
