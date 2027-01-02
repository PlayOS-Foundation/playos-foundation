#!/usr/bin/env python3
# SPDX-License-Identifier: MIT
"""External link checker for the playos.dev site (Sprint 144).

Collects every external https:// anchor from site/*.html, checks each URL with
bounded HEAD/GET requests (one retry, short timeout), and exits non-zero when a
link is broken.  A small allowlist covers hosts known to block automated
clients; add an entry only with a reason.

stdlib only.  Usage: python3 tools/web/links.py [--site DIR]
"""
import argparse
import concurrent.futures
import sys
import time
import urllib.error
import urllib.request
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlsplit

SITE = Path(__file__).resolve().parents[2] / "site"
USER_AGENT = "PlayOS-Foundation-LinkCheck/1.0 (+https://playos.dev/)"
TIMEOUT = 15
ATTEMPTS = 2
MAX_WORKERS = 8

# host -> reason (bot protection or login wall that cannot be checked)
ALLOWLIST = {}


class LinkCollector(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.urls = set()

    def handle_starttag(self, tag, attrs):
        if tag != "a":
            return
        for key, value in attrs:
            if key.lower() == "href" and value:
                href = value.strip()
                parts = urlsplit(href)
                if parts.scheme == "https" and parts.hostname:
                    self.urls.add(href)


def collect(site_dir):
    urls = set()
    for page in sorted(Path(site_dir).glob("*.html")):
        parser = LinkCollector()
        parser.feed(page.read_text(encoding="utf-8"))
        parser.close()
        urls |= parser.urls
    return sorted(urls)


def probe(url, method, extra_headers=None):
    req = urllib.request.Request(url, method=method, headers={"User-Agent": USER_AGENT, "Accept": "*/*"})
    if extra_headers:
        for key, value in extra_headers.items():
            req.add_header(key, value)
    try:
        with urllib.request.urlopen(req, timeout=TIMEOUT) as resp:
            return resp.status, ""
    except urllib.error.HTTPError as exc:
        return exc.code, str(exc)
    except Exception as exc:  # noqa: BLE001 - report any transport failure
        return None, str(exc)


def check(url):
    host = (urlsplit(url).hostname or "").lower()
    if host in ALLOWLIST:
        return "allowlist", url, ALLOWLIST[host]
    last = ""
    for attempt in range(ATTEMPTS):
        if attempt:
            time.sleep(1.0)
        status, err = probe(url, "HEAD")
        if status is not None and 200 <= status < 400:
            return "ok", url, ""
        last = "HTTP %s" % status if status is not None else err
        # Some servers reject HEAD; retry with a ranged GET.
        if status in (403, 405, 429, 501):
            status, err = probe(url, "GET", {"Range": "bytes=0-0"})
            if status is not None and 200 <= status < 400:
                return "ok", url, ""
            last = "HTTP %s" % status if status is not None else err
        if status in (403, 429):
            break
    return "fail", url, last


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--site", default=str(SITE))
    args = parser.parse_args()

    urls = collect(args.site)
    if not urls:
        print("no external links found under %s" % args.site, file=sys.stderr)
        return 1
    print("checking %d external links" % len(urls))
    failures = 0
    with concurrent.futures.ThreadPoolExecutor(max_workers=MAX_WORKERS) as pool:
        for kind, url, detail in pool.map(check, urls):
            if kind == "fail":
                failures += 1
                print("FAIL  %s (%s)" % (url, detail))
            elif kind == "allowlist":
                print("ok    %s (allowlisted: %s)" % (url, detail))
            else:
                print("ok    %s" % url)
    if failures:
        print("%d broken external link(s)" % failures, file=sys.stderr)
        return 1
    print("external links OK (%d checked)" % len(urls))
    return 0


if __name__ == "__main__":
    sys.exit(main())
