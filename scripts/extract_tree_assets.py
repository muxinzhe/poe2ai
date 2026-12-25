#!/usr/bin/env python3
"""
Extract PathOfBuilding-PoE2 passive tree DDS.ZST texture arrays into browser-ready
WebP sprite sheets + manifest.json under data/tree-assets/<version>/.

Idempotent: skips work if tree.json SHA-256 matches the existing manifest.
"""
import hashlib
import io
import json
import math
import os
import struct
import subprocess
import sys
from pathlib import Path
from PIL import Image

TILE_SIZE = 64
GRID_COLS = 32


def file_sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def decode_dds_zst_slices(dds_zst_path: Path) -> list[Image.Image]:
    raw = subprocess.check_output(["zstd", "-dc", str(dds_zst_path)])
    if raw[:4] != b"DDS ":
        raise ValueError(f"Not a DDS file: {dds_zst_path}")

    _, _, h, w, _, _, mipmaps = struct.unpack_from("<7I", raw, 4)
    fourcc = raw[84:88]
    if fourcc == b"DX10":
        dxgi, _, _, array_size, _ = struct.unpack_from("<5I", raw, 128)
        header_len = 148
    else:
        dxgi = 0
        array_size = 1
        header_len = 128

    # Bytes per 4x4 block (0 = uncompressed RGBA)
    if dxgi in (71, 72):  # BC1
        block_bytes = 8
    elif dxgi in (74, 75, 77, 78, 83, 84, 98, 99):  # BC2/BC3/BC5/BC7
        block_bytes = 16
    elif fourcc == b"DXT1":
        block_bytes = 8
    elif fourcc in (b"DXT3", b"DXT5"):
        block_bytes = 16
    else:
        block_bytes = 0

    def mip_size(mw: int, mh: int) -> int:
        if block_bytes:
            return max(1, (mw + 3) // 4) * max(1, (mh + 3) // 4) * block_bytes
        return mw * mh * 4

    mip_count = max(1, mipmaps)
    slice_size = 0
    mw, mh = w, h
    for _ in range(mip_count):
        slice_size += mip_size(mw, mh)
        mw = max(1, mw // 2)
        mh = max(1, mh // 2)
    mip0_size = mip_size(w, h)

    # Single-slice, single-mipmap header template for PIL
    base_hdr = bytearray(raw[:header_len])
    struct.pack_into("<I", base_hdr, 28, 1)  # mipMapCount = 1
    if header_len == 148:
        struct.pack_into("<I", base_hdr, 140, 1)  # arraySize = 1
    hdr_bytes = bytes(base_hdr)

    images: list[Image.Image] = []
    for idx in range(max(1, array_size)):
        offset = header_len + idx * slice_size
        slice_data = raw[offset : offset + mip0_size]
        im = Image.open(io.BytesIO(hdr_bytes + slice_data))
        im.load()
        images.append(im.convert("RGBA"))
    return images


def extract_version(tree_dir: Path, out_dir: Path, force: bool = False) -> None:
    tree_json_path = tree_dir / "tree.json"
    if not tree_json_path.is_file():
        return

    src_hash = file_sha256(tree_json_path)
    manifest_path = out_dir / "manifest.json"
    if not force and manifest_path.is_file():
        try:
            existing = json.loads(manifest_path.read_text("utf-8"))
            if existing.get("sourceHash") == src_hash and (out_dir / "active.webp").is_file() and (out_dir / "inactive.webp").is_file():
                print(f"[tree-assets] {tree_dir.name} already up to date ({len(existing.get('icons', {}))} icons)")
                return
        except Exception:
            pass

    print(f"[tree-assets] Extracting passive tree icons for version '{tree_dir.name}'...")
    tree = json.loads(tree_json_path.read_text("utf-8"))
    dds_coords: dict = tree.get("ddsCoords", {})

    # Collect active & inactive skill icon files
    active_files = sorted(k for k in dds_coords.keys() if k.startswith("skills_"))
    inactive_files = sorted(k for k in dds_coords.keys() if k.startswith("skills-disabled_"))

    def load_icon_map(file_list: list[str]) -> dict[str, Image.Image]:
        result: dict[str, Image.Image] = {}
        for fname in file_list:
            fpath = tree_dir / fname
            if not fpath.is_file():
                continue
            slices = decode_dds_zst_slices(fpath)
            mapping = dds_coords.get(fname, {})
            for icon_path, coord in mapping.items():
                if isinstance(coord, int):
                    idx = coord - 1
                    if 0 <= idx < len(slices):
                        im = slices[idx]
                    else:
                        continue
                elif isinstance(coord, list) and len(coord) >= 5:
                    cx, cy, cw, ch, cidx = coord[:5]
                    idx = int(cidx) - 1
                    if 0 <= idx < len(slices):
                        im = slices[idx].crop((int(cx), int(cy), int(cx) + int(cw), int(cy) + int(ch)))
                    else:
                        continue
                else:
                    continue

                if im.size != (TILE_SIZE, TILE_SIZE):
                    im = im.resize((TILE_SIZE, TILE_SIZE), Image.Resampling.LANCZOS)
                result[icon_path] = im
                result[icon_path.lower()] = im
        return result

    active_icons = load_icon_map(active_files)
    inactive_icons = load_icon_map(inactive_files)

    # Deduplicate canonical icon paths (preserving original case keys from tree nodes)
    canonical_paths: list[str] = []
    seen_lower: set[str] = set()
    for node in tree.get("nodes", {}).values():
        icon = node.get("icon")
        if not icon:
            continue
        low = icon.lower()
        if low in seen_lower:
            continue
        if icon in active_icons or low in active_icons or icon in inactive_icons or low in inactive_icons:
            seen_lower.add(low)
            canonical_paths.append(icon)

    canonical_paths.sort()
    count = len(canonical_paths)
    cols = GRID_COLS
    rows = max(1, math.ceil(count / cols))

    active_sheet = Image.new("RGBA", (cols * TILE_SIZE, rows * TILE_SIZE), (0, 0, 0, 0))
    inactive_sheet = Image.new("RGBA", (cols * TILE_SIZE, rows * TILE_SIZE), (0, 0, 0, 0))
    coords_out: dict[str, list[int]] = {}

    for i, icon_path in enumerate(canonical_paths):
        gx = (i % cols) * TILE_SIZE
        gy = (i // cols) * TILE_SIZE
        low = icon_path.lower()
        act_im = active_icons.get(icon_path) or active_icons.get(low)
        inact_im = inactive_icons.get(icon_path) or inactive_icons.get(low) or act_im
        if act_im is None:
            act_im = inact_im
        if act_im is not None:
            active_sheet.paste(act_im, (gx, gy))
        if inact_im is not None:
            inactive_sheet.paste(inact_im, (gx, gy))
        # Store [x, y] (all tiles are TILE_SIZE x TILE_SIZE)
        coords_out[icon_path] = [gx, gy]

    out_dir.mkdir(parents=True, exist_ok=True)
    active_sheet.save(out_dir / "active.webp", format="WEBP", quality=86, method=4)
    inactive_sheet.save(out_dir / "inactive.webp", format="WEBP", quality=82, method=4)

    manifest = {
        "version": tree_dir.name,
        "sourceHash": src_hash,
        "tileSize": TILE_SIZE,
        "activeSheet": "active.webp",
        "inactiveSheet": "inactive.webp",
        "icons": coords_out,
    }
    manifest_path.write_text(json.dumps(manifest, separators=(",", ":")), encoding="utf-8")
    act_kb = (out_dir / "active.webp").stat().st_size // 1024
    inact_kb = (out_dir / "inactive.webp").stat().st_size // 1024
    print(f"[tree-assets] Done: {count} icons -> active.webp ({act_kb} KB), inactive.webp ({inact_kb} KB)")


def main() -> None:
    root = Path(__file__).resolve().parent.parent
    tree_root = root / "thirdparty" / "PathOfBuilding-PoE2" / "src" / "TreeData"
    out_root = root / "data" / "tree-assets"
    force = "--force" in sys.argv

    # Auto-detect latest version directory containing tree.json (or specific version arg)
    explicit = [a for a in sys.argv[1:] if not a.startswith("-")]
    if explicit:
        versions = [tree_root / v for v in explicit]
    else:
        candidates = [p for p in tree_root.iterdir() if p.is_dir() and (p / "tree.json").is_file()]
        candidates.sort(key=lambda p: [int(x) if x.isdigit() else x for x in p.name.split("_")])
        versions = candidates[-1:] if candidates else []

    if not versions:
        print("[tree-assets] No TreeData/<version>/tree.json found.", file=sys.stderr)
        sys.exit(1)

    for vdir in versions:
        extract_version(vdir, out_root / vdir.name, force=force)


if __name__ == "__main__":
    main()
