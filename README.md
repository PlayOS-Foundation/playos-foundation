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
  (publishing pipeline, channels, self-hosting), `404.html`, `signin.html` /
  `signup.html` (auth redirect shims), `publish.html` (served at
  `https://auth.playos.dev/publisher`).

### Data snapshots (Sprint 141)

`site/data/` holds small JSON files rendered progressively by `site/assets/site.js`:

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

### Site checks

```sh
bash tools/check-public-auth.sh   # identity wiring: config.js first, redirect shim, Store links, no stale copy, JS syntax
bash tools/check-site.sh          # data snapshots + HTML well-formedness, links/anchors, meta/landmarks, no build tooling
```

Both run in the Pages deploy workflow.

### Identity, Store and publishing wiring

- **Auth links (Sprint 103, cleaned up in Sprint 141):** `site/assets/config.js` sets
  `PLAYOS_PUBLIC_ORIGIN` to `https://auth.playos.dev`; `signin.html` / `signup.html`
  share `site/assets/auth-redirect.js` (`data-mode="signin|signup"`) and forward to the
  hosted PlayOS-themed Keycloak flow with an allowlisted `?next=` (relative path or
  `https://store.playos.dev` origin).
- **Store links (Sprint 133):** nav/hero/footer `data-store-link` entries check the
  PlayOSUniverse session via `assets/auth.js`; signed-in visitors go to
  <https://store.playos.dev/>, others to `https://auth.playos.dev/auth/login?next=…`.
- **Publisher page (Sprint 126):** `site/publish.html` (+ `assets/publisher.js`,
  `assets/publish.css`) is served by the PlayOSUniverse BFF at
  <https://auth.playos.dev/publisher>; signed-in players apply to become publishers,
  admins approve/reject applications, and approved publishers get `playos auth login` +
  `playos publish` instructions. `publishers.html` on playos.dev explains the flow.
