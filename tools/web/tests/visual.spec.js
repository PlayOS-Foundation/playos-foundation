// SPDX-License-Identifier: MIT
const { test, expect } = require("@playwright/test");
const { CONTENT_PAGES, isolate } = require("./helpers");

test.use({ reducedMotion: "reduce", timezoneId: "UTC", locale: "en-US" });

const VIEWPORTS = [
  { label: "desktop", width: 1280, height: 900 },
  { label: "mobile", width: 390, height: 844 },
];

async function settle(page, name) {
  if (name === "index.html") {
    await page.waitForSelector(".spot-card");
    await page.waitForSelector(".shipped-item");
  } else if (name === "install.html" || name === "developers.html") {
    await page.waitForSelector(".download-row");
  } else if (name === "demo.html") {
    await page.waitForSelector("#demo-app.demo-ready .demo-rail-item");
  }
  await page.waitForTimeout(100);
}

for (const viewport of VIEWPORTS) {
  for (const name of CONTENT_PAGES) {
    test(`${name} ${viewport.label} matches its visual baseline`, async ({ page, context }) => {
      await isolate(context);
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await page.clock.setFixedTime(new Date("2027-01-01T12:00:00Z"));
      await page.goto("/" + name, { waitUntil: "load" });
      await settle(page, name);
      await page.evaluate(async () => {
        await document.fonts.ready;
      });
      await page.evaluate(() => {
        document.body.style.backgroundAttachment = "scroll";
        document.querySelectorAll('img[loading="lazy"]').forEach((img) => {
          img.loading = "eager";
        });
      });
      await page.waitForFunction(() => Array.from(document.images).every((img) => img.complete));
      await page.waitForFunction(
        () => !document.querySelector(".spot-card") || document.querySelectorAll(".spot-icon img").length === 0
      );
      await page.waitForTimeout(100);
      await expect(page).toHaveScreenshot(`${name.replace(".html", "")}-${viewport.label}.png`, {
        fullPage: false,
        animations: "disabled",
        maxDiffPixelRatio: 0.01,
      });
    });
  }
}
