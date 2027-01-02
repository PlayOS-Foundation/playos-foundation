// SPDX-License-Identifier: MIT
/* Shared helpers for the playos.dev Playwright suites (Sprint 144). */
const fs = require("fs");
const path = require("path");

const SITE_DIR = path.resolve(__dirname, "../../../site");
const PORT = process.env.PORT || "8080";
const BASE_URL = `http://127.0.0.1:${PORT}`;

// Pages served directly from playos.dev.
const CONTENT_PAGES = [
  "index.html",
  "install.html",
  "developers.html",
  "publishers.html",
  "privacy.html",
  "terms.html",
  "governance.html",
  "brand.html",
  "security.html",
  "licenses.html",
  "404.html",
  "demo.html",
];

// Auth shims and the BFF-hosted publisher page are exercised separately.
const AUTH_PAGES = ["signin.html", "signup.html", "publish.html"];

const ALL_PAGES = CONTENT_PAGES.concat(AUTH_PAGES);

const CONTENT_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json",
  ".xml": "application/xml",
  ".txt": "text/plain; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
};

/* Abort every request that is not the local static server, so tests never
 * depend on auth.playos.dev, store.playos.dev or GoatCounter. */
async function isolate(context, origin) {
  await context.route("**/*", (route) => {
    const reqUrl = route.request().url();
    if (reqUrl.startsWith(origin || BASE_URL)) {
      return route.continue();
    }
    return route.abort();
  });
}

/* Serve the auth hosting origin (auth.playos.dev) from the committed site
 * files: /publisher -> publish.html, /assets/* -> site/assets/*, and the BFF
 * JSON endpoints used by the publisher page.
 *
 * options (all optional):
 *   me      — /publisher/api/me body for a signed-in user (default signed-out 401)
 *   api     — fn({method, path, url, request}) => null | {status, body, headers}
 *             called for /publisher/api/* before the built-in defaults
 *   requests — array collecting {method, path} for every auth-origin request */
async function serveAuthHost(context, options) {
  const opts = options || {};
  const requests = opts.requests || null;
  await context.route("https://auth.playos.dev/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method();
    if (requests) requests.push({ method, path: url.pathname + url.search });
    const cors = {
      "Access-Control-Allow-Origin": BASE_URL,
      "Access-Control-Allow-Credentials": "true",
    };
    if (typeof opts.api === "function" && url.pathname.startsWith("/publisher/api/")) {
      const result = await opts.api({ method, path: url.pathname + url.search, url, request });
      if (result) {
        const body =
          typeof result.body === "string" ? result.body : JSON.stringify(result.body === undefined ? {} : result.body);
        return route.fulfill({
          status: result.status || 200,
          contentType: result.contentType || "application/json",
          headers: Object.assign({}, cors, result.headers || {}),
          body,
        });
      }
    }
    if (url.pathname === "/publisher/api/me") {
      if (opts.me) {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(opts.me),
        });
      }
      return route.fulfill({
        status: 401,
        contentType: "application/json",
        body: JSON.stringify({ error: { code: "unauthorized", message: "Sign in required" } }),
      });
    }
    if (url.pathname === "/auth/session") {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        headers: cors,
        body: JSON.stringify({ enabled: true, authenticated: false }),
      });
    }
    let rel = url.pathname === "/publisher" ? "/publish.html" : url.pathname;
    rel = rel.replace(/^\/+/, "");
    const file = path.resolve(SITE_DIR, rel);
    if (!file.startsWith(SITE_DIR) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      return route.fulfill({ status: 404, contentType: "text/plain", body: "not found" });
    }
    return route.fulfill({
      status: 200,
      contentType: CONTENT_TYPES[path.extname(file)] || "application/octet-stream",
      body: fs.readFileSync(file),
    });
  });
}

/* Collect unexpected page errors / console errors (aborted external resources
 * are expected in the isolated test environment and filtered out). */
function collectErrors(page) {
  const errors = [];
  page.on("pageerror", (err) => errors.push("pageerror: " + err.message));
  page.on("console", (msg) => {
    if (msg.type() === "error" && !/Failed to load resource|net::ERR/.test(msg.text())) {
      errors.push("console: " + msg.text());
    }
  });
  return errors;
}

module.exports = {
  SITE_DIR,
  BASE_URL,
  CONTENT_PAGES,
  AUTH_PAGES,
  ALL_PAGES,
  isolate,
  serveAuthHost,
  collectErrors,
};
