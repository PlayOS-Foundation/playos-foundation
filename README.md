# playos-foundation

Public website, governance, roadmap, community guidelines, branding, and organizational resources for the PlayOS Foundation.

## Website

The PlayOS website is a static, dependency-free site (hand-written HTML/CSS/JS, no
build step) in [`site/`](site/). It is published to GitHub Pages via
[`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) on every push to
`main`, and the PlayOSUniverse BFF (`playos-cloud`) serves the same `site/`
directory read-only at `https://auth.playos.dev/` (including `/publisher`).

- Live: <https://playos.dev/>
- Local preview: `python3 -m http.server -d site` (or open `site/index.html`; the
  data snapshots near the download table need HTTP, not `file://`)
- Pages: `index.html` (landing), `install.html` (Get PlayOS), `developers.html`
  (SDK quickstart, templates, samples, agent-native tooling), `publishers.html`
  (publishing pipeline, channels, self-hosting), `privacy.html`, `terms.html`,
  `governance.html`, `brand.html`, `security.html` (trust pages, footer-legal row
  on every page), `404.html`, `signin.html` / `signup.html` (auth redirect shims),
  `publish.html` (served at `https://auth.playos.dev/publisher`).

### Data snapshots (Sprint 141)

`site/data/` holds small JSON files rendered progressively by `site/assets/site.js`:


### Trust pages, discoverability and analytics (Sprint 144)

- **Trust pages:** `privacy.html`, `terms.html`, `governance.html`, `brand.html`,
  `security.html` — full chrome, linked from the `.footer-legal` row of every page.
  `tools/check_site.py` classifies them as `FULL_PAGES` and requires the footer row,
  canonical/OG/Twitter metadata (`INDEXABLE_PAGES`), `color-scheme`, the GoatCounter
  script and `assets/site.js?v=3` on every full page.
- **Discoverability:** `site/robots.txt` (disallows the auth shims, links the sitemap) and
  `site/sitemap.xml` (the 9 public URLs: index, install, developers, publishers + 5 trust
  pages). Every indexable page carries canonical, `og:*`, `twitter:*` (`summary_large_image`)
  and `<meta name="color-scheme" content="dark">`; `index.html` adds JSON-LD `Organization` +
  `WebSite`. `check-site.sh` validates all of it.
- **Analytics:** GoatCounter (`playos.goatcounter.com`, cookieless) loads on every full page;
  `site.js` exposes `trackEvent(name)` (a no-op without `window.goatcounter`) and one delegated
  click listener for `[data-gc-event]`. Events: `get-playos`, `install-download`, `sdk-download`,
  `open-store`, `become-publisher`, `docs-link` — on static anchors and on the links rendered
  from `site/data/*.json`. No other trackers or cookies; the BFF `playos_session` cookie is the
  only cookie and is essential (see `privacy.html`).

### Browser checks, Lighthouse and external links (Sprint 144, dev/CI only)

`tools/web/` is a dev-only Node package (never shipped under `site/`):

```sh
cd tools/web
npm ci
npx playwright install chromium
npx playwright test                  # smoke, axe (0 serious/critical), interaction + visual baselines
python3 links.py                     # external link checker (all https anchors in site/*.html)
python3 serve.py 8090 &              # static server used by the suites and Lighthouse
CHROME_PATH="$(node -e 'console.log(require("playwright").chromium.executablePath())')" \
  npx lhci autorun --config=lighthouserc.json          # mobile landing + demo.html budgets
CHROME_PATH="$(node -e 'console.log(require("playwright").chromium.executablePath())')" \
  npx lhci autorun --config=lighthouserc.desktop.json  # desktop install.html + demo.html budgets
```

`PORT` overrides the default 8080 locally (`PORT=8090 npx playwright test`; LHCI configs pin
8080 so copy them to a temp file for a custom port). Visual baselines live in
`tools/web/tests/visual.spec.js-snapshots/` and are refreshed intentionally with
`npx playwright test tests/visual.spec.js --update-snapshots` (reduced motion, frozen clock,
blocked external requests). Lighthouse asserts performance ≥ 0.85, accessibility ≥ 0.95,
best-practices ≥ 0.90, SEO ≥ 0.90, LCP ≤ 2.0 s, CLS ≤ 0.05, TBT ≤ 200 ms, script ≤ 80 KB,
stylesheet ≤ 50 KB, image ≤ 800 KB; external hosts are blocked and `is-on-https` is skipped
because the suite runs against a local HTTP server. All of it runs in
`.github/workflows/web-verify.yml` (push + pull_request); `deploy.yml` stays unchanged.

| File | Source | Notes |
|---|---|---|
| `shipped.json` | curated by hand | "Recently shipped" strip items (validated by the site checks) |
| `store-snapshot.json` | `https://store.playos.dev/api/v1/marketplace/catalog.json` | up to 8 apps for the store spotlight |
| `releases.json` | GitHub releases of `PlayOS-Foundation/playos-refdistro` + `dev-latest/playos-update.json` | current dev channel + SDK bundle + latest tagged Ally USB images |

Refresh them with the stdlib-only generator:

```sh
python3 tools/gen-site-data.py --all      # fetch and rewrite store-snapshot.json + releases.json
python3 tools/gen-site-data.py --check    # offline validation of every site/data/*.json
python3 tools/gen-site-data.py --self-test  # fixture tests, no network
```

The deploy workflow runs `--all` before upload (keeping the last committed snapshot
if a remote is unreachable) and then validates the committed files.  Commit refreshed
snapshots together with site changes.

### Design tokens, fonts and motion (Sprint 143)

- `site/assets/tokens.css` is the **canonical** source for the PlayOS palette, semantic colours,
  layout, spacing, typography and motion timing. Every page links it before `style.css`; the
  Store portal carries a byte-identical vendored copy (`playos-marketplace/web/assets/tokens.css`).
  After editing tokens, copy the file to the marketplace and update `TOKENS_SHA256` in both
  `tools/check-web-tokens.sh` scripts.
- Fonts are WOFF2 subsets generated by `tools/build-fonts.py` (`fonttools` + `brotli`) and committed
  next to the TTF sources in the Foundation, Store and Keycloak font directories:
  `python3 tools/build-fonts.py --all` regenerates; `--check` validates the committed files and
  subset coverage. `@font-face` uses WOFF2 only; the full pages preload the display face (and the
  body face on the landing page) with `crossorigin`.
- `docs/web-motion.md` is the motion specification (tokens, stagger, triggers, pointer gating,
  reduced motion, controller section scroll, instant history scroll restoration).

### Tour media and interactive preview (Sprint 148)

- `tools/build-media.py --all` regenerates the responsive WebP derivatives for the 12 screenshot
  sources (`site/assets/screenshots/<name>-{640,1280,1920}.webp`) plus `derivatives.json`
  (source/derivative hashes); `--check` validates them (needs Pillow with WebP; it is installed in
  `web-verify.yml`). The `.png` originals stay as the `<picture>` fallback.
- `tools/capture-tour.sh` captures the 25 s silent tour clip from the real PlayOS host session
  under headless Weston (`site/assets/media/{tour.webm,tour.mp4,tour-poster.webp}` + captions /
  transcript / `README.md`); see that README for the capture limits (no session input forwarding).
- Landing page scripts: `site/assets/gamepad.js` (shared Gamepad API helper), `site/assets/tour.js`
  (carousel, lightbox, hero A/B, D-pad section jumps, connected indicator); `demo.html` uses
  `site/assets/demo.js` for the Home/Library/Store preview. Tests: `tools/web/tests/interaction.spec.js`
  (synthetic gamepad via `navigator.getGamepads` init script + keyboard), plus `demo.html` in the
  shared smoke/axe/visual loops.

### Site checks

```sh
bash tools/check-public-auth.sh   # identity wiring: config.js first, redirect shim, Store links, no stale copy, JS syntax
bash tools/check-web-tokens.sh    # canonical tokens pin, no token re-declarations, shared component classes
bash tools/check-site.sh          # data snapshots + HTML well-formedness, links/anchors/srcset, meta/landmarks, no build tooling
python3 tools/build-media.py --check  # committed WebP derivatives + manifest (needs Pillow)
```

All three run in the Pages deploy workflow and in `web-verify.yml` (together with the
browser suites, `links.py` and Lighthouse budgets).

### Identity, Store and publishing wiring

- **Web localization (Sprint 150):** `site/i18n/{en,de}.json` hold every localized
  string (660 keys; `de` is a flagged community draft with per-key English
  fallback); `site/assets/i18n.js?v=1` selects the locale (`?lang=`, `localStorage`
  `playos.lang`, browser language), applies `data-i18n`/`data-i18n-attr` via
  textContent/attribute writes, sets `<html lang>`, injects the footer language
  switcher and exposes `window.PlayOSI18n`. `tools/i18n-check.py` enforces key,
  placeholder and sorted-key parity plus HTML/JS key usage and runs in
  `web-verify.yml`. `hreflang` alternates are in every indexable page head and in
  `sitemap.xml` (`xmlns:xhtml`, 11 URLs, validated by `check_site.py`). See
  `docs/web-i18n.md` for the key convention (incl. the `category.<slug>` namespace
  reserved for S158) and runtime details.
- **Auth links (Sprint 103, cleaned up in Sprint 141):** `site/assets/config.js` sets
  `PLAYOS_PUBLIC_ORIGIN` to `https://auth.playos.dev`; `signin.html` / `signup.html`
  share `site/assets/auth-redirect.js` (`data-mode="signin|signup"`) and forward to the
  hosted PlayOS-themed Keycloak flow with an allowlisted `?next=` (relative path or
  `https://store.playos.dev` origin).
- **Store links (Sprint 133):** nav/hero/footer `data-store-link` entries check the
  PlayOSUniverse session via `assets/auth.js`; signed-in visitors go to
  <https://store.playos.dev/>, others to `https://auth.playos.dev/auth/login?next=…`.
- **Account menu and sign-out:** when `assets/auth.js` finds an authenticated session
  (`GET https://auth.playos.dev/auth/session`), the nav Sign in / Sign up links on every
  full page are replaced with an account menu (username, PlayOS Store, Publisher console
  when the session has the `publisher`/`admin` role, and **Sign out**). Sign out hits
  `https://auth.playos.dev/auth/logout?next=https%3A%2F%2Fplayos.dev%2F`, which clears the
  BFF session and returns to playos.dev. Signed-out pages keep the static links.
- **Publisher page (Sprint 126, console in Sprint 147):** `site/publish.html` (+ `assets/publisher.js`,
  `assets/publish.css`) is served by the PlayOSUniverse BFF at
  <https://auth.playos.dev/publisher>; signed-in players apply to become publishers,
  admins approve/reject applications. Approved publishers get a tabbed console
  (Overview with lifecycle timeline + onboarding checklist + CLI quickstart, Packages with
  status filter/publish/unpublish/channel toggles/metadata editor/download/store link,
  Upload with drag-and-drop `.gpk` preflight/progress/mapped errors, Profile with
  app-level metadata — publisher display name with override-vs-fallback prefill,
  canonical category picker + extra slugs with ≤8/slug validation, long description,
  homepage, license and screenshots) and admins get Applications (search/paging/details/approve/reject)
  and Audit (filters/paging/JSON drawer) tabs — everything goes through
  `/publisher/api/marketplace/*` BFF routes, so no token ever reaches the browser.
  `publishers.html` on playos.dev explains the flow. Browser tests:
  `tools/web/tests/publisher.spec.js` (mocked `auth.playos.dev` via `serveAuthHost`).
  Sprint 149: the Packages rows show aggregate download counts and admins get a **Featured**
  tab that edits the ordered storefront featured list (move up/down, optional blurb, add/remove)
  through `PUT /publisher/api/marketplace/admin/featured`; the Audit kind filter includes
  `featured_update`. `publisher.js?v=3` / `publish.css?v=3`.

## License

Licensed under **MIT** — see [`LICENSE`](LICENSE): for code; site prose/docs/media are CC BY 4.0 (`LICENSE-CONTENT`); brand assets are reserved (`TRADEMARKS.md`); fonts keep their own licenses.
