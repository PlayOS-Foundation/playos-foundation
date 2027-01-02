#!/usr/bin/env bash
# SPDX-License-Identifier: MIT
# Site checks for the playos.dev static website (Sprint 141).
#
#   tools/check-site.sh
#
# Validates:
#   1. the committed data snapshots under site/data/ (schema + allowlists)
#   2. every HTML page (well-formed HTML, required meta/landmarks, links,
#      anchors, assets, copy-button targets, data references)
#   3. JavaScript syntax for every site/assets/*.js file
#   4. no build tooling leaked into site/ (the site stays dependency-free)
#
# Run before committing site changes; also runs in the Pages deploy workflow.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SITE="$ROOT/site"

echo "== data snapshots =="
python3 "$ROOT/tools/gen-site-data.py" --check

echo "== html, links and assets =="
python3 "$ROOT/tools/check_site.py"

echo "== javascript syntax =="
if command -v node >/dev/null 2>&1; then
    shopt -s nullglob
    js_files=("$SITE"/assets/*.js)
    if [ "${#js_files[@]}" -eq 0 ]; then
        echo "FAIL  no site/assets/*.js files found" >&2
        exit 1
    fi
    for js in "${js_files[@]}"; do
        node --check "$js"
        echo "ok    node --check $(basename "$js")"
    done
else
    echo "skip  node not available (install Node.js to check JS syntax)"
fi

echo "== site stays dependency-free =="
if find "$SITE" -maxdepth 2 \( -name node_modules -o -name package.json -o -name package-lock.json \) | grep -q .; then
    echo "FAIL  build tooling found under site/ (must not be shipped)" >&2
    exit 1
fi
echo "ok    no build tooling under site/"

echo "site checks OK"
