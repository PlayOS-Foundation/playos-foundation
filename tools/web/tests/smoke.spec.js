// SPDX-License-Identifier: MIT
const { test, expect } = require("@playwright/test");
const {
  BASE_URL,
  CONTENT_PAGES,
  isolate,
  serveAuthHost,
  collectErrors,
} = require("./helpers");

test.beforeEach(async ({ context }) => {
  await isolate(context);
});

test.describe("page loads", () => {
  for (const name of CONTENT_PAGES) {
    test(`${name} loads with one h1, trust links and no errors`, async ({ page }) => {
      const errors = collectErrors(page);
      await page.goto("/" + name);
      await expect(page.locator("h1")).toHaveCount(1);
      await expect(page.locator("h1")).toBeVisible();
      expect((await page.title()).length).toBeGreaterThan(0);
      await expect(page.locator(".footer-legal a")).toHaveCount(6);
      await page.waitForTimeout(150);
      expect(errors).toEqual([]);
    });
  }
});

test("skip link moves keyboard focus to main content", async ({ page }) => {
  await page.goto("/privacy.html");
  await page.keyboard.press("Tab");
  await expect(page.locator(".skip-link")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("#main")).toBeFocused();
});

test("mobile nav toggle opens and closes the menu", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/index.html");
  const toggle = page.locator("#nav-toggle");
  await expect(toggle).toBeVisible();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator("#nav-links")).toHaveClass(/open/);
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(page.locator("#nav-links")).not.toHaveClass(/open/);
});

test("hero boot terminal reveals and replays", async ({ page }) => {
  await page.goto("/index.html");
  const terminal = page.locator("[data-hero-terminal]");
  await expect(terminal).toHaveClass(/terminal-done/, { timeout: 6000 });
  await expect(terminal.locator(".terminal-line.show")).toHaveCount(7);
  const replay = page.locator("[data-terminal-replay]");
  await expect(replay).toBeVisible();
  await replay.click();
  await expect(terminal).not.toHaveClass(/terminal-done/);
  await expect(terminal).toHaveClass(/terminal-done/, { timeout: 6000 });
  await expect(terminal.locator(".terminal-line.show")).toHaveCount(7);
});

test("screenshot carousel advances with buttons and arrow keys", async ({ page }) => {
  await page.goto("/index.html");
  const carousel = page.locator("#screenshot-carousel");
  await expect(carousel).toBeVisible();
  const track = carousel.locator(".carousel-track");
  await expect(carousel.locator(".carousel-dot")).toHaveCount(12);
  await carousel.locator(".carousel-next").click();
  await expect.poll(() => track.evaluate((el) => el.style.transform)).toBe("translateX(-100%)");
  await expect(carousel.locator(".carousel-dot").nth(1)).toHaveAttribute("aria-current", "true");
  await carousel.locator(".carousel-prev").click();
  await expect.poll(() => track.evaluate((el) => el.style.transform)).toBe("translateX(0%)");
  await carousel.focus();
  await page.keyboard.press("ArrowRight");
  await expect.poll(() => track.evaluate((el) => el.style.transform)).toBe("translateX(-100%)");
});

test("copy buttons copy the target text and show feedback", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/install.html");
  const btn = page.locator('.copy-btn[data-copy-target="#verify-sidecar"]');
  await btn.scrollIntoViewIfNeeded();
  await btn.click();
  await expect(btn).toHaveText("Copied");
  const target = (await page.locator("#verify-sidecar").textContent()).trim();
  const clip = await page.evaluate(() => navigator.clipboard.readText());
  expect(clip).toBe(target);
  await expect(btn).toHaveText("Copy", { timeout: 4000 });
});

test("store spotlight renders snapshot cards with fallback icons", async ({ page }) => {
  await page.goto("/index.html");
  const cards = page.locator(".spot-card");
  await expect(cards).toHaveCount(8);
  const hrefs = await cards.evaluateAll((els) => els.map((el) => el.getAttribute("href")));
  for (const href of hrefs) {
    expect(href.startsWith("https://store.playos.dev/app/")).toBe(true);
  }
  // store.playos.dev icons are blocked in tests, so the fallback initial shows
  // once the spotlight scrolls into view (the images are lazy).
  await page.locator("#spotlight").scrollIntoViewIfNeeded();
  await expect(page.locator(".spot-icon img")).toHaveCount(0);
  await expect(page.locator(".spot-icon").first()).not.toBeEmpty();
});

test("funnel events fire through the delegated handler", async ({ page, context }) => {
  await context.addInitScript(() => {
    window.__gcEvents = [];
    window.goatcounter = { count: (data) => window.__gcEvents.push(data) };
  });
  await page.goto("/index.html");
  await page.waitForSelector(".spot-card");
  await page.evaluate(() => {
    document.addEventListener("click", (ev) => ev.preventDefault());
    document.querySelector('a[data-gc-event="get-playos"]').click();
    document.querySelector(".spot-card").click();
  });
  const events = await page.evaluate(() => window.__gcEvents);
  expect(events).toEqual(
    expect.arrayContaining([
      { path: "/event/get-playos", title: "get-playos" },
      { path: "/event/open-store", title: "open-store" },
    ])
  );
});

test("analytics hooks are a no-op without GoatCounter", async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto("/install.html");
  const result = await page.evaluate(() => {
    let prevented = false;
    document.addEventListener("click", (ev) => {
      ev.preventDefault();
      prevented = true;
    });
    const link = document.querySelector('a[data-gc-event="get-playos"]');
    link.click();
    return {
      prevented,
      hasCounter: typeof window.goatcounter !== "undefined" && window.goatcounter !== null,
    };
  });
  expect(result.prevented).toBe(true);
  expect(result.hasCounter).toBe(false);
  await page.waitForTimeout(150);
  expect(errors).toEqual([]);
});

test("data-store-link falls back to sign-in when signed out", async ({ page }) => {
  await page.route("**/auth/session", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: {
        "Access-Control-Allow-Origin": BASE_URL,
        "Access-Control-Allow-Credentials": "true",
      },
      body: JSON.stringify({ enabled: true, authenticated: false }),
    })
  );
  await page.route(/https:\/\/auth\.playos\.dev\/auth\/login.*/, (route) =>
    route.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>auth</title>ok" })
  );
  await page.goto("/index.html");
  await page.locator('.nav-links a[data-store-link]').click();
  await expect(page).toHaveURL(
    "https://auth.playos.dev/auth/login?next=https%3A%2F%2Fstore.playos.dev%2F"
  );
});

test("nav shows an account menu with sign out when signed in", async ({ page }) => {
  await page.route("**/auth/session", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: {
        "Access-Control-Allow-Origin": BASE_URL,
        "Access-Control-Allow-Credentials": "true",
      },
      body: JSON.stringify({
        enabled: true,
        authenticated: true,
        sub: "s",
        email: "player@example.test",
        username: "player",
        roles: ["player", "publisher"],
      }),
    })
  );
  await page.goto("/index.html");
  const button = page.locator("#nav-links .auth-menu-button");
  await expect(button).toBeVisible();
  await expect(button).toContainText("player");
  await expect(page.locator('#nav-links a[href*="/auth/login"]')).toHaveCount(0);
  await expect(page.locator('#nav-links a[href*="/auth/register"]')).toHaveCount(0);

  await button.click();
  const menu = page.locator("#nav-account-menu");
  await expect(menu).toBeVisible();
  await expect(button).toHaveAttribute("aria-expanded", "true");
  await expect(menu.locator('a[href="https://store.playos.dev/"]')).toHaveCount(1);
  await expect(menu).toContainText("Publisher console");
  const signout = menu.locator('a[href^="https://auth.playos.dev/auth/logout"]');
  await expect(signout).toHaveText("Sign out");
  await expect(signout).toHaveAttribute(
    "href",
    "https://auth.playos.dev/auth/logout?next=https%3A%2F%2Fplayos.dev%2F"
  );
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(button).toBeFocused();
});

test("account menu hides the publisher console for player-only sessions", async ({ page }) => {
  await page.route("**/auth/session", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: {
        "Access-Control-Allow-Origin": BASE_URL,
        "Access-Control-Allow-Credentials": "true",
      },
      body: JSON.stringify({
        enabled: true,
        authenticated: true,
        sub: "s",
        email: "player@example.test",
        username: "player",
        roles: ["player"],
      }),
    })
  );
  await page.goto("/install.html");
  const button = page.locator("#nav-links .auth-menu-button");
  await expect(button).toBeVisible();
  await button.click();
  const menu = page.locator("#nav-account-menu");
  await expect(menu).toBeVisible();
  await expect(menu).not.toContainText("Publisher console");
  await expect(menu.locator('a[href^="https://auth.playos.dev/auth/logout"]')).toHaveCount(1);
});

test("?lang=de renders the German draft, persists and falls back per key", async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto("/index.html?lang=de");
  await expect(page.locator("html")).toHaveAttribute("lang", "de");
  await expect(page.locator(".skip-link")).toHaveText("Zum Inhalt springen");
  await expect(page.locator('.nav-links a[href="#today"]')).toHaveText("Für Spieler");
  await expect(page.locator('.nav-links a[href="publishers.html"]')).toHaveText("Publisher");
  const switcher = page.locator(".lang-switcher");
  await expect(switcher).toBeVisible();
  await expect(switcher.locator('a[hreflang="de"]')).toHaveAttribute("aria-current", "true");
  await expect(switcher.locator(".lang-draft")).toContainText("Community-Übersetzungsentwurf");
  // The choice persists for later pages via localStorage.
  await page.goto("/install.html");
  await expect(page.locator("html")).toHaveAttribute("lang", "de");
  await expect(page.locator("h1")).toContainText("PlayOS auf Ihrem Handheld installieren");
  expect(errors).toEqual([]);
});

test("invalid ?lang= is ignored and missing de keys fall back to English", async ({ page }) => {
  await page.goto("/index.html?lang=xx");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.locator(".skip-link")).toHaveText("Skip to content");
  // A de file that omits keys falls back to English per key.
  await page.route("**/i18n/de.json", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ _meta: { name: "Deutsch" } }) })
  );
  await page.goto("/index.html?lang=de");
  await expect(page.locator("html")).toHaveAttribute("lang", "de");
  await expect(page.locator(".skip-link")).toHaveText("Skip to content");
  await expect(page.locator('.nav-links a[href="#today"]')).toHaveText("For players");
});

test("sign-in and sign-up shims forward to Keycloak with an allowlisted next", async ({ page }) => {
  await page.route("https://auth.playos.dev/auth/**", (route) =>
    route.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>auth</title>ok" })
  );
  await page.goto("/signin.html?next=https%3A%2F%2Fstore.playos.dev%2F");
  await expect(page).toHaveURL(
    "https://auth.playos.dev/auth/login?next=https%3A%2F%2Fstore.playos.dev%2F"
  );
  await page.goto("/signup.html");
  await expect(page).toHaveURL("https://auth.playos.dev/auth/register?next=%2F");
  await page.goto("/signin.html?next=https%3A%2F%2Fevil.example%2F");
  await expect(page).toHaveURL("https://auth.playos.dev/auth/login?next=%2F");
});

test("publisher page renders the signed-out card from the BFF 401", async ({ page, context }) => {
  await serveAuthHost(context);
  await page.goto("/publish.html");
  await expect(page).toHaveURL("https://auth.playos.dev/publisher");
  await expect(page.locator("h1")).toHaveCount(1);
  await expect(page.getByText("Sign in to apply")).toBeVisible();
  await expect(page.locator(".footer-legal a")).toHaveCount(6);
});

test.describe("reduced motion", () => {
  test.use({ reducedMotion: "reduce" });

  test("reveal sections are immediately visible and the carousel does not autoplay", async ({
    page,
  }) => {
    await page.goto("/index.html");
    const reveal = page.locator("#coming.reveal");
    await expect(reveal).toBeVisible();
    const style = await reveal.evaluate((el) => {
      const cs = getComputedStyle(el);
      return { opacity: cs.opacity, transform: cs.transform };
    });
    expect(style.opacity).toBe("1");
    expect(["none", "matrix(1, 0, 0, 1, 0, 0)"]).toContain(style.transform);
    const terminal = page.locator("[data-hero-terminal]");
    await expect(terminal).toHaveClass(/terminal-done/);
    await page.waitForTimeout(300);
    const trackStyle = await page
      .locator(".carousel-track")
      .evaluate((el) => el.style.transform || "");
    expect(trackStyle).toBe("translateX(0%)");
  });
});
