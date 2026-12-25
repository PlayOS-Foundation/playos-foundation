#!/usr/bin/env bash
# Static checks for the Sprint 103 GitHub Pages -> public identity wiring.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SITE="$ROOT/site"
ORIGIN="https://auth.playos.dev"
fail=0
ok()  { printf 'ok   %s\n' "$*"; }
bad() { printf 'FAIL %s\n' "$*" >&2; fail=1; }

[ -f "$SITE/assets/config.js" ] && grep -qF "window.PLAYOS_PUBLIC_ORIGIN = \"$ORIGIN\"" "$SITE/assets/config.js" \
    && ok "config.js sets PLAYOS_PUBLIC_ORIGIN=$ORIGIN" \
    || bad "config.js missing or does not set $ORIGIN"

for page in index.html signup.html signin.html 404.html; do
    f="$SITE/$page"
    if ! grep -q 'assets/config.js' "$f"; then
        bad "$page does not load assets/config.js"; continue
    fi
    cfg_line="$(grep -n 'assets/config.js' "$f" | head -1 | cut -d: -f1)"
    auth_line="$(grep -n 'assets/auth.js' "$f" | head -1 | cut -d: -f1 || true)"
    if [ -n "$auth_line" ] && [ "$auth_line" -lt "$cfg_line" ]; then
        bad "$page loads auth.js before config.js"
    fi
    if [ "$page" = "signup.html" ]; then
        inline_line="$(grep -n 'PLAYOS_PUBLIC_ORIGIN' "$f" | grep -v 'config.js' | head -1 | cut -d: -f1 || true)"
        if [ -z "$inline_line" ] || [ "$inline_line" -lt "$cfg_line" ]; then
            bad "signup.html inline redirect does not use/load config.js first"
        fi
    fi
    ok "$page loads config.js before auth.js/inline redirect"
done

if grep -RIl 'playosuniverse.com/activate' "$SITE" >/dev/null 2>&1; then
    bad "site still references playosuniverse.com/activate"
else
    ok "no legacy playosuniverse.com/activate reference"
fi

grep -q 'PLAYOS_PUBLIC_ORIGIN' "$SITE/assets/auth.js" \
    && ok "auth.js honors PLAYOS_PUBLIC_ORIGIN" \
    || bad "auth.js does not reference PLAYOS_PUBLIC_ORIGIN"
if grep -q "requests to /auth/register\|/auth/register" "$SITE/assets/auth.js"; then
    ok "auth.js targets /auth/register"
else
    bad "auth.js does not target /auth/register"
fi

if command -v node >/dev/null 2>&1; then
    node --check "$SITE/assets/auth.js" && node --check "$SITE/assets/config.js" \
        && ok "JavaScript syntax valid" || bad "JavaScript syntax error"
fi

if [ "$fail" -ne 0 ]; then
    echo "public auth checks FAILED" >&2
    exit 1
fi
echo "public auth checks OK"
