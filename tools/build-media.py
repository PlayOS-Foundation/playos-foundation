#!/usr/bin/env python3
# SPDX-License-Identifier: MIT
"""Build responsive WebP derivatives for the playos.dev screenshot tour (Sprint 148).

Developer-time script; its outputs are committed. Reads the 1920x1080 PNG
screenshots under site/assets/screenshots/ and writes three WebP widths per
source (640, 1280, 1920) plus a manifest with source/derivative hashes so the
committed files can be verified without re-encoding (WebP encoder bytes differ
across Pillow/libwebp versions).

Requires Pillow with WebP support (pip install pillow; Pillow 10.2 on the build
host has webp=True, avif=False — AVIF is intentionally not emitted).

Usage:
  python3 tools/build-media.py --all      regenerate every derivative + manifest
  python3 tools/build-media.py --check    validate committed files + manifest
"""

import argparse
import hashlib
import json
import sys
from pathlib import Path

from PIL import Image, features

ROOT = Path(__file__).resolve().parent.parent
SHOTS = ROOT / "site" / "assets" / "screenshots"
MANIFEST = SHOTS / "derivatives.json"
WIDTHS = [640, 1280, 1920]
QUALITY = 82
SOURCES = [
    "profiles", "home", "library", "game-detail", "game", "store",
    "store-detail", "settings", "power", "network", "system", "account",
]


def sha256(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def derivative_name(name, width):
    return "%s-%d.webp" % (name, width)


def build_manifest():
    out = {}
    for name in SOURCES:
        src = SHOTS / (name + ".png")
        if not src.is_file():
            raise SystemExit("missing screenshot source: %s" % src)
        entry = {
            "source": {"file": src.name, "bytes": src.stat().st_size, "sha256": sha256(src)},
            "derivatives": {},
        }
        with Image.open(src) as im:
            if im.size != (1920, 1080):
                raise SystemExit("unexpected source size %s: %r" % (src.name, im.size))
            for width in WIDTHS:
                dst = SHOTS / derivative_name(name, width)
                height = round(width * im.height / im.width)
                resized = im if width == im.width else im.resize((width, height), Image.LANCZOS)
                resized.save(dst, "WEBP", quality=QUALITY, method=6)
                entry["derivatives"][str(width)] = {
                    "file": dst.name,
                    "bytes": dst.stat().st_size,
                    "sha256": sha256(dst),
                    "width": width,
                    "height": height,
                }
        out[name] = entry
    return out


def cmd_all():
    if not features.check("webp"):
        raise SystemExit("Pillow lacks WebP support; install pillow with webp")
    manifest = build_manifest()
    MANIFEST.write_text(json.dumps(manifest, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    total = sum(d["bytes"] for e in manifest.values() for d in e["derivatives"].values())
    print("wrote %d derivatives (%d bytes) + %s" % (len(SOURCES) * len(WIDTHS), total, MANIFEST.name))


def cmd_check():
    if not MANIFEST.is_file():
        raise SystemExit("missing %s (run tools/build-media.py --all)" % MANIFEST.name)
    manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
    failures = []
    if sorted(manifest.keys()) != sorted(SOURCES):
        failures.append("manifest sources differ from expected list")
    for name in SOURCES:
        entry = manifest.get(name)
        if not entry:
            failures.append("missing manifest entry for %s" % name)
            continue
        src = SHOTS / entry["source"]["file"]
        if not src.is_file():
            failures.append("missing source %s" % entry["source"]["file"])
        elif sha256(src) != entry["source"]["sha256"]:
            failures.append("%s changed since derivatives were built (rerun --all)" % src.name)
        for width in WIDTHS:
            d = entry["derivatives"].get(str(width))
            if not d:
                failures.append("missing derivative record %s-%d" % (name, width))
                continue
            path = SHOTS / d["file"]
            if not path.is_file():
                failures.append("missing derivative %s" % d["file"])
                continue
            if path.stat().st_size != d["bytes"] or sha256(path) != d["sha256"]:
                failures.append("derivative %s does not match manifest" % d["file"])
            if not features.check("webp"):
                continue
            with Image.open(path) as im:
                if im.format != "WEBP" or im.size != (d["width"], d["height"]):
                    failures.append("%s: unexpected image %s %r" % (d["file"], im.format, im.size))
    if failures:
        for f in failures:
            print("FAIL  " + f, file=sys.stderr)
        raise SystemExit(1)
    total = sum(d["bytes"] for e in manifest.values() for d in e["derivatives"].values())
    print("media derivatives OK: %d sources, %d files, %d bytes" % (len(SOURCES), len(SOURCES) * len(WIDTHS), total))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--all", action="store_true", help="regenerate derivatives + manifest")
    group.add_argument("--check", action="store_true", help="validate committed derivatives + manifest")
    args = parser.parse_args()
    if args.all:
        cmd_all()
    else:
        cmd_check()


if __name__ == "__main__":
    main()
