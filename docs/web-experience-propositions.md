# PlayOS web experience propositions

> **scope** proposals to polish, mature and differentiate the public web surfaces: `playos.dev` (playos-foundation/site), `store.playos.dev` (playos-marketplace/web), `auth.playos.dev` (playos-cloud/internal/web + Keycloak theme) and the publisher console route
> **date** 2027-01-01 · **status** proposal for review · **owner** playos-foundation (site) + playos-marketplace (store portal + API) + playos-cloud (BFF)
> **audiences** prospective players, prospective developers/publishers, signed-in players, store publishers and admins

This document is a proposal. It describes the baseline that exists in code today, the gaps that
cost conversion or cohesion, and a prioritized set of concrete developments. It does not change
the spec; items that require spec work say so explicitly (see §6).

---

## 1. Baseline — what exists today

### 1.1 `playos.dev` (static site, GitHub Pages)

`playos-foundation/site/`: `index.html` (one landing page), `signin.html`/`signup.html`
(redirect shims to hosted Keycloak), `publish.html` (served at `auth.playos.dev/publisher`),
`404.html`, `assets/{style.css,auth.css,publish.css,auth.js,publisher.js,config.js}`, self-hosted
TTF fonts (948 KB), 12 ROG Ally PNG screenshots (1.4 MB) and `og.png` (1200×630).

Landing page anatomy (`index.html`):

- decorative device status bar with live clock; sticky nav with anchor links, session-aware Store
  link (`data-store-link`), Docs, Sign in / Sign up; mobile hamburger;
- hero: eyebrow, wordmark, tagline, lede, three CTAs *Open the Store* / *See what players get
  today* / *View on GitHub*, decorative gamepad hints (`A`/`B`), static terminal-style boot log;
- sections: *What is PlayOS* (3 cards), *What players get today* (9 cards), *Straight from the
  ROG Ally* (12-slide carousel with autoplay, dots, swipe, keyboard), *Where PlayOS is going*
  (6 "Coming" cards + PlayOSUniverse band), *Publish to the PlayOS Store*
  (3 cards + "Free content first" band, CTAs to `/publisher` and spec pages), *Developers*
  (3 cards + Docs/Build/GitHub CTAs), footer;
- scroll-reveal via `IntersectionObserver`, `prefers-reduced-motion` handling, GoatCounter
  analytics, no skip link, no `robots.txt`/`sitemap.xml`, no JSON-LD, no Twitter card.

Auth: `auth.js` carries a legacy static "accounts are not live yet" branch, but with
`PLAYOS_PUBLIC_ORIGIN` set the shims redirect straight to `auth.playos.dev/auth/login|register`
(with `?next=` allowlist).

### 1.2 `store.playos.dev` (embedded in `marketplaced`)

`playos-marketplace/web/`: `index.html` (signed-out front card → catalog grid), `app.html`
(app detail), `notfound.html`, `portal.css` (copy of the Foundation theme + storefront
components), `portal.js` (561 lines, dependency-free), embedded fonts (TTF).

- catalog read from same-origin signed `/api/v1/marketplace/catalog.json`; latest version per
  `app_id` collapsed with a JS port of `ps_version_cmp`;
- signed-out gate: *Sign in* / *Create account* / *Browse the catalog without signing in*;
- toolbar: search input, type `<select>` (built from catalog types), result count; grid of
  258 px cards (icon, name, version pill, size, type, description, "View details");
- detail page: 168 px icon, title, badges (version, size, "PlayOS Store · official", API),
  description, **Download `.gpk`** primary button, "Back to the store", install note, info grid
  (App ID, version, size, type, minimum API, source, SHA-256);
- states: skeletons, empty, no-match, unavailable + retry, styled 404;
- session header: username + initial avatar + Log out, or Sign in / Sign up;
- CSP in each HTML document (includes dev localhost origins), `noindex` on `app.html`,
  `cache: "no-store"` on catalog fetch, `appHref()` emits `/app.html?id=` while the server also
  serves clean `/app/<app_id>`.

Publisher route (`auth.playos.dev/publisher`, BFF `internal/web/publisher.go` + `publisher.js`):
sign-in gate, application form (publisher name, website, reason), pending card, rejected state
with re-apply, approved card with a static CLI snippet, and an admin pending-applications list
with approve/reject. BFF proxies only `me`, `apply`, `admin/applications` (list/approve/reject).

### 1.3 Server capabilities that already exist but the UI does not use

| Capability | Where | Used by web today |
|---|---|---|
| `GET /api/v1/marketplace/store` (store metadata + public key) | marketplace API | no |
| `ETag` / `If-None-Match` on `catalog.json` and `deltas.json` | marketplace API | no (portal sends `cache: "no-store"`) |
| `GET /api/v1/marketplace/apps/{app_id}` (published versions) | marketplace API | no |
| `GET /api/v1/marketplace/packages` (publisher-owned list, status filter) | marketplace API | no |
| Upload `.gpk` (`POST /packages`), metadata PUT, publish/unpublish, channels (`dev`/`beta`/`prod`) | marketplace API | CLI only |
| Deltas: upload, signed `deltas.json`, Range downloads | marketplace API | no |
| `admin/audit` list | marketplace API | no |
| `release_notes`, `categories` stored per package (S126) | marketplace DB | **not in `catalog-v1`**, so invisible |
| Session payload `enabled/authenticated/sub/email/username` | BFF `/auth/session` | avatar + name only; no roles |

### 1.4 What already works well (keep)

- One coherent visual language (OpenXMB blue/glass, Space Grotesk + IBM Plex) across the three
  origins, self-hosted fonts, no third-party JS dependencies, restrictive CSP, escaped
  `textContent` rendering, URL validation for catalog links.
- Honest states: skeletons, retry, empty/no-match, styled 404, "no account needed" guest path.
- Accessibility groundwork: `prefers-reduced-motion`, `:focus-visible` rings, sr-only labels,
  aria-live regions, semantic carousel controls.
- Publisher flow has a real backend (applications, admin approval, role grant, audit) and a
  working CLI path (`playos auth login`, `playos publish`).

---

## 2. Gaps ranked by impact

| # | Gap | Audience | Evidence | Impact |
|---|---|---|---|---|
| G1 | **No way to get PlayOS.** The site never explains how a player obtains, installs or updates PlayOS, which devices are supported, or where images live. | players | `index.html` has no install/download path; nav/hero only route to Store, GitHub, Docs | Very high — conversion dead end |
| G2 | **Shipped features still listed as "Coming".** Cloud saves and publisher onboarding are live (S127/S134, S126), yet sit under *Where PlayOS is going*; leaderboards/achievements shipped too. | everyone | `index.html:324–363` vs `STATUS.md` S126/S127/S134 | High — breaks "accuracy over hype" |
| G3 | **Publisher console is a form, not a console.** No package list, upload, metadata, channels, publish/unpublish or audit UI, although the API has all of it. | publishers/devel. | `publisher.js` (approved state = static CLI snippet); `internal/web/publisher.go` proxies 5 routes | Very high for developers |
| G4 | **No developer hub on playos.dev.** Developers see three cards and jump to raw spec pages; no SDK download link, copyable quickstart, samples gallery, capability list, or agent-native story. | developers | `index.html:429–478` | High |
| G5 | **Store detail pages have no depth.** No screenshots, release notes, version history, publisher identity, categories or changelog; catalog-v1 has only 10 fields and `additionalProperties: false`. | players | `catalog-v1.json`; `portal.js renderDetail` | High |
| G6 | **Store CTA is wrong for players.** Primary action is "Download .gpk" (a sideload/dev action); the real player path is the built-in Store on the device. | players | `portal.js:498–514` | High |
| G7 | **Catalog state is lossy.** Search/filter/sort not in the URL, no back-button state or scroll restore, detail refetches the whole catalog, no cache (despite ETag), skeletons only first paint. | players | `portal.js:145–159, 425–462`; `appHref` uses `app.html?id=` | Medium-high (fluidity) |
| G8 | **Static, generic sharing.** `app.html` is `noindex` with a static title and no per-app OG/meta; no sitemap/robots/JSON-LD; `/app/<id>` is not server-rendered. | everyone | `web/app.html:6–14`; no `robots.txt`/`sitemap.xml` | Medium-high (discovery) |
| G9 | **Duplicated design system.** `portal.css` and `style.css` copy ~600 lines, Keycloak theme repeats the palette; drift is inevitable. | maintainers | header comments in `portal.css:1` | Medium (maturity) |
| G10 | **Font & asset weight.** Full TTF files (948 KB site, ~930 KB store) not WOFF2 subsets; PNG screenshots without responsive formats. | everyone | font sizes in both asset dirs | Medium (performance) |
| G11 | **No trust/legal surface.** No privacy policy, terms, governance/code of conduct, security disclosure, store key fingerprint or "verified" framing for downloads. | players/publishers | `site/` has no such pages | Medium |
| G12 | **Decorative controller UI.** Gamepad hints and status bar look interactive but do nothing; no Gamepad API, no keyboard shortcuts beyond the carousel. | players | `index.html:85–89` | Medium (differentiation) |
| G13 | **Auth friction and stale code.** `signin.html`/`signup.html` are blank redirect cards with duplicated inline logic; `auth.js` still carries the obsolete "not live yet" path. | players | `signin.html`, `auth.js:33,179–184` | Low-medium |
| G14 | **No CI UX guardrails.** No visual, accessibility, link or performance checks for the web surfaces beyond three Go portal tests, `check-public-auth.sh` and `node --check`. | maintainers | repo workflows | Medium |
| G15 | **Ambiguous vocabulary.** Catalog schema only allows `type: game|theme`; UI says "apps"; docs say "applications, games, themes". | everyone | `catalog-v1.json`; `portal.js` | Low (clarity) |

---

## 3. North star — "the console feeling, on the web"

The PlayOS product is a fast, quiet, controller-first console. The web should feel like the same
object, not a generic docs site. Six principles drive every proposal below:

1. **Instant.** First paint shows the real UI (skeletons at most); catalog paints from cache and
   revalidates; navigation between catalog and detail never blocks on the network; no layout shift.
2. **Fluid.** A small motion language (120/180/240/320 ms, one ease-out curve, 40 ms stagger),
   view transitions between cards and detail, scroll-driven reveals with fallback, and total
   respect for `prefers-reduced-motion`.
3. **Controller-aware, input-agnostic.** Keyboard, touch and gamepad all work; hints on the page
   are real (`A` = open, `B` = back, D-pad = navigate). No hover-only affordances.
4. **Honest.** "Today" is what runs on hardware; "Coming" is what is actually in the roadmap;
   download sizes, hashes and signatures are shown, not implied.
5. **One object.** One header, one footer, one card language, one motion spec, one session across
   `playos.dev`, `store.playos.dev`, `auth.playos.dev` and docs — signed in once, recognized
   everywhere.
6. **Verifiable.** Every store download shows what it is and how to check it (SHA-256, store key
   fingerprint, `playos pkg verify`), and the catalog's signature is surfaced, not hidden.

---

## 4. Proposals

Each item: **what**, **why**, **where**, **size** (S ≤ 1 day, M ≈ 2–4 days, L ≈ 1–2 weeks),
and dependencies.

### 4.1 PlayOS.dev — content, conversion and truth

**A1. Truth pass on the landing page** (S — `playos-foundation/site/index.html`)
- Move *Cloud saves*, *Publisher onboarding* and online leaderboards/achievements into *Today*.
- Rewrite *Where PlayOS is going* from the actual roadmap: Intel PCs with AMD/NVIDIA GPUs,
  MicroSD/removable storage (S140 spec), crash diagnostics/support bundles (S131 optional),
  media apps and remote play (explicitly parked/unscheduled). Add a clear "planned, not promised"
  note and a link to the roadmap.
- Replace the static PlayOSUniverse band copy to match live state (device-code link + QR).
- Add a compact **"Recently shipped"** strip (3–4 items) driven by a small `data/shipped.json`
  maintained with sprint closes (truth from `playos-memorymap/STATUS.md`).

**A2. "Get PlayOS" page — the missing conversion step** (L — new `site/install.html` + nav/hero CTA)
- Primary CTA in nav and hero becomes **Get PlayOS**; Store remains a strong secondary CTA.
- Content: device support matrix (ASUS ROG Ally 2023 = reference device today; Intel bring-up;
  QEMU/emulator for developers), what you need (USB drive, Ally), **download images** from
  GitHub Releases (`dev-latest` and release tags, with file names and sizes), checksum display and
  a copyable `sha256sum` verification snippet, step-by-step live-USB → install → first boot guide
  with the destructive-action warning up front, A/B rollback explanation, update instructions,
  current version/kernel/libplayos pins (generated from `versions.lock` at build time), known
  limitations, and links to recovery and build-it-yourself.
- A "which build do I want?" comparison: production vs dev image (features, SSH, install payload).
- Acceptance: every download link checked in CI; checksums match the release assets.

**A3. Hero rework with a living terminal** (S-M — `index.html`, `style.css`)
- Replace the static boot-log block with a short, real sequence (progressively revealed lines:
  profile, library, store, account, Wi-Fi/BT, "Ready — press A to play"), paused under
  `prefers-reduced-motion`, replayable, and interactive on hover/focus (replay button).
- Replace filler stats with three verified device facts linked to their source (boot-to-ready
  ≈ 2.95 s, direct scanout 100 %, A/B rollback) with an info affordance to the evidence.
- Make the existing `A For players` / `B GitHub` hints functional (see A7).

**A4. Screenshot tour upgrade** (M — `index.html`, `style.css`, `assets/screenshots/`)
- Per-slide captions and alt text; slide numbers; pause/play control (autoplay is currently
  unstoppable except by hover/focus); lightbox with full-resolution view, keyboard and gamepad
  navigation and thumbnails.
- Produce responsive AVIF/WebP derivatives via `<picture>` + `srcset`/`sizes`
  (1920/1280/640), preload the next slide, keep the PNG originals as sources.
- Add an optional 20–30 s silent screen recording (boot → Home → launch game → overlay → return)
  with a poster image, `<video muted playsinline preload="none">`, and transcript text. This is
  the single most persuasive asset for a console OS.
- Add `content-visibility: auto` to below-the-fold sections and explicit aspect-ratio boxes to
  guarantee zero CLS.

**A5. Live Store spotlight** (S-M — `index.html`; one of two data paths)
- A "New on the PlayOS Store" strip rendering 6–8 real catalog items as cards linking to
  `https://store.playos.dev/app/<id>`.
- Data path decision (see §8): either allow cross-origin `GET` on `catalog.json` for
  `https://playos.dev` and fetch with a `localStorage` cache + TTL, or generate a static
  `data/store-snapshot.json` in a Pages workflow step. Recommendation: static snapshot first
  (no CORS change, works offline, no cross-origin failure mode), live fetch later if curation
  needs it.

**A6. Interactive OpenXMB demo — "try the UI"** (L — new `site/demo.html` + shared tokens)
- A small, dependency-free JS mock of the shell's Home rail (categories left/right, tiles
  up/down, hero panel, status bar) navigable by keyboard arrows/Enter/Esc and the Gamepad API,
  visually matched to the real shell screenshots (tokens can be shared with the shell's
  `shell_tokens.h` values).
- Two or three scenes (Home, Library, Store) with the same motion timings as the device.
- Purpose: the only console OS marketing site where a prospect can *feel* the controller-first
  UI in the browser before installing. Guarded: clearly labelled "interactive preview", not
  presented as real device footage (the real screenshots stay in the tour).

**A7. Real keyboard + gamepad navigation for the landing page** (S-M — `index.html` scripts)
- Gamepad API: detect a connected pad (show a small "controller connected" status in the
  decorative status bar), D-pad scrolls section-to-section, `A` activates the focused primary
  action, `B` returns to top, LB/RB move the screenshot carousel; disconnect cleaned up.
- Keyboard: `←/→` carousel (exists), `/` focuses nav? (not needed), `g` scrolls to sections,
  visible focus styles on links/buttons already exist.
- Respect reduced motion (instant jumps) and never hijack scrolling outside the page.

**A8. Developer hub on playos.dev** (M — new `site/developers.html`; see §4.4 for content)

**A9. Publishers page on playos.dev** (M — new `site/publishers.html` or expanded section)
- Pipeline diagram (SDK → signed `.gpk` → `playos publish` → review → signed catalog → device
  Store), copyable command blocks, requirements (free content first, allowed signing keys,
  review by an admin), channel overview (`dev`/`beta`/`prod`), self-hosting a community store
  (`playos store serve`), FAQ (costs, DRM, data access, update cadence), and a single
  **Apply to publish** CTA to `auth.playos.dev/publisher`.
- Link to the publisher console (§4.3) and to the CLI docs.

**A10. Trust, governance and legal pages** (M — `site/privacy.html`, `terms.html`,
`governance.html`, `brand.html`, `security.html`; footer links)
- Privacy policy (what GoatCounter collects; what PlayOSUniverse stores; account deletion path),
  terms of use (accounts, store, free-content policy), governance overview (link to foundation
  repo docs), brand/press assets and usage, security disclosure contact. Essential before a
  publisher or player invests time.

**A11. Upgrade the 404 page** (S — `site/404.html`): quick links to Get PlayOS, Store, Docs,
Publishers, Developers, and a search/redirect hint for old anchors.

**A12. Retire dead auth code** (S — `site/signin.html`, `signup.html`, `assets/auth.js`)
- `signin.html`/`signup.html`: one shared inline redirect (or shared script) with an instant
  styled transition; remove duplicated logic and the visible "Taking you to sign in…" flash
  where possible (render the card immediately, redirect in the same tick).
- `auth.js`: delete the unreachable static "accounts are not live yet" copy and form-validation
  path (or gate it behind an explicit dev flag) so the shipped code matches reality; keep
  `initStoreLinks` and session checks. Update `tools/check-public-auth.sh` accordingly.

### 4.2 Store portal — player experience (`playos-marketplace/web`)

**B1. Stateful, shareable catalog URLs** (S-M — `portal.js`, `index.html`)
- Encode `q`, `type`, `sort` (and future `category`) in the URL query; use `replaceState` while
  typing, `pushState` for filters; restore state and scroll position on back/forward (store
  scroll in `history.state`).
- `appHref()` returns the canonical `/app/<app_id>`; `app.html?id=` redirects to `/app/<id>`
  preserving the catalog state; the local preview (`?catalog=`) keeps working.

**B2. Discovery controls** (S-M — `portal.js`, `portal.css`)
- Sort select: Name (default), Recently updated (needs `updated_at`, see C1), Size.
- Category chips (needs C1): multi-select, combined with type; clear-all.
- Keyboard: `/` focuses search, `Esc` clears, arrow keys move through cards (roving focus) or
  keep tab order (decision: tab order first, shortcut later).
- "Load more" paging for large catalogs (page size ~24) instead of rendering all cards.
- Make `#result-count` the only `aria-live` announcer; drop `aria-live` from the whole grid
  (currently every filter keystroke re-announces 20+ cards).

**B3. App detail depth** (M — `portal.js`, `portal.css`; depends on C1 for metadata)
- Sections: icon + name + publisher + category chips; short + long description; **screenshots
  gallery**; **release notes** for the current version; **version history** from
  `GET /api/v1/marketplace/apps/{app_id}` with publish dates; compatibility (`min_api`,
  architecture, controller requirements); homepage/license links; size.
- Replace the primary CTA with an **install guidance panel**: "Install on your PlayOS device —
  open the Store app and search for *<name>*" (primary), with a secondary "Download .gpk
  (sideload / developer)" disclosure that reveals the download button, SHA-256 with a copy
  button, and the verify command (`playos pkg verify <file>`).
- "More from this publisher" and "Other apps" rows computed client-side from the loaded catalog.
- Breadcrumb (Store → Type → App) with back-link preserving catalog state.

**B4. Session-aware header** (S — `portal.js`; small BFF change)
- Replace the name + bare "Log out" with an account chip and menu: Account (link), Publisher
  console (only when the session has the `publisher`/`admin` role), Log out.
- Requires revealing roles: add `roles` to `/auth/session` (safe: the user's own roles) or call
  the existing `/publisher/api/me` from the store (cross-origin CORS already configured for
  `auth.playos.dev`). Recommendation: extend `/auth/session` with `roles`.

**B5. Per-app sharing and discovery** (M — `playos-marketplace/internal/httpapi`; server work)
- Server-render `<title>`, description, canonical, `og:title/description/image/url`, Twitter
  card and JSON-LD (`SoftwareApplication`) into `/app/<app_id>` responses so link previews and
  search engines see the real app; drop `noindex` for public catalog app pages if approved (§8).
- Generate per-app OG images (icon + name + PlayOS framing) either on demand
  (`/app/<id>/og.png`, cached) or at publish time.
- Add `robots.txt` (allow catalog + app pages, disallow nothing sensitive) and a
  `sitemap.xml` generated from the catalog.
- Keep the themed 404 for unknown/invalid ids.

**B6. Store identity and trust surface** (S — `portal.js`, `index.html`)
- Call `GET /api/v1/marketplace/store` once: show the store display name in the nav/footer
  ("Official PlayOS Store" for the hosted store; community store names for self-hosted ones),
  the store public key fingerprint, and the catalog `generated_at` ("catalog last published").
- Add a "How downloads are verified" disclosure explaining the store key signature, package
  signature and hash check, linking to the package-format spec.
- Optional `?channel=beta|dev` preview (the API serves signed per-channel catalogs already):
  show a visible "beta channel" badge so nobody mistakes it for production.
- Self-hosted stores: derive brand name/accent from `/store` metadata so community stores do not
  all look like the official one (theme tokens via inline CSS variables).

**B7. Instant-feeling data layer** (S-M — `portal.js`)
- Replace `cache: "no-store"` with conditional requests: keep the last catalog (`localStorage`,
  keyed by catalog URL, with `ETag`), paint it immediately, revalidate with `If-None-Match`
  (the API already returns `304`), and crossfade to fresh content only if it changed.
- Pass the parsed catalog from the grid to the detail page (`sessionStorage` or
  `history.state`) so detail renders with no extra fetch; fall back to a fetch on deep links.
- Prefetch catalog/detail on link hover/focus (`rel=prefetch`/`fetch` with low priority).
- Offline: if fetch fails and a cached catalog exists, show the cached catalog with an
  "offline — showing last known catalog" banner instead of a hard error.
- Reflect fetch errors honestly (network vs 5xx) with retry.

**B8. Fluid transitions** (S-M — `portal.js`, `portal.css`)
- View Transitions API on the grid (filter/sort re-renders with `document.startViewTransition`)
  and on catalog → detail (shared `view-transition-name` on the app icon/title) where supported;
  CSS fade/translate fallback elsewhere; `prefers-reduced-motion` disables.
- Skeleton → content crossfade; stagger card entry (≤ 40 ms, capped to first 12 cards).
- Detail page: title/description fade-in, icon scale-in from 0.96.
- Never animate during typing in search.

**B9. Accessibility and touch polish** (S — all portal pages)
- Skip link, `<main id="main">`, landmarks, focus moved to the app heading on detail navigation.
- Focus trap for the lightbox/how-to modal; restoration on close.
- Contrast audit of `--faint` (#8296b1) on the gradient background for small text; bump to
  `--muted` where it fails WCAG AA.
- 44 px minimum touch targets on nav links and icon buttons; `:focus-visible` already present.
- Add `color-scheme: dark` meta and `<html lang>`; form controls dark by default.

**B10. Performance** (S — `portal.css`, fonts, HTML)
- WOFF2 subset fonts (latin) + `preload` for the two used faces; drop unused weights.
- `preconnect` to `https://auth.playos.dev`; `dns-prefetch` for `store.playos.dev` (already self).
- Remove the dev-only origins from the production CSP (template it per deployment rather than
  shipping `http://localhost:*` in the hosted HTML).
- Cache-Control hygiene on embedded assets (hashed `?v=` is manual today — move to content hash
  or longer TTLs with immutable).

**B11. Empty/error/edge polish** (S)
- Explain the catalog `type` vocabulary in the filter (and align it with the schema, see G15).
- Better "no matches" with a clear-filters button.
- Guard against future catalog versions (unknown fields ignored, unknown `type` shown as-is —
  already) and malformed items (already skipped) with a subtle "some entries could not be shown"
  notice.

### 4.3 Publisher console — developers and publishers (`auth.playos.dev/publisher`)

The marketplace API already supports everything below; the work is a BFF proxy layer plus UI.

**C1. Extend `catalog-v1` with additive metadata (spec-first)** (L — `playos-spec`, `playos-marketplace`, `playos-tools`, `playos-runtime` verify)
- Optional item fields: `categories` (array), `release_notes` (string), `publisher` (display
  name), `screenshots` (URL array), `homepage`, `license`, `updated_at`, `channel` (or channel
  catalogs already imply it). Existing fields and required lists unchanged; `additionalProperties:
  false` stays, with the new properties added.
- Touchpoints: `playos-spec/schemas/catalog-v1.json`, `playos-marketplace/internal/catalog`
  (struct + canonical tree), metadata PUT / publish plumbing (the DB already stores
  `categories`/`release_notes`; add the rest on publisher profile + metadata), Python
  `playos_cli/store.py` (canonical bytes + golden vector in `internal/catalog/catalog_test.go`
  and Python tests must be regenerated together), `playos-runtime/src/verify.c` canonical parsing
  (confirm additive fields verify unchanged), docs and schema pins.
- Alternatively, serve a **second, unsigned** `/app/<id>.json` view for rich UI data while the
  signed catalog stays minimal. Recommendation: extend the signed catalog only with small,
  stable fields (categories, publisher, updated_at); keep free-text/long fields (release notes,
  screenshots) on a separate API view so catalog size and signature stability stay controlled.
  See §8.

**C2. Console shell and dashboard tab** (M — `publisher.js`, `publisher.css`, `publish.html`)
- The `/publisher` page becomes a small console with tabs: **Overview**, **Packages**, **Upload**,
  **Profile**, and for admins **Applications** and **Audit**.
- Overview: publisher identity, counts (apps, published, drafts, channels), onboarding
  checklist (Apply → Approved → `playos auth login` → first upload → publish) with live state,
  quick start commands, links to docs and the public store page.
- Preserve the current apply/pending/rejected/approved flows as the signed-in states; add a
  submitted-timestamp and audit timeline (from `publisher_application_events` if exposed, else
  application fields).

**C3. Packages tab** (M-L — `publisher.js` + BFF proxy)
- List from `GET /api/v1/marketplace/packages?status=` (proxy via BFF): app name/icon/version,
  status badge (draft/published/unpublished), channel badges, size, upload date, latest delta.
- Row actions: **Publish** / **Unpublish** (with consequence copy), **Channels** (toggle
  dev/beta/prod publish/unpublish), **Edit metadata** (release notes, categories, homepage,
  license, screenshots URLs), **Download `.gpk`**, **Copy public link** (`/app/<id>`), and a
  **View in Store** link. Confirm destructive actions with a modal.
- Show verification state of the package (signature key id, sha256, min_api, architecture) so a
  publisher can self-diagnose.

**C4. Upload tab** (M — `publisher.js` + BFF streaming proxy)
- Drag-and-drop or file picker for a `.gpk`; client preflight (extension, size limit, magic
  `GPK1` header sniff) before upload; optional release-notes and categories fields; upload
  progress; then show the server verification result.
- Map marketplace error codes (`unauthorized`, `forbidden_publisher`, `package_conflict`,
  `invalid_package`, signature/key/digest failures, `api_version`/architecture incompatibility)
  to plain-language explanations with the fix ("sign with an allowed key", "re-publish with a
  new version", …). Idempotent duplicate (`duplicate:true`) shows "already stored".
- After success: open the package row with a **Publish** CTA.

**C5. Application lifecycle UX** (S — `publisher.js`)
- Timeline (submitted → under review → approved/rejected), rejection reason plus a prefilled
  re-apply form, approval notice that includes the token-refresh hint (already present —
  `playos auth login` again to pick up the role), and a clear note that reviews are done by a
  PlayOS admin.
- If the account changes role while the page is open, detect 403s and prompt a refresh.

**C6. Admin tabs** (M — `publisher.js`)
- Applications queue: searchable/paginated, applicant summary (username, email, website, reason,
  submitted), previous applications, approve/reject with optional reason, optimistic UI with
  error rollback (approve/reject already exist; add search, pagination, a details drawer).
- Audit log (`GET /api/v1/marketplace/admin/audit`): table with action/actor/time filters,
  pagination, JSON detail drawer.
- Summary counters (pending applications, packages by status/channel).

**C7. BFF proxy for the marketplace** (M — `playos-cloud/internal/web/publisher.go` + tests)
- New same-origin routes under `/publisher/api/marketplace/*` forwarding to `marketplaced` with
  the session's in-memory access token (never exposed to the browser): package list, get,
  upload (streaming, size cap), metadata, publish/unpublish, channels, audit.
- Enforce role (`publisher` or `admin`) per route, reuse `sameOriginWrite` CSRF guard, bound
  request bodies, map marketplace error bodies through unchanged.
- Tests with an httptest fake marketplace in `publisher_test.go` (auth, role denial, size limit,
  upload passthrough, audit pagination).

**C8. Console polish** (S, ongoing)
- Consistent nav with the Foundation/Store (same brand block, links back to playos.dev/Store),
  skeleton loading, empty states, keyboard-friendly forms, accessible tables and dialogs, mobile
  layout for the form/tabs, markdown rendering for release notes (sanitized; CSP-safe).

### 4.4 Developer hub (`playos.dev/developers`)

**D1. Quickstart with real, copyable commands** (M)
- SDK download block: release asset name for the current version
  (`playos-sdk-<version>-linux-x86_64.tar.xz` + `.sha256`), or `playos sdk install` via the
  manager; copy buttons on every block; install prerequisites (Linux/WSL2).
- The 60-second loop: `playos new my-game --template raylib-2d-starter`, `playos validate`,
  `playos run --profile desktop`, `playos build --profile device`, `playos deploy`,
  `playos session --launch`, `playos test --acceptance` (once S139 lands), `playos pkg package`,
  `playos publish`.
- Show the actual command output snippets so expectations are set ("what success looks like").

**D2. Capability and platform matrix** (S-M)
- libplayos capabilities (controller + haptics, audio via ALSA, display info/refresh, storage,
  power/thermal quality recommendations, cloud saves, leaderboards, achievements, store) with
  links to API reference pages.
- Rendering paths: Raylib ES3 (default), Raylib GL43, raw GLES3/GL46, Vulkan; desktop profile
  for iteration; emulator and session profiles.
- Languages/templates: C99 raylib, C99 SDL3, C++17, Rust/Zig FFI starters, recipes
  (`raylib-recipe` + `playos asset generate`).

**D3. Samples gallery** (S-M)
- Cards for the sample set with screenshots/short descriptions and links to source; filter by
  family (graphics, input, audio, cloud, store, recipes).

**D4. Agent-native development section** (S — unique differentiator)
- Explain and show `playos context`, `playos explain`, `playos mcp` (stdio server with 18
  tools), project `AGENTS.md`, `playos asset generate`, game recipes, and the acceptance kit.
- Copyable MCP client snippet (Claude Code / editor config) and a link to `docs/agent-api.md`.
- This is the strongest "build games with AI agents on a console OS" story and costs a doc page.

**D5. Publishing pipeline and self-hosting** (S)
- One diagram and three copy blocks: package → sign → publish (channels, release notes,
  categories) → appears in catalog; `playos store serve` for a static community store; link to
  the publisher console and spec pages.

### 4.5 Cross-surface system — one PlayOS web language

**E1. Shared tokens and components with a drift check** (M — `playos-foundation/site/assets/`,
`playos-marketplace/web/assets/`, `playos-cloud` templates, Keycloak theme)
- One canonical `tokens.css` (palette, radii, spacing, typography, motion durations/easing)
  consumed by all four surfaces (via copy + a `check-web-tokens.sh` CI gate, matching the
  existing `check-public-auth.sh` pattern — keeps the dependency-free, no-build constraint).
- Shared component styles: nav, footer, buttons, cards, fields, status banners, modal/dialog,
  skeleton. Remove the duplicated 600-line copies and the "copied from" comments.

**E2. Cross-origin continuity** (S-M)
- Same header/footer structure and links; session-aware nav on all three origins; docs link from
  every nav; footer with privacy/terms/status/governance.
- Single sign-in round trip: any surface that requires an account appends `?next=` (already
  supported); confirm back navigation after HOP login returns to the originating page, not `/`.
- Visual continuity during the auth hop: the Keycloak theme already matches; align its card
  proportions and button styles with the shared tokens.

**E3. Motion specification document + implementation** (S for the doc, S-M per surface)
- Write `docs/web-motion.md`: durations (120/180/240/320 ms), ease-out `cubic-bezier(0.22, 1,
  0.36, 1)`, stagger 40 ms (cap 12 items), transition triggers (route/filters/dialogs only —
  never during typing), reduced-motion table (everything instant or opacity-only).
- Implement scroll-driven reveal with `animation-timeline: view()` + IntersectionObserver
  fallback; View Transitions for catalog ↔ detail; hover effects gated by
  `@media (hover: hover) and (pointer: fine)`; `prefers-reduced-motion` verified in CI.

**E4. Loading and state choreography** (S)
- Shared skeletons matching live geometry; shimmer disabled under reduced motion; content
  crossfade when data arrives; consistent "empty / no-match / offline / error / unsupported"
  components across store, publisher console and storefront.

**E5. Font pipeline** (S)
- Convert Space Grotesk and IBM Plex Sans/Mono to WOFF2 (latin subset), preload only the
  above-the-fold faces, drop unused weights; keep licenses and a small script that regenerates
  the subsets; update both asset directories from one source.

### 4.6 Trust, accessibility, SEO and maturity

**F1. Accessibility baseline** (M)
- Target WCAG 2.2 AA: skip links, landmarks, heading order, focus management, contrast audit,
  `prefers-contrast`/`forced-colors` checks, keyboard-only walkthrough, screen-reader labels for
  live regions and dynamic content.
- Automated: axe-core run in CI against the local static site and the local store/publisher
  pages; fail on serious/critical violations.

**F2. SEO and social sharing** (M)
- `robots.txt` + `sitemap.xml` for playos.dev and store.playos.dev; canonical URLs;
  per-page OG/Twitter (`twitter:card=summary_large_image`); JSON-LD (`Organization` + `WebSite`
  on the foundation site, `SoftwareApplication` on store app pages).
- Server-rendered meta for `/app/<app_id>` and generated per-app OG images (B5). Decide whether
  store app pages are indexable (§8).
- `lang`, `theme-color`, `color-scheme` everywhere.

**F3. Privacy and legal** (see A10) plus a cookie statement (there are no tracking cookies —
the BFF session cookie is essential) and the security disclosure page.

**F4. Privacy-friendly analytics** (S)
- Extend GoatCounter with explicit events for the funnel: Get PlayOS, SDK download, Install
  guide, Open Store, Become a publisher, apply submitted, publish/docs links. Document what is
  collected in `privacy.html`. No third-party trackers.

**F5. Web quality gates in CI** (M)
- A `web-verify` workflow (foundation) and extension of the marketplace/cloud workflows:
  link checker across all static pages and cross-origin links, HTML validation, `node --check`
  on all scripts, Lighthouse CI budgets on the built pages (LCP ≤ 1.5 s, CLS ≤ 0.05, INP ≤ 200 ms,
  JS ≤ 60 KB gzip per page, CSS ≤ 40 KB gzip, total image weight budgets), axe-core, CSP
  presence checks, and the token drift check (E1).
- Keep the existing `check-public-auth.sh`, `portal_test.go`, `publisher_test.go` tests and
  extend them for the new routes/states.

**F6. UX end-to-end tests and snapshots** (M)
- Playwright smoke against the locally served static sites and the BFF/local stack:
  signed-out front page → guest catalog → filter/sort/back-button → detail → download link;
  publisher: sign in (stub), apply, pending, admin approve, console list/upload/publish; 404 and
  error states; keyboard and gamepad (via synthetic events) navigation.
- Store screenshots as visual regression baselines (small set, desktop + mobile).

**F7. Localization readiness** (L, later)
- Externalize UI strings into per-locale JSON files with an English baseline (consistent with
  the S130 asset-localization convention), `lang` attributes, `Intl` dates/sizes; ship a second
  locale as a proof once a translator exists.

### 4.7 Prerequisite API/spec changes (summary)

| Change | Repo | Why | Notes |
|---|---|---|---|
| Additive `catalog-v1` fields (categories, publisher, updated_at, maybe screenshots/release_notes) | playos-spec schema + marketplace + tools + runtime verify | Store & portal richness | Golden canonical bytes in Go + Python tests must be regenerated together; verify applies unchanged check; spec-first |
| Optional per-app rich view (`/api/v1/marketplace/apps/{id}/view` or signed metadata endpoint) | marketplace API + spec | Long text, screenshots without bloating the signed catalog | Alternative to extending signed items |
| `roles` in `GET /auth/session` | playos-cloud BFF | Publisher/account menu on the store | Own user's roles only |
| BFF `/publisher/api/marketplace/*` proxy | playos-cloud BFF | Publisher console over existing API | Session access token stays server-side |
| SSR meta + OG image for `/app/<id>` | marketplace httpapi | Share previews, SEO | Keep API JSON responses unchanged |
| `Access-Control-Allow-Origin` for catalog on playos.dev **or** static snapshot | marketplace / foundation workflow | Live store spotlight | Recommendation: snapshot first |
| Featured/curated collections (optional) | marketplace metadata + catalog | Store merchandising | After metadata fields exist |
| Publisher profile fields (display name, website, avatar/banner URLs) | accountd/marketplace metadata | Detail pages + portal | Extend publisher profile storage |

### 4.8 Explicitly out of scope (for now)

- In-browser installation or device control from the web (installing happens in the device's
  Store app or via `playos deploy`).
- Payments, ratings/reviews, comments, user-generated content — v1 store is free-content only
  and has no moderation stack.
- A general-purpose CMS/build framework for the static sites (stays hand-written, dependency-free;
  a tiny build script for snapshots/WOFF2/checksums is fine).
- Autoplaying audio or any sound on load.
- Native apps for the web surfaces.

---

## 5. Phased roadmap

### Phase 1 — Polish and truth (no spec/API change; 1–2 sprints)

| Item | Repo(s) | Size |
|---|---|---|
| A1 truth pass (+ `data/shipped.json`) | foundation | S |
| A2 Get PlayOS page | foundation | L |
| A3 hero terminal + facts | foundation | S-M |
| A5 static store snapshot strip | foundation (+ CI step) | S-M |
| A9 publishers page | foundation | M |
| A11 404 upgrade, A12 auth cleanup | foundation | S |
| B1 URL state/back-button + canonical `/app/<id>` | marketplace/web | S-M |
| B2 sort + load more; B11 edge polish | marketplace/web | S-M |
| B4 roles in session + account menu | cloud BFF + marketplace/web | S |
| B6 store identity from `/store` endpoint | marketplace/web | S |
| B7 ETag/cache/detail state handoff/offline | marketplace/web | S-M |
| B9 a11y + touch; B10 WOFF2 + CSP cleanup | marketplace/web | S-M |
| D1–D5 developer hub page | foundation (+ docs links) | M |
| E1 tokens + drift check, E5 font pipeline | foundation + marketplace + cloud templates | S-M |
| E3 motion spec doc | foundation docs | S |
| F1 a11y fixes, F2 robots/sitemap/JSON-LD, F3 privacy/terms, F5 link/HTML/axe CI | foundation + marketplace | M |

**Outcome:** the site tells players how to get PlayOS, stops over-promising, and points
developers and publishers at real quickstarts; the Store loses its worst friction (stateful
browsing, caching, a player-correct primary CTA, store identity); one design token file and
quality gates stop drift.

### Phase 2 — Mature the surfaces (spec-lite + BFF proxy; 2–3 sprints)

| Item | Repo(s) | Size |
|---|---|---|
| C1 catalog metadata extension (or rich-view endpoint) | spec + marketplace + tools + runtime | L |
| B3 rich detail (screenshots, release notes, versions, publisher) | marketplace/web | M |
| B2 category chips + recently-updated sort | marketplace/web | S |
| B5 SSR meta/OG for `/app/<id>`, sitemap, indexing decision | marketplace httpapi | M |
| B8 View Transitions + detail choreography | marketplace/web | S-M |
| C2–C7 publisher console (dashboard, packages, upload, admin, BFF proxy + tests) | cloud BFF + foundation `publisher.js` | L |
| A7 real keyboard/gamepad nav | foundation | S-M |
| A4 screenshot tour upgrade + responsive images | foundation | M |
| E2 cross-origin continuity, E3/E4 implementation, E5 fonts on store | all three | M |
| F4 analytics events, F6 Playwright E2E + snapshots | foundation + marketplace + cloud | M |

**Outcome:** publishers self-serve their whole lifecycle in the browser; store detail pages
become genuinely rich and shareable; the storefront feels instant and animated within a
disciplined motion system; gamepad/keyboard input is real.

### Phase 3 — Differentiators (2–3 sprints)

| Item | Repo(s) | Size |
|---|---|---|
| A6 interactive OpenXMB demo | foundation | L |
| A4 video tour (screen recording) | foundation | M |
| B12 featured/curated shelves (after metadata + store config) | spec + marketplace + web | M-L |
| B7 offline-first store (service worker optional) | marketplace/web | M |
| C admin stats + publisher analytics (downloads/installs) | marketplace API + BFF + UI | L |
| F7 localization (second locale proof) | all surfaces | L |
| Per-store theming for community/self-hosted stores | marketplace/web | M |

**Outcome:** the web experience itself becomes a reason to try PlayOS — a browser playable
preview, a live store, a publisher console that feels like the product, and self-hosted stores
that still feel first-party.

---

## 6. Dependencies and ordering notes

- **C1 (catalog fields)** unlocks B2 categories, B3 rich detail and B12 featured shelves. Do it
  spec-first in `playos-spec` (schema + `marketplace.md`), then regenerate both canonical test
  vectors (`playos-marketplace/internal/catalog/catalog_test.go` and the Python
  `playos_cli.store` golden vector) in the same change set, and confirm `playos-runtime`
  verification still accepts old and new catalogs (additive fields).
- **C7 (BFF proxy)** is independent of C1; C2–C6 UI can ship against existing package endpoints
  before metadata exists (publish/channels work today).
- **B5 (SSR meta)** is a `marketplaced` change; it must not alter API JSON responses (only HTML
  for `/app/<id>`), and portal tests must be extended.
- **A2 (install page)** needs a stable artifact naming convention for downloads; generate the
  version/checksum block from `playos-refdistro/versions.lock` and the release manifest rather
  than hand-editing.
- **No image/device change** is required by any Phase 1 item except adding the snapshot job to
  the existing Pages deploy workflow.

## 7. Verification and acceptance

Per surface, the standard gates are:

- **Foundation site**: `bash tools/check-public-auth.sh`, `node --check site/assets/*.js`, link
  checker, HTML validation, axe-core, Lighthouse budgets; manual keyboard + gamepad pass; every
  download/checksum link resolves against the release assets.
- **Store portal**: `go test ./internal/httpapi/...` (extend `portal_test.go` for canonical
  `/app/<id>` routing, SSR meta, status/error states, and unchanged API responses), `node --check
  web/assets/portal.js`, link checker + axe + Lighthouse budgets, Playwright smoke against
  `marketplaced` in dev mode or a stubbed static server.
- **Publisher console**: `go test ./internal/web/...` (fake marketplace server: role checks,
  same-origin CSRF, upload size/passthrough, error mapping, audit pagination), then a local
  public-stack rehearsal (`identity/scripts/test-public-local.sh` extension or a targeted
  publisher smoke: apply → approve → upload → publish → metadata → channels → audit).
- **Catalog changes**: both canonical vectors regenerated and equal; `check-sprints.sh`,
  `mdbook build`; `playos-runtime` CTest; `playos-tools` checker and SDK tests.
- **Cross-surface**: token drift check, motion/reduced-motion audit, and the existing
  `security-audit.sh --static` for any BFF/proxy additions.

## 8. Open questions (decisions needed before Phase 2)

1. **Signed catalog vs a separate rich view.** ~~Extend `catalog-v1` with small stable fields
   (`categories`, `publisher`, `updated_at`) and keep long/free-text (`release_notes`,
   `screenshots`) on an unsigned per-app view, or put everything in the signed catalog?~~
   **Resolved 2027-01-01 by Sprint 145:** the signed catalog is **not** extended — `playos-runtime`'s
   `playos_verify_catalog` enforces a strict item-key allowlist (`catalog_item_key`), so existing
   devices would reject a catalog carrying new keys. All new metadata goes on unsigned public views
   (`meta.json`, extended `/apps/{app_id}`, app metadata PUT); the signed catalog stays the authority
   for app list/version/size/sha256/url.
2. **Store app page indexing.** Should `/app/<id>` be indexable (SSR meta + sitemap) or remain
   `noindex`? *Recommendation:* index public catalog app pages; they are the main entry point
   from search and social.
3. **Live store on playos.dev.** Cross-origin fetch with CORS on `catalog.json` or a static
   snapshot refreshed by the Pages workflow? *Recommendation:* snapshot first, live later.
4. **Role exposure.** Add `roles` to `/auth/session` or have the Store call
   `/publisher/api/me`? *Recommendation:* add `roles` (self-only).
5. **Account page scope.** The BFF has no account/profile page today; do we add a minimal one
   (display name, email, linked devices, log out) in Phase 2, and does device listing need a
   new accountd endpoint?
6. **Store asset hosting.** Screenshots and banners need an upload path and storage under
   `/srv/marketplace` with size/type validation and a public URL policy; who owns asset
   retention and moderation?
7. **Vocabulary.** Standardize on "app" (game/theme/tool) in UI and extend the catalog `type`
   enum accordingly (spec change), or keep `type` strictly `game|theme`?
8. **Publisher stats.** Download/install counts and device-install signals are privacy-sensitive;
   decide whether the publisher console shows aggregate download counts first (simple server
   counters) and never per-player data.

## 9. Appendix — current file map

| Surface | Files | Notes |
|---|---|---|
| Landing page | `playos-foundation/site/index.html` (664 lines) | one page, inline scripts, anchors |
| Auth shims / publisher page | `playos-foundation/site/{signin,signup,publish,404}.html`, `assets/auth.{js,css}`, `assets/publisher.js`, `assets/publish.css` | `publish.html` served at `auth.playos.dev/publisher` |
| Foundation theme | `playos-foundation/site/assets/style.css` (699 lines) | canonical palette/typography |
| Store portal | `playos-marketplace/web/{index,app,notfound}.html`, `assets/portal.{js,css}`, `assets/config.js`, `assets/fonts/` | embedded via `web/embed.go` |
| Store API | `playos-marketplace/internal/httpapi/server.go`, `internal/catalog/`, `api/marketplace-v1.yaml` | catalog, packages, channels, metadata, deltas, audit |
| BFF | `playos-cloud/internal/web/{server.go,publisher.go}`, `identity/keycloak/themes/playos/` | auth session, `/activate`, `/publisher` + proxy, login theme |
| Spec | `playos-spec/schemas/catalog-v1.json`, `src/marketplace.md`, `src/store-client.md`, `src/package-format.md` | catalog schema is closed (`additionalProperties: false`) |
| Existing checks | `playos-foundation/tools/check-public-auth.sh`, `playos-marketplace/internal/httpapi/portal_test.go`, `playos-cloud/internal/web/{server,publisher}_test.go` | extend these rather than adding parallel harnesses |

## 10. Sprint mapping (2027-01-01)

The proposals are specified as ten web-only sprints in `playos-spec/src/sprints/` (Lane R; no OS
image, kernel, ABI or signed `catalog-v1` change):

| Sprint | Title | Implements |
|---|---|---|
| S141 | PlayOS.dev Truth, Get PlayOS and Developer/Publishing Pages | A1, A2, A3, A5, A9, A11, A12, D1–D5 |
| S142 | Store Portal Fluidity and Player Storefront Polish | B1, B2 (sort/paging), B4, B6, B7, B9, B10 (portal CSS/CSP), B11 |
| S143 | Shared Web Design System, Motion and Font Pipeline | E1–E5 |
| S144 | Web Trust, Accessibility, Discoverability and CI Quality Gates | A10, F1–F6 |
| S145 | Store App Metadata and Rich View API | §4.7 metadata (unsigned views; resolves §8 Q1) |
| S146 | Rich App Detail, Shareable Pages and Store Transitions | B2 (categories/updated sort), B3, B5, B8 |
| S147 | Publisher Console (Web Dashboard, Upload and Admin) | C2–C8 (+ C6 audit/console, C7 BFF proxy) |
| S148 | Controller Navigation, Interactive Demo and Media Tour | A4, A6, A7 |
| S149 | Community Store Identity, Offline Store, Merchandising and Publisher Stats | B7 (offline SW), B12, C admin stats, §4.7 store identity |
| S150 | Web Localization and Internationalization | F7 |

Order: S141 → S142 → S143 → S144 → S145 → S146 → S147 → S148 → S149 → S150 (S146/S147 gate on
S145; S148 may run after S143; S150 last). Phase mapping from §5 is unchanged: Sprint 141–144 =
Phase 1, 145–148 = Phase 2, 149–150 = Phase 3.
