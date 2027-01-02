#!/usr/bin/env bash
# SPDX-License-Identifier: MIT
# Design-token drift check for the playos.dev website (Sprint 143).
#
# Verifies that:
#   1. site/assets/tokens.css exists and its SHA-256 matches the pinned
#      TOKENS_SHA256 constant (byte-identical to playos-marketplace's vendored
#      copy, checked here too when the sibling checkout is present);
#   2. every required token name is declared in tokens.css;
#   3. no other stylesheet under site/assets/ re-declares a canonical token;
#   4. the shared component class contract exists in style.css (and portal.css
#      when the marketplace tree is present).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SITE="$ROOT/site"
TOKENS="$SITE/assets/tokens.css"
TOKENS_SHA256="13e4725bcdc1fec406fdab8783e1791cac46f77fd7546a567c0f8e77e175d991"
MARKET="$ROOT/../playos-marketplace/web/assets"
fail=0
ok()  { printf 'ok   %s\n' "$*"; }
bad() { printf 'FAIL %s\n' "$*" >&2; fail=1; }

if [ ! -f "$TOKENS" ]; then
    bad "missing site/assets/tokens.css"
else
    actual="$(sha256sum "$TOKENS" | awk '{print $1}')"
    if [ "$actual" = "$TOKENS_SHA256" ]; then
        ok "tokens.css matches pinned SHA-256"
    else
        bad "tokens.css hash $actual does not match TOKENS_SHA256=$TOKENS_SHA256 (update the pin after editing tokens)"
    fi
    if [ -f "$MARKET/tokens.css" ]; then
        if cmp -s "$TOKENS" "$MARKET/tokens.css"; then
            ok "playos-marketplace/web/assets/tokens.css is byte-identical"
        else
            bad "playos-marketplace/web/assets/tokens.css differs from the canonical tokens.css"
        fi
    fi
fi

if ! python3 - "$SITE" "$ROOT" <<'PY'
import re
import sys
from pathlib import Path

site = Path(sys.argv[1])
root = Path(sys.argv[2])
assets = site / "assets"
tokens_path = assets / "tokens.css"
style_path = assets / "style.css"
portal_path = root.parent / "playos-marketplace" / "web" / "assets" / "portal.css"

REQUIRED_TOKENS = """
--bg --bg-soft --bg-start --bg-deep --surface --surface-2 --border --border-strong
--text --muted --faint --accent --accent-strong --accent2 --accent3 --accent-dim
--accent-glow --accent-grad --on-accent
--ok --warn --info --danger --violet --cyan-soft --cyan-bright --code-text
--maxw --radius --card-radius
--space-1 --space-2 --space-3 --space-4 --space-5 --space-6
--font-display --font-sans --font-mono --display --sans --mono
--motion-instant --motion-fast --motion-base --motion-slow --motion-slower
--motion-reveal --motion-shimmer --ease-out --ease-reveal
""".split()

REQUIRED_CLASSES = """
skip-link sr-only wrap nav nav-inner brand brand-name brand-sub nav-links
nav-cta btn btn-primary btn-ghost eyebrow section-kicker hero pill badge
footer-grid footer-col footer-bottom footer-brand
""".split()

def strip_comments(text):
    return re.sub(r"/\*.*?\*/", "", text, flags=re.S)

errors = []
if not tokens_path.is_file():
    errors.append("missing " + str(tokens_path))
    tokens_css = ""
else:
    tokens_css = strip_comments(tokens_path.read_text(encoding="utf-8"))
declared = set(re.findall(r"(--[a-zA-Z0-9-]+)\s*:", tokens_css))
missing = [name for name in REQUIRED_TOKENS if name not in declared]
if missing:
    errors.append("tokens.css missing token declarations: " + " ".join(missing))

for css_file in sorted(assets.glob("*.css")):
    if css_file == tokens_path:
        continue
    body = strip_comments(css_file.read_text(encoding="utf-8"))
    offenders = sorted(set(re.findall(r"(--[a-zA-Z0-9-]+)\s*:", body)) & set(REQUIRED_TOKENS))
    if offenders:
        errors.append("%s re-declares canonical tokens: %s" % (css_file.name, " ".join(offenders)))

def check_classes(css_file, label):
    if not css_file.is_file():
        return
    body = strip_comments(css_file.read_text(encoding="utf-8"))
    missing_cls = []
    for name in REQUIRED_CLASSES:
        if not re.search(r"\." + re.escape(name) + r"(?![\w-])", body):
            missing_cls.append("." + name)
    if missing_cls:
        errors.append("%s missing shared classes: %s" % (label, " ".join(missing_cls)))

check_classes(style_path, "style.css")
check_classes(portal_path, "portal.css")

if errors:
    for err in errors:
        print("FAIL " + err, file=sys.stderr)
    sys.exit(1)
print("ok   required tokens declared (%d)" % len(REQUIRED_TOKENS))
print("ok   no canonical token re-declared outside tokens.css")
if portal_path.is_file():
    print("ok   shared component classes present in style.css and portal.css")
else:
    print("ok   shared component classes present in style.css (portal.css not in workspace)")
PY
then
    fail=1
fi

if [ "$fail" -ne 0 ]; then
    echo "web token checks FAILED" >&2
    exit 1
fi
echo "web token checks OK"
