#!/usr/bin/env python3
"""Static checks for the playos.dev site (Sprint 141).

Validates every HTML page under site/: well-formed HTML, required meta and
landmarks, internal links and anchors, referenced assets, copy-button targets
and data JSON references.  Data snapshot schemas are validated separately by
`tools/gen-site-data.py --check` (run by tools/check-site.sh).

stdlib only. Exit 0 when clean, 1 on findings.
"""

import sys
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
FULL_PAGES = {"index.html", "install.html", "developers.html", "publishers.html", "404.html"}
# Redirect shims and the BFF-hosted publisher page share the auth chrome.
AUTH_PAGES = {"signin.html", "signup.html", "publish.html"}
DATA_FILES = {
    "shipped": "shipped.json",
    "store-snapshot": "store-snapshot.json",
    "releases": "releases.json",
}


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
            if href and "skip-link" in attrd.get("class", "").split():
                self.skip_links += 1
            if href:
                self.links.append(("a@href", href, line))
        if tag == "link":
            href = attrd.get("href", "")
            rel = attrd.get("rel", "")
            if "stylesheet" in rel.split() and href:
                self.stylesheets.append(href)
            if href:
                self.links.append(("link@href", href, line))
        if tag == "script":
            src = attrd.get("src", "")
            if src:
                self.scripts.append(src)
                self.links.append(("script@src", src, line))
        if tag == "img" and attrd.get("src"):
            self.links.append(("img@src", attrd["src"], line))
        if tag == "source":
            for attr in ("src", "srcset"):
                if attrd.get(attr):
                    value = attrd[attr]
                    if attr == "srcset":
                        value = value.split(",")[0].strip().split(" ")[0]
                    self.links.append(("source@" + attr, value, line))
        if tag == "video" and attrd.get("poster"):
            self.links.append(("video@poster", attrd["poster"], line))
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

    def finish(self):
        for tag, line in self.stack:
            self.errors.append("line %d: unclosed <%s>" % (line, tag))
        return self


def is_external(url):
    parts = urlsplit(url)
    return bool(parts.scheme) and parts.scheme not in ("",)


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
    for meta_name in ("viewport", "description", "theme-color"):
        if not parser.meta.get(meta_name):
            errors.append("missing <meta name=%s>" % meta_name)
    if not parser.stylesheets:
        errors.append("no stylesheet linked")

    if name in FULL_PAGES:
        if parser.skip_links != 1:
            errors.append("expected exactly one skip link (.skip-link -> #main)")
        mains = [m for m in parser.main_tags if m.get("id") == "main"]
        if len(mains) != 1 or len(parser.main_tags) != 1:
            errors.append('expected a single <main id="main">')
        if parser.h1_count != 1:
            errors.append("expected exactly one <h1> (found %d)" % parser.h1_count)
    elif name in AUTH_PAGES:
        if not parser.main_tags:
            errors.append("missing <main>")
    else:
        errors.append("unclassified page %s (add it to FULL_PAGES or AUTH_PAGES)" % name)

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
    if failures:
        print("%d site issue(s) found" % failures, file=sys.stderr)
        return 1
    print("site checks OK (%d pages)" % len(pages))
    return 0


if __name__ == "__main__":
    sys.exit(main())
