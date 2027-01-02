// SPDX-License-Identifier: MIT
const { test, expect } = require("@playwright/test");
const AxeBuilder = require("@axe-core/playwright").default;
const { CONTENT_PAGES, isolate, serveAuthHost } = require("./helpers");

test.beforeEach(async ({ context }) => {
  await isolate(context);
});

async function settle(page, name) {
  if (name === "index.html") {
    await page.waitForSelector(".spot-card");
    await page.waitForSelector(".shipped-item");
  } else if (name === "install.html") {
    await page.waitForSelector(".download-row");
  } else if (name === "developers.html") {
    await page.waitForSelector(".download-row");
  } else if (name === "demo.html") {
    await page.waitForSelector("#demo-app.demo-ready .demo-rail-item");
  }
  await page.waitForTimeout(100);
}

async function audit(page) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  const serious = results.violations.filter(
    (v) => v.impact === "serious" || v.impact === "critical"
  );
  const summary = results.violations.map(
    (v) => `${v.impact || "unknown"} ${v.id}: ${v.nodes.length} node(s)`
  );
  if (summary.length) {
    console.log("axe findings:", summary.join("; "));
  }
  return { serious, total: results.violations.length };
}

for (const name of CONTENT_PAGES) {
  test(`${name} has no serious/critical axe violations`, async ({ page }) => {
    await page.goto("/" + name);
    await settle(page, name);
    const { serious } = await audit(page);
    expect(
      serious.map(
        (v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`
      ),
      `serious/critical axe violations on ${name}`
    ).toEqual([]);
  });
}

test("publisher page has no serious/critical axe violations", async ({ page, context }) => {
  await serveAuthHost(context);
  await page.goto("/publish.html");
  await expect(page.getByText("Sign in to apply")).toBeVisible();
  const { serious } = await audit(page);
  expect(
    serious.map(
      (v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`
    ),
    "serious/critical axe violations on /publisher"
  ).toEqual([]);
});
