#!/usr/bin/env python3
# SPDX-License-Identifier: MIT
"""Generate and validate the PlayOS website data snapshots (Sprint 141).

The static site on playos.dev renders three small JSON files under site/data/:

  shipped.json         curated list of recently shipped features (hand-maintained)
  store-snapshot.json  up to 8 apps from the signed PlayOS Store catalog
  releases.json        current dev channel + latest tagged install images

Only `store-snapshot.json` and `releases.json` are generated here; `shipped.json`
is curated and only validated.  The generated files are committed so the site works
offline and without network during review; the Pages deploy workflow refreshes them
from the live sources before upload and keeps the last committed snapshot if a remote
is temporarily unreachable.

Usage:
  python3 tools/gen-site-data.py --all              fetch and rewrite both generated files
  python3 tools/gen-site-data.py --store-snapshot   fetch and rewrite store-snapshot.json only
  python3 tools/gen-site-data.py --releases         fetch and rewrite releases.json only
  python3 tools/gen-site-data.py --check            validate committed site/data/*.json offline
  python3 tools/gen-site-data.py --self-test        fixture tests, no network

stdlib only. Exit code 0 on success, 1 on failure.
"""

import argparse
import json
import os
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SITE = ROOT / "site"
DATA_DIR = SITE / "data"

STORE_URL = "https://store.playos.dev/"
CATALOG_URL = "https://store.playos.dev/api/v1/marketplace/catalog.json"
RELEASES_API = "https://api.github.com/repos/PlayOS-Foundation/playos-refdistro/releases?per_page=100"
UPDATE_MANIFEST_URL = (
    "https://github.com/PlayOS-Foundation/playos-refdistro/releases/download/dev-latest/playos-update.json"
)
RELEASES_PAGE = "https://github.com/PlayOS-Foundation/playos-refdistro/releases"
GITHUB_ASSET_PREFIX = "https://github.com/PlayOS-Foundation/playos-refdistro/releases/download/"

STORE_ICON_HOSTS = {"store.playos.dev"}
APP_ID_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$")
SHA256_RE = re.compile(r"^[0-9a-f]{64}$")
VERSION_RE = re.compile(r"^[0-9]+(\.[0-9]+){1,3}$")
SDK_ASSET_RE = re.compile(r"^playos-sdk-([0-9][0-9A-Za-z.+-]*)-linux-x86_64\.tar\.xz$")
DEV_TAG_RE = re.compile(r"^dev-v([0-9][0-9A-Za-z.+-]*)$")
MAX_SPOTLIGHT = 8


def utc_now():
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def version_key(value):
    parts = []
    for seg in str(value).split("."):
        if seg.isdigit():
            parts.append((0, int(seg), ""))
        else:
            parts.append((1, 0, seg))
    return tuple(parts)


def fetch_bytes(url, timeout=20):
    headers = {
        "User-Agent": "playos-site-data/1",
        "Accept": "application/json, application/vnd.github+json",
    }
    token = os.environ.get("GITHUB_TOKEN") or os.environ.get("GH_TOKEN")
    if token and "api.github.com" in url:
        headers["Authorization"] = "Bearer " + token
    req = urllib.request.Request(url, headers=headers)
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read()


def fetch_json(url, timeout=20):
    return json.loads(fetch_bytes(url, timeout=timeout).decode("utf-8"))


def https_store_url(raw):
    if not isinstance(raw, str) or not raw or len(raw) > 500:
        return None
    try:
        parts = urllib.parse.urlsplit(raw)
    except ValueError:
        return None
    if parts.scheme != "https" or parts.username or parts.password:
        return None
    if parts.hostname not in STORE_ICON_HOSTS:
        return None
    return raw


def normalize_catalog_item(raw):
    if not isinstance(raw, dict):
        return None
    app_id = raw.get("app_id")
    if not isinstance(app_id, str) or not APP_ID_RE.match(app_id):
        return None
    name = raw.get("name")
    if not isinstance(name, str) or not name.strip():
        return None
    version = raw.get("version")
    if not isinstance(version, str) or not version.strip():
        return None
    item_type = raw.get("type")
    if not isinstance(item_type, str) or not item_type.strip():
        item_type = "game"
    size = raw.get("size")
    if not isinstance(size, int) or isinstance(size, bool) or size <= 0:
        return None
    description = raw.get("description")
    if not isinstance(description, str):
        description = ""
    icon = https_store_url(raw.get("icon_url"))
    out = {
        "app_id": app_id,
        "name": name.strip(),
        "version": version.strip(),
        "description": description.strip(),
        "type": item_type.strip(),
        "size": size,
    }
    if icon:
        out["icon_url"] = icon
    return out


def collapse_latest(catalog_items):
    by_app = {}
    for raw in catalog_items:
        item = normalize_catalog_item(raw)
        if item is None:
            continue
        prev = by_app.get(item["app_id"])
        if prev is None or version_key(item["version"]) > version_key(prev["version"]):
            by_app[item["app_id"]] = item
    return list(by_app.values())


def select_spotlight(apps):
    def has_presentation(item):
        return 0 if (item.get("icon_url") and item.get("description")) else 1

    ranked = sorted(
        apps,
        key=lambda it: (has_presentation(it), it["name"].casefold(), it["app_id"]),
    )
    return ranked[:MAX_SPOTLIGHT]


def build_store_snapshot(catalog):
    if not isinstance(catalog, dict) or not isinstance(catalog.get("items"), list):
        raise ValueError("catalog: expected an object with an items array")
    generated_at = catalog.get("generated_at")
    if not isinstance(generated_at, str) or not generated_at:
        generated_at = utc_now()
    items = select_spotlight(collapse_latest(catalog["items"]))
    return {
        "schema_version": 1,
        "generated_at": generated_at,
        "source": CATALOG_URL,
        "store_url": STORE_URL,
        "items": items,
    }


def asset_record(asset):
    digest = asset.get("digest")
    sha = None
    if isinstance(digest, str) and digest.startswith("sha256:"):
        candidate = digest.split(":", 1)[1].lower()
        if SHA256_RE.match(candidate):
            sha = candidate
    return {
        "name": str(asset.get("name", "")),
        "size": int(asset.get("size", 0) or 0),
        "sha256": sha,
        "url": str(asset.get("browser_download_url") or asset.get("url") or ""),
    }


def build_releases(releases, update, generated_at=None):
    if not isinstance(releases, list) or not releases:
        raise ValueError("releases: expected a non-empty list")
    if not isinstance(update, dict):
        raise ValueError("update manifest: expected an object")

    version = update.get("version")
    if not isinstance(version, str) or not VERSION_RE.match(version):
        raise ValueError("update manifest: invalid version")
    bundle_url = update.get("bundle_url")
    bundle_sha = update.get("bundle_sha256")
    bundle_size = update.get("bundle_size")
    if not isinstance(bundle_url, str) or not bundle_url.startswith(GITHUB_ASSET_PREFIX):
        raise ValueError("update manifest: bundle_url is not a PlayOS release asset URL")
    if not isinstance(bundle_sha, str) or not SHA256_RE.match(bundle_sha.lower()):
        raise ValueError("update manifest: invalid bundle_sha256")
    if not isinstance(bundle_size, int) or isinstance(bundle_size, bool) or bundle_size <= 0:
        raise ValueError("update manifest: invalid bundle_size")

    dev_release = next((r for r in releases if r.get("tag_name") == "dev-latest"), None)
    if dev_release is None:
        raise ValueError("releases: dev-latest release not found")

    sdk_assets = []
    for asset in dev_release.get("assets", []):
        name = asset.get("name", "")
        match = SDK_ASSET_RE.match(name)
        if match:
            sdk_assets.append((version_key(match.group(1)), match.group(1), asset))
    if not sdk_assets:
        raise ValueError("releases: no SDK bundle asset in dev-latest")
    _, sdk_version, sdk_asset = max(sdk_assets, key=lambda entry: entry[0])
    sdk = asset_record(sdk_asset)
    sdk["version"] = sdk_version
    sidecar = next(
        (a for a in dev_release.get("assets", []) if a.get("name") == sdk_asset["name"] + ".sha256"),
        None,
    )
    sdk["sha256_url"] = str(sidecar["browser_download_url"]) if sidecar else None

    install_images = None
    tagged = []
    for release in releases:
        if release.get("draft"):
            continue
        match = DEV_TAG_RE.match(str(release.get("tag_name", "")))
        if match:
            tagged.append((version_key(match.group(1)), release))
    if tagged:
        _, release = max(tagged, key=lambda entry: entry[0])
        assets = []
        for asset in release.get("assets", []):
            if str(asset.get("name", "")).startswith("playos-ally-"):
                assets.append(asset_record(asset))
        if assets:
            install_images = {
                "tag": release.get("tag_name"),
                "published_at": release.get("published_at"),
                "page_url": release.get("html_url") or RELEASES_PAGE,
                "assets": assets,
            }

    production = {
        "tag": None,
        "note": "No production release is published yet. Production images will appear with release tags.",
        "page_url": RELEASES_PAGE,
    }
    prod = []
    for release in releases:
        if release.get("draft") or release.get("prerelease"):
            continue
        tag = str(release.get("tag_name", ""))
        if re.match(r"^v[0-9]", tag):
            prod.append((version_key(tag[1:]), release))
    if prod:
        _, release = max(prod, key=lambda entry: entry[0])
        production = {
            "tag": release.get("tag_name"),
            "published_at": release.get("published_at"),
            "page_url": release.get("html_url") or RELEASES_PAGE,
            "assets": [
                asset_record(a)
                for a in release.get("assets", [])
                if str(a.get("name", "")).startswith("playos-ally-")
            ],
        }

    return {
        "schema_version": 1,
        "generated_at": generated_at or utc_now(),
        "source": RELEASES_PAGE,
        "dev": {
            "channel": "dev",
            "version": version,
            "tag": "dev-latest",
            "manifest_url": UPDATE_MANIFEST_URL,
            "bundle": {
                "name": urllib.parse.urlsplit(bundle_url).path.rsplit("/", 1)[-1],
                "size": bundle_size,
                "sha256": bundle_sha.lower(),
                "url": bundle_url,
            },
            "sdk": sdk,
        },
        "install_images": install_images,
        "production": production,
    }


# ---------------- validation (--check and --self-test) ----------------

def is_int(value, minimum=0):
    return isinstance(value, int) and not isinstance(value, bool) and value >= minimum


def is_text(value, max_len=4000):
    return isinstance(value, str) and value.strip() != "" and len(value) <= max_len


def validation_errors_store(doc):
    errors = []
    if not isinstance(doc, dict):
        return ["store-snapshot: expected an object"]
    if doc.get("schema_version") != 1:
        errors.append("store-snapshot: schema_version must be 1")
    if not is_text(doc.get("generated_at"), 64):
        errors.append("store-snapshot: generated_at must be a string")
    if doc.get("source") != CATALOG_URL:
        errors.append("store-snapshot: source must be " + CATALOG_URL)
    if doc.get("store_url") != STORE_URL:
        errors.append("store-snapshot: store_url must be " + STORE_URL)
    items = doc.get("items")
    if not isinstance(items, list):
        errors.append("store-snapshot: items must be a list")
        return errors
    if len(items) > MAX_SPOTLIGHT:
        errors.append("store-snapshot: at most %d items allowed" % MAX_SPOTLIGHT)
    seen = set()
    for idx, item in enumerate(items):
        where = "store-snapshot: items[%d]" % idx
        if not isinstance(item, dict):
            errors.append(where + " must be an object")
            continue
        app_id = item.get("app_id")
        if not isinstance(app_id, str) or not APP_ID_RE.match(app_id):
            errors.append(where + ": invalid app_id")
        elif app_id in seen:
            errors.append(where + ": duplicate app_id " + app_id)
        else:
            seen.add(app_id)
        if not is_text(item.get("name"), 200):
            errors.append(where + ": invalid name")
        if not is_text(item.get("version"), 64):
            errors.append(where + ": invalid version")
        if not isinstance(item.get("description"), str) or len(item["description"]) > 2000:
            errors.append(where + ": invalid description")
        if not is_text(item.get("type"), 32):
            errors.append(where + ": invalid type")
        if not is_int(item.get("size"), 1):
            errors.append(where + ": size must be a positive integer")
        if "icon_url" in item and https_store_url(item["icon_url"]) is None:
            errors.append(where + ": icon_url must be an https URL on store.playos.dev")
    return errors


def validation_errors_asset(where, asset, expect_name=False):
    errors = []
    if not isinstance(asset, dict):
        return [where + " must be an object"]
    if expect_name and not is_text(asset.get("name"), 200):
        errors.append(where + ": invalid name")
    if not is_int(asset.get("size"), 1):
        errors.append(where + ": size must be a positive integer")
    sha = asset.get("sha256")
    if sha is not None and (not isinstance(sha, str) or not SHA256_RE.match(sha)):
        errors.append(where + ": sha256 must be 64 lowercase hex characters or null")
    url = asset.get("url")
    if not isinstance(url, str) or not url.startswith(GITHUB_ASSET_PREFIX):
        errors.append(where + ": url must be a PlayOS release asset URL")
    return errors


def validation_errors_releases(doc):
    errors = []
    if not isinstance(doc, dict):
        return ["releases: expected an object"]
    if doc.get("schema_version") != 1:
        errors.append("releases: schema_version must be 1")
    if not is_text(doc.get("generated_at"), 64):
        errors.append("releases: generated_at must be a string")
    if doc.get("source") != RELEASES_PAGE:
        errors.append("releases: source must be " + RELEASES_PAGE)
    dev = doc.get("dev")
    if not isinstance(dev, dict):
        errors.append("releases: dev must be an object")
    else:
        if not isinstance(dev.get("version"), str) or not VERSION_RE.match(str(dev.get("version"))):
            errors.append("releases: dev.version is invalid")
        if dev.get("channel") != "dev":
            errors.append("releases: dev.channel must be dev")
        bundle = dev.get("bundle")
        errors.extend(validation_errors_asset("releases: dev.bundle", bundle, expect_name=True))
        sdk = dev.get("sdk")
        errors.extend(validation_errors_asset("releases: dev.sdk", sdk, expect_name=True))
        if isinstance(sdk, dict) and not is_text(sdk.get("version"), 64):
            errors.append("releases: dev.sdk.version is invalid")
    images = doc.get("install_images")
    if images is not None:
        if not isinstance(images, dict):
            errors.append("releases: install_images must be an object or null")
        else:
            if not is_text(images.get("tag"), 64):
                errors.append("releases: install_images.tag is invalid")
            assets = images.get("assets")
            if not isinstance(assets, list) or not assets:
                errors.append("releases: install_images.assets must be a non-empty list")
            else:
                for idx, asset in enumerate(assets):
                    errors.extend(
                        validation_errors_asset("releases: install_images.assets[%d]" % idx, asset, True)
                    )
    production = doc.get("production")
    if not isinstance(production, dict):
        errors.append("releases: production must be an object")
    elif production.get("tag") is None:
        if not is_text(production.get("note"), 400):
            errors.append("releases: production.note is required when no production release exists")
    else:
        if not is_text(production.get("tag"), 64):
            errors.append("releases: production.tag is invalid")
        for idx, asset in enumerate(production.get("assets") or []):
            errors.extend(
                validation_errors_asset("releases: production.assets[%d]" % idx, asset, True)
            )
    return errors


def validation_errors_shipped(doc):
    errors = []
    if not isinstance(doc, dict):
        return ["shipped: expected an object"]
    if doc.get("schema_version") != 1:
        errors.append("shipped: schema_version must be 1")
    if not is_text(doc.get("updated"), 32):
        errors.append("shipped: updated must be a date string")
    items = doc.get("items")
    if not isinstance(items, list) or not (1 <= len(items) <= 6):
        errors.append("shipped: items must be a list of 1..6 entries")
        return errors
    for idx, item in enumerate(items):
        where = "shipped: items[%d]" % idx
        if not isinstance(item, dict):
            errors.append(where + " must be an object")
            continue
        if not is_text(item.get("title"), 120):
            errors.append(where + ": invalid title")
        if not is_text(item.get("text"), 500):
            errors.append(where + ": invalid text")
        link = item.get("link")
        if link is not None and (not isinstance(link, str) or len(link) > 300):
            errors.append(where + ": invalid link")
    return errors


VALIDATORS = {
    "store-snapshot.json": validation_errors_store,
    "releases.json": validation_errors_releases,
    "shipped.json": validation_errors_shipped,
}


def check_committed(verbose=True):
    ok = True
    for name, validator in VALIDATORS.items():
        path = DATA_DIR / name
        if not path.is_file():
            print("FAIL  site/data/%s is missing" % name)
            ok = False
            continue
        try:
            doc = json.loads(path.read_text(encoding="utf-8"))
        except Exception as exc:  # noqa: BLE001 - report any parse failure
            print("FAIL  site/data/%s: %s" % (name, exc))
            ok = False
            continue
        errors = validator(doc)
        if errors:
            ok = False
            for err in errors:
                print("FAIL  %s" % err)
        elif verbose:
            print("ok    site/data/%s" % name)
    return ok


def write_json(path, doc):
    path.parent.mkdir(parents=True, exist_ok=True)
    text = json.dumps(doc, indent=2, ensure_ascii=False) + "\n"
    path.write_text(text, encoding="utf-8")


def cmd_store_snapshot():
    catalog = fetch_json(CATALOG_URL)
    doc = build_store_snapshot(catalog)
    errors = validation_errors_store(doc)
    if errors:
        raise ValueError("; ".join(errors))
    write_json(DATA_DIR / "store-snapshot.json", doc)
    print("wrote site/data/store-snapshot.json (%d apps, catalog %s)" % (len(doc["items"]), doc["generated_at"]))


def cmd_releases():
    releases = fetch_json(RELEASES_API)
    if isinstance(releases, dict) and releases.get("message"):
        raise ValueError("GitHub API: " + str(releases.get("message")))
    update = json.loads(fetch_bytes(UPDATE_MANIFEST_URL, timeout=20).decode("utf-8"))
    doc = build_releases(releases, update)
    errors = validation_errors_releases(doc)
    if errors:
        raise ValueError("; ".join(errors))
    write_json(DATA_DIR / "releases.json", doc)
    print(
        "wrote site/data/releases.json (dev %s, install tag %s)"
        % (doc["dev"]["version"], (doc.get("install_images") or {}).get("tag"))
    )


# ---------------- self-test (fixtures, no network) ----------------

def self_test():
    catalog = {
        "generated_at": "2027-01-01T00:00:00Z",
        "items": [
            {"app_id": "com.example.b", "version": "1.0.0", "name": "Beta", "type": "game", "size": 10,
             "description": "old", "icon_url": "https://store.playos.dev/packages/x/icon.png"},
            {"app_id": "com.example.b", "version": "1.10.0", "name": "Beta", "type": "game", "size": 10,
             "description": "new", "icon_url": "https://store.playos.dev/packages/x/icon.png"},
            {"app_id": "com.example.a", "version": "2.0.0", "name": "Alpha", "type": "game", "size": 20,
             "description": "", "icon_url": "javascript:alert(1)"},
            {"app_id": "../evil", "version": "1.0.0", "name": "Evil", "type": "game", "size": 1},
            {"app_id": "com.example.c", "version": "0.1.0", "name": "Gamma", "type": "game", "size": 30,
             "description": "no icon"},
        ],
    }
    snap_one = build_store_snapshot(catalog)
    snap_two = build_store_snapshot(json.loads(json.dumps(catalog)))
    assert json.dumps(snap_one, sort_keys=True) == json.dumps(snap_two, sort_keys=True), "non-deterministic"
    ids = [i["app_id"] for i in snap_one["items"]]
    assert ids == ["com.example.b", "com.example.a", "com.example.c"], ids
    by_id = {i["app_id"]: i for i in snap_one["items"]}
    assert by_id["com.example.b"]["version"] == "1.10.0", "version ordering"
    assert "icon_url" not in by_id["com.example.a"], "unsafe icon URL must be dropped"
    assert not validation_errors_store(snap_one), validation_errors_store(snap_one)
    bad = json.loads(json.dumps(snap_one))
    bad["items"][0]["icon_url"] = "http://example.com/x.png"
    assert validation_errors_store(bad), "non-https icon must fail validation"
    bad = json.loads(json.dumps(snap_one))
    bad["items"][0]["size"] = 0
    assert validation_errors_store(bad), "zero size must fail validation"

    releases = [
        {"tag_name": "dev-latest", "draft": False, "prerelease": True,
         "assets": [
             {"name": "playos-sdk-0.3.54-linux-x86_64.tar.xz", "size": 100, "digest": "sha256:" + "a" * 64,
              "browser_download_url": GITHUB_ASSET_PREFIX + "dev-latest/playos-sdk-0.3.54-linux-x86_64.tar.xz"},
             {"name": "playos-sdk-0.3.57-linux-x86_64.tar.xz", "size": 120, "digest": "sha256:" + "b" * 64,
              "browser_download_url": GITHUB_ASSET_PREFIX + "dev-latest/playos-sdk-0.3.57-linux-x86_64.tar.xz"},
             {"name": "playos-sdk-0.3.57-linux-x86_64.tar.xz.sha256", "size": 104, "digest": None,
              "browser_download_url": GITHUB_ASSET_PREFIX + "dev-latest/playos-sdk-0.3.57-linux-x86_64.tar.xz.sha256"},
         ]},
        {"tag_name": "dev-v0.3.9", "draft": False, "prerelease": True, "published_at": "2026-12-18T12:06:07Z",
         "html_url": RELEASES_PAGE + "/tag/dev-v0.3.9",
         "assets": [
             {"name": "playos-ally-dev-usb.img.xz", "size": 300, "digest": "sha256:" + "c" * 64,
              "browser_download_url": GITHUB_ASSET_PREFIX + "dev-v0.3.9/playos-ally-dev-usb.img.xz"},
             {"name": "playos-ally-dev-usb.img.xz.sha256", "size": 93, "digest": None,
              "browser_download_url": GITHUB_ASSET_PREFIX + "dev-v0.3.9/playos-ally-dev-usb.img.xz.sha256"},
             {"name": "playos-intel-dev-usb.img.xz", "size": 400, "digest": None,
              "browser_download_url": GITHUB_ASSET_PREFIX + "dev-v0.3.9/playos-intel-dev-usb.img.xz"},
         ]},
        {"tag_name": "dev-v0.3.10", "draft": False, "prerelease": True, "published_at": "2026-12-19T00:00:00Z",
         "html_url": RELEASES_PAGE + "/tag/dev-v0.3.10",
         "assets": [
             {"name": "playos-ally-dev-usb.img.xz", "size": 301, "digest": "sha256:" + "d" * 64,
              "browser_download_url": GITHUB_ASSET_PREFIX + "dev-v0.3.10/playos-ally-dev-usb.img.xz"},
         ]},
    ]
    update = {
        "version": "0.3.57",
        "bundle_url": GITHUB_ASSET_PREFIX + "dev-latest/playos-dev-rog-ally-update.playosb",
        "bundle_size": 191219569,
        "bundle_sha256": "e" * 64,
    }
    doc = build_releases(releases, update, generated_at="2027-01-01T00:00:00Z")
    assert doc["dev"]["version"] == "0.3.57"
    assert doc["dev"]["sdk"]["version"] == "0.3.57", doc["dev"]["sdk"]
    assert doc["dev"]["sdk"]["sha256"] == "b" * 64
    assert doc["dev"]["sdk"]["sha256_url"].endswith(".sha256")
    assert doc["install_images"]["tag"] == "dev-v0.3.10", doc["install_images"]
    assert [a["name"] for a in doc["install_images"]["assets"]] == ["playos-ally-dev-usb.img.xz"]
    assert doc["production"]["tag"] is None
    assert not validation_errors_releases(doc), validation_errors_releases(doc)
    bad = json.loads(json.dumps(doc))
    bad["dev"]["bundle"]["sha256"] = "xyz"
    assert validation_errors_releases(bad), "bad sha must fail"
    bad = json.loads(json.dumps(doc))
    bad["dev"]["bundle"]["url"] = "https://evil.example/x.playosb"
    assert validation_errors_releases(bad), "foreign asset URL must fail"

    shipped = {"schema_version": 1, "updated": "2027-01-01", "items": [
        {"title": "t", "text": "x", "link": "index.html#today"}]}
    assert not validation_errors_shipped(shipped), validation_errors_shipped(shipped)
    assert validation_errors_shipped({"schema_version": 1, "updated": "x", "items": []}), "empty shipped list"
    print("self-test ok")
    return True


def main(argv=None):
    parser = argparse.ArgumentParser(description="Generate and validate playos.dev data snapshots.")
    parser.add_argument("--all", action="store_true", help="fetch and write both generated files")
    parser.add_argument("--store-snapshot", action="store_true", help="fetch the store catalog snapshot")
    parser.add_argument("--releases", action="store_true", help="fetch the releases snapshot")
    parser.add_argument("--check", action="store_true", help="validate committed site/data/*.json")
    parser.add_argument("--self-test", action="store_true", help="run fixture tests without network")
    args = parser.parse_args(argv)

    if not any([args.all, args.store_snapshot, args.releases, args.check, args.self_test]):
        parser.print_help()
        return 1

    failed = False
    try:
        if args.self_test:
            self_test()
        if args.store_snapshot or args.all:
            cmd_store_snapshot()
        if args.releases or args.all:
            cmd_releases()
    except (ValueError, OSError, urllib.error.URLError, json.JSONDecodeError) as exc:
        print("FAIL  %s" % exc, file=sys.stderr)
        failed = True
    if args.check and not check_committed():
        failed = True
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
