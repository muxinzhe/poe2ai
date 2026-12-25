#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

echo "==> 1/5 Updating thirdparty/PathOfBuilding-PoE2..."
git -C "${ROOT_DIR}/thirdparty/PathOfBuilding-PoE2" pull --ff-only || true

echo "==> 2/5 Updating thirdparty/PoeCharm2 (sparse zh-rTW)..."
"${ROOT_DIR}/scripts/setup_i18n.sh" --pull

echo "==> 3/5 Updating thirdparty/Exiled-Exchange-2 (sparse items.ndjson)..."
EE2_DIR="${ROOT_DIR}/thirdparty/Exiled-Exchange-2"
if [ ! -d "${EE2_DIR}/.git" ] && [ ! -f "${EE2_DIR}/.git" ]; then
  git clone --filter=blob:none --no-checkout --depth 1 https://github.com/Kvan7/Exiled-Exchange-2.git "${EE2_DIR}"
fi
git -C "${EE2_DIR}" sparse-checkout set --no-cone '/renderer/public/data/en/items.ndjson'
git -C "${EE2_DIR}" pull --ff-only origin master || git -C "${EE2_DIR}" checkout

echo "==> 4/5 Extracting passive tree WebP icon sprites (skipped if unchanged)..."
python3 "${ROOT_DIR}/scripts/extract_tree_assets.py"

echo "==> 5/5 Compiling version-bound localization templates..."
npm --prefix "${ROOT_DIR}" run compile:i18n

echo "==> Local data assets generated. Restart the backend to load the new snapshots, then run npm run audit:i18n."
