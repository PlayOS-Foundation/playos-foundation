# Web i18n (Sprint 150)

The public web surfaces are localized at runtime from committed per-locale JSON
files. English stays in the HTML/JS as the default and fallback, so every page
still works with JavaScript disabled or when a locale fetch fails.

## Locale files

| Surface | Files | Keys |
|---|---|---|
| `playos.dev` (Foundation pages, auth pages, publisher console) | `site/i18n/en.json`, `site/i18n/de.json` | 660 |
| `store.playos.dev` (Store portal) | `web/i18n/en.json`, `web/i18n/de.json` | 93 |
| BFF `/activate` + error page | Go maps in `playos-cloud/internal/web/i18n.go` | ~20 |
| Keycloak login theme | `identity/keycloak/themes/playos/login/messages/messages_{en,de}.properties` | 10 |

Rules (enforced by `tools/i18n-check.py` and `web/tools/i18n-check.py`):

- `en.json` is the mandatory baseline; keys are flat, dotted, sorted and values
  are non-empty strings.
- Every translated locale must have **identical key sets** (missing key = error,
  extra key = warning), identical `{placeholder}` sets and sorted keys; duplicate
  JSON keys are rejected. `_meta` (`{"name":"Deutsch","status":"community-draft"}`)
  is allowed and ignored by parity.
- The checker scans `site/*.html` + `site/assets/*.js` (or `web/*.html` +
  `web/assets/*.js`) for `data-i18n="key"`, `data-i18n-attr="attr:key;..."` and
  JS `t("key")` calls and fails on keys absent from `en.json`.
- Locale filenames must match `^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$`; only `en` and
  `de` are served today. Locale JSON files are not scanned by
  `tools/check-license.sh`; new JS files carry the SPDX header.

## Key namespaces

- `page.<page-stem>.<slug>` — static HTML text and attribute strings (deduplicated
  across pages when the text is identical).
- `store.<page-stem>.<slug>` — Store portal static HTML strings.
- `js.<file>.<slug>` — strings rendered by JavaScript (`auth`, `site`, `tour`,
  `demo`, `publisher`, `portal`), always called as
  `t("key", null, "English fallback")` so offline/loader-failure rendering keeps
  English text.
- `i18n.language`, `i18n.draft_note` — loader chrome.
- **Reserved for S158 (Store app display metadata):** `category.<slug>` for the
  19 canonical category labels (`game`, `demo`, `sdk-sample`, `sample`, `tool`,
  `theme`, `audio`, `graphics`, `asset-pack`, `action`, `adventure`, `arcade`,
  `puzzle`, `racing`, `rpg`, `shooter`, `simulation`, `sports`, `strategy`) plus
  the publisher/category console strings S158 adds. S158 adds both `en` and `de`
  entries and runs both checkers; S150 does not pre-seed unused keys.

## Runtime

`site/assets/i18n.js` (Foundation) and `web/assets/i18n.js` (portal) are
dependency-free loaders exposing `window.PlayOSI18n = { t, getLocale, setLocale,
supported, ready }`:

- Selection precedence: `?lang=<code>` (validated against the allowlist and
  persisted to `localStorage["playos.lang"]`) → `localStorage` → browser
  `navigator.language` prefix → `<html lang>` → `en`. Unknown codes are ignored.
- Loads `/i18n/en.json` and `/i18n/<locale>.json` with same-origin `fetch`,
  merges the locale over English, sets `<html lang>`, applies `[data-i18n]`
  textContent and `[data-i18n-attr]` attributes (attribute/textContent writes
  only — never `innerHTML`), injects the footer language switcher and dispatches
  `playos:i18n`.
- Missing keys fall back to English and then to the caller's `t(..., fallback)`
  text; the loader never displays key names. No locale HTML files are generated
  and the static pages stay English defaults.
- Portal script order: `config.js`, `i18n.js`, `portal.js` (all `defer`); the
  portal boots after `PlayOSI18n.ready` and the service worker precaches
  `/i18n/en.json`, `/i18n/de.json` and `i18n.js` for offline use. `notfound.html`
  has CSP `script-src 'none'` and stays English.
- `publish.html` / `auth.js` / `site.js` / `tour.js` wait for
  `PlayOSI18n.ready` before rendering localized UI.

## Locale selection on BFF pages

`/activate` and the sign-in error page accept `?lang=en|de`, honor the shared
`playos.lang` cookie and fall back to `Accept-Language`, defaulting to English.
Keycloak resolves `messages_de.properties` via `theme.properties` `locales=en,de`
(browser locale or `ui_locales=de`); `identity/scripts/check-keycloak-messages.sh`
checks key/placeholder parity in CI.

## Translation status

`de` is a machine/AI-assisted **community draft pending native review**
(`_meta.status: "community-draft"`); the footer shows a draft note in non-English
locales. Core navigation, landing, install, publisher onboarding, Store portal
and BFF/Keycloak strings are translated; remaining secondary keys intentionally
carry the English source text (per-key English fallback) until native review.

## Layout and accessibility

German strings are longer; pages were checked at 360 px and 1280 px (Playwright
locale specs, axe clean), CSS wraps/truncates without inline styles. Sizes,
dates and counts use `Intl` (`formatSize`, `fmtDate`, `fmtSize`, the landing status
clock). RTL is out of scope; media/OG images and the spec site stay English.
