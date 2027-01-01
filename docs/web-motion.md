# PlayOS web motion specification

> **scope** motion language for the PlayOS web surfaces — `playos.dev` (playos-foundation/site), `store.playos.dev` (playos-marketplace/web) and the BFF auth pages
> **date** 2027-01-01 · **status** active (Sprint 143) · **tokens** `playos-foundation/site/assets/tokens.css`
> **companion** `playos-foundation/docs/web-experience-propositions.md` (§3 principles, §4.5 E3)

The PlayOS console is fast and quiet; the web should feel the same. Motion explains state
changes, never decorates idle content, and always yields to `prefers-reduced-motion`.

## 1. Tokens

All standard durations and easings come from `tokens.css`:

| Token | Value | Use |
|---|---|---|
| `--motion-instant` | `50ms` | press feedback (`:active` translate), micro state change |
| `--motion-fast` | `120ms` | colour/border-only feedback where no movement is involved |
| `--motion-base` | `180ms` | hover/focus colour+shadow transitions, dropdown/menu reveals, skip-link slide |
| `--motion-slow` | `240ms` | terminal line reveal, small opacity/transform fades |
| `--motion-slower` | `320ms` | larger panel transitions (reserved) |
| `--motion-reveal` | `550ms` | section scroll reveals and the screenshot carousel slide |
| `--motion-shimmer` | `1400ms` | skeleton loading shimmer |
| `--ease-out` | `cubic-bezier(0.22, 1, 0.36, 1)` | standard enter/exit easing |
| `--ease-reveal` | `cubic-bezier(0.22, 0.61, 0.36, 1)` | scroll reveal and carousel slide (decelerating) |

Ambient loops are component-specific and intentionally not tokenised: hero aurora (`16s`),
status-bar pulse (`2.4s`), terminal cursor blink (`1.1s`). They must be inside the reduced-motion
collapse (they are, via the global rule) and must not carry information on their own.

## 2. Stagger

Lists that animate in (cards, shipped strip, spotlight grid, skeleton rows) stagger by
**40 ms per item, capped at 12 items**; anything after the cap appears with the last item.
Stagger is CSS `transition-delay` derived from `:nth-child(n)` or a data index, never JS timers.
Current pages only stagger through DOM order (`reveal` observes sections, not items); item-level
stagger may be added within these limits.

## 3. Allowed triggers

Motion runs only on:

- **Appear**: section scroll reveal (`.reveal` → `.is-visible`, opacity + 18 px translate,
  `--motion-reveal --ease-out`), hero boot terminal line reveal (`--motion-slow`), skeleton shimmer.
- **Hover / focus**: colour, border, shadow and a small lift (≤ 4 px) on cards, buttons, repo rows,
  spotlight cards, account menu, links — **only on fine pointers** (`@media (hover: hover) and
  (pointer: fine)`). Coarse-pointer devices get the tap/active state instead.
- **State change**: menu open/close, filter/sort updates, "Load more", offline banner show/hide,
  skip-link slide-in on focus, copy-button "Copied" feedback.
- **Navigation**: carousel slide, history scroll restoration (instant, see §5).

Never animate: typing in the search field (filtering is instant), text selection, page load
blocking, or anything that delays input response.

## 4. Reduced motion

`@media (prefers-reduced-motion: reduce)` collapses all animations and transitions (duration
`0.01ms`, single iteration), `scroll-behavior` becomes `auto`, and `.reveal` elements are visible
immediately. Any future scroll-driven animation (`animation-timeline: view()`) **must** be wrapped
in `@media (prefers-reduced-motion: no-preference)` — the duration override does not stop a
scroll timeline. With reduced motion the content is identical; only the transitions disappear.

## 5. Scroll behaviour

- Anchor links, `html { scroll-behavior: smooth }` and **explicit controller-driven section jumps**
  are the only smooth scrolling. The landing page's gamepad D-pad scrolls to the next/previous
  section with `scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" })` in
  DOM order (`what → today → shipped → screenshots → spotlight → coming → publishers →
  developers`); wheel/touch/scrollbar scrolling is never intercepted and the landing page has
  no global keyboard shortcuts.
- History restoration (`back`/`forward`, reload) must be **instant**: the Store portal saves
  `window.scrollY` in `history.state` and restores with
  `window.scrollTo({ top, left: 0, behavior: "instant" })` (`scrollToInstant` in
  `portal.js`) — never rely on the stylesheet's smooth scrolling for restoration, and do not
  remove that helper.

## 6. Implementation map

| Surface | File | Motion |
|---|---|---|
| Foundation site | `site/assets/style.css` | `@font-face` WOFF2; `.reveal` (`.js` class + IntersectionObserver in `site.js`); `.terminal-line` reveal + `[data-terminal-replay]`; `.skip-link` slide; `@media (hover: hover) and (pointer: fine)` blocks around every hover rule; carousel `transform var(--motion-reveal) var(--ease-reveal)`; ambient aurora/pulse/blink |
| Foundation tour + demo (S148) | `site/assets/tour.js`, `site/assets/gamepad.js`, `site/assets/demo.js`, `site/assets/style.css` | `.carousel-slide`/`.lightbox` transitions inherit the reduced-motion collapse (opacity/instant only); gamepad section jumps `scrollIntoView` smooth, `auto` under reduced motion; demo focus changes are CSS border/box-shadow state changes (no movement), no autoplay; `content-visibility: auto` on below-the-fold sections |
| Store portal | `web/assets/portal.css`, `web/assets/portal.js` | skeleton shimmer (`--motion-shimmer`), pointer-gated hover lifts (`.app-card`, `.btn`, `.spot-*`), `.skip-link`, `.auth-menu` reveal; `portal.js` handles history scroll restore (`scrollToInstant`) and view state changes without animation |
| BFF auth pages | `playos-cloud/internal/web/server.go` (`activateTmpl`) | shared tokens + `auth.css` card transitions only |

## 7. Review checklist

- New animation uses a `--motion-*`/`--ease-*` token, or is a documented ambient loop.
- Hover styling is inside `@media (hover: hover) and (pointer: fine)`.
- Scroll-driven rules sit inside `@media (prefers-reduced-motion: no-preference)`.
- Controller/keyboard-driven scrolling is explicit (gamepad D-pad only), never hijacks wheel/touch.
- With reduced motion emulated, the page renders all content instantly (no hidden `.reveal`),
  the carousel does not autoplay and controller section jumps use `behavior: "auto"`.
- History back/forward on the Store portal restores the scroll position instantly.
- No animation runs while the user types in a search field.
