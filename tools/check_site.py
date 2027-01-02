#!/usr/bin/env python3
# SPDX-License-Identifier: MIT
"""Static checks for the playos.dev site (Sprint 141, extended in Sprint 144).

Validates every HTML page under site/: well-formed HTML, required meta and
landmarks, internal links and anchors, referenced assets, copy-button targets
and data JSON references.  Sprint 144 adds the page classes (full/auth),
indexable-page metadata (canonical, Open Graph, Twitter card, color-scheme),
JSON-LD on the landing page, the footer-legal trust row, and robots.txt /
sitemap.xml validation.  Data snapshot schemas are validated separately by
`tools/gen-site-data.py --check` (run by tools/check-site.sh).

stdlib only. Exit 0 when clean, 1 on findings.
"""

import json
import sys
import xml.etree.ElementTree as ET
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parent.parent
SITE = ROOT / "site"

VOID_ELEMENTS = {
    "area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta",
    "param", "source", "track", "wbr",
}
# Pages with a full site chrome that must offer the skip link + main landmark.
FULL_PAGES = {
    "index.html", "install.html", "developers.html", "publishers.html", "404.html",
    "privacy.html", "terms.html", "governance.html", "brand.html", "security.html",
    "licenses.html", "demo.html",
}
# FULL_PAGES without the 404: pages that carry canonical/OG/Twitter metadata and
# are listed in sitemap.xml.
INDEXABLE_PAGES = FULL_PAGES - {"404.html"}
# Redirect shims and the BFF-hosted publisher page share the auth chrome.
AUTH_PAGES = {"signin.html", "signup.html", "publish.html"}
TRUST_PAGES = {"privacy.html", "terms.html", "governance.html", "brand.html", "security.html", "licenses.html"}
DATA_FILES = {
    "shipped": "shipped.json",
    "store-snapshot": "store-snapshot.json",
    "releases": "releases.json",
}
SITE_ORIGIN = "https://playos.dev"
OG_IMAGE = SITE_ORIGIN + "/assets/og.png"
SITEMAP_URL = SITE_ORIGIN + "/sitemap.xml"


def srcset_candidates(value):
    """Return every URL candidate from a srcset / imagesrcset attribute."""
    out = []
    for part in (value or "").split(","):
        part = part.strip()
        if not part:
            continue
        url = part.split()[0]
        if url:
            out.append(url)
    return out


class PageParser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.stack = []
        self.errors = []
        self.ids = set()
        self.links = []          # (attr, value, line)
        self.meta = {}           # name/property -> content
        self.title_parts = []
        self.in_title = False
        self.html_attrs = {}
        self.main_tags = []
        self.h1_count = 0
        self.skip_links = 0
        self.stylesheets = []
        self.scripts = []
        self.site_data = []      # (value, line)
        self.copy_targets = []   # (value, line)
        self.canonical = ""
        self.anchors = []        # (href, classes, line)
        self.ldjson_blocks = []
        self.in_ldjson = False
        self.ldjson_parts = []

    def handle_starttag(self, tag, attrs):
        attrd = {k.lower(): (v or "") for k, v in attrs}
        line = self.getpos()[0]
        if tag in VOID_ELEMENTS:
            pass
        else:
            self.stack.append((tag, line))
        if tag == "html":
            self.html_attrs = attrd
        if tag == "main":
            self.main_tags.append(attrd)
        if tag == "h1":
            self.h1_count += 1
        if tag == "title":
            self.in_title = True
        if tag == "meta":
            key = attrd.get("name") or attrd.get("property")
            if key:
                self.meta[key.lower()] = attrd.get("content", "")
        if "id" in attrd and attrd["id"]:
            if attrd["id"] in self.ids:
                self.errors.append("line %d: duplicate id '%s'" % (line, attrd["id"]))
            self.ids.add(attrd["id"])
        if tag == "a":
            href = attrd.get("href", "")
            classes = set(attrd.get("class", "").split())
            if href and "skip-link" in classes:
                self.skip_links += 1
            if href:
                self.links.append(("a@href", href, line))
                self.anchors.append((href, classes, line))
        if tag == "link":
            href = attrd.get("href", "")
            rel = attrd.get("rel", "")
            if "stylesheet" in rel.split() and href:
                self.stylesheets.append(href)
            if "canonical" in rel.split() and href:
                self.canonical = href
            if href:
                self.links.append(("link@href", href, line))
            if attrd.get("imagesrcset"):
                for candidate in srcset_candidates(attrd["imagesrcset"]):
                    self.links.append(("link@imagesrcset", candidate, line))
        if tag == "script":
            src = attrd.get("src", "")
            if src:
                self.scripts.append(src)
                self.links.append(("script@src", src, line))
            if attrd.get("type", "").lower() == "application/ld+json":
                self.in_ldjson = True
                self.ldjson_parts = []
        if tag == "img":
            if attrd.get("src"):
                self.links.append(("img@src", attrd["src"], line))
            for candidate in srcset_candidates(attrd.get("srcset", "")):
                self.links.append(("img@srcset", candidate, line))
        if tag == "source":
            if attrd.get("src"):
                self.links.append(("source@src", attrd["src"], line))
            for candidate in srcset_candidates(attrd.get("srcset", "")):
                self.links.append(("source@srcset", candidate, line))
        if tag == "video":
            if attrd.get("poster"):
                self.links.append(("video@poster", attrd["poster"], line))
            if attrd.get("src"):
                self.links.append(("video@src", attrd["src"], line))
        if "data-site-data" in attrd:
            self.site_data.append((attrd["data-site-data"], line))
        if "data-copy-target" in attrd:
            self.copy_targets.append((attrd["data-copy-target"], line))

    def handle_startendtag(self, tag, attrs):
        self.handle_starttag(tag, attrs)
        if tag not in VOID_ELEMENTS and self.stack and self.stack[-1][0] == tag:
            self.stack.pop()

    def handle_endtag(self, tag):
        if tag in VOID_ELEMENTS:
            return
        if not self.stack:
            self.errors.append("line %d: unexpected closing </%s>" % (self.getpos()[0], tag))
            return
        top, line = self.stack[-1]
        if top == tag:
            self.stack.pop()
            if tag == "title":
                self.in_title = False
            if tag == "script" and self.in_ldjson:
                self.ldjson_blocks.append("".join(self.ldjson_parts))
                self.in_ldjson = False
                self.ldjson_parts = []
            return
        self.errors.append(
            "line %d: closing </%s> does not match open <%s> (line %d)" % (self.getpos()[0], tag, top, line)
        )
        # Pop until a match to avoid cascading noise.
        for idx in range(len(self.stack) - 1, -1, -1):
            if self.stack[idx][0] == tag:
                del self.stack[idx:]
                break

    def handle_data(self, data):
        if self.in_title:
            self.title_parts.append(data)
        if self.in_ldjson:
            self.ldjson_parts.append(data)

    def finish(self):
        for tag, line in self.stack:
            self.errors.append("line %d: unclosed <%s>" % (line, tag))
        return self


def is_external(url):
    parts = urlsplit(url)
    return bool(parts.scheme) and parts.scheme not in ("",)


def ldjson_types(value, found):
    if isinstance(value, dict):
        t = value.get("@type")
        if isinstance(t, str):
            found.add(t)
        elif isinstance(t, list):
            found.update(x for x in t if isinstance(x, str))
        for child in value.values():
            ldjson_types(child, found)
    elif isinstance(value, list):
        for child in value:
            ldjson_types(child, found)


def expected_canonical(name):
    if name == "index.html":
        return SITE_ORIGIN + "/"
    return SITE_ORIGIN + "/" + name


def check_page(path, parsed_pages):
    errors = []
    name = path.name
    raw = path.read_text(encoding="utf-8")
    if not raw.lstrip().lower().startswith("<!doctype html>"):
        errors.append("missing <!doctype html>")

    parser = PageParser()
    parser.feed(raw)
    parser.close()
    parser.finish()
    errors.extend(parser.errors)

    if parser.html_attrs.get("lang") != "en":
        errors.append('<html lang="en"> is required')
    if not "".join(parser.title_parts).strip():
        errors.append("missing <title>")
    for meta_name in ("viewport", "description", "theme-color", "color-scheme"):
        if not parser.meta.get(meta_name):
            errors.append("missing <meta name=%s>" % meta_name)
    if parser.meta.get("color-scheme") and parser.meta["color-scheme"].strip().lower() != "dark":
        errors.append('<meta name="color-scheme" content="dark"> is required')
    if not parser.stylesheets:
        errors.append("no stylesheet linked")
    if "assets/tokens.css?v=1" not in parser.stylesheets:
        errors.append("missing assets/tokens.css?v=1 stylesheet")
    if "assets/style.css?v=8" not in parser.stylesheets:
        errors.append("missing assets/style.css?v=8 stylesheet")

    if name in FULL_PAGES:
        if parser.skip_links != 1:
            errors.append("expected exactly one skip link (.skip-link -> #main)")
        mains = [m for m in parser.main_tags if m.get("id") == "main"]
        if len(mains) != 1 or len(parser.main_tags) != 1:
            errors.append('expected a single <main id="main">')
        if parser.h1_count != 1:
            errors.append("expected exactly one <h1> (found %d)" % parser.h1_count)
        if 'data-goatcounter="https://playos.goatcounter.com/count"' not in raw or "//gc.zgo.at/count.js" not in raw:
            errors.append("missing GoatCounter script on a full page")
        if "assets/site.js?v=3" not in parser.scripts:
            errors.append("missing assets/site.js?v=3 script")
    elif name in AUTH_PAGES:
        if not parser.main_tags:
            errors.append("missing <main>")
    else:
        errors.append("unclassified page %s (add it to FULL_PAGES or AUTH_PAGES)" % name)

    if name in INDEXABLE_PAGES:
        base = expected_canonical(name)
        for tag in ('<link rel="alternate" hreflang="en" href="%s">' % base,
                    '<link rel="alternate" hreflang="de" href="%s?lang=de">' % base,
                    '<link rel="alternate" hreflang="x-default" href="%s">' % base):
            if tag not in raw:
                errors.append("%s: missing hreflang alternate %s" % (name, tag))
        want_canonical = expected_canonical(name)
        if parser.canonical != want_canonical:
            errors.append('canonical is %r, expected %r' % (parser.canonical, want_canonical))
        for key in ("og:title", "og:description", "og:type", "og:url", "og:image",
                    "twitter:card", "twitter:title", "twitter:description", "twitter:image"):
            if not parser.meta.get(key):
                errors.append("missing <meta ...=%s>" % key)
        if parser.meta.get("og:url") and parser.meta["og:url"] != want_canonical:
            errors.append("og:url is %r, expected %r" % (parser.meta["og:url"], want_canonical))
        if parser.meta.get("og:image") and parser.meta["og:image"] != OG_IMAGE:
            errors.append("og:image is %r, expected %r" % (parser.meta["og:image"], OG_IMAGE))
        if parser.meta.get("twitter:image") and parser.meta["twitter:image"] != OG_IMAGE:
            errors.append("twitter:image is %r, expected %r" % (parser.meta["twitter:image"], OG_IMAGE))
        if parser.meta.get("twitter:card") and parser.meta["twitter:card"] != "summary_large_image":
            errors.append('twitter:card must be "summary_large_image"')

    # Every page links the trust pages from the footer-legal row.
    anchor_hrefs = set(href for href, _classes, _line in parser.anchors)
    missing_trust = sorted(TRUST_PAGES - anchor_hrefs)
    if missing_trust:
        errors.append("footer legal links missing: " + " ".join(missing_trust))
    if "footer-legal" not in raw:
        errors.append("missing .footer-legal row")

    # JSON-LD: every block must parse; index carries Organization + WebSite.
    types = set()
    for block in parser.ldjson_blocks:
        try:
            doc = json.loads(block)
        except ValueError as exc:
            errors.append("invalid application/ld+json: %s" % exc)
            continue
        ldjson_types(doc, types)
    if name == "index.html":
        for want in ("Organization", "WebSite"):
            if want not in types:
                errors.append("index.html JSON-LD missing @type %s" % want)

    # Internal links resolve to files; anchors exist in the target page.
    for attr, value, line in parser.links:
        value = value.strip()
        if not value or value.startswith("#"):
            frag = value[1:] if value.startswith("#") else ""
            if frag and frag not in parser.ids:
                errors.append("line %d: %s anchor #%s not found" % (line, attr, frag))
            continue
        if is_external(value) or value.startswith("//") or value.startswith("data:") or value.startswith("mailto:"):
            continue
        parts = urlsplit(value)
        rel = parts.path
        frag = parts.fragment
        if not rel:
            if frag and frag not in parser.ids:
                errors.append("line %d: %s anchor #%s not found" % (line, attr, frag))
            continue
        target = (SITE / rel).resolve()
        try:
            target.relative_to(SITE.resolve())
        except ValueError:
            errors.append("line %d: %s escapes site root: %s" % (line, attr, value))
            continue
        if not target.is_file():
            errors.append("line %d: %s broken local link: %s" % (line, attr, value))
            continue
        if target.suffix == ".html" and frag:
            target_ids = parsed_pages.get(target.name, set())
            if frag not in target_ids:
                errors.append("line %d: %s anchor %s#%s not found" % (line, attr, rel, frag))

    for value, line in parser.site_data:
        data_file = DATA_FILES.get(value)
        if not data_file:
            errors.append("line %d: unknown data-site-data value '%s'" % (line, value))
        elif not (SITE / "data" / data_file).is_file():
            errors.append("line %d: missing site/data/%s" % (line, data_file))

    for selector, line in parser.copy_targets:
        if not selector.startswith("#") or selector[1:] not in parser.ids:
            errors.append("line %d: data-copy-target %s does not match an id" % (line, selector))

    return errors


def check_discoverability_files():
    errors = []

    robots = SITE / "robots.txt"
    if not robots.is_file():
        errors.append("missing site/robots.txt")
    else:
        lines = [line.strip() for line in robots.read_text(encoding="utf-8").splitlines()]
        for want in ("User-agent: *", "Allow: /", "Disallow: /signin.html",
                     "Disallow: /signup.html", "Disallow: /publish.html",
                     "Sitemap: " + SITEMAP_URL):
            if want not in lines:
                errors.append("robots.txt missing line %r" % want)

    sitemap = SITE / "sitemap.xml"
    if not sitemap.is_file():
        errors.append("missing site/sitemap.xml")
    else:
        try:
            root = ET.fromstring(sitemap.read_text(encoding="utf-8"))
        except ET.ParseError as exc:
            errors.append("sitemap.xml is not valid XML: %s" % exc)
        else:
            ns = "{http://www.sitemaps.org/schemas/sitemap/0.9}"
            xns = "{http://www.w3.org/1999/xhtml}"
            locs = [el.text.strip() for el in root.iter(ns + "loc") if el.text]
            expected = {expected_canonical(name) for name in INDEXABLE_PAGES}
            missing = sorted(expected - set(locs))
            extra = sorted(set(locs) - expected)
            if missing:
                errors.append("sitemap.xml missing URLs: " + " ".join(missing))
            if extra:
                errors.append("sitemap.xml has unexpected URLs: " + " ".join(extra))
            for url_el in root.findall(ns + "url"):
                loc_el = url_el.find(ns + "loc")
                loc = (loc_el.text or "").strip() if loc_el is not None else ""
                parts = urlsplit(loc)
                if parts.netloc != "playos.dev":
                    errors.append("sitemap.xml URL is not on playos.dev: %s" % loc)
                    continue
                rel = parts.path.lstrip("/") or "index.html"
                if not (SITE / rel).is_file():
                    errors.append("sitemap.xml URL has no page: %s" % loc)
                alts = {}
                for link in url_el.findall(xns + "link"):
                    if link.get("rel") == "alternate":
                        alts[link.get("hreflang")] = link.get("href")
                want_alts = {"en": loc, "de": loc + "?lang=de", "x-default": loc}
                if alts != want_alts:
                    errors.append("sitemap.xml hreflang alternates wrong for %s: %s" % (loc, alts))
    return errors


def main():
    if not SITE.is_dir():
        print("FAIL  site/ directory not found", file=sys.stderr)
        return 1
    pages = sorted(SITE.glob("*.html"))
    if not pages:
        print("FAIL  no HTML pages found", file=sys.stderr)
        return 1

    ids_by_page = {}
    for page in pages:
        parser = PageParser()
        parser.feed(page.read_text(encoding="utf-8"))
        parser.close()
        ids_by_page[page.name] = parser.ids

    failures = 0
    for page in pages:
        errors = check_page(page, ids_by_page)
        if errors:
            failures += len(errors)
            for err in errors:
                print("FAIL  %s: %s" % (page.name, err))
        else:
            print("ok    %s" % page.name)
    errors = check_discoverability_files()
    if errors:
        failures += len(errors)
        for err in errors:
            print("FAIL  discoverability: %s" % err)
    else:
        print("ok    robots.txt and sitemap.xml")
    if failures:
        print("%d site issue(s) found" % failures, file=sys.stderr)
        return 1
    print("site checks OK (%d pages)" % len(pages))
    return 0


if __name__ == "__main__":
    sys.exit(main())
