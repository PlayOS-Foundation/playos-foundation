// SPDX-License-Identifier: MIT
/* Optional smoke for the PlayOSUniverse BFF pages.  Runs only when BFF_URL is
 * set (local `go run ./cmd/web` or the cloud workflow); the canonical axe/smoke
 * suite lives in playos-cloud/tools/webtest. */
const { test, expect } = require("@playwright/test");

const BFF_URL = process.env.BFF_URL;

test.describe("BFF pages", () => {
  test.skip(!BFF_URL, "BFF_URL is not set");

  test("/activate renders the signed-out device-link form", async ({ page, context }) => {
    await context.route("**/*", (route) =>
      route.request().url().startsWith(BFF_URL) ? route.continue() : route.abort()
    );
    await page.goto(BFF_URL + "/activate");
    await expect(page.locator("h1")).toHaveCount(1);
    await expect(page.locator("form")).toBeVisible();
  });

  test("/publisher renders the signed-out apply card", async ({ page, context }) => {
    await context.route("**/*", (route) =>
      route.request().url().startsWith(BFF_URL) ? route.continue() : route.abort()
    );
    // Served locally the page's public origin (auth.playos.dev) differs from the
    // BFF host, so point config.js at the local BFF to skip its forward guard.
    await page.route("**/assets/config.js*", (route) =>
      route.fulfill({
        status: 200,
        contentType: "text/javascript; charset=utf-8",
        body: `window.PLAYOS_PUBLIC_ORIGIN = ${JSON.stringify(BFF_URL)};\n`,
      })
    );
    await page.goto(BFF_URL + "/publisher");
    await expect(page.locator("h1")).toHaveCount(1);
    await expect(page.getByText("Sign in to apply")).toBeVisible();
  });
});
