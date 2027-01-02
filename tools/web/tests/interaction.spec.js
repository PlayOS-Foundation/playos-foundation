// SPDX-License-Identifier: MIT
/* Sprint 148 — landing tour + gamepad navigation + demo.html interactive preview. */
const { test, expect } = require("@playwright/test");
const AxeBuilder = require("@axe-core/playwright").default;
const { isolate, collectErrors } = require("./helpers");

const PAD = { A: 0, B: 1, LB: 4, RB: 5, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 };

test.beforeEach(async ({ context }) => {
  await isolate(context);
});

async function installFakeGamepad(page) {
  await page.addInitScript(() => {
    window.__opened = [];
    window.open = (url) => {
      window.__opened.push(String(url));
      return null;
    };
    window.__makePad = () => ({
      id: "PlayOS Fake Pad",
      index: 0,
      connected: true,
      mapping: "standard",
      axes: [0, 0, 0, 0],
      timestamp: 1,
      buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
    });
    window.__pad = null;
    Object.defineProperty(navigator, "getGamepads", {
      configurable: true,
      value: () => (window.__pad ? [window.__pad] : []),
    });
  });
}

async function connectPad(page, indicator) {
  await page.evaluate(() => {
    window.__pad = window.__makePad();
  });
  await expect(indicator).toBeVisible();
}

async function disconnectPad(page, indicator) {
  await page.evaluate(() => {
    window.__pad = null;
  });
  await expect(indicator).toBeHidden();
}

async function pressPad(page, button, holdMs = 140) {
  await page.evaluate((b) => {
    window.__pad.buttons[b].pressed = true;
    window.__pad.buttons[b].value = 1;
  }, button);
  await page.waitForTimeout(holdMs);
  await page.evaluate((b) => {
    window.__pad.buttons[b].pressed = false;
    window.__pad.buttons[b].value = 0;
  }, button);
  await page.waitForTimeout(140);
}

test("landing: synthetic gamepad connects, jumps sections, activates A/B and drives the carousel", async ({
  page,
}) => {
  const errors = collectErrors(page);
  await installFakeGamepad(page);
  await page.goto("/index.html");
  await expect(page.locator("#screenshot-carousel")).toBeVisible();
  const indicator = page.locator("[data-gamepad-status]");
  await expect(indicator).toBeHidden();
  await connectPad(page, indicator);

  // D-pad down scrolls to the next section, up returns towards the top.
  await pressPad(page, PAD.DOWN);
  await page.waitForFunction(() => window.scrollY > 100);
  await page.evaluate(() => window.scrollTo({ top: 0, left: 0, behavior: "instant" }));
  await page.waitForFunction(() => window.scrollY === 0);

  // A on the body runs the hero "A For players" action: jump to #today.
  await page.evaluate(() => {
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  });
  await pressPad(page, PAD.A);
  await page.waitForFunction(() => window.scrollY > 100);

  // B opens GitHub (recorded by the stubbed window.open).
  await pressPad(page, PAD.B);
  const opened = await page.evaluate(() => window.__opened);
  expect(opened).toContain("https://github.com/PlayOS-Foundation");

  // LB/RB drive the carousel.
  await page.evaluate(() => document.getElementById("screenshots").scrollIntoView());
  await page.waitForTimeout(150);
  await expect(page.locator("#carousel-counter")).toHaveText("1 / 12");
  await pressPad(page, PAD.RB);
  await expect(page.locator("#carousel-counter")).toHaveText("2 / 12");
  await expect(page.locator("#carousel-caption-text")).toContainText("PlayOS Home");
  await pressPad(page, PAD.LB);
  await expect(page.locator("#carousel-counter")).toHaveText("1 / 12");

  // Typing in a field swallows gamepad actions.
  await page.evaluate(() => {
    const input = document.createElement("input");
    input.id = "tmp-input";
    document.body.appendChild(input);
    input.focus();
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
  });
  await page.waitForFunction(() => window.scrollY === 0);
  await pressPad(page, PAD.DOWN);
  const scrolled = await page.evaluate(() => window.scrollY);
  expect(scrolled).toBeLessThan(20);
  await page.evaluate(() => document.getElementById("tmp-input").remove());

  await disconnectPad(page, indicator);
  expect(errors).toEqual([]);
});

test("landing: carousel controls, captions, picture sources, lightbox and focus management", async ({
  page,
}) => {
  await installFakeGamepad(page);
  await page.goto("/index.html");
  await page.evaluate(() => document.getElementById("screenshots").scrollIntoView());
  await expect(page.locator("#carousel-counter")).toHaveText("1 / 12");

  // Responsive picture markup and loading hints.
  const firstImg = page.locator(".carousel-slide").first().locator("img");
  await expect(firstImg).toHaveAttribute("loading", "eager");
  await expect(firstImg).toHaveAttribute("fetchpriority", "high");
  await expect(page.locator(".carousel-slide").nth(1).locator("img")).toHaveAttribute("loading", "lazy");
  const srcset = await page.locator(".carousel-slide").first().locator("source").getAttribute("srcset");
  expect(srcset).toContain("profiles-640.webp 640w");
  expect(srcset).toContain("profiles-1280.webp 1280w");
  expect(srcset).toContain("profiles-1920.webp 1920w");
  const preload = await page.locator("#tour-preload").getAttribute("imagesrcset");
  expect(preload).toContain("assets/screenshots/home-1920.webp 1920w");

  // Pause/play toggle.
  const toggle = page.locator("#carousel-toggle");
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await expect(toggle).toContainText("Play");
  await toggle.click();
  await expect(toggle).toContainText("Pause");

  // Next/prev, dots and per-slide captions.
  const caption = page.locator("#carousel-caption-text");
  await expect(caption).toContainText("PlayOS profile picker");
  await page.locator(".carousel-next").click();
  await expect(page.locator("#carousel-counter")).toHaveText("2 / 12");
  await expect(caption).toContainText("PlayOS Home");
  await page.locator(".carousel-dot").nth(2).click();
  await expect(page.locator("#carousel-counter")).toHaveText("3 / 12");
  await expect(caption).toContainText("Game Library");

  // Open the full-size lightbox.
  await page.locator("#tour-open").click();
  const lightbox = page.locator("#tour-lightbox");
  await expect(lightbox).toBeVisible();
  await expect(lightbox).toHaveAttribute("role", "dialog");
  await expect(lightbox).toHaveAttribute("aria-modal", "true");
  await expect(page.locator(".lightbox-thumb")).toHaveCount(12);
  await expect(page.locator("#lightbox-counter")).toHaveText("3 / 12");
  await expect(page.locator("#lightbox-caption")).toContainText("Game Library");
  await expect(lightbox.locator(".lightbox-thumb").nth(2)).toHaveAttribute("aria-current", "true");

  // Thumbnails select a slide.
  await lightbox.locator(".lightbox-thumb").nth(5).click();
  await expect(page.locator("#lightbox-counter")).toHaveText("6 / 12");
  await expect(page.locator("#lightbox-caption")).toContainText("PlayOS Store catalog");

  // Keyboard: arrow keys navigate, Escape closes and focus returns to the trigger.
  await page.keyboard.press("ArrowRight");
  await expect(page.locator("#lightbox-counter")).toHaveText("7 / 12");
  await page.keyboard.press("ArrowLeft");
  await expect(page.locator("#lightbox-counter")).toHaveText("6 / 12");
  // Tab stays trapped inside the dialog.
  await page.keyboard.press("Shift+Tab");
  const inside = await page.evaluate(() => document.getElementById("tour-lightbox").contains(document.activeElement));
  expect(inside).toBe(true);
  await page.keyboard.press("Escape");
  await expect(lightbox).toBeHidden();
  await expect(page.locator("#tour-open")).toBeFocused();

  // Gamepad inside the lightbox: opens on the carousel slide (3 / 12), RB steps, B closes.
  await page.locator("#tour-open").click();
  await expect(lightbox).toBeVisible();
  await expect(page.locator("#lightbox-counter")).toHaveText("3 / 12");
  await connectPad(page, page.locator("[data-gamepad-status]"));
  await pressPad(page, PAD.RB);
  await expect(page.locator("#lightbox-counter")).toHaveText("4 / 12");
  await pressPad(page, PAD.B);
  await expect(lightbox).toBeHidden();
  await expect(page.locator("#tour-open")).toBeFocused();
});

test("landing: links to the interactive preview from the hero and the tour", async ({ page }) => {
  await page.goto("/index.html");
  await expect(page.locator('.cta-row a[href="demo.html"]')).toBeVisible();
  await expect(page.locator('#screenshots a[href="demo.html"]')).toBeVisible();
});

test("demo.html: keyboard drives Home, Library and Store with no network calls", async ({ page }) => {
  const errors = collectErrors(page);
  const requests = [];
  page.on("request", (r) => requests.push(r.url()));
  await page.goto("/demo.html");
  await expect(page.locator("#demo-app.demo-ready .demo-rail-item")).toHaveCount(4);
  await expect(page.locator("h1")).toHaveText("Try the PlayOS interface");
  await expect(page.locator("#preview")).toContainText("Interactive preview — not device footage");

  // No network calls beyond the page's own static assets.
  const disallowed = requests.filter((u) => /\/data\/|\/api\//.test(u));
  expect(disallowed).toEqual([]);

  const state = () => page.evaluate(() => window.PlayOSDemo.getState());
  expect((await state()).scene).toBe("home");

  // Home rail → Right enters the shelf → Enter opens the highlighted card.
  await page.locator("#demo-rail-0").focus();
  await page.keyboard.press("ArrowRight");
  expect((await state()).zone).toBe("shelf");
  await page.keyboard.press("Enter");
  await expect(page.locator("#demo-caption")).toContainText("Opened Rehearsal Run");
  await page.keyboard.press("Escape");
  expect((await state()).zone).toBe("rail");

  // Games rail → Enter opens the Library grid; arrows move; B/Escape goes back.
  await page.keyboard.press("Enter");
  await expect(page.locator("#demo-app")).toHaveAttribute("data-scene", "library");
  await expect(page.locator("#demo-caption")).toContainText("Library");
  await page.keyboard.press("ArrowRight");
  expect((await state()).lib).toBe(1);
  await page.keyboard.press("Enter");
  await expect(page.locator("#demo-caption")).toContainText("Opened Creepers Crawl");
  await page.keyboard.press("Escape");
  await expect(page.locator("#demo-app")).toHaveAttribute("data-scene", "home");

  // Store rail → Enter opens the Store list; Down moves; Enter selects; Escape back.
  await page.keyboard.press("ArrowDown");
  expect((await state()).rail).toBe(1);
  await page.keyboard.press("Enter");
  await expect(page.locator("#demo-app")).toHaveAttribute("data-scene", "store");
  await page.keyboard.press("ArrowDown");
  expect((await state()).store).toBe(1);
  await page.keyboard.press("Enter");
  await expect(page.locator("#demo-caption")).toContainText("Selected Colors Palette");
  await page.keyboard.press("Escape");
  await expect(page.locator("#demo-app")).toHaveAttribute("data-scene", "home");
  expect((await state()).zone).toBe("rail");

  // H/J/K/L aliases work too (K = up in the rail).
  await page.keyboard.press("k");
  expect((await state()).rail).toBe(0);

  // Axe on the interactive preview (store scene).
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page.locator("#demo-app")).toHaveAttribute("data-scene", "store");
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  const serious = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(
    serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)
  ).toEqual([]);
  expect(errors).toEqual([]);
});

test("demo.html: gamepad drives the preview and shows the connected indicator", async ({ page }) => {
  await installFakeGamepad(page);
  await page.goto("/demo.html");
  await expect(page.locator("#demo-app.demo-ready .demo-rail-item")).toHaveCount(4);
  const indicator = page.locator("#demo-app [data-gamepad-status]");
  await connectPad(page, indicator);
  const state = () => page.evaluate(() => window.PlayOSDemo.getState());

  await pressPad(page, PAD.DOWN);
  expect((await state()).rail).toBe(1);
  await pressPad(page, PAD.A);
  await expect(page.locator("#demo-app")).toHaveAttribute("data-scene", "store");
  await pressPad(page, PAD.DOWN);
  expect((await state()).store).toBe(1);
  await pressPad(page, PAD.B);
  await expect(page.locator("#demo-app")).toHaveAttribute("data-scene", "home");
  await disconnectPad(page, indicator);
});

test.describe("demo.html without JavaScript", () => {
  test.use({ javaScriptEnabled: false });

  test("fallback shows the preview label, a screenshot and a link to the tour", async ({ page }) => {
    await page.goto("/demo.html");
    const fallback = page.locator(".demo-fallback");
    await expect(fallback).toBeVisible();
    await expect(fallback).toContainText("Interactive preview — not device footage");
    await expect(fallback.locator("picture img")).toBeVisible();
    await expect(fallback.locator('a[href="index.html#screenshots"]')).toBeVisible();
  });
});

test.describe("reduced motion", () => {
  test.use({ reducedMotion: "reduce" });

  test("landing carousel does not autoplay and the pause control reports reduced motion", async ({
    page,
  }) => {
    await page.goto("/index.html");
    await page.evaluate(() => document.getElementById("screenshots").scrollIntoView());
    const toggle = page.locator("#carousel-toggle");
    await expect(toggle).toBeDisabled();
    await expect(toggle).toHaveAttribute("aria-label", "Autoplay disabled (reduced motion)");
    await expect(page.locator("#carousel-counter")).toHaveText("1 / 12");
    await page.waitForTimeout(5500);
    await expect(page.locator("#carousel-counter")).toHaveText("1 / 12");
  });
});
