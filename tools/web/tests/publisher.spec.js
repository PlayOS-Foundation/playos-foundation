// SPDX-License-Identifier: MIT
/* Publisher console (Sprint 147) — BFF mocked at the auth.playos.dev origin via
 * serveAuthHost({me, api}). Exercises every console tab, the admin views, the
 * inline confirmations, upload preflight/error mapping, and axe/responsive. */
const { test, expect } = require("@playwright/test");
const AxeBuilder = require("@axe-core/playwright").default;
const { isolate, serveAuthHost, collectErrors } = require("./helpers");

test.beforeEach(async ({ context }) => {
  await isolate(context);
});

function approvedMe(extra) {
  return Object.assign(
    {
      ok: true,
      username: "s27-player",
      email: "s27-player@example.test",
      roles: ["publisher"],
      role: "publisher",
      application: {
        id: 4,
        username: "s27-player",
        email: "s27-player@example.test",
        publisher_name: "Rehearsal Studio",
        website: "https://rehearsal.example.test",
        reason: "Ship rehearsal games on the PlayOS Store.",
        status: "approved",
        reviewed_by: "admin",
        reviewed_at: "2026-12-30T10:00:00Z",
        created_at: "2026-12-29T09:00:00Z",
        updated_at: "2026-12-30T10:00:00Z",
      },
    },
    extra || {}
  );
}

function basePackage(extra) {
  return Object.assign(
    {
      app_id: "com.example.rehearsal",
      name: "Rehearsal Run",
      version: "1.0.0",
      status: "published",
      channels: ["prod"],
      architecture: "x86_64",
      size: 1048576,
      updated_at: "2026-12-31T12:00:00Z",
      release_notes: "Initial release",
      categories: ["arcade"],
      download_url: "https://store.playos.dev/media/com.example.rehearsal-1.0.0.gpk",
      downloads: 1234,
    },
    extra || {}
  );
}

function parseJson(request) {
  const raw = request.postData();
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch (e) {
    return raw;
  }
}

/* Open the console as `me` with an `api` handler. Returns the calls log. */
async function openConsole(page, context, me, api, options) {
  const calls = [];
  const opts = options || {};
  await serveAuthHost(context, {
    me,
    requests: opts.requests,
    api: async (req) => {
      const body = parseJson(req.request);
      calls.push({ method: req.method, path: req.path, body });
      return api(Object.assign({}, req, { body }), calls);
    },
  });
  await page.goto("/publish.html");
  await expect(page).toHaveURL("https://auth.playos.dev/publisher");
  return calls;
}

test("approved publisher overview shows identity, lifecycle, checklist and CLI quickstart", async ({
  page,
  context,
}) => {
  const errors = collectErrors(page);
  const me = approvedMe();
  await openConsole(page, context, me, async ({ method, path }) => {
    if (method === "GET" && path === "/publisher/api/marketplace/packages") {
      return { status: 200, body: { ok: true, packages: [basePackage()] } };
    }
    return null;
  });
  await expect(page.getByRole("tab", { name: "Overview" })).toBeVisible();
  await expect(page.locator("#pub-tabs")).toBeVisible();
  await expect(page.locator(".pub-tabs .pub-tab")).toHaveCount(4);
  await expect(page.getByRole("tab", { name: "Featured" })).toHaveCount(0);
  await expect(page.locator(".pub-identity")).toContainText("Rehearsal Studio");
  await expect(page.locator(".pub-timeline")).toContainText("Admin review");
  await expect(page.locator(".pub-checklist")).toContainText("Upload your first package");
  await expect(page.locator("#pub-cli-steps")).toContainText("playos publish --store https://store.playos.dev");
  // Checklist ticks once the packages request resolves with a published package.
  await expect(page.locator(".pub-checklist li.done")).toHaveCount(3);
  expect(errors).toEqual([]);
});

test("tabs respond to keyboard navigation", async ({ page, context }) => {
  await openConsole(page, context, approvedMe(), async ({ method, path }) => {
    if (method === "GET" && path === "/publisher/api/marketplace/packages") {
      return { status: 200, body: { ok: true, packages: [] } };
    }
    return null;
  });
  const overview = page.getByRole("tab", { name: "Overview" });
  await expect(overview).toHaveAttribute("aria-selected", "true");
  await overview.focus();
  await page.keyboard.press("ArrowRight");
  const packages = page.getByRole("tab", { name: "Packages" });
  await expect(packages).toHaveAttribute("aria-selected", "true");
  await expect(packages).toBeFocused();
  await page.keyboard.press("End");
  await expect(page.getByRole("tab", { name: "Profile" })).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Home");
  await expect(overview).toHaveAttribute("aria-selected", "true");
  await expect(overview).toBeFocused();
});

test("packages tab lists packages, confirms actions, edits metadata and links to the store", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"], {
    origin: "https://auth.playos.dev",
  });
  const pkg = basePackage();
  const me = approvedMe();
  const calls = await openConsole(page, context, me, async ({ method, path, body }) => {
    if (method === "GET" && path === "/publisher/api/marketplace/packages") {
      return { status: 200, body: { ok: true, packages: [pkg] } };
    }
    if (method === "POST" && path === "/publisher/api/marketplace/packages/com.example.rehearsal/1.0.0/unpublish") {
      pkg.status = "unpublished";
      pkg.channels = [];
      return { status: 200, body: { ok: true } };
    }
    if (method === "POST" && path === "/publisher/api/marketplace/packages/com.example.rehearsal/1.0.0/publish") {
      pkg.status = "published";
      pkg.channels = ["prod"];
      return { status: 200, body: { ok: true } };
    }
    if (method === "POST" && path.endsWith("/channels/dev/publish")) {
      pkg.channels = ["prod", "dev"];
      return { status: 200, body: { ok: true } };
    }
    if (method === "POST" && path.endsWith("/channels/dev/unpublish")) {
      pkg.channels = ["prod"];
      return { status: 200, body: { ok: true } };
    }
    if (method === "POST" && path.endsWith("/channels/prod/unpublish")) {
      pkg.channels = [];
      return { status: 200, body: { ok: true } };
    }
    if (method === "PUT" && path.endsWith("/metadata")) {
      pkg.release_notes = body.release_notes;
      pkg.categories = body.categories;
      return { status: 200, body: { ok: true } };
    }
    return null;
  });

  await page.getByRole("tab", { name: "Packages" }).click();
  await expect(page.locator(".pkg-row")).toHaveCount(1);
  await expect(page.locator(".pkg-app")).toHaveText("com.example.rehearsal");
  await expect(page.locator(".pkg-row")).toContainText("1,234 downloads");
  await expect(page.locator(".pkg-status")).toHaveText("published");
  await expect(page.locator('.chan-btn[data-channel="prod"]')).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator('.chan-btn[data-channel="dev"]')).toHaveAttribute("aria-pressed", "false");

  // Unpublish requires the inline two-step confirmation.
  const unpublish = page.locator(".pkg-unpublish");
  await unpublish.click();
  await expect(unpublish).toHaveText("Confirm unpublish?");
  await expect(page.locator(".pub-btn-cancel")).toBeVisible();
  await unpublish.click();
  await expect(page.locator(".pkg-status")).toHaveText("unpublished");
  await expect(page.locator(".pkg-publish")).toHaveText("Publish");

  // Publish is a single explicit click.
  await page.locator(".pkg-publish").click();
  await expect(page.locator(".pkg-status")).toHaveText("published");

  // Channel toggle: dev on, then off (with confirmation).
  await page.locator('.chan-btn[data-channel="dev"]').click();
  await expect(page.locator('.chan-btn[data-channel="dev"]')).toHaveAttribute("aria-pressed", "true");
  await page.locator('.chan-btn[data-channel="dev"]').click();
  await expect(page.locator('.chan-btn[data-channel="dev"]')).toHaveText("Confirm unpublish dev?");
  await page.locator('.chan-btn[data-channel="dev"]').click();
  await expect(page.locator('.chan-btn[data-channel="dev"]')).toHaveAttribute("aria-pressed", "false");

  // Prod toggle off with confirmation.
  await page.locator('.chan-btn[data-channel="prod"]').click();
  await expect(page.locator('.chan-btn[data-channel="prod"]')).toHaveText("Confirm unpublish prod?");
  await page.locator('.chan-btn[data-channel="prod"]').click();
  await expect(page.locator('.chan-btn[data-channel="prod"]')).toHaveAttribute("aria-pressed", "false");

  // Links: download, view in store, copy store link.
  await expect(page.locator(".pkg-download")).toHaveAttribute(
    "href",
    "https://store.playos.dev/media/com.example.rehearsal-1.0.0.gpk"
  );
  await expect(page.locator(".pkg-view")).toHaveAttribute(
    "href",
    "https://store.playos.dev/app/com.example.rehearsal"
  );
  await page.locator(".pkg-copy").click();
  await expect(page.locator(".pkg-copy")).toHaveText("Copied");
  const clip = await page.evaluate(() => navigator.clipboard.readText());
  expect(clip).toBe("https://store.playos.dev/app/com.example.rehearsal");

  // Metadata editor round-trip.
  await page.locator(".pkg-meta").click();
  await expect(page.locator(".pkg-meta-form")).toBeVisible();
  await page.locator(".pkg-notes").fill("Updated release notes");
  await page.locator(".pkg-cats").fill("arcade, puzzle");
  await page.locator(".pkg-meta-save").click();
  await expect(page.locator("#publisher-status")).toContainText("Metadata saved");
  const put = calls.filter((c) => c.method === "PUT").pop();
  expect(put.body).toEqual({ release_notes: "Updated release notes", categories: ["arcade", "puzzle"] });
  await expect(page.locator(".pkg-meta-form")).toHaveCount(0);
});

test("packages filter reloads with the chosen status", async ({ page, context }) => {
  const calls = await openConsole(page, context, approvedMe(), async ({ method, path }) => {
    if (method === "GET" && path.startsWith("/publisher/api/marketplace/packages")) {
      return { status: 200, body: { ok: true, packages: [] } };
    }
    return null;
  });
  await page.getByRole("tab", { name: "Packages" }).click();
  await expect(page.locator(".pkg-list")).toContainText("No packages yet");
  await page.locator("#pub-pkg-filter").selectOption("draft");
  await expect
    .poll(() => calls.some((c) => c.path === "/publisher/api/marketplace/packages?status=draft"))
    .toBe(true);
  await expect(page.locator(".pkg-list")).toContainText("No packages with this status");
});

test("upload tab preflights files and maps verification errors", async ({ page, context }) => {
  let mode = "error";
  await openConsole(page, context, approvedMe(), async ({ method, path }) => {
    if (method === "GET" && path === "/publisher/api/marketplace/packages") {
      return { status: 200, body: { ok: true, packages: [] } };
    }
    if (method === "POST" && path === "/publisher/api/marketplace/packages") {
      if (mode === "error") {
        return {
          status: 422,
          body: { ok: false, error: { code: "invalid_signature", message: "untrusted signing key" } },
        };
      }
      if (mode === "conflict") {
        return {
          status: 409,
          body: { ok: false, error: { code: "package_conflict", message: "version 1.0.0 exists with different bytes" } },
        };
      }
    }
    return null;
  });
  await page.getByRole("tab", { name: "Upload" }).click();
  const input = page.locator("#pub-file");

  await input.setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("hello") });
  await expect(page.locator("#pub-upload-result")).toContainText("Only signed .gpk packages can be uploaded.");

  await input.setInputFiles({ name: "bad-1.0.0.gpk", mimeType: "application/octet-stream", buffer: Buffer.from("NOPE1234") });
  await expect(page.locator("#pub-upload-result")).toContainText("not a PlayOS .gpk package");

  await input.setInputFiles({
    name: "game-1.0.0.gpk",
    mimeType: "application/octet-stream",
    buffer: Buffer.from("GPK1rest-of-the-package"),
  });
  await expect(page.locator("#pub-upload-result")).toContainText(
    "signed with a key this store does not allow"
  );
  await expect(page.locator("#pub-upload-result")).toContainText("invalid_signature");

  mode = "conflict";
  await input.setInputFiles({
    name: "game-1.0.0-again.gpk",
    mimeType: "application/octet-stream",
    buffer: Buffer.from("GPK1rest-of-the-package"),
  });
  await expect(page.locator("#pub-upload-result")).toContainText(
    "already exists with different bytes"
  );
});

test("upload tab stores a draft, publishes it, and reports duplicates", async ({ page, context }) => {
  let mode = "create";
  const calls = await openConsole(page, context, approvedMe(), async ({ method, path }) => {
    if (method === "GET" && path === "/publisher/api/marketplace/packages") {
      return { status: 200, body: { ok: true, packages: [] } };
    }
    if (method === "POST" && path === "/publisher/api/marketplace/packages") {
      if (mode === "dup") {
        return {
          status: 200,
          body: { ok: true, duplicate: true, app_id: "com.example.new", version: "1.0.0" },
        };
      }
      return { status: 201, body: { ok: true, app_id: "com.example.new", version: "1.0.0" } };
    }
    if (method === "POST" && path === "/publisher/api/marketplace/packages/com.example.new/1.0.0/publish") {
      return { status: 200, body: { ok: true } };
    }
    return null;
  });
  await page.getByRole("tab", { name: "Upload" }).click();
  await page.locator("#pub-upload-note").fill("First upload");
  await page.locator("#pub-upload-cats").fill("arcade");
  await page.locator("#pub-file").setInputFiles({
    name: "new-1.0.0.gpk",
    mimeType: "application/octet-stream",
    buffer: Buffer.from("GPK1signed-payload"),
  });
  await expect(page.locator(".pub-result-card")).toContainText("Stored as a draft");
  await expect(page.locator(".pub-result-card")).toContainText("com.example.new v1.0.0");
  await page.locator(".pub-publish-now").click();
  await expect(page.locator(".pub-result-card")).toContainText("Published to the prod channel.");
  expect(calls.some((c) => c.path === "/publisher/api/marketplace/packages/com.example.new/1.0.0/publish")).toBe(
    true
  );

  mode = "dup";
  await page.locator("#pub-file").setInputFiles({
    name: "new-1.0.0-copy.gpk",
    mimeType: "application/octet-stream",
    buffer: Buffer.from("GPK1signed-payload"),
  });
  await expect(page.locator(".pub-result-card")).toContainText("Package already stored");
});

test("profile tab loads and saves app-level metadata", async ({ page, context }) => {
  const meta = {
    publisher: "pub-a-account",
    categories: [],
    long_description: "Old long description",
    homepage: "https://old.example.test",
    license: "MIT",
    screenshots: ["https://store.playos.dev/media/s1.png"],
  };
  const calls = await openConsole(page, context, approvedMe(), async ({ method, path, body }) => {
    if (method === "GET" && path === "/publisher/api/marketplace/packages") {
      return { status: 200, body: { ok: true, packages: [basePackage()] } };
    }
    if (method === "GET" && path === "/publisher/api/marketplace/apps/com.example.rehearsal") {
      return { status: 200, body: { ok: true, app_id: "com.example.rehearsal", metadata: meta,
        versions: [{ version: "1.0.0", publisher_name: "pub-a-account" }] } };
    }
    if (method === "PUT" && path === "/publisher/api/marketplace/apps/com.example.rehearsal/meta") {
      Object.assign(meta, body);
      return { status: 200, body: { ok: true } };
    }
    return null;
  });
  await page.getByRole("tab", { name: "Profile" }).click();
  await expect(page.locator("#pub-profile-app")).toHaveValue("com.example.rehearsal");
  await expect(page.locator("#pub-app-long")).toHaveValue("Old long description");
  await expect(page.locator("#pub-app-license")).toHaveValue("MIT");
  await expect(page.locator("#pub-app-shots")).toHaveValue("https://store.playos.dev/media/s1.png");
  // No override: the publisher input stays empty with the package name as placeholder.
  await expect(page.locator("#pub-app-publisher")).toHaveValue("");
  await expect(page.locator("#pub-app-publisher")).toHaveAttribute("placeholder", "pub-a-account");
  await expect(page.locator("#pub-cat-game")).not.toBeChecked();

  await page.locator("#pub-app-license").fill("Apache-2.0");
  await page.locator("#pub-app-homepage").fill("https://rehearsal.example.test");
  await page.locator("#pub-app-shots").fill("https://store.playos.dev/media/s1.png\nhttps://store.playos.dev/media/s2.png");
  await page.locator("button", { hasText: "Save app metadata" }).click();
  await expect(page.locator("#publisher-status")).toContainText("Saved app metadata");
  const put = calls.filter((c) => c.method === "PUT").pop();
  expect(put.body).toEqual({
    publisher: "",
    categories: [],
    long_description: "Old long description",
    homepage: "https://rehearsal.example.test",
    license: "Apache-2.0",
    screenshots: ["https://store.playos.dev/media/s1.png", "https://store.playos.dev/media/s2.png"],
  });
  await expect(page.locator("#pub-app-status")).toContainText("Saved.");
});

test("profile tab edits publisher display name and app categories with validation", async ({ page, context }) => {
  const meta = {
    publisher: "PlayOS Team",
    categories: ["game", "sdk-sample", "custom-slug"],
    long_description: "Desc",
    homepage: "https://example.test",
    license: "MIT",
    screenshots: [],
  };
  const calls = await openConsole(page, context, approvedMe(), async ({ method, path, body }) => {
    if (method === "GET" && path === "/publisher/api/marketplace/packages") {
      return { status: 200, body: { ok: true, packages: [basePackage()] } };
    }
    if (method === "GET" && path === "/publisher/api/marketplace/apps/com.example.rehearsal") {
      return { status: 200, body: { ok: true, app_id: "com.example.rehearsal", metadata: meta,
        versions: [{ version: "1.0.0", publisher_name: "pub-a-account" }] } };
    }
    if (method === "PUT" && path === "/publisher/api/marketplace/apps/com.example.rehearsal/meta") {
      return { status: 200, body: { ok: true } };
    }
    return null;
  });
  await page.getByRole("tab", { name: "Profile" }).click();
  // Canonical vocabulary parity with the spec table / portal (S158).
  const slugs = await page.locator("#pub-app-categories input[type=checkbox]").evaluateAll((els) => els.map((e) => e.value));
  expect(slugs).toEqual([
    "game", "demo", "sdk-sample", "sample", "tool", "theme", "audio", "graphics",
    "asset-pack", "action", "adventure", "arcade", "puzzle", "racing", "rpg",
    "shooter", "simulation", "sports", "strategy",
  ]);
  const pub = page.locator("#pub-app-publisher");
  await expect(pub).toHaveValue("PlayOS Team");
  await expect(pub).toHaveAttribute("placeholder", "pub-a-account");
  await expect(page.locator("#pub-app-categories")).toContainText("SDK Sample");
  await expect(page.locator("#pub-cat-game")).toBeChecked();
  await expect(page.locator("#pub-cat-sdk-sample")).toBeChecked();
  await expect(page.locator("#pub-cat-puzzle")).not.toBeChecked();
  await expect(page.locator("#pub-app-cat-extra")).toHaveValue("custom-slug");

  // Client-side validation: more than 8 slugs never reaches the API.
  await page.locator("#pub-app-cat-extra").fill("a1,a2,a3,a4,a5,a6,a7");
  await page.locator("button", { hasText: "Save app metadata" }).click();
  await expect(page.locator("#pub-app-status")).toContainText("up to 8");
  expect(calls.filter((c) => c.method === "PUT").length).toBe(0);

  await page.locator("#pub-cat-puzzle").check();
  await page.locator("#pub-cat-demo").check();
  await page.locator("#pub-app-cat-extra").fill("custom-slug");
  await page.locator("#pub-app-publisher").fill("PlayOS Samples");
  await page.locator("button", { hasText: "Save app metadata" }).click();
  await expect(page.locator("#pub-app-status")).toContainText("Saved.");
  const puts = calls.filter((c) => c.method === "PUT");
  expect(puts.length).toBe(1);
  expect(puts[0].body.publisher).toBe("PlayOS Samples");
  expect(puts[0].body.categories).toEqual(["game", "demo", "sdk-sample", "puzzle", "custom-slug"]);
});

test("rejected application shows the reason and a prefilled re-apply form", async ({ page, context }) => {
  const rejected = {
    ok: true,
    username: "s27-player",
    email: "s27-player@example.test",
    roles: ["player"],
    role: "none",
    application: {
      id: 9,
      username: "s27-player",
      email: "s27-player@example.test",
      publisher_name: "Second Try Studio",
      website: "https://example.test",
      reason: "Original reason text",
      status: "rejected",
      reject_reason: "Website did not resolve",
      reviewed_at: "2026-12-30T10:00:00Z",
      created_at: "2026-12-29T09:00:00Z",
    },
  };
  const calls = await openConsole(page, context, rejected, async ({ method, path }) => {
    if (method === "POST" && path === "/publisher/api/apply") {
      return { status: 200, body: { ok: true } };
    }
    return null;
  });
  await expect(page.locator("h2", { hasText: "Apply again" })).toBeVisible();
  await expect(page.locator(".auth-status-error")).toContainText("Website did not resolve");
  await expect(page.locator(".pub-timeline")).toContainText("Rejected");
  await expect(page.locator('input[name="publisher_name"]')).toHaveValue("Second Try Studio");
  await expect(page.locator('input[name="website"]')).toHaveValue("https://example.test");
  await expect(page.locator('textarea[name="reason"]')).toHaveValue("Original reason text");

  await page.locator('textarea[name="reason"]').fill("Updated reason with more detail");
  await page.locator('button[type="submit"]').click();
  await expect.poll(() => calls.some((c) => c.method === "POST" && c.path === "/publisher/api/apply")).toBe(true);
  const post = calls.filter((c) => c.method === "POST" && c.path === "/publisher/api/apply").pop();
  expect(post.body).toEqual({
    publisher_name: "Second Try Studio",
    website: "https://example.test",
    reason: "Updated reason with more detail",
  });
});

test("pending application shows the lifecycle timeline", async ({ page, context }) => {
  await openConsole(
    page,
    context,
    {
      ok: true,
      username: "s27-player",
      email: "s27-player@example.test",
      roles: ["player"],
      role: "none",
      application: {
        id: 11,
        username: "s27-player",
        email: "s27-player@example.test",
        publisher_name: "Pending Studio",
        website: "",
        reason: "Waiting for review",
        status: "pending",
        created_at: "2026-12-31T08:00:00Z",
      },
    },
    async () => null
  );
  await expect(page.locator("h2", { hasText: "Application pending" })).toBeVisible();
  await expect(page.locator(".pub-timeline")).toContainText("Application submitted");
  await expect(page.locator(".pub-timeline-step.current")).toContainText("Waiting for a PlayOS admin");
  await expect(page.locator("#pub-tabs")).toHaveCount(0);
});

test("forbidden_publisher from the marketplace shows the role-refresh hint", async ({ page, context }) => {
  await openConsole(page, context, approvedMe(), async ({ method, path }) => {
    if (method === "GET" && path === "/publisher/api/marketplace/packages") {
      return {
        status: 403,
        body: { ok: false, error: { code: "forbidden_publisher", message: "publisher role required" } },
      };
    }
    return null;
  });
  await page.getByRole("tab", { name: "Packages" }).click();
  await expect(page.locator(".pub-error")).toContainText("does not have the publisher role yet");
  await expect(page.locator(".pub-error")).toContainText("sign out and sign in again");
  await expect(page.locator(".pub-error .pub-hint")).toContainText("marketplace has not refreshed it yet");
});

test("admin applications tab searches, paginates, draws details and approves/rejects", async ({
  page,
  context,
}) => {
  const adminMe = approvedMe({ username: "admin", email: "admin@example.test", roles: ["admin", "publisher"] });
  function appItem(id, status) {
    return {
      id,
      username: "user" + id,
      email: "user" + id + "@example.test",
      publisher_name: "Studio " + id,
      website: "https://studio" + id + ".example.test",
      reason: "Publish game " + id,
      status: status || "pending",
      created_at: "2026-12-30T12:00:00Z",
    };
  }
  const calls = await openConsole(page, context, adminMe, async ({ method, path }) => {
    if (method === "GET" && path.startsWith("/publisher/api/admin/applications")) {
      const url = new URL("https://auth.playos.dev" + path);
      const offset = Number(url.searchParams.get("offset") || "0");
      if (offset >= 20) {
        return { status: 200, body: { ok: true, applications: [appItem(21, "approved")], limit: 20, offset: offset } };
      }
      const items = [];
      for (let i = 1; i <= 20; i++) items.push(appItem(i));
      return { status: 200, body: { ok: true, applications: items, limit: 20, offset: offset } };
    }
    if (method === "POST" && /\/publisher\/api\/admin\/applications\/\d+\/approve$/.test(path)) {
      return { status: 200, body: { ok: true } };
    }
    if (method === "POST" && /\/publisher\/api\/admin\/applications\/\d+\/reject$/.test(path)) {
      return { status: 200, body: { ok: true } };
    }
    return null;
  });

  await expect(page.getByRole("tab", { name: "Applications" })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Audit" })).toBeVisible();
  await page.getByRole("tab", { name: "Applications" }).click();
  await expect(page.locator(".admin-app-row")).toHaveCount(20);
  await expect(page.locator("#admin-app-page")).toContainText("Page 1");
  await expect(page.locator("#admin-app-prev")).toBeDisabled();
  await expect(page.locator("#admin-app-next")).toBeEnabled();

  await page.locator("#admin-app-next").click();
  await expect(page.locator("#admin-app-page")).toContainText("Page 2");
  await expect(page.locator(".admin-app-row")).toHaveCount(1);
  await expect(page.locator("#admin-app-prev")).toBeEnabled();
  await expect(page.locator("#admin-app-next")).toBeDisabled();
  await page.locator("#admin-app-prev").click();
  await expect(page.locator(".admin-app-row")).toHaveCount(20);

  await page.locator("#admin-app-status").selectOption("approved");
  await expect
    .poll(() => calls.some((c) => c.path.includes("status=approved") && c.path.includes("offset=0")))
    .toBe(true);
  await page.locator("#admin-app-status").selectOption("pending");
  await page.locator("#admin-app-query").fill("Studio 3");
  await page.locator("#admin-app-query").press("Enter");
  await expect
    .poll(() => calls.some((c) => c.path.includes("query=Studio+3") || c.path.includes("query=Studio%203")))
    .toBe(true);
  await expect(page.locator(".admin-app-row")).toHaveCount(20);

  // Details drawer manages focus and closes.
  await page.locator(".admin-app-row").first().locator(".admin-app-details").click();
  const drawer = page.locator(".pub-drawer");
  await expect(drawer).toBeVisible();
  await expect(drawer).toContainText("Studio 1");
  await expect(drawer.getByRole("button", { name: "Close" })).toBeFocused();
  await drawer.getByRole("button", { name: "Close" }).click();
  await expect(page.locator(".pub-drawer")).toHaveCount(0);

  // Approve the first row, then reject the second with a reason.
  await page.locator(".admin-app-row").first().locator(".admin-app-approve").click();
  await expect
    .poll(() => calls.some((c) => c.method === "POST" && c.path === "/publisher/api/admin/applications/1/approve"))
    .toBe(true);
  const second = page.locator(".admin-app-row").nth(1);
  await second.locator(".admin-app-reason").fill("Needs more detail");
  await second.locator(".admin-app-reject").click();
  await expect
    .poll(() => calls.some((c) => c.method === "POST" && c.path === "/publisher/api/admin/applications/2/reject"))
    .toBe(true);
  const rejectPost = calls.filter((c) => c.path === "/publisher/api/admin/applications/2/reject").pop();
  expect(rejectPost.body).toEqual({ reason: "Needs more detail" });
});

test("admin audit tab filters, paginates and draws event JSON", async ({ page, context }) => {
  const adminMe = approvedMe({ username: "admin", email: "admin@example.test", roles: ["admin", "publisher"] });
  function event(id) {
    return {
      id,
      kind: id === 21 ? "app_metadata_update" : "channel_publish",
      app_id: "com.example.rehearsal",
      version: "1.0.0",
      channel: id === 21 ? "" : "prod",
      actor_sub: "sub-" + id,
      actor_name: "s27-player",
      detail: "event " + id,
      created_at: "2026-12-31T12:00:00Z",
    };
  }
  const calls = await openConsole(page, context, adminMe, async ({ method, path }) => {
    if (method === "GET" && path.startsWith("/publisher/api/marketplace/admin/audit")) {
      const url = new URL("https://auth.playos.dev" + path);
      const offset = Number(url.searchParams.get("offset") || "0");
      if (offset >= 20) return { status: 200, body: { ok: true, events: [event(21)] } };
      const events = [];
      for (let i = 1; i <= 20; i++) events.push(event(i));
      return { status: 200, body: { ok: true, events: events } };
    }
    return null;
  });

  await page.getByRole("tab", { name: "Audit" }).click();
  await expect(page.locator('#audit-kind option[value="featured_update"]')).toHaveCount(1);
  await expect(page.locator(".audit-row")).toHaveCount(20);
  await expect(page.locator("#audit-page")).toContainText("Page 1");
  await expect(page.locator("#audit-prev")).toBeDisabled();
  await page.locator("#audit-next").click();
  await expect(page.locator("#audit-page")).toContainText("Page 2");
  await expect(page.locator(".audit-row")).toHaveCount(1);
  await expect(page.locator(".audit-row")).toContainText("app_metadata_update");
  await page.locator("#audit-prev").click();
  await expect(page.locator(".audit-row")).toHaveCount(20);

  await page.locator("#audit-kind").selectOption("app_metadata_update");
  await page.locator("#audit-app").fill("com.example.rehearsal");
  await page.locator("#audit-actor").fill("sub-7");
  await page.getByRole("button", { name: "Search" }).click();
  await expect
    .poll(() =>
      calls.some(
        (c) =>
          c.path.includes("kind=app_metadata_update") &&
          c.path.includes("actor_sub=sub-7") &&
          c.path.includes("app_id=com.example.rehearsal") &&
          c.path.includes("offset=0")
      )
    )
    .toBe(true);

  await page.locator(".audit-row").first().locator(".audit-details").click();
  const drawer = page.locator(".pub-drawer");
  await expect(drawer).toBeVisible();
  await expect(drawer).toContainText("event 1");
  await expect(drawer).toContainText('"kind":"channel_publish"');
  await drawer.getByRole("button", { name: "Close" }).click();
  await expect(page.locator(".pub-drawer")).toHaveCount(0);
});

test("approved console passes axe and fits a 360px viewport", async ({ page, context }) => {
  await openConsole(page, context, approvedMe(), async ({ method, path }) => {
    if (method === "GET" && path === "/publisher/api/marketplace/packages") {
      return { status: 200, body: { ok: true, packages: [basePackage()] } };
    }
    if (method === "GET" && path === "/publisher/api/marketplace/apps/com.example.rehearsal") {
      return { status: 200, body: { ok: true, app_id: "com.example.rehearsal", metadata: {} } };
    }
    return null;
  });
  await expect(page.locator("#pub-tabs")).toBeVisible();
  await expect(page.locator(".pub-checklist li.done")).toHaveCount(3);
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  const serious = results.violations.filter(
    (v) => v.impact === "serious" || v.impact === "critical"
  );
  expect(
    serious.map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`),
    "serious/critical axe violations on the publisher console"
  ).toEqual([]);

  await page.setViewportSize({ width: 360, height: 800 });
  const fits = async () =>
    page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
  expect(await fits()).toBe(true);
  for (const tab of ["Packages", "Upload", "Profile"]) {
    await page.getByRole("tab", { name: tab }).click();
    await page.waitForTimeout(50);
    expect(await fits(), `horizontal overflow on the ${tab} tab at 360px`).toBe(true);
  }
});

test("admin Featured tab edits, reorders and saves the ordered list via the BFF proxy", async ({
  page,
  context,
}) => {
  const adminMe = approvedMe({ username: "admin", email: "admin@example.test", roles: ["admin", "publisher"] });
  const second = basePackage({
    app_id: "com.example.second",
    name: "Second Game",
    downloads: 0,
  });
  const calls = await openConsole(page, context, adminMe, async ({ method, path, body }) => {
    if (method === "GET" && path.startsWith("/publisher/api/marketplace/packages")) {
      return { status: 200, body: { ok: true, packages: [basePackage(), second] } };
    }
    if (method === "GET" && path === "/publisher/api/marketplace/admin/featured") {
      return {
        status: 200,
        body: { ok: true, items: [{ app_id: "com.example.rehearsal", position: 0, blurb: "Editor pick" }] },
      };
    }
    if (method === "PUT" && path === "/publisher/api/marketplace/admin/featured") {
      return { status: 200, body: { ok: true, items: (body && body.items) || [] } };
    }
    return null;
  });

  await expect(page.getByRole("tab", { name: "Featured" })).toBeVisible();
  await page.getByRole("tab", { name: "Featured" }).click();
  await expect(page.locator(".admin-featured-row")).toHaveCount(1);
  await expect(page.locator(".admin-featured-row .featured-app-id")).toHaveText("com.example.rehearsal");
  await expect(page.locator(".admin-featured-row .featured-blurb")).toHaveValue("Editor pick");

  // Only the not-yet-featured published app is offered in the add select.
  await expect(page.locator("#featured-add-app option")).toHaveCount(1);
  await expect(page.locator("#featured-add-app option")).toHaveText("com.example.second");
  await page.locator("#featured-add").click();
  await expect(page.locator(".admin-featured-row")).toHaveCount(2);

  // Move the new entry up, add a blurb, then save.
  await page.locator(".admin-featured-row").nth(1).locator(".featured-up").click();
  await expect(page.locator(".admin-featured-row").first().locator(".featured-app-id")).toHaveText("com.example.second");
  await page.locator(".admin-featured-row").first().locator(".featured-blurb").fill("Second pick");
  await page.locator("#featured-save").click();
  await expect(page.locator("#publisher-status")).toContainText("Featured list saved (2 apps)");
  const put = calls.filter((c) => c.method === "PUT" && c.path === "/publisher/api/marketplace/admin/featured").pop();
  expect(put.body).toEqual({
    items: [
      { app_id: "com.example.second", blurb: "Second pick" },
      { app_id: "com.example.rehearsal", blurb: "Editor pick" },
    ],
  });

  // Removing a row drops it from the model and re-offers it in the add select.
  await page.locator(".admin-featured-row").nth(1).locator(".featured-remove").click();
  await expect(page.locator(".admin-featured-row")).toHaveCount(1);
  await expect(page.locator("#featured-add-app option")).toHaveText("com.example.rehearsal");
});
