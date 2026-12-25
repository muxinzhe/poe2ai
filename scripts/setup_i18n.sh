#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TARGET_DIR="${ROOT_DIR}/thirdparty/PoeCharm2"
REPO_URL="https://github.com/chuanhsing/PoeCharm2.git"

if [ ! -d "${TARGET_DIR}/.git" ] && [ ! -f "${TARGET_DIR}/.git" ]; then
  echo "==> Cloning chuanhsing/PoeCharm2 (sparse zh-rTW only)..."
  git clone --filter=blob:none --no-checkout --depth 1 "${REPO_URL}" "${TARGET_DIR}"
fi

git -C "${TARGET_DIR}" sparse-checkout set --no-cone '/Data/Translate/zh-rTW/**'

if [ "${1:-}" = "--pull" ]; then
  echo "==> Pulling latest zh-rTW translations from upstream..."
  git -C "${TARGET_DIR}" pull --ff-only origin main
else
  git -C "${TARGET_DIR}" checkout
fi

echo "==> Traditional Chinese (zh-rTW) translation pack ready:"
git -C "${TARGET_DIR}" log -1 --oneline
ls -1 "${TARGET_DIR}/Data/Translate/zh-rTW" | wc -l | awk '{print "    CSV files: " $1}'
