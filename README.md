# playos-foundation
Public website, governance, roadmap, community guidelines, branding, and organizational resources for the PlayOS Foundation.

## Website

The PlayOS website is a static, dependency-free site (hand-written HTML/CSS, no
build step) in [`site/`](site/). It is published to GitHub Pages via
[`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) on every push to
`main`.

- Live: <https://playos.dev/>
- Local preview: open `site/index.html`, or run `python3 -m http.server -d site`
- Auth links (Sprint 103): `site/assets/config.js` sets `PLAYOS_PUBLIC_ORIGIN` to
  `https://auth.playos.dev`; `site/assets/auth.js` sends Sign Up/Sign In and the device
  activation note to that public identity stack. Check with
  `bash tools/check-public-auth.sh` (also runs in the Pages deploy workflow).
- Store link (Sprint 133): nav/hero/footer `data-store-link` entries check the
  PlayOSUniverse session; signed-in visitors go to <https://store.playos.dev/>, others to
  `signin.html?next=…`. `signin.html`/`signup.html` accept `?next=` (relative or the
  `https://store.playos.dev` origin), redirect authenticated sessions straight to `next`,
  and return to `next` after login through `auth.playos.dev`.
