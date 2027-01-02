#!/usr/bin/env bash
# SPDX-License-Identifier: MIT
# Static checks for the playos.dev -> PlayOSUniverse identity wiring.
# Sprint 103; updated in Sprint 141 (shared auth-redirect.js, config.js on every page,
# no dead "not live yet" copy, syntax checks for every shipped script).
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

# Every page must load config.js and any auth-related script must come after it.
shopt -s nullglob
pages=("$SITE"/*.html)
if [ "${#pages[@]}" -eq 0 ]; then
    bad "no HTML pages found in site/"
fi
for f in "${pages[@]}"; do
    page="$(basename "$f")"
    if ! grep -q 'assets/config.js' "$f"; then
        bad "$page does not load assets/config.js"; continue
    fi
    cfg_line="$(grep -n 'assets/config.js' "$f" | head -1 | cut -d: -f1)"
    for script in assets/auth.js assets/auth-redirect.js; do
        line="$(grep -n "$script" "$f" | head -1 | cut -d: -f1 || true)"
        if [ -n "$line" ] && [ "$line" -lt "$cfg_line" ]; then
            bad "$page loads $script before config.js"
        fi
    done
    ok "$page loads config.js before auth scripts"
done

# Sign-in / sign-up hand-off goes through the shared auth-redirect.js.
grep -q 'assets/auth-redirect.js' "$SITE/signin.html" \
    && grep -q 'data-mode="signin"' "$SITE/signin.html" \
    && ok "signin.html uses the shared auth-redirect.js (signin)" \
    || bad "signin.html must load assets/auth-redirect.js with data-mode=\"signin\""
grep -q 'assets/auth-redirect.js' "$SITE/signup.html" \
    && grep -q 'data-mode="signup"' "$SITE/signup.html" \
    && ok "signup.html uses the shared auth-redirect.js (signup)" \
    || bad "signup.html must load assets/auth-redirect.js with data-mode=\"signup\""

grep -q '/auth/' "$SITE/assets/auth-redirect.js" \
    && grep -q 'store.playos.dev' "$SITE/assets/auth-redirect.js" \
    && ok "auth-redirect.js targets /auth/* and allowlists store.playos.dev" \
    || bad "auth-redirect.js does not target /auth/* or missing allowlist"

if grep -RIl 'playosuniverse.com/activate' "$SITE" >/dev/null 2>&1; then
    bad "site still references playosuniverse.com/activate"
else
    ok "no legacy playosuniverse.com/activate reference"
fi

# auth.js handles the session-aware Store links.
grep -q 'PLAYOS_PUBLIC_ORIGIN' "$SITE/assets/auth.js" \
    && ok "auth.js honors PLAYOS_PUBLIC_ORIGIN" \
    || bad "auth.js does not reference PLAYOS_PUBLIC_ORIGIN"
grep -q 'data-store-link' "$SITE/assets/auth.js" \
    && grep -q '/auth/login' "$SITE/assets/auth.js" \
    && ok "auth.js keeps data-store-link and the login fallback" \
    || bad "auth.js is missing data-store-link handling or the login fallback"

# The obsolete static "not live yet" state must stay gone.
if grep -RIn --include='*.html' --include='*.js' -iE 'not live yet' "$SITE" >/dev/null 2>&1; then
    bad "site still contains the obsolete 'not live yet' copy"
else
    ok "no obsolete 'not live yet' copy"
fi

if command -v node >/dev/null 2>&1; then
    for js in "$SITE"/assets/*.js; do
        node --check "$js" || bad "JavaScript syntax error in $(basename "$js")"
    done
    ok "JavaScript syntax valid"
else
    echo "skip node not available (install Node.js to check JS syntax)"
fi

if [ "$fail" -ne 0 ]; then
    echo "public auth checks FAILED" >&2
    exit 1
fi
echo "public auth checks OK"
