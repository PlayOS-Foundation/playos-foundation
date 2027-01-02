#!/usr/bin/env python3
# SPDX-License-Identifier: MIT
"""Locale parity and usage checker for the playos.dev site (Sprint 150).

Validates site/i18n/<locale>.json (allowlisted codes, valid JSON without
duplicate keys, sorted keys, non-empty string values, {placeholder} parity,
en.json baseline, key parity: missing = error, extra = warning) and scans
site/*.html + site/assets/*.js for data-i18n / data-i18n-attr / t("key") usages.
Exit code 0 when clean, 1 on errors.
"""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SITE = ROOT / "site"
I18N = SITE / "i18n"
LOCALE_RE = re.compile(r"^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$")
PLACEHOLDER_RE = re.compile(r"\{([A-Za-z0-9_]+)\}")
DATA_I18N_RE = re.compile(r'data-i18n="([^"]+)"')
DATA_I18N_ATTR_RE = re.compile(r'data-i18n-attr="([^"]+)"')
T_CALL_RE = re.compile(r'(?<![A-Za-z0-9_$.])t\(\s*["\']([a-z][a-z0-9_]*(?:\.[a-z0-9_-]+)+)["\']')

errors = []
warnings = []


def err(msg):
    errors.append(msg)


def warn(msg):
    warnings.append(msg)


def load_locale(path):
    def hook(pairs):
        seen = {}
        for k, v in pairs:
            if k in seen:
                raise ValueError("duplicate key %r" % k)
            seen[k] = v
        return seen
    try:
        raw = path.read_text(encoding="utf-8")
        data = json.loads(raw, object_pairs_hook=hook)
    except Exception as exc:  # noqa: BLE001
        err("%s: invalid JSON: %s" % (path.name, exc))
        return None
    if not isinstance(data, dict):
        err("%s: top-level value must be an object" % path.name)
        return None
    return data


def placeholders(value):
    return sorted(set(PLACEHOLDER_RE.findall(value)))


def main():
    if not I18N.is_dir():
        err("missing site/i18n directory")
    files = sorted(I18N.glob("*.json")) if I18N.is_dir() else []
    if not files:
        err("no locale JSON files in site/i18n")
    locales = {}
    for path in files:
        code = path.stem
        if not LOCALE_RE.match(code):
            err("%s: locale code not allowlisted (%s)" % (path.name, LOCALE_RE.pattern))
            continue
        data = load_locale(path)
        if data is None:
            continue
        locales[code] = data

    if "en" not in locales:
        err("site/i18n/en.json baseline is missing")
        print("\n".join(errors))
        return 1
    en = locales["en"]
    meta = en.get("_meta")
    if meta is not None and not isinstance(meta, dict):
        err("en.json: _meta must be an object")
    en_keys = [k for k in en.keys() if k != "_meta"]
    if en_keys != sorted(en_keys):
        err("en.json: keys are not sorted")
    for key in en_keys:
        val = en[key]
        if not isinstance(val, str):
            err("en.json: value for %r must be a string" % key)
        elif not val.strip():
            err("en.json: empty value for %r" % key)

    for code in sorted(locales):
        if code == "en":
            continue
        data = locales[code]
        meta = data.get("_meta")
        if meta is not None and not isinstance(meta, dict):
            err("%s.json: _meta must be an object" % code)
        keys = [k for k in data.keys() if k != "_meta"]
        if keys != sorted(keys):
            err("%s.json: keys are not sorted" % code)
        for key in en_keys:
            if key not in data:
                err("%s.json: missing key %r (required by en.json)" % (code, key))
                continue
            val = data[key]
            if not isinstance(val, str):
                err("%s.json: value for %r must be a string" % (code, key))
                continue
            if not val.strip():
                err("%s.json: empty value for %r" % (code, key))
            if placeholders(val) != placeholders(en[key]):
                err("%s.json: placeholder mismatch for %r (en=%s %s=%s)"
                    % (code, key, placeholders(en[key]), code, placeholders(val)))
        for key in keys:
            if key not in en:
                warn("%s.json: extra key %r not in en.json" % (code, key))

    # Scan HTML + JS for key usage.
    used = {}
    sources = sorted(SITE.glob("*.html")) + sorted((SITE / "assets").glob("*.js"))
    for path in sources:
        text = path.read_text(encoding="utf-8")
        rel = path.relative_to(SITE)
        for key in DATA_I18N_RE.findall(text):
            used.setdefault(key, []).append(str(rel))
        for spec in DATA_I18N_ATTR_RE.findall(text):
            for item in spec.split(";"):
                if ":" not in item:
                    continue
                _, key = item.split(":", 1)
                key = key.strip()
                if key:
                    used.setdefault(key, []).append(str(rel))
        if path.suffix == ".js":
            for key in T_CALL_RE.findall(text):
                used.setdefault(key, []).append(str(rel))
    for key in sorted(used):
        if key not in en:
            err("key %r used in %s is missing from en.json" % (key, ", ".join(sorted(set(used[key])))))

    for w in warnings:
        print("warn  " + w)
    for e in errors:
        print("FAIL  " + e)
    print("i18n-check: %d locale(s), %d keys, %d used, %d error(s), %d warning(s)"
          % (len(locales), len(en_keys), len(used), len(errors), len(warnings)))
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
