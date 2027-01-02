#!/usr/bin/env python3
# SPDX-License-Identifier: MIT
"""Build WOFF2 web-font subsets for the PlayOS web surfaces (Sprint 143).

Developer-time script; its outputs (the .woff2 files) are committed. It reads
the TTF sources next to each web surface's fonts directory and writes a
Latin/subset WOFF2 next to them (same faces, deterministic bytes):

  playos-foundation/site/assets/fonts/
  playos-marketplace/web/assets/fonts/
  playos-cloud/identity/keycloak/themes/playos/login/resources/fonts/  (five faces, no Mono)

Requires `fonttools` and `brotli` (pip install fonttools brotli).

Usage:
  python3 tools/build-fonts.py --all      regenerate every WOFF2 output
  python3 tools/build-fonts.py --check    validate committed WOFF2 files + coverage
"""

import argparse
import logging
import sys
from pathlib import Path

from fontTools.ttLib import TTFont
from fontTools.subset import Options, Subsetter

# Subsetting drops the (unused) meta table; keep the CLI output quiet.
logging.getLogger("fontTools.subset").setLevel(logging.ERROR)

ROOT = Path(__file__).resolve().parent.parent
WORKSPACE = ROOT.parent

FACES = [
    "SpaceGrotesk-SemiBold",
    "SpaceGrotesk-Bold",
    "IBMPlexSans-Regular",
    "IBMPlexSans-Medium",
    "IBMPlexSans-SemiBold",
    "IBMPlexMono-Regular",
]
KEYCLOAK_SKIP = {"IBMPlexMono-Regular"}

TARGETS = [
    ROOT / "site" / "assets" / "fonts",
    WORKSPACE / "playos-marketplace" / "web" / "assets" / "fonts",
    WORKSPACE / "playos-cloud" / "identity" / "keycloak" / "themes" / "playos" / "login" / "resources" / "fonts",
]

# ASCII + Latin-1 + general punctuation/dashes/quotes + arrows + Euro + approx + refresh + check.
SUBSET_UNICODES = "U+0020-007E,U+00A0-00FF,U+2010-2027,U+2030-205E,U+2190-2193,U+20AC,U+2248,U+21BB,U+2713"


def parse_unicodes(spec):
    points = set()
    for part in spec.split(","):
        part = part.strip()
        if not part:
            continue
        if not part.upper().startswith("U+"):
            raise ValueError("invalid unicode range: " + part)
        body = part[2:]
        if "-" in body:
            lo, hi = body.split("-", 1)
            points.update(range(int(lo, 16), int(hi, 16) + 1))
        else:
            points.add(int(body, 16))
    return points


SUBSET_POINTS = parse_unicodes(SUBSET_UNICODES)


def cmap_points(font):
    points = set()
    for table in font["cmap"].tables:
        points |= set(table.cmap.keys())
    return points


def faces_for(directory):
    if "keycloak" in str(directory):
        return [face for face in FACES if face not in KEYCLOAK_SKIP]
    return list(FACES)


def subset_face(src, dst):
    font = TTFont(str(src))
    options = Options()
    options.flavor = "woff2"
    options.layout_features = ["*"]
    options.name_IDs = ["*"]
    options.name_legacy = True
    options.notdef_outline = True
    options.recalc_bounds = True
    options.recalc_timestamp = False
    subsetter = Subsetter(options=options)
    subsetter.populate(unicodes=SUBSET_POINTS)
    subsetter.subset(font)
    font.flavor = "woff2"
    font.recalcTimestamp = False
    font.save(str(dst))


def cmd_all():
    failures = 0
    for directory in TARGETS:
        if not directory.is_dir():
            print("skip  %s (not present)" % directory)
            continue
        for face in faces_for(directory):
            src = directory / (face + ".ttf")
            dst = directory / (face + ".woff2")
            if not src.is_file():
                print("FAIL  missing source TTF: %s" % src, file=sys.stderr)
                failures += 1
                continue
            subset_face(src, dst)
            print("wrote %s (%d B)" % (dst.relative_to(WORKSPACE), dst.stat().st_size))
    return 1 if failures else 0


def cmd_check():
    failures = 0
    for directory in TARGETS:
        if not directory.is_dir():
            print("skip  %s (not present)" % directory)
            continue
        for face in faces_for(directory):
            src = directory / (face + ".ttf")
            dst = directory / (face + ".woff2")
            where = dst.relative_to(WORKSPACE)
            if not dst.is_file():
                print("FAIL  missing WOFF2: %s" % where, file=sys.stderr)
                failures += 1
                continue
            try:
                woff = TTFont(str(dst))
            except Exception as exc:  # noqa: BLE001 - report any parse failure
                print("FAIL  %s does not parse: %s" % (where, exc), file=sys.stderr)
                failures += 1
                continue
            if woff.flavor != "woff2":
                print("FAIL  %s is not WOFF2" % where, file=sys.stderr)
                failures += 1
                continue
            covered = cmap_points(woff)
            ascii_points = set(range(0x20, 0x7F))
            missing_ascii = ascii_points - covered
            if missing_ascii:
                print("FAIL  %s misses ASCII codepoints: %s" % (where, sorted(missing_ascii)), file=sys.stderr)
                failures += 1
                continue
            if src.is_file():
                required = cmap_points(TTFont(str(src))) & SUBSET_POINTS
                missing = required - covered
                if missing:
                    print(
                        "FAIL  %s missing %d subset codepoints from source (e.g. U+%04X)"
                        % (where, len(missing), sorted(missing)[0]),
                        file=sys.stderr,
                    )
                    failures += 1
                    continue
            else:
                print("warn  %s: no source TTF to compare coverage" % where)
            print("ok    %s (%d glyph codepoints)" % (where, len(covered)))
    return 1 if failures else 0


def main(argv=None):
    parser = argparse.ArgumentParser(description="Build and validate PlayOS WOFF2 web-font subsets.")
    parser.add_argument("--all", action="store_true", help="regenerate every committed WOFF2 output")
    parser.add_argument("--check", action="store_true", help="validate committed WOFF2 files and coverage")
    args = parser.parse_args(argv)
    if not args.all and not args.check:
        parser.print_help()
        return 1
    rc = 0
    if args.all:
        rc |= cmd_all()
    if args.check:
        rc |= cmd_check()
    return rc


if __name__ == "__main__":
    sys.exit(main())
