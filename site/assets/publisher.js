// SPDX-License-Identifier: MIT
/* PlayOS Store publisher console (Sprint 126 onboarding, Sprint 147 console).
 * Same-origin on https://auth.playos.dev/publisher; every call goes through the
 * BFF proxy endpoints under /publisher/api/* (session cookie; the browser never
 * sees an access token). All server data is rendered with textContent. */
(function () {
  "use strict";

  function t(key, vars, fallback) {
    var api = typeof window !== "undefined" ? window.PlayOSI18n : null;
    if (api && typeof api.t === "function") return api.t(key, vars, fallback);
    return fallback !== undefined && fallback !== null ? fallback : key;
  }

  var PUBLIC_ORIGIN = (window.PLAYOS_PUBLIC_ORIGIN || "").replace(/\/+$/, "");
  var STORE_ORIGIN = "https://store.playos.dev";
  var root = document.getElementById("publisher-root");
  var statusHost = document.getElementById("publisher-status");
  var MAX_UPLOAD_BYTES = 1073741824;
  var PAGE_LIMIT = 20;

  // Sprint 158: canonical PlayOS category vocabulary (slug -> label, kind/genre),
  // mirrored in the Store portal (playos-marketplace/web/assets/portal.js).
  var CANONICAL_CATEGORIES = [
    { slug: "game", label: "Game", group: "kind" },
    { slug: "demo", label: "Demo", group: "kind" },
    { slug: "sdk-sample", label: "SDK Sample", group: "kind" },
    { slug: "sample", label: "Sample", group: "kind" },
    { slug: "tool", label: "Tool", group: "kind" },
    { slug: "theme", label: "Theme", group: "kind" },
    { slug: "audio", label: "Audio", group: "kind" },
    { slug: "graphics", label: "Graphics", group: "kind" },
    { slug: "asset-pack", label: "Asset Pack", group: "kind" },
    { slug: "action", label: "Action", group: "genre" },
    { slug: "adventure", label: "Adventure", group: "genre" },
    { slug: "arcade", label: "Arcade", group: "genre" },
    { slug: "puzzle", label: "Puzzle", group: "genre" },
    { slug: "racing", label: "Racing", group: "genre" },
    { slug: "rpg", label: "RPG", group: "genre" },
    { slug: "shooter", label: "Shooter", group: "genre" },
    { slug: "simulation", label: "Simulation", group: "genre" },
    { slug: "sports", label: "Sports", group: "genre" },
    { slug: "strategy", label: "Strategy", group: "genre" }
  ];
  var CANONICAL_CATEGORY_MAP = (function () {
    var map = Object.create(null);
    for (var i = 0; i < CANONICAL_CATEGORIES.length; i++) {
      map[CANONICAL_CATEGORIES[i].slug] = CANONICAL_CATEGORIES[i].label;
    }
    return map;
  })();
  var CATEGORY_SLUG_RE = /^[a-z0-9][a-z0-9-]{0,23}$/;

  function categoryText(slug) {
    var value = typeof slug === "string" ? slug.trim() : "";
    if (!value) return "";
    var canonical = CANONICAL_CATEGORY_MAP[value];
    if (canonical) return t("category." + value, null, canonical);
    var pretty = value.replace(/-/g, " ");
    return t("category." + value, null, pretty.charAt(0).toUpperCase() + pretty.slice(1));
  }

  var state = {
    me: null,
    activeTab: "overview",
    packages: null,
    packagesStatus: "",
    appMetaApps: [],
    adminApps: { offset: 0, status: "pending", query: "", items: [], loading: false },
    featured: { items: [], published: [], loading: false },
    audit: { offset: 0, app: "", version: "", kind: "", actor: "", items: [], loading: false }
  };

  var ERROR_MESSAGES = {
    package_conflict: "This app version already exists with different bytes — bump the version and upload again.",
    invalid_metadata: "Release notes, categories or metadata are invalid.",
    forbidden_publisher: "Your session does not have the publisher role yet — sign out and sign in again.",
    unauthorized: "Your session expired — sign in again.",
    auth_required: "Your session expired — sign in again.",
    invalid_signature: "The package is signed with a key this store does not allow.",
    invalid_package: "The .gpk package failed verification — rebuild it with the PlayOS SDK.",
    invalid_structure: "The .gpk package failed verification — rebuild it with the PlayOS SDK.",
    invalid_header: "The .gpk package header is invalid — rebuild it with the PlayOS SDK.",
    invalid_manifest: "The package manifest is invalid — rebuild it with the PlayOS SDK.",
    manifest_mismatch: "The package manifest does not match the signed package.",
    hash_mismatch: "The package contents do not match its signed hashes.",
    bad_merkle: "The package Merkle tree failed verification.",
    arch_mismatch: "This package targets an architecture the store does not accept.",
    api_too_new: "The package targets a newer PlayOS API than the store accepts.",
    payload_too_large: "The upload exceeds the store's size limit.",
    unsupported: "The publisher service is not available right now.",
    offline: "The marketplace service is unreachable — try again in a moment.",
    not_found: "That item was not found.",
    already_publisher: "Your account already has the publisher role."
  };

  /* ---------- small helpers ---------- */

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function clear(node) {
    while (node && node.firstChild) node.removeChild(node.firstChild);
  }

  function setStatus(text, kind) {
    if (!statusHost) return;
    statusHost.textContent = text || "";
    statusHost.className = "pub-status" + (kind ? " pub-status-" + kind : "");
  }

  function card(title, className) {
    var wrap = el("div", "publish-card" + (className ? " " + className : ""));
    var c = el("div", "auth-card");
    if (title) c.appendChild(el("h2", "publish-h2", title));
    wrap.appendChild(c);
    return { wrap: wrap, card: c };
  }

  function authLink(label, path, className) {
    var a = el("a", className || "btn btn-primary", label);
    a.href = (PUBLIC_ORIGIN || "") + path;
    return a;
  }

  function field(labelText, input) {
    var f = el("div", "field");
    var id = input.id || "pub-" + Math.random().toString(36).slice(2, 9);
    input.id = id;
    var l = el("label", "", labelText);
    l.setAttribute("for", id);
    f.appendChild(l);
    f.appendChild(input);
    return f;
  }

  function fmtDate(iso) {
    if (!iso || typeof iso !== "string") return "";
    var d = new Date(iso);
    if (isNaN(d.getTime())) return iso;
    return d.toLocaleString();
  }

  function fmtSize(bytes) {
    var n = Number(bytes) || 0;
    if (n <= 0) return "";
    if (n < 1024) return n + " B";
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + " KB";
    if (n < 1024 * 1024 * 1024) return (n / (1024 * 1024)).toFixed(2) + " MB";
    return (n / (1024 * 1024 * 1024)).toFixed(2) + " GB";
  }

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text);
    }
    return new Promise(function (resolve, reject) {
      var area = document.createElement("textarea");
      area.value = text;
      area.setAttribute("readonly", "");
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      try {
        document.execCommand("copy") ? resolve() : reject(new Error("copy failed"));
      } catch (err) {
        reject(err);
      }
      document.body.removeChild(area);
    });
  }

  function copyButton(text, label, className) {
    var btn = el("button", className || "pub-btn-small", label || "Copy");
    btn.type = "button";
    btn.addEventListener("click", function () {
      if (!text) return;
      copyText(text).then(function () {
        var original = label || "Copy";
        btn.textContent = t("js.site.copied", null, "Copied");
        window.setTimeout(function () { btn.textContent = original; }, 1400);
      }).catch(function () {
        var original = label || "Copy";
        btn.textContent = t("js.site.copy-failed", null, "Copy failed");
        window.setTimeout(function () { btn.textContent = original; }, 1400);
      });
    });
    return btn;
  }

  /* ---------- API helpers ---------- */

  function request(method, path, body) {
    var opts = { method: method, credentials: "same-origin", headers: { "Accept": "application/json" } };
    if (body !== undefined) {
      opts.headers["Content-Type"] = "application/json";
      opts.body = JSON.stringify(body);
    }
    return fetch(path, opts).then(function (res) {
      return res.text().then(function (text) {
        var data = null;
        try { data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
        return { ok: res.ok, status: res.status, data: data };
      });
    });
  }

  function errorCode(res) {
    if (res && res.data && res.data.error) {
      if (typeof res.data.error === "string") return res.data.error;
      return res.data.error.code || "";
    }
    return "";
  }

  function errorText(res, fallback) {
    var code = errorCode(res);
    if (code && ERROR_MESSAGES[code]) return ERROR_MESSAGES[code];
    if (res && res.data && res.data.error && typeof res.data.error === "object") {
      return res.data.error.message || code || fallback;
    }
    if (res && res.data && res.data.message) return res.data.message;
    return fallback || "Request failed.";
  }

  function errorBlock(res, fallback) {
    var wrap = el("div", "pub-error");
    wrap.appendChild(el("p", "publish-deny", errorText(res, fallback)));
    var code = errorCode(res);
    if (code) {
      var details = document.createElement("details");
      details.className = "pub-error-details";
      details.appendChild(el("summary", "", t("js.publisher.details", null, "Details")));
      details.appendChild(el("code", "", code + (res && res.status ? " · HTTP " + res.status : "")));
      wrap.appendChild(details);
    }
    var hasPubRole = !!state.me && (state.me.role === "publisher" ||
      (state.me.roles || []).indexOf("publisher") !== -1 || (state.me.roles || []).indexOf("admin") !== -1);
    if (code === "forbidden_publisher" && hasPubRole) {
      wrap.appendChild(el("p", "pub-hint",
        t("js.publisher.your-session-has-the-publisher-r", null, "Your session has the publisher role, but the marketplace has not refreshed it yet. Sign out and sign in again.")));
    }
    return wrap;
  }

  /* ---------- signed-out / application states ---------- */

  function renderSignedOut(host) {
    var c = card(t("js.publisher.sign-in-to-apply", null, "Sign in to apply"));
    c.card.appendChild(el("p", "auth-note",
      t("js.publisher.use-your-playosuniverse-account", null, "Use your PlayOSUniverse account to apply for a publisher account or open the publisher console.")));
    var row = el("div", "publish-row");
    row.appendChild(authLink("Sign in", "/auth/login?next=%2Fpublisher"));
    row.appendChild(authLink("Create account", "/auth/register?next=%2Fpublisher", "btn btn-ghost"));
    c.card.appendChild(row);
    host.appendChild(c.wrap);
  }

  function renderTimeline(app) {
    var list = el("ol", "pub-timeline");
    var status = app && app.status ? app.status : "pending";
    var steps = [
      { key: "submitted", title: "Application submitted", detail: app ? fmtDate(app.created_at) : "", done: true },
      { key: "pending", title: "Admin review", detail: status === "pending" ? "Waiting for a PlayOS admin" : "", done: status !== "pending", current: status === "pending" },
      { key: "decision", title: status === "rejected" ? "Rejected" : "Approved", detail: app && app.reviewed_at ? fmtDate(app.reviewed_at) : "", done: status === "approved" || status === "rejected", current: status !== "pending" }
    ];
    steps.forEach(function (step) {
      var li = el("li", "pub-timeline-step" + (step.done ? " done" : "") + (step.current ? " current" : ""));
      li.appendChild(el("span", "pub-timeline-dot"));
      var body = el("div", "pub-timeline-body");
      body.appendChild(el("strong", "", step.title));
      if (step.detail) body.appendChild(el("span", "publish-muted", step.detail));
      li.appendChild(body);
      list.appendChild(li);
    });
    return list;
  }

  function renderApplicationForm(host, me, existingRejected) {
    var c = card(existingRejected ? "Apply again" : "Apply to become a publisher");
    if (existingRejected) {
      c.card.appendChild(el("p", "auth-status auth-status-error",
        "Your previous application was rejected" +
        (existingRejected.reject_reason ? ": " + existingRejected.reject_reason : ".")));
      c.card.appendChild(renderTimeline(existingRejected));
    }
    var form = el("form", "");
    form.setAttribute("novalidate", "novalidate");

    var name = document.createElement("input");
    name.type = "text";
    name.name = "publisher_name";
    name.maxLength = 80;
    name.required = true;
    name.placeholder = t("js.publisher.alice-studio", null, "Alice Studio");
    name.autocomplete = "organization";
    if (existingRejected && existingRejected.publisher_name) name.value = existingRejected.publisher_name;
    form.appendChild(field(t("js.publisher.publisher-name-2-80-characters", null, "Publisher name (2–80 characters)"), name));

    var site = document.createElement("input");
    site.type = "url";
    site.name = "website";
    site.maxLength = 200;
    site.placeholder = "https://example.com (optional)";
    site.autocomplete = "url";
    if (existingRejected && existingRejected.website) site.value = existingRejected.website;
    form.appendChild(field(t("js.publisher.website-optional-https", null, "Website (optional, https)"), site));

    var reason = document.createElement("textarea");
    reason.name = "reason";
    reason.className = "publish-textarea";
    reason.maxLength = 1000;
    reason.required = true;
    reason.placeholder = t("js.publisher.tell-us-what-you-want-to-publish", null, "Tell us what you want to publish on the PlayOS Store.");
    if (existingRejected && existingRejected.reason) reason.value = existingRejected.reason;
    form.appendChild(field(t("js.publisher.what-will-you-publish-10-1000-ch", null, "What will you publish? (10–1000 characters)"), reason));

    var status = el("p", "auth-status");
    status.hidden = true;
    form.appendChild(status);

    var submit = el("button", "btn btn-primary", existingRejected ? "Submit new application" : "Submit application");
    submit.type = "submit";
    form.appendChild(submit);

    form.addEventListener("submit", function (ev) {
      ev.preventDefault();
      status.hidden = true;
      submit.disabled = true;
      request("POST", "/publisher/api/apply", {
        publisher_name: name.value,
        website: site.value,
        reason: reason.value
      }).then(function (res) {
        submit.disabled = false;
        if (res.ok) {
          load();
          return;
        }
        status.textContent = errorText(res, t("js.publisher.could-not-submit-the-application", null, "Could not submit the application."));
        status.className = "auth-status auth-status-error";
        status.hidden = false;
      }).catch(function () {
        submit.disabled = false;
        status.textContent = t("js.publisher.network-error-please-try-again", null, "Network error — please try again.");
        status.className = "auth-status auth-status-error";
        status.hidden = false;
      });
    });
    c.card.appendChild(form);
    c.card.appendChild(el("p", "auth-note",
      t("js.publisher.applications-are-reviewed-by-a-p", null, "Applications are reviewed by a PlayOS admin. Approval grants your account the publisher role for the SDK CLI and this console.")));
    host.appendChild(c.wrap);
  }

  function renderPending(host, app) {
    var c = card(t("js.publisher.application-pending", null, "Application pending"));
    c.card.appendChild(el("p", "publish-muted",
      t("js.publisher.your-publisher-application-has-b", null, "Your publisher application has been submitted and is waiting for admin review.")));
    c.card.appendChild(renderTimeline(app));
    var dl = el("dl", "publish-kv");
    function kv(k, v) {
      if (!v) return;
      dl.appendChild(el("dt", "", k));
      dl.appendChild(el("dd", "", v));
    }
    kv(t("js.publisher.publisher-name", null, "Publisher name"), app.publisher_name);
    kv(t("page.licenses.website", null, "Website"), app.website);
    kv(t("js.publisher.reason", null, "Reason"), app.reason);
    kv(t("js.publisher.submitted", null, "Submitted"), fmtDate(app.created_at));
    c.card.appendChild(dl);
    host.appendChild(c.wrap);
  }

  /* ---------- console shell + tabs ---------- */

  function isAdmin(me) {
    return !!me && Array.isArray(me.roles) && me.roles.indexOf("admin") !== -1;
  }

  function tabsFor(me) {
    var tabs = [
      { id: "overview", label: t("js.publisher.overview", null, "Overview") },
      { id: "packages", label: t("js.publisher.packages", null, "Packages") },
      { id: "upload", label: t("js.publisher.upload", null, "Upload") },
      { id: "profile", label: t("js.publisher.profile", null, "Profile") }
    ];
    if (isAdmin(me)) {
      tabs.push({ id: "applications", label: t("js.publisher.applications", null, "Applications") });
      tabs.push({ id: "audit", label: t("js.publisher.audit", null, "Audit") });
      tabs.push({ id: "featured", label: t("js.publisher.featured", null, "Featured") });
    }
    return tabs;
  }

  function renderConsole(me) {
    clear(root);
    state.me = me;
    var tabs = tabsFor(me);
    var tablist = el("div", "pub-tabs");
    tablist.id = "pub-tabs";
    tablist.setAttribute("role", "tablist");
    tablist.setAttribute("aria-label", t("page.developers.publisher-console", null, "Publisher console"));
    tabs.forEach(function (tab) {
      var btn = el("button", "pub-tab", tab.label);
      btn.type = "button";
      btn.setAttribute("role", "tab");
      btn.setAttribute("data-tab", tab.id);
      btn.id = "pub-tab-" + tab.id;
      btn.setAttribute("aria-controls", "pub-panel");
      btn.setAttribute("aria-selected", state.activeTab === tab.id ? "true" : "false");
      btn.setAttribute("tabindex", state.activeTab === tab.id ? "0" : "-1");
      btn.addEventListener("click", function () { selectTab(tab.id); });
      btn.addEventListener("keydown", function (ev) {
        var idx = -1;
        for (var i = 0; i < tabs.length; i++) {
          if (tabs[i].id === tab.id) idx = i;
        }
        if (ev.key === "ArrowRight" || ev.key === "ArrowDown") {
          ev.preventDefault();
          selectTab(tabs[(idx + 1) % tabs.length].id, true);
        } else if (ev.key === "ArrowLeft" || ev.key === "ArrowUp") {
          ev.preventDefault();
          selectTab(tabs[(idx - 1 + tabs.length) % tabs.length].id, true);
        } else if (ev.key === "Home") {
          ev.preventDefault();
          selectTab(tabs[0].id, true);
        } else if (ev.key === "End") {
          ev.preventDefault();
          selectTab(tabs[tabs.length - 1].id, true);
        }
      });
      tablist.appendChild(btn);
    });
    root.appendChild(tablist);
    var panel = el("div", "pub-panel");
    panel.id = "pub-panel";
    panel.setAttribute("role", "tabpanel");
    panel.setAttribute("tabindex", "0");
    root.appendChild(panel);
    renderPanel(tabs);
  }

  function selectTab(id, focusTab) {
    if (!state.me) return;
    state.activeTab = id;
    var tabs = tabsFor(state.me);
    var tablist = document.getElementById("pub-tabs");
    if (tablist) {
      var buttons = tablist.querySelectorAll(".pub-tab");
      for (var i = 0; i < buttons.length; i++) {
        var selected = buttons[i].getAttribute("data-tab") === id;
        buttons[i].setAttribute("aria-selected", selected ? "true" : "false");
        buttons[i].setAttribute("tabindex", selected ? "0" : "-1");
        if (selected && focusTab) buttons[i].focus();
      }
    }
    setStatus("", "");
    renderPanel(tabs);
  }

  function renderPanel(tabs) {
    var panel = document.getElementById("pub-panel");
    if (!panel) return;
    panel.setAttribute("aria-labelledby", "pub-tab-" + state.activeTab);
    clear(panel);
    var tab = null;
    for (var i = 0; i < tabs.length; i++) {
      if (tabs[i].id === state.activeTab) tab = tabs[i];
    }
    if (!tab) { state.activeTab = "overview"; return renderPanel(tabs); }
    if (state.activeTab === "overview") renderOverviewPanel(panel);
    else if (state.activeTab === "packages") renderPackagesPanel(panel);
    else if (state.activeTab === "upload") renderUploadPanel(panel);
    else if (state.activeTab === "profile") renderProfilePanel(panel);
    else if (state.activeTab === "applications") renderAdminApplicationsPanel(panel);
    else if (state.activeTab === "audit") renderAdminAuditPanel(panel);
    else if (state.activeTab === "featured") renderAdminFeaturedPanel(panel);
  }

  function loadPackages(callback) {
    request("GET", "/publisher/api/marketplace/packages" + (state.packagesStatus ? "?status=" + encodeURIComponent(state.packagesStatus) : ""))
      .then(function (res) {
        if (!res.ok) {
          callback(null, res);
          return;
        }
        state.packages = (res.data && res.data.packages) || [];
        callback(state.packages, null);
      }).catch(function () {
        callback(null, { status: 0, data: null });
      });
  }

  /* ---------- Overview ---------- */

  function renderOverviewPanel(panel) {
    var me = state.me;
    var app = me.application || null;

    var identity = el("div", "pub-identity");
    identity.appendChild(el("h2", "publish-h2", t("js.publisher.publisher-identity", null, "Publisher identity")));
    var dl = el("dl", "publish-kv");
    function kv(k, v) {
      if (!v) return;
      dl.appendChild(el("dt", "", k));
      dl.appendChild(el("dd", "", v));
    }
    kv(t("js.publisher.account", null, "Account"), me.username || me.email || "");
    kv(t("js.publisher.email", null, "Email"), me.email || "");
    kv(t("js.publisher.role", null, "Role"), (me.roles || []).join(", ") || "player");
    if (app) {
      kv(t("js.publisher.publisher-name", null, "Publisher name"), app.publisher_name);
      kv(t("page.licenses.website", null, "Website"), app.website);
    }
    identity.appendChild(dl);
    panel.appendChild(identity);

    if (app) {
      var timelineCard = el("div", "pub-block");
      timelineCard.appendChild(el("h2", "publish-h2", t("js.publisher.application-lifecycle", null, "Application lifecycle")));
      timelineCard.appendChild(renderTimeline(app));
      if (app.reject_reason) {
        timelineCard.appendChild(el("p", "pub-hint", "Rejection reason: " + app.reject_reason));
      }
      panel.appendChild(timelineCard);
    }

    var checklist = el("div", "pub-block");
    checklist.appendChild(el("h2", "publish-h2", t("js.publisher.onboarding-checklist", null, "Onboarding checklist")));
    var list = el("ul", "pub-checklist");
    function step(label, done, detail) {
      var li = el("li", done ? "done" : "");
      li.appendChild(el("span", "pub-check", done ? "✓" : "•"));
      var body = el("span", "", label);
      li.appendChild(body);
      if (detail) li.appendChild(el("span", "publish-muted", " " + detail));
      list.appendChild(li);
      return li;
    }
    step("Application approved", true, app && app.reviewed_at ? fmtDate(app.reviewed_at) : "");
    step("Sign the CLI in once", false, "playos auth login");
    var firstUpload = step("Upload your first package", false, "Upload tab, or playos publish");
    var publishedStep = step("Publish to the Store", false, "prod channel");
    checklist.appendChild(list);
    panel.appendChild(checklist);

    var cli = el("div", "pub-block");
    cli.appendChild(el("h2", "publish-h2", t("js.publisher.cli-quickstart", null, "CLI quickstart")));
    var steps = el("pre", "publish-steps");
    steps.id = "pub-cli-steps";
    steps.textContent =
      "playos auth login\n" +
      "playos publish --store https://store.playos.dev app.gpk\n" +
      "# optional channels + metadata:\n" +
      "playos publish --store https://store.playos.dev --channel beta \\\n" +
      "  --release-notes-file notes.md --category puzzle app.gpk";
    cli.appendChild(steps);
    var row = el("div", "publish-row");
    row.appendChild(copyButton(steps.textContent, "Copy CLI commands", "btn btn-ghost"));
    var store = el("a", "btn btn-ghost", t("page.index.open-the-store", null, "Open the Store"));
    store.href = STORE_ORIGIN + "/";
    store.target = "_blank";
    store.rel = "noopener";
    row.appendChild(store);
    var docs = el("a", "btn btn-ghost", t("js.publisher.publishing-docs", null, "Publishing docs"));
    docs.href = "https://playos-foundation.github.io/playos-spec/marketplace.html";
    docs.target = "_blank";
    docs.rel = "noopener";
    row.appendChild(docs);
    cli.appendChild(row);
    cli.appendChild(el("p", "publish-muted",
      t("js.publisher.if-you-were-just-approved-run-pl", null, "If you were just approved, run `playos auth login` again so the fresh token carries the publisher role.")));
    panel.appendChild(cli);

    loadPackages(function (pkgs) {
      if (!pkgs || state.activeTab !== "overview") return;
      firstUpload.className = pkgs.length > 0 ? "done" : "";
      firstUpload.firstChild.textContent = pkgs.length > 0 ? "✓" : "•";
      var hasProd = false;
      pkgs.forEach(function (p) {
        if ((p.channels || []).indexOf("prod") !== -1) hasProd = true;
      });
      if (hasProd) {
        publishedStep.className = "done";
        publishedStep.firstChild.textContent = "✓";
      }
    });
  }

  /* ---------- Packages ---------- */

  function channelButtons(pkg, rowHost) {
    var channels = pkg.channels || [];
    var wrap = el("div", "pkg-channels");
    ["dev", "beta", "prod"].forEach(function (ch) {
      var active = channels.indexOf(ch) !== -1;
      var btn = el("button", "chan-btn" + (active ? " active" : ""), ch);
      btn.type = "button";
      btn.setAttribute("data-channel", ch);
      btn.setAttribute("aria-pressed", active ? "true" : "false");
      btn.setAttribute("aria-label", (active ? "Remove from " : "Publish to ") + ch + " channel");
      btn.addEventListener("click", function () {
        if (active) {
          confirmAction(btn, "unpublish " + ch + "?", function () {
            channelAction(pkg, ch, false, rowHost);
          });
        } else {
          channelAction(pkg, ch, true, rowHost);
        }
      });
      wrap.appendChild(btn);
    });
    return wrap;
  }

  /* Inline two-step confirmation: the caller invokes this from the button's click
   * handler; the first click arms it (text changes + Cancel appears), the second
   * click on the same button runs the action. Never rewires click listeners. */
  function confirmAction(btn, label, run) {
    if (btn._confirmPending) {
      var entry = btn._confirmPending;
      btn._confirmPending = null;
      window.clearTimeout(entry.timer);
      btn.textContent = entry.original;
      btn.classList.remove("confirming");
      btn.removeAttribute("aria-label");
      if (entry.cancel && entry.cancel.parentNode) entry.cancel.parentNode.removeChild(entry.cancel);
      run();
      return;
    }
    var original = btn.textContent;
    var cancel = el("button", "pub-btn-small pub-btn-cancel", t("js.publisher.cancel", null, "Cancel"));
    cancel.type = "button";
    if (btn.parentNode) btn.parentNode.insertBefore(cancel, btn.nextSibling);
    var pending = { original: original, cancel: cancel, timer: null };
    function cleanup() {
      if (btn._confirmPending !== pending) return;
      window.clearTimeout(pending.timer);
      btn._confirmPending = null;
      btn.textContent = original;
      btn.classList.remove("confirming");
      btn.removeAttribute("aria-label");
      if (cancel.parentNode) cancel.parentNode.removeChild(cancel);
    }
    pending.timer = window.setTimeout(cleanup, 6000);
    btn.textContent = "Confirm " + label;
    btn.classList.add("confirming");
    btn.setAttribute("aria-label", "Confirm " + label + " (click again to confirm)");
    cancel.addEventListener("click", function (ev) {
      ev.preventDefault();
      ev.stopPropagation();
      cleanup();
      btn.focus();
    });
    btn._confirmPending = pending;
  }

  function channelAction(pkg, channel, active, rowHost) {
    var path = "/publisher/api/marketplace/packages/" + encodeURIComponent(pkg.app_id) + "/" +
      encodeURIComponent(pkg.version) + "/channels/" + channel + "/" + (active ? "publish" : "unpublish");
    setStatus((active ? "Publishing to " : "Removing from ") + channel + "…", "");
    request("POST", path, {}).then(function (res) {
      if (!res.ok) {
        setStatus(errorText(res, t("js.publisher.channel-update-failed", null, "Channel update failed.")), "error");
        return;
      }
      setStatus("Updated " + pkg.app_id + " " + pkg.version + " (" + channel + ").", "ok");
      refreshPackages();
    }).catch(function () {
      setStatus(t("js.publisher.network-error-please-try-again", null, "Network error — please try again."), "error");
    });
  }

  function publishAction(pkg, publish) {
    var path = "/publisher/api/marketplace/packages/" + encodeURIComponent(pkg.app_id) + "/" +
      encodeURIComponent(pkg.version) + (publish ? "/publish" : "/unpublish");
    setStatus(publish ? "Publishing…" : "Unpublishing…", "");
    request("POST", path, {}).then(function (res) {
      if (!res.ok) {
        setStatus(errorText(res, t("js.publisher.package-action-failed", null, "Package action failed.")), "error");
        return;
      }
      setStatus(pkg.app_id + " " + pkg.version + (publish ? " published to prod." : " unpublished from prod."), "ok");
      refreshPackages();
    }).catch(function () {
      setStatus(t("js.publisher.network-error-please-try-again", null, "Network error — please try again."), "error");
    });
  }

  function refreshPackages() {
    loadPackages(function (pkgs, err) {
      if (!pkgs) {
        setStatus(errorText(err, t("js.publisher.could-not-load-packages", null, "Could not load packages.")), "error");
        return;
      }
      if (state.activeTab === "packages") {
        var panel = document.getElementById("pub-panel");
        if (panel) {
          clear(panel);
          renderPackagesPanel(panel);
        }
      } else if (state.activeTab === "overview") {
        renderPanel(tabsFor(state.me));
      }
    });
  }

  function metadataEditor(pkg, rowHost, onDone) {
    var existing = rowHost.querySelector(".pkg-meta-form");
    if (existing) {
      rowHost.removeChild(existing);
      return;
    }
    var form = el("div", "pkg-meta-form");
    var notes = document.createElement("textarea");
    notes.className = "publish-textarea pkg-notes";
    notes.maxLength = 4000;
    notes.value = pkg.release_notes || "";
    form.appendChild(field(t("js.publisher.release-notes-4000-characters", null, "Release notes (≤ 4000 characters)"), notes));
    var cats = document.createElement("input");
    cats.type = "text";
    cats.className = "pkg-cats";
    cats.placeholder = t("js.publisher.arcade-puzzle", null, "arcade, puzzle");
    cats.value = (pkg.categories || []).join(", ");
    form.appendChild(field(t("js.publisher.categories-comma-separated-8-slu", null, "Categories (comma-separated, ≤ 8 slugs)"), cats));
    var row = el("div", "publish-actions");
    var save = el("button", "btn btn-primary pkg-meta-save", t("js.publisher.save-metadata", null, "Save metadata"));
    save.type = "button";
    var cancel = el("button", "btn btn-ghost pkg-meta-cancel", t("js.publisher.cancel", null, "Cancel"));
    cancel.type = "button";
    cancel.addEventListener("click", function () { rowHost.removeChild(form); });
    save.addEventListener("click", function () {
      save.disabled = true;
      var list = cats.value.split(",").map(function (s) { return s.trim(); }).filter(function (s) { return s !== ""; });
      request("PUT", "/publisher/api/marketplace/packages/" + encodeURIComponent(pkg.app_id) + "/" +
        encodeURIComponent(pkg.version) + "/metadata", {
        release_notes: notes.value,
        categories: list
      }).then(function (res) {
        save.disabled = false;
        if (!res.ok) {
          setStatus(errorText(res, t("js.publisher.could-not-save-metadata", null, "Could not save metadata.")), "error");
          return;
        }
        setStatus("Metadata saved for " + pkg.app_id + " " + pkg.version + ".", "ok");
        if (onDone) onDone();
      }).catch(function () {
        save.disabled = false;
        setStatus(t("js.publisher.network-error-please-try-again", null, "Network error — please try again."), "error");
      });
    });
    row.appendChild(save);
    row.appendChild(cancel);
    form.appendChild(row);
    rowHost.appendChild(form);
    notes.focus();
  }

  function packageRow(pkg) {
    var row = el("div", "pkg-row");
    var head = el("div", "pkg-head");
    var icon = el("div", "pkg-icon", String(pkg.app_id || "?").charAt(0).toUpperCase());
    head.appendChild(icon);
    var title = el("div", "pkg-title");
    title.appendChild(el("strong", "pkg-app", pkg.app_id));
    if (pkg.name) title.appendChild(el("span", "publish-muted", pkg.name));
    var downloadsText = "";
    if (typeof pkg.downloads === "number") {
      downloadsText = " · " + pkg.downloads.toLocaleString() + (pkg.downloads === 1 ? " download" : " downloads");
    }
    title.appendChild(el("span", "publish-muted pkg-meta-line",
      "v" + pkg.version + (pkg.size ? " · " + fmtSize(pkg.size) : "") + downloadsText +
      (pkg.updated_at ? " · " + fmtDate(pkg.updated_at) : "")));
    head.appendChild(title);
    row.appendChild(head);

    var badges = el("div", "pkg-badges");
    badges.appendChild(el("span", "badge pkg-status status-" + (pkg.status || "draft"), pkg.status || "draft"));
    if (pkg.architecture) badges.appendChild(el("span", "badge", pkg.architecture));
    row.appendChild(badges);

    row.appendChild(channelButtons(pkg, row));

    var actions = el("div", "pkg-actions");
    var hasProd = (pkg.channels || []).indexOf("prod") !== -1;
    if (hasProd) {
      var unpublish = el("button", "btn btn-ghost pkg-unpublish", t("js.publisher.unpublish", null, "Unpublish"));
      unpublish.type = "button";
      unpublish.addEventListener("click", function () {
        confirmAction(unpublish, "unpublish?", function () { publishAction(pkg, false); });
      });
      actions.appendChild(unpublish);
    } else {
      var publish = el("button", "btn btn-primary pkg-publish", t("page.developers.publish", null, "Publish"));
      publish.type = "button";
      publish.addEventListener("click", function () { publishAction(pkg, true); });
      actions.appendChild(publish);
    }
    var metaBtn = el("button", "btn btn-ghost pkg-meta", t("page.publishers.metadata", null, "Metadata"));
    metaBtn.type = "button";
    metaBtn.addEventListener("click", function () { metadataEditor(pkg, row, refreshPackages); });
    actions.appendChild(metaBtn);
    if (pkg.download_url) {
      var dl = el("a", "btn btn-ghost pkg-download", t("page.install.download", null, "Download"));
      dl.href = pkg.download_url;
      dl.target = "_blank";
      dl.rel = "noopener";
      actions.appendChild(dl);
    }
    var publicURL = STORE_ORIGIN + "/app/" + encodeURIComponent(pkg.app_id);
    var copyLink = copyButton(publicURL, "Copy link", "btn btn-ghost pkg-copy");
    actions.appendChild(copyLink);
    var view = el("a", "btn btn-ghost pkg-view", t("js.publisher.view-in-store", null, "View in store"));
    view.href = publicURL;
    view.target = "_blank";
    view.rel = "noopener";
    actions.appendChild(view);
    row.appendChild(actions);
    return row;
  }

  function renderPackagesPanel(panel) {
    var toolbar = el("div", "pub-toolbar");
    var label = el("label", "sr-only", t("js.publisher.filter-by-status", null, "Filter by status"));
    label.setAttribute("for", "pub-pkg-filter");
    toolbar.appendChild(label);
    var select = document.createElement("select");
    select.id = "pub-pkg-filter";
    select.className = "pub-select";
    [["", "All statuses"], ["draft", "Draft"], ["published", "Published"], ["unpublished", "Unpublished"]].forEach(function (opt) {
      var o = document.createElement("option");
      o.value = opt[0];
      o.textContent = opt[1];
      select.appendChild(o);
    });
    select.value = state.packagesStatus;
    select.addEventListener("change", function () {
      state.packagesStatus = select.value;
      refreshPackages();
    });
    toolbar.appendChild(select);
    var refresh = el("button", "btn btn-ghost", t("js.publisher.refresh", null, "Refresh"));
    refresh.type = "button";
    refresh.addEventListener("click", function () { refreshPackages(); });
    toolbar.appendChild(refresh);
    panel.appendChild(toolbar);

    var host = el("div", "pkg-list");
    host.appendChild(el("p", "publish-muted", t("js.publisher.loading-packages", null, "Loading packages…")));
    panel.appendChild(host);

    loadPackages(function (pkgs, err) {
      clear(host);
      if (!pkgs) {
        host.appendChild(errorBlock(err, t("js.publisher.could-not-load-packages", null, "Could not load packages.")));
        return;
      }
      if (!pkgs.length) {
        host.appendChild(el("p", "publish-muted",
          state.packagesStatus ? "No packages with this status." : "No packages yet — use the Upload tab or the CLI."));
        return;
      }
      pkgs.forEach(function (pkg) { host.appendChild(packageRow(pkg)); });
    });
  }

  /* ---------- Upload ---------- */

  function mapUploadError(res) {
    var box = errorBlock(res, t("js.publisher.the-upload-failed", null, "The upload failed."));
    return box;
  }

  function renderUploadPanel(panel) {
    var wrap = el("div", "pub-block");
    wrap.appendChild(el("h2", "publish-h2", t("js.publisher.upload-a-gpk-package", null, "Upload a .gpk package")));
    wrap.appendChild(el("p", "publish-muted",
      t("js.publisher.drag-a-signed-gpk-here-or-pick-a", null, "Drag a signed .gpk here or pick a file. Packages are verified by the store and stored as a draft until you publish them.")));

    var drop = el("div", "pub-dropzone");
    drop.id = "pub-dropzone";
    drop.setAttribute("tabindex", "0");
    drop.setAttribute("role", "button");
    drop.setAttribute("aria-label", t("js.publisher.choose-or-drop-a-gpk-package", null, "Choose or drop a .gpk package"));
    drop.appendChild(el("strong", "", t("js.publisher.drop-your-gpk-package-here", null, "Drop your .gpk package here")));
    drop.appendChild(el("span", "publish-muted", t("js.publisher.or-click-to-choose-a-file-max-1", null, "or click to choose a file (max 1 GB)")));
    var fileInput = document.createElement("input");
    fileInput.type = "file";
    fileInput.accept = ".gpk";
    fileInput.id = "pub-file";
    fileInput.className = "pub-file-input";
    fileInput.setAttribute("aria-label", t("js.publisher.choose-a-gpk-package", null, "Choose a .gpk package"));
    drop.appendChild(fileInput);
    wrap.appendChild(drop);

    var notes = document.createElement("textarea");
    notes.className = "publish-textarea";
    notes.id = "pub-upload-note";
    notes.maxLength = 4000;
    notes.placeholder = t("js.publisher.optional-release-notes-for-this", null, "Optional release notes for this version");
    wrap.appendChild(field(t("js.publisher.release-notes-optional-4000-char", null, "Release notes (optional, ≤ 4000 characters)"), notes));

    var cats = document.createElement("input");
    cats.type = "text";
    cats.id = "pub-upload-cats";
    cats.placeholder = t("js.publisher.arcade-puzzle", null, "arcade, puzzle");
    wrap.appendChild(field(t("js.publisher.categories-optional-comma-separa", null, "Categories (optional, comma-separated slugs)"), cats));

    var progress = document.createElement("progress");
    progress.id = "pub-upload-progress";
    progress.max = 100;
    progress.value = 0;
    progress.hidden = true;
    progress.className = "pub-progress";
    wrap.appendChild(progress);

    var resultHost = el("div", "pub-upload-result");
    resultHost.id = "pub-upload-result";
    wrap.appendChild(resultHost);

    function chooseFile() {
      fileInput.click();
    }
    drop.addEventListener("click", function (ev) {
      if (ev.target === fileInput) return;
      chooseFile();
    });
    drop.addEventListener("keydown", function (ev) {
      if (ev.key === "Enter" || ev.key === " ") {
        ev.preventDefault();
        chooseFile();
      }
    });
    drop.addEventListener("dragover", function (ev) {
      ev.preventDefault();
      drop.classList.add("dragging");
    });
    drop.addEventListener("dragleave", function () { drop.classList.remove("dragging"); });
    drop.addEventListener("drop", function (ev) {
      ev.preventDefault();
      drop.classList.remove("dragging");
      var files = ev.dataTransfer && ev.dataTransfer.files;
      if (files && files.length) startUpload(files[0]);
    });
    fileInput.addEventListener("change", function () {
      if (fileInput.files && fileInput.files.length) startUpload(fileInput.files[0]);
    });

    function preflightError(file) {
      if (!file) return "Choose a .gpk file first.";
      if (!/\.gpk$/i.test(file.name)) return "Only signed .gpk packages can be uploaded.";
      if (file.size <= 0) return "The selected file is empty.";
      if (file.size > MAX_UPLOAD_BYTES) return "The package is larger than the 1 GB upload limit.";
      return "";
    }

    function startUpload(file) {
      clear(resultHost);
      var problem = preflightError(file);
      if (problem) {
        resultHost.appendChild(el("p", "publish-deny", problem));
        return;
      }
      // Preflight the GPK1 magic bytes before sending anything.
      var slice = file.slice ? file.slice(0, 4) : null;
      if (slice && window.FileReader) {
        var reader = new FileReader();
        reader.onload = function () {
          var bytes = new Uint8Array(reader.result || new ArrayBuffer(0));
          var magic = String.fromCharCode(bytes[0] || 0, bytes[1] || 0, bytes[2] || 0, bytes[3] || 0);
          if (magic !== "GPK1") {
            resultHost.appendChild(el("p", "publish-deny", t("js.publisher.this-file-is-not-a-playos-gpk-pa", null, "This file is not a PlayOS .gpk package (missing GPK1 header).")));
            return;
          }
          sendUpload(file);
        };
        reader.onerror = function () { sendUpload(file); };
        reader.readAsArrayBuffer(slice);
      } else {
        sendUpload(file);
      }
    }

    function sendUpload(file) {
      var form = new FormData();
      form.append("file", file, file.name);
      if (notes.value.trim() !== "") form.append("release_notes", notes.value);
      if (cats.value.trim() !== "") form.append("categories", cats.value);
      progress.hidden = false;
      progress.value = 0;
      setStatus("Uploading " + file.name + "…", "");
      var xhr = new XMLHttpRequest();
      xhr.open("POST", "/publisher/api/marketplace/packages", true);
      xhr.setRequestHeader("Accept", "application/json");
      xhr.withCredentials = true;
      xhr.upload.onprogress = function (ev) {
        if (ev.lengthComputable) {
          var pct = Math.round((ev.loaded / ev.total) * 100);
          progress.value = pct;
          setStatus("Uploading " + file.name + "… " + pct + "%", "");
        }
      };
      xhr.onload = function () {
        var data = null;
        try { data = JSON.parse(xhr.responseText || "{}"); } catch (e) { data = null; }
        var res = { ok: xhr.status >= 200 && xhr.status < 300, status: xhr.status, data: data };
        clear(resultHost);
        if (res.ok) {
          progress.value = 100;
          var cardEl = el("div", "pub-result-card");
          if (data && data.duplicate) {
            cardEl.appendChild(el("h3", "publish-h2", t("js.publisher.package-already-stored", null, "Package already stored")));
            cardEl.appendChild(el("p", "publish-muted",
              "The store already has " + (data.app_id || "") + " v" + (data.version || "") + " with the same bytes."));
          } else {
            cardEl.appendChild(el("h3", "publish-h2", t("js.publisher.stored-as-a-draft", null, "Stored as a draft")));
            cardEl.appendChild(el("p", "publish-muted",
              (data.app_id || "") + " v" + (data.version || "") + " was verified and stored as a draft."));
          }
          var row = el("div", "publish-row");
          var publishBtn = el("button", "btn btn-primary pub-publish-now", t("js.publisher.publish-to-prod", null, "Publish to prod"));
          publishBtn.type = "button";
          publishBtn.addEventListener("click", function () {
            publishBtn.disabled = true;
            request("POST", "/publisher/api/marketplace/packages/" + encodeURIComponent(data.app_id) + "/" +
              encodeURIComponent(data.version) + "/publish", {}).then(function (r2) {
              publishBtn.disabled = false;
              if (!r2.ok) {
                cardEl.appendChild(errorBlock(r2, t("js.publisher.publish-failed", null, "Publish failed.")));
                return;
              }
              setStatus((data.app_id || "") + " v" + (data.version || "") + " published to prod.", "ok");
              cardEl.appendChild(el("p", "publish-ok", t("js.publisher.published-to-the-prod-channel", null, "Published to the prod channel.")));
            }).catch(function () {
              publishBtn.disabled = false;
              cardEl.appendChild(el("p", "publish-deny", t("js.publisher.network-error-please-try-again", null, "Network error — please try again.")));
            });
          });
          row.appendChild(publishBtn);
          cardEl.appendChild(row);
          resultHost.appendChild(cardEl);
          setStatus(data && data.duplicate ? "Package already stored." : "Package stored as a draft.", "ok");
          refreshPackages();
        } else {
          resultHost.appendChild(mapUploadError(res));
          setStatus(errorText(res, t("js.publisher.the-upload-failed", null, "The upload failed.")), "error");
        }
      };
      xhr.onerror = function () {
        progress.hidden = true;
        clear(resultHost);
        resultHost.appendChild(el("p", "publish-deny", t("js.publisher.network-error-during-upload-try", null, "Network error during upload — try again.")));
        setStatus(t("js.publisher.network-error-during-upload", null, "Network error during upload."), "error");
      };
      xhr.send(form);
    }

    panel.appendChild(wrap);
  }

  /* ---------- Profile (identity + S145 app metadata) ---------- */

  function appIDsFromPackages(pkgs) {
    var seen = {};
    var out = [];
    (pkgs || []).forEach(function (p) {
      if (p && p.app_id && !seen[p.app_id]) {
        seen[p.app_id] = true;
        out.push(p.app_id);
      }
    });
    out.sort();
    return out;
  }

  function renderProfilePanel(panel) {
    var me = state.me;
    var app = me.application || null;
    var identity = el("div", "pub-block");
    identity.appendChild(el("h2", "publish-h2", t("js.publisher.publisher-profile", null, "Publisher profile")));
    var dl = el("dl", "publish-kv");
    function kv(k, v) {
      if (!v) return;
      dl.appendChild(el("dt", "", k));
      dl.appendChild(el("dd", "", v));
    }
    kv(t("js.publisher.publisher-name", null, "Publisher name"), app && app.publisher_name);
    kv(t("page.licenses.website", null, "Website"), app && app.website);
    kv(t("js.publisher.account", null, "Account"), me.username || me.email || "");
    identity.appendChild(dl);
    identity.appendChild(el("p", "publish-muted",
      t("js.publisher.publisher-name-and-website-are-s", null, "Publisher name and website are set in your application and changed through a new application or an admin.")));
    panel.appendChild(identity);

    var block = el("div", "pub-block");
    block.appendChild(el("h2", "publish-h2", t("js.publisher.app-level-store-metadata", null, "App-level store metadata")));
    block.appendChild(el("p", "publish-muted",
      t("js.publisher.long-description-homepage-licens", null, "Long description, homepage, license and screenshots shown on the public store app page (display-only; the signed catalog stays authoritative).")));

    var select = document.createElement("select");
    select.id = "pub-profile-app";
    select.className = "pub-select";
    block.appendChild(field(t("js.publisher.app", null, "App"), select));

    var publisher = document.createElement("input");
    publisher.type = "text";
    publisher.id = "pub-app-publisher";
    publisher.maxLength = 80;
    var publisherField = field(t("js.publisher.publisher-display-name", null, "Publisher display name (optional)"), publisher);
    block.appendChild(publisherField);
    publisherField.appendChild(el("p", "publish-muted",
      t("js.publisher.publisher-display-name-hint", null, "Shown on the Store app page and Publisher filter. Leave empty to use the account publisher name.")));

    var catField = document.createElement("fieldset");
    catField.className = "field pub-cat-field";
    catField.appendChild(el("legend", "", t("js.publisher.categories-canonical", null, "Categories (optional, max 8)")));
    var catHost = el("div", "pub-cat-grid");
    catHost.id = "pub-app-categories";
    catHost.setAttribute("role", "group");
    catHost.setAttribute("aria-label", t("js.publisher.categories", null, "Categories"));
    CANONICAL_CATEGORIES.forEach(function (entry) {
      var label = el("label", "pub-cat-option");
      var input = document.createElement("input");
      input.type = "checkbox";
      input.value = entry.slug;
      input.id = "pub-cat-" + entry.slug;
      label.appendChild(input);
      label.appendChild(el("span", "", categoryText(entry.slug)));
      catHost.appendChild(label);
    });
    catField.appendChild(catHost);
    block.appendChild(catField);

    var extra = document.createElement("input");
    extra.type = "text";
    extra.id = "pub-app-cat-extra";
    extra.placeholder = t("js.publisher.extra-categories-placeholder", null, "extra-slugs, comma-separated");
    block.appendChild(field(t("js.publisher.extra-categories", null, "Additional categories (comma-separated slugs)"), extra));

    var longDesc = document.createElement("textarea");
    longDesc.className = "publish-textarea";
    longDesc.id = "pub-app-long";
    longDesc.maxLength = 4000;
    block.appendChild(field(t("js.publisher.long-description-4000-characters", null, "Long description (≤ 4000 characters)"), longDesc));

    var homepage = document.createElement("input");
    homepage.type = "url";
    homepage.id = "pub-app-homepage";
    homepage.maxLength = 200;
    homepage.placeholder = "https://example.com";
    block.appendChild(field(t("js.publisher.homepage-https-optional", null, "Homepage (https, optional)"), homepage));

    var license = document.createElement("input");
    license.type = "text";
    license.id = "pub-app-license";
    license.maxLength = 200;
    license.placeholder = t("js.publisher.mit", null, "MIT");
    license.title = t("js.publisher.spdx-license-identifier-e-g-mit", null, "SPDX license identifier (e.g. MIT, Apache-2.0, GPL-3.0-or-later); max 200 characters. Shown on the public Store app page.");
    license.pattern = "[A-Za-z0-9.+\\-() ]+";
    var licenseField = field(t("js.publisher.license-optional", null, "License (optional)"), license);
    block.appendChild(licenseField);
    var licenseHint = el("p", "publish-muted", t("js.publisher.spdx-identifier-such-as-mit-or-a", null, "SPDX identifier such as MIT or Apache-2.0; displayed on the Store app page. Leave empty for \"License not specified\"."));
    licenseField.appendChild(licenseHint);

    var shots = document.createElement("textarea");
    shots.className = "publish-textarea";
    shots.id = "pub-app-shots";
    shots.placeholder = "https://store.playos.dev/media/shot1.png\n(one https URL per line, up to 8)";
    var shotsField = field(t("js.publisher.screenshots-https-urls-one-per-l", null, "Screenshots (https URLs, one per line, ≤ 8)"), shots);
    block.appendChild(shotsField);

    // Sprint 177: store-hosted screenshot upload (PNG/JPEG -> /media/<app>/<name>).
    var uploadRow = el("div", "publish-upload-row");
    var uploadInput = document.createElement("input");
    uploadInput.type = "file";
    uploadInput.id = "pub-app-shot-files";
    uploadInput.accept = "image/png,image/jpeg";
    uploadInput.multiple = true;
    uploadRow.appendChild(uploadInput);
    var uploadBtn = el("button", "btn btn-ghost", t("js.publisher.upload-screenshots", null, "Upload screenshots"));
    uploadBtn.type = "button";
    uploadBtn.id = "pub-app-shot-upload";
    uploadRow.appendChild(uploadBtn);
    shotsField.appendChild(uploadRow);
    var uploadStatus = el("div", "pub-inline-status");
    uploadStatus.id = "pub-app-shot-upload-status";
    shotsField.appendChild(uploadStatus);
    shotsField.appendChild(el("p", "publish-muted",
      t("js.publisher.screenshot-upload-hint", null, "PNG or JPEG up to 5 MB, 16–4096 px. Uploads are stored on the PlayOS Store and the URL is added to the list above; save app metadata to publish the list.")));

    function shotFileName(ext) {
      var used = {};
      var lines = shots.value.split("\n");
      for (var i = 0; i < lines.length; i++) {
        var m = /\/shot-(\d+)\.[A-Za-z0-9]+(?:\?|$)/.exec(lines[i].trim());
        if (m) used[String(parseInt(m[1], 10))] = true;
      }
      var n = 1;
      while (used[String(n)]) n++;
      return "shot-" + n + "." + ext;
    }

    function uploadShotFile(id, file) {
      var lower = String(file.name || "").toLowerCase();
      var ext = /\.jpeg$/.test(lower) ? "jpeg" : (/\.jpg$/.test(lower) ? "jpg" : "png");
      var name = shotFileName(ext);
      var path = "/publisher/api/marketplace/apps/" + encodeURIComponent(id) + "/media/" + encodeURIComponent(name);
      var type = file.type === "image/jpeg" ? "image/jpeg" : "image/png";
      return fetch(path, {
        method: "PUT",
        credentials: "same-origin",
        headers: { "Accept": "application/json", "Content-Type": type },
        body: file
      }).then(function (res) {
        return res.text().then(function (text) {
          var data = null;
          try { data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
          return { ok: res.ok, status: res.status, data: data };
        });
      });
    }

    uploadBtn.addEventListener("click", function () {
      var id = select.value;
      if (!id) return;
      var files = uploadInput.files ? Array.prototype.slice.call(uploadInput.files) : [];
      clear(uploadStatus);
      if (!files.length) {
        uploadStatus.appendChild(el("p", "publish-deny", t("js.publisher.choose-screenshot-files", null, "Choose one or more PNG/JPEG files first.")));
        return;
      }
      uploadBtn.disabled = true;
      uploadStatus.appendChild(el("p", "publish-muted", t("js.publisher.uploading-screenshots", null, "Uploading…")));
      var uploaded = [];
      var failed = null;
      var chain = Promise.resolve();
      files.forEach(function (file) {
        chain = chain.then(function () {
          if (failed) return null;
          return uploadShotFile(id, file).then(function (res) {
            if (!res.ok || !res.data || !res.data.url) {
              failed = errorText(res, t("js.publisher.could-not-upload-screenshot", null, "Could not upload the screenshot."));
              return null;
            }
            uploaded.push(res.data.url);
            return null;
          }).catch(function () {
            failed = t("js.publisher.network-error-uploading-screenshot", null, "Network error uploading the screenshot.");
          });
        });
      });
      chain.then(function () {
        uploadBtn.disabled = false;
        clear(uploadStatus);
        if (uploaded.length) {
          var existing = shots.value.split("\n").map(function (s) { return s.trim(); }).filter(function (s) { return s !== ""; });
          for (var ui = 0; ui < uploaded.length; ui++) {
            if (existing.indexOf(uploaded[ui]) === -1 && existing.length < 8) existing.push(uploaded[ui]);
          }
          shots.value = existing.join("\n");
        }
        if (failed) {
          uploadStatus.appendChild(el("p", "publish-deny", failed));
        } else {
          uploadStatus.appendChild(el("p", "publish-ok", t("js.publisher.screenshots-uploaded-save", null, "Screenshots uploaded — save app metadata to publish the list.")));
          uploadInput.value = "";
        }
      });
    });

    var row = el("div", "publish-row");
    var save = el("button", "btn btn-primary", t("js.publisher.save-app-metadata", null, "Save app metadata"));
    save.type = "button";
    var reload = el("button", "btn btn-ghost", t("js.publisher.reload", null, "Reload"));
    reload.type = "button";
    row.appendChild(save);
    row.appendChild(reload);
    block.appendChild(row);
    var msg = el("div", "pub-inline-status");
    msg.id = "pub-app-status";
    block.appendChild(msg);
    panel.appendChild(block);

    function fillOptions(ids) {
      clear(select);
      if (!ids.length) {
        var o = document.createElement("option");
        o.value = "";
        o.textContent = t("js.publisher.no-apps-yet", null, "No apps yet");
        select.appendChild(o);
        select.disabled = true;
        save.disabled = true;
        reload.disabled = true;
        return;
      }
      select.disabled = false;
      save.disabled = false;
      reload.disabled = false;
      ids.forEach(function (id) {
        var o = document.createElement("option");
        o.value = id;
        o.textContent = id;
        select.appendChild(o);
      });
    }

    function loadAppView() {
      clear(msg);
      var id = select.value;
      if (!id) return;
      request("GET", "/publisher/api/marketplace/apps/" + encodeURIComponent(id)).then(function (res) {
        if (!res.ok) {
          msg.appendChild(errorBlock(res, t("js.publisher.could-not-load-app-metadata", null, "Could not load app metadata.")));
          return;
        }
        var meta = (res.data && res.data.metadata) || {};
        longDesc.value = meta.long_description || "";
        homepage.value = meta.homepage || "";
        license.value = meta.license || "";
        shots.value = (meta.screenshots || []).join("\n");
        var versions = (res.data && Array.isArray(res.data.versions)) ? res.data.versions : [];
        var fallbackPublisher = "";
        for (var vi = 0; vi < versions.length; vi++) {
          if (versions[vi] && versions[vi].publisher_name) {
            fallbackPublisher = versions[vi].publisher_name;
            break;
          }
        }
        publisher.placeholder = fallbackPublisher || t("js.publisher.account-publisher-name", null, "Account publisher name");
        var display = typeof meta.publisher === "string" ? meta.publisher : "";
        publisher.value = (display && display !== fallbackPublisher) ? display : "";
        var selected = Array.isArray(meta.categories) ? meta.categories : [];
        var boxes = catHost.querySelectorAll("input[type=checkbox]");
        for (var bi = 0; bi < boxes.length; bi++) {
          boxes[bi].checked = selected.indexOf(boxes[bi].value) !== -1;
        }
        var extras = [];
        for (var si = 0; si < selected.length; si++) {
          if (CANONICAL_CATEGORY_MAP[selected[si]]) continue;
          extras.push(selected[si]);
        }
        extra.value = extras.join(", ");
      }).catch(function () {
        msg.appendChild(el("p", "publish-deny", t("js.publisher.network-error-loading-metadata", null, "Network error loading metadata.")));
      });
    }

    select.addEventListener("change", loadAppView);
    reload.addEventListener("click", loadAppView);
    save.addEventListener("click", function () {
      var id = select.value;
      if (!id) return;
      save.disabled = true;
      clear(msg);
      var cats = [];
      var checked = catHost.querySelectorAll("input[type=checkbox]");
      for (var ci = 0; ci < checked.length; ci++) {
        if (checked[ci].checked) cats.push(checked[ci].value);
      }
      var extraRaw = extra.value.split(",");
      for (var ei = 0; ei < extraRaw.length; ei++) {
        var slug = extraRaw[ei].trim().toLowerCase();
        if (!slug || cats.indexOf(slug) !== -1) continue;
        cats.push(slug);
      }
      var validCats = cats.length <= 8;
      for (var vi = 0; vi < cats.length; vi++) {
        if (!CATEGORY_SLUG_RE.test(cats[vi])) validCats = false;
      }
      if (!validCats) {
        save.disabled = false;
        msg.appendChild(el("p", "publish-deny",
          t("js.publisher.categories-invalid", null, "Use up to 8 lowercase slugs (a-z, 0-9, hyphen), e.g. sdk-sample.")));
        return;
      }
      var list = shots.value.split("\n").map(function (s) { return s.trim(); }).filter(function (s) { return s !== ""; });
      request("PUT", "/publisher/api/marketplace/apps/" + encodeURIComponent(id) + "/meta", {
        publisher: publisher.value.trim(),
        categories: cats,
        long_description: longDesc.value,
        homepage: homepage.value.trim(),
        license: license.value.trim(),
        screenshots: list
      }).then(function (res) {
        save.disabled = false;
        if (!res.ok) {
          msg.appendChild(errorBlock(res, t("js.publisher.could-not-save-app-metadata", null, "Could not save app metadata.")));
          setStatus(errorText(res, t("js.publisher.could-not-save-app-metadata", null, "Could not save app metadata.")), "error");
          return;
        }
        setStatus("Saved app metadata for " + id + ".", "ok");
        msg.appendChild(el("p", "publish-ok", t("js.publisher.saved", null, "Saved.")));
      }).catch(function () {
        save.disabled = false;
        msg.appendChild(el("p", "publish-deny", t("js.publisher.network-error-please-try-again", null, "Network error — please try again.")));
      });
    });

    if (state.packages) {
      fillOptions(appIDsFromPackages(state.packages));
      loadAppView();
    } else {
      fillOptions([]);
      loadPackages(function (pkgs) {
        if (!pkgs || state.activeTab !== "profile") return;
        fillOptions(appIDsFromPackages(pkgs));
        loadAppView();
      });
    }
  }

  /* ---------- Admin: applications ---------- */

  function drawer(host, title, rows) {
    var old = host.querySelector(".pub-drawer");
    if (old && old.parentNode) old.parentNode.removeChild(old);
    var box = el("div", "pub-drawer");
    box.setAttribute("role", "region");
    box.setAttribute("aria-label", title);
    var head = el("div", "pub-drawer-head");
    head.appendChild(el("strong", "", title));
    var close = el("button", "pub-btn-small", t("js.tour.close", null, "Close"));
    close.type = "button";
    head.appendChild(close);
    box.appendChild(head);
    rows.forEach(function (pair) {
      var line = el("div", "pub-drawer-row");
      line.appendChild(el("span", "publish-muted", pair[0]));
      line.appendChild(el("span", "", pair[1]));
      box.appendChild(line);
    });
    host.appendChild(box);
    close.focus();
    close.addEventListener("click", function () {
      if (box.parentNode) box.parentNode.removeChild(box);
    });
  }

  function renderAdminApplicationsPanel(panel) {
    var st = state.adminApps;
    var toolbar = el("div", "pub-toolbar");
    var statusSel = document.createElement("select");
    statusSel.id = "admin-app-status";
    statusSel.className = "pub-select";
    [["pending", "Pending"], ["approved", "Approved"], ["rejected", "Rejected"], ["", "All"]].forEach(function (opt) {
      var o = document.createElement("option");
      o.value = opt[0];
      o.textContent = opt[1];
      statusSel.appendChild(o);
    });
    statusSel.value = st.status;
    var slabel = el("label", "sr-only", t("js.publisher.filter-applications-by-status", null, "Filter applications by status"));
    slabel.setAttribute("for", "admin-app-status");
    toolbar.appendChild(slabel);
    toolbar.appendChild(statusSel);
    var queryInput = document.createElement("input");
    queryInput.type = "search";
    queryInput.id = "admin-app-query";
    queryInput.className = "pub-input";
    queryInput.placeholder = t("js.publisher.search-name-username-email-or-we", null, "Search name, username, email or website");
    queryInput.value = st.query;
    var qlabel = el("label", "sr-only", t("js.publisher.search-applications", null, "Search applications"));
    qlabel.setAttribute("for", "admin-app-query");
    toolbar.appendChild(qlabel);
    toolbar.appendChild(queryInput);
    var search = el("button", "btn btn-ghost", t("js.publisher.search", null, "Search"));
    search.type = "button";
    toolbar.appendChild(search);
    panel.appendChild(toolbar);

    var list = el("div", "publish-list");
    list.id = "admin-app-list";
    panel.appendChild(list);
    var pager = el("div", "pub-pager");
    var prev = el("button", "btn btn-ghost", t("js.publisher.previous-page", null, "Previous page"));
    prev.type = "button";
    prev.id = "admin-app-prev";
    var pageLabel = el("span", "publish-muted");
    pageLabel.id = "admin-app-page";
    var next = el("button", "btn btn-ghost", t("js.publisher.next-page", null, "Next page"));
    next.type = "button";
    next.id = "admin-app-next";
    pager.appendChild(prev);
    pager.appendChild(pageLabel);
    pager.appendChild(next);
    panel.appendChild(pager);

    function fetchList() {
      st.loading = true;
      clear(list);
      list.appendChild(el("p", "publish-muted", t("js.publisher.loading-applications", null, "Loading applications…")));
      var qs = "?limit=" + PAGE_LIMIT + "&offset=" + st.offset;
      if (st.status) qs += "&status=" + encodeURIComponent(st.status);
      if (st.query) qs += "&query=" + encodeURIComponent(st.query);
      request("GET", "/publisher/api/admin/applications" + qs).then(function (res) {
        st.loading = false;
        clear(list);
        if (!res.ok) {
          list.appendChild(errorBlock(res, t("js.publisher.could-not-load-applications", null, "Could not load applications.")));
          return;
        }
        var apps = (res.data && res.data.applications) || [];
        st.items = apps;
        pageLabel.textContent = "Page " + (Math.floor(st.offset / PAGE_LIMIT) + 1) +
          (apps.length ? " · " + apps.length + " shown" : "");
        prev.disabled = st.offset <= 0;
        next.disabled = apps.length < PAGE_LIMIT;
        if (!apps.length) {
          list.appendChild(el("p", "publish-muted", t("js.publisher.no-applications-match-these-filt", null, "No applications match these filters.")));
          return;
        }
        apps.forEach(function (app) { list.appendChild(applicationRow(app)); });
      }).catch(function () {
        st.loading = false;
        clear(list);
        list.appendChild(el("p", "publish-deny", t("js.publisher.network-error-loading-applicatio", null, "Network error loading applications.")));
      });
    }

    function applicationRow(app) {
      var item = el("div", "publish-item admin-app-row");
      item.appendChild(el("h3", "", app.publisher_name));
      item.appendChild(el("div", "publish-item-meta",
        "@" + (app.username || "") + " · " + (app.email || "") +
        (app.website ? " · " + app.website : "") +
        (app.created_at ? " · " + fmtDate(app.created_at) : "")));
      var badges = el("div", "pkg-badges");
      badges.appendChild(el("span", "badge status-" + (app.status || "pending"), app.status || "pending"));
      item.appendChild(badges);
      item.appendChild(el("p", "", app.reason || ""));
      if (app.reject_reason) item.appendChild(el("p", "publish-deny", "Rejected: " + app.reject_reason));
      var actions = el("div", "publish-actions");
      var details = el("button", "btn btn-ghost admin-app-details", t("js.publisher.details", null, "Details"));
      details.type = "button";
      details.setAttribute("aria-expanded", "false");
      details.addEventListener("click", function () {
        details.setAttribute("aria-expanded", "true");
        drawer(item, "Application #" + app.id, [
          ["Publisher name", app.publisher_name || ""],
          ["Username", app.username || ""],
          ["Email", app.email || ""],
          ["Website", app.website || "—"],
          ["Reason", app.reason || ""],
          ["Status", app.status || ""],
          ["Submitted", fmtDate(app.created_at)],
          ["Reviewed by", app.reviewed_by || "—"],
          ["Reviewed at", fmtDate(app.reviewed_at) || "—"],
          ["Reject reason", app.reject_reason || "—"]
        ]);
      });
      actions.appendChild(details);
      var msg = el("p", "publish-muted");
      if (app.status === "pending") {
        var approve = el("button", "btn btn-primary admin-app-approve", t("js.publisher.approve", null, "Approve"));
        approve.type = "button";
        var reasonInput = document.createElement("input");
        reasonInput.type = "text";
        reasonInput.className = "admin-app-reason";
        reasonInput.placeholder = t("js.publisher.reject-reason-optional", null, "Reject reason (optional)");
        reasonInput.maxLength = 500;
        var reject = el("button", "btn btn-ghost admin-app-reject", t("js.publisher.reject", null, "Reject"));
        reject.type = "button";
        actions.appendChild(approve);
        actions.appendChild(reasonInput);
        actions.appendChild(reject);
        approve.addEventListener("click", function () {
          approve.disabled = true;
          msg.textContent = t("js.publisher.approving-and-granting-the-publi", null, "Approving and granting the publisher role…");
          request("POST", "/publisher/api/admin/applications/" + app.id + "/approve", {}).then(function (r) {
            if (r.ok) {
              msg.textContent = t("js.publisher.approved", null, "Approved.");
              setStatus("Approved " + app.publisher_name + ".", "ok");
              fetchList();
            } else {
              approve.disabled = false;
              msg.textContent = errorText(r, t("js.publisher.approval-failed", null, "Approval failed."));
              msg.className = "publish-deny";
            }
          }).catch(function () {
            approve.disabled = false;
            msg.textContent = t("js.publisher.network-error", null, "Network error.");
          });
        });
        reject.addEventListener("click", function () {
          reject.disabled = true;
          msg.textContent = t("js.publisher.rejecting", null, "Rejecting…");
          request("POST", "/publisher/api/admin/applications/" + app.id + "/reject", { reason: reasonInput.value }).then(function (r) {
            if (r.ok) {
              msg.textContent = t("js.publisher.rejected", null, "Rejected.");
              setStatus("Rejected " + app.publisher_name + ".", "ok");
              fetchList();
            } else {
              reject.disabled = false;
              msg.textContent = errorText(r, t("js.publisher.rejection-failed", null, "Rejection failed."));
              msg.className = "publish-deny";
            }
          }).catch(function () {
            reject.disabled = false;
            msg.textContent = t("js.publisher.network-error", null, "Network error.");
          });
        });
      }
      item.appendChild(actions);
      item.appendChild(msg);
      return item;
    }

    statusSel.addEventListener("change", function () {
      st.status = statusSel.value;
      st.offset = 0;
      fetchList();
    });
    search.addEventListener("click", function () {
      st.query = queryInput.value.trim();
      st.offset = 0;
      fetchList();
    });
    queryInput.addEventListener("keydown", function (ev) {
      if (ev.key === "Enter") {
        ev.preventDefault();
        st.query = queryInput.value.trim();
        st.offset = 0;
        fetchList();
      }
    });
    prev.addEventListener("click", function () {
      st.offset = Math.max(0, st.offset - PAGE_LIMIT);
      fetchList();
    });
    next.addEventListener("click", function () {
      st.offset += PAGE_LIMIT;
      fetchList();
    });
    fetchList();
  }

  /* ---------- Admin: audit ---------- */

  function renderAdminAuditPanel(panel) {
    var st = state.audit;
    var toolbar = el("div", "pub-toolbar");
    function filterInput(id, placeholder, value) {
      var input = document.createElement("input");
      input.type = "text";
      input.id = id;
      input.className = "pub-input";
      input.placeholder = placeholder;
      input.value = value || "";
      var label = el("label", "sr-only", placeholder);
      label.setAttribute("for", id);
      toolbar.appendChild(label);
      toolbar.appendChild(input);
      return input;
    }
    var appInput = filterInput("audit-app", "App ID", st.app);
    var verInput = filterInput("audit-version", "Version", st.version);
    var kindLabel = el("label", "sr-only", t("js.publisher.kind", null, "Kind"));
    kindLabel.setAttribute("for", "audit-kind");
    toolbar.appendChild(kindLabel);
    var kindSel = document.createElement("select");
    kindSel.id = "audit-kind";
    kindSel.className = "pub-select";
    [["", "All kinds"], ["channel_publish", "channel_publish"], ["channel_unpublish", "channel_unpublish"],
      ["metadata_update", "metadata_update"], ["app_metadata_update", "app_metadata_update"],
      ["featured_update", "featured_update"]].forEach(function (opt) {
      var o = document.createElement("option");
      o.value = opt[0];
      o.textContent = opt[1];
      kindSel.appendChild(o);
    });
    kindSel.value = st.kind;
    toolbar.appendChild(kindSel);
    var actorInput = filterInput("audit-actor", "Actor subject", st.actor);
    var search = el("button", "btn btn-ghost", t("js.publisher.search", null, "Search"));
    search.type = "button";
    toolbar.appendChild(search);
    panel.appendChild(toolbar);

    var list = el("div", "pub-audit-list");
    list.id = "audit-list";
    panel.appendChild(list);
    var pager = el("div", "pub-pager");
    var prev = el("button", "btn btn-ghost", t("js.publisher.previous-page", null, "Previous page"));
    prev.type = "button";
    prev.id = "audit-prev";
    var pageLabel = el("span", "publish-muted");
    pageLabel.id = "audit-page";
    var next = el("button", "btn btn-ghost", t("js.publisher.next-page", null, "Next page"));
    next.type = "button";
    next.id = "audit-next";
    pager.appendChild(prev);
    pager.appendChild(pageLabel);
    pager.appendChild(next);
    panel.appendChild(pager);

    function fetchAudit() {
      clear(list);
      list.appendChild(el("p", "publish-muted", t("js.publisher.loading-audit-log", null, "Loading audit log…")));
      var parts = ["limit=" + PAGE_LIMIT, "offset=" + st.offset];
      if (st.app) parts.push("app_id=" + encodeURIComponent(st.app));
      if (st.version) parts.push("version=" + encodeURIComponent(st.version));
      if (st.kind) parts.push("kind=" + encodeURIComponent(st.kind));
      if (st.actor) parts.push("actor_sub=" + encodeURIComponent(st.actor));
      request("GET", "/publisher/api/marketplace/admin/audit?" + parts.join("&")).then(function (res) {
        clear(list);
        if (!res.ok) {
          list.appendChild(errorBlock(res, t("js.publisher.could-not-load-the-audit-log", null, "Could not load the audit log.")));
          return;
        }
        var events = (res.data && res.data.events) || [];
        st.items = events;
        pageLabel.textContent = "Page " + (Math.floor(st.offset / PAGE_LIMIT) + 1) +
          (events.length ? " · " + events.length + " events" : "");
        prev.disabled = st.offset <= 0;
        next.disabled = events.length < PAGE_LIMIT;
        if (!events.length) {
          list.appendChild(el("p", "publish-muted", t("js.publisher.no-audit-events-match-these-filt", null, "No audit events match these filters.")));
          return;
        }
        var table = el("table", "pub-audit-table");
        var thead = el("thead");
        var hr = el("tr");
        ["When", "Kind", "App", "Version", "Channel", "Actor", ""].forEach(function (h) {
          var th = el("th", "", h);
          th.setAttribute("scope", "col");
          hr.appendChild(th);
        });
        thead.appendChild(hr);
        table.appendChild(thead);
        var tbody = el("tbody");
        events.forEach(function (ev) {
          var tr = el("tr", "audit-row");
          tr.appendChild(el("td", "", fmtDate(ev.created_at)));
          tr.appendChild(el("td", "", ev.kind || ""));
          tr.appendChild(el("td", "", ev.app_id || ""));
          tr.appendChild(el("td", "", ev.version || "—"));
          tr.appendChild(el("td", "", ev.channel || "—"));
          tr.appendChild(el("td", "", ev.actor_name || ev.actor_sub || ""));
          var td = el("td");
          var btn = el("button", "pub-btn-small audit-details", t("js.publisher.details", null, "Details"));
          btn.type = "button";
          btn.addEventListener("click", function () {
            drawer(list, "Audit event #" + ev.id, [
              ["When", fmtDate(ev.created_at)],
              ["Kind", ev.kind || ""],
              ["App", ev.app_id || ""],
              ["Version", ev.version || "—"],
              ["Channel", ev.channel || "—"],
              ["Actor", (ev.actor_name || "") + " (" + (ev.actor_sub || "") + ")"],
              ["Detail", ev.detail || "—"],
              ["JSON", JSON.stringify(ev)]
            ]);
          });
          td.appendChild(btn);
          tr.appendChild(td);
          tbody.appendChild(tr);
        });
        table.appendChild(tbody);
        list.appendChild(table);
      }).catch(function () {
        clear(list);
        list.appendChild(el("p", "publish-deny", t("js.publisher.network-error-loading-the-audit", null, "Network error loading the audit log.")));
      });
    }

    function applyFilters() {
      st.app = appInput.value.trim();
      st.version = verInput.value.trim();
      st.kind = kindSel.value;
      st.actor = actorInput.value.trim();
      st.offset = 0;
      fetchAudit();
    }
    search.addEventListener("click", applyFilters);
    [appInput, verInput, actorInput].forEach(function (inp) {
      inp.addEventListener("keydown", function (ev) {
        if (ev.key === "Enter") {
          ev.preventDefault();
          applyFilters();
        }
      });
    });
    prev.addEventListener("click", function () {
      st.offset = Math.max(0, st.offset - PAGE_LIMIT);
      fetchAudit();
    });
    next.addEventListener("click", function () {
      st.offset += PAGE_LIMIT;
      fetchAudit();
    });
    fetchAudit();
  }

  /* ---------- Admin: featured list (Sprint 149) ---------- */

  function renderAdminFeaturedPanel(panel) {
    var st = state.featured;
    var intro = el("p", "publish-muted",
      t("js.publisher.curate-the-storefront-featured-s", null, "Curate the storefront Featured shelf: pick published apps, order them and add an optional blurb (\u2264 200 characters). The public featured.json is display-only and never changes the signed catalog."));
    panel.appendChild(intro);

    var toolbar = el("div", "pub-toolbar");
    var reload = el("button", "btn btn-ghost", t("js.publisher.reload", null, "Reload"));
    reload.type = "button";
    toolbar.appendChild(reload);
    var addLabel = el("label", "sr-only", t("js.publisher.add-a-published-app", null, "Add a published app"));
    addLabel.setAttribute("for", "featured-add-app");
    toolbar.appendChild(addLabel);
    var addSelect = document.createElement("select");
    addSelect.id = "featured-add-app";
    addSelect.className = "pub-select";
    toolbar.appendChild(addSelect);
    var addBtn = el("button", "btn btn-primary", t("js.publisher.add-app", null, "Add app"));
    addBtn.type = "button";
    addBtn.id = "featured-add";
    toolbar.appendChild(addBtn);
    panel.appendChild(toolbar);

    var listHost = el("div", "publish-list featured-list");
    listHost.id = "admin-featured-list";
    panel.appendChild(listHost);
    var row = el("div", "publish-row");
    var save = el("button", "btn btn-primary", t("js.publisher.save-featured-list", null, "Save featured list"));
    save.type = "button";
    save.id = "featured-save";
    row.appendChild(save);
    panel.appendChild(row);
    var status = el("div", "pub-inline-status");
    status.id = "featured-status";
    panel.appendChild(status);

    function listedIDs() {
      var seen = {};
      st.items.forEach(function (it) { seen[it.app_id] = true; });
      return seen;
    }

    function renderAddSelect() {
      var listed = listedIDs();
      clear(addSelect);
      var options = st.published.filter(function (id) { return !listed[id]; });
      if (!options.length) {
        var none = document.createElement("option");
        none.value = "";
        none.textContent = st.published.length ? "All published apps are featured" : "No published apps yet";
        addSelect.appendChild(none);
        addSelect.disabled = true;
        addBtn.disabled = true;
        return;
      }
      addSelect.disabled = false;
      addBtn.disabled = false;
      options.forEach(function (id) {
        var o = document.createElement("option");
        o.value = id;
        o.textContent = id;
        addSelect.appendChild(o);
      });
    }

    function renderRows() {
      clear(listHost);
      if (!st.items.length) {
        listHost.appendChild(el("p", "publish-muted", t("js.publisher.no-featured-apps-yet-add-a-publi", null, "No featured apps yet — add a published app above.")));
      }
      st.items.forEach(function (item, idx) {
        var rowEl = el("div", "publish-item admin-featured-row");
        var head = el("div", "featured-row-head");
        head.appendChild(el("span", "publish-item-meta", "#" + (idx + 1)));
        head.appendChild(el("strong", "featured-app-id", item.app_id));
        rowEl.appendChild(head);
        var actions = el("div", "publish-actions");
        var up = el("button", "btn btn-ghost featured-up", t("js.publisher.move-up", null, "Move up"));
        up.type = "button";
        up.disabled = idx === 0;
        up.addEventListener("click", function () {
          if (idx === 0) return;
          var tmp = st.items[idx - 1];
          st.items[idx - 1] = st.items[idx];
          st.items[idx] = tmp;
          renderRows();
          renderAddSelect();
        });
        var down = el("button", "btn btn-ghost featured-down", t("js.publisher.move-down", null, "Move down"));
        down.type = "button";
        down.disabled = idx === st.items.length - 1;
        down.addEventListener("click", function () {
          if (idx === st.items.length - 1) return;
          var tmp = st.items[idx + 1];
          st.items[idx + 1] = st.items[idx];
          st.items[idx] = tmp;
          renderRows();
          renderAddSelect();
        });
        var remove = el("button", "btn btn-ghost featured-remove", t("js.publisher.remove", null, "Remove"));
        remove.type = "button";
        remove.addEventListener("click", function () {
          st.items.splice(idx, 1);
          renderRows();
          renderAddSelect();
        });
        actions.appendChild(up);
        actions.appendChild(down);
        actions.appendChild(remove);
        rowEl.appendChild(actions);
        var blurb = document.createElement("input");
        blurb.type = "text";
        blurb.className = "featured-blurb";
        blurb.maxLength = 200;
        blurb.placeholder = t("js.publisher.optional-blurb-200-characters", null, "Optional blurb (\u2264 200 characters)");
        blurb.value = item.blurb || "";
        blurb.addEventListener("input", function () { item.blurb = blurb.value; });
        rowEl.appendChild(field(t("js.publisher.blurb", null, "Blurb"), blurb));
        listHost.appendChild(rowEl);
      });
    }

    addBtn.addEventListener("click", function () {
      var id = addSelect.value;
      if (!id) return;
      st.items.push({ app_id: id, blurb: "" });
      renderAddSelect();
      renderRows();
    });

    save.addEventListener("click", function () {
      save.disabled = true;
      clear(status);
      var body = {
        items: st.items.map(function (it) {
          return { app_id: it.app_id, blurb: String(it.blurb || "").trim() };
        })
      };
      request("PUT", "/publisher/api/marketplace/admin/featured", body).then(function (res) {
        save.disabled = false;
        if (!res.ok) {
          status.appendChild(errorBlock(res, t("js.publisher.could-not-save-the-featured-list", null, "Could not save the featured list.")));
          setStatus(errorText(res, t("js.publisher.could-not-save-the-featured-list", null, "Could not save the featured list.")), "error");
          return;
        }
        var saved = (res.data && res.data.items) || [];
        st.items = saved.map(function (it) { return { app_id: it.app_id, blurb: it.blurb || "" }; });
        renderAddSelect();
        renderRows();
        setStatus("Featured list saved (" + st.items.length + " " + (st.items.length === 1 ? "app" : "apps") + ").", "ok");
        status.appendChild(el("p", "publish-ok", t("js.publisher.saved", null, "Saved.")));
      }).catch(function () {
        save.disabled = false;
        status.appendChild(el("p", "publish-deny", t("js.publisher.network-error-please-try-again", null, "Network error — please try again.")));
      });
    });

    function loadAll() {
      clear(status);
      clear(listHost);
      listHost.appendChild(el("p", "publish-muted", t("js.publisher.loading-featured-list", null, "Loading featured list…")));
      st.loading = true;
      Promise.all([
        request("GET", "/publisher/api/marketplace/admin/featured"),
        request("GET", "/publisher/api/marketplace/packages?status=published")
      ]).then(function (results) {
        st.loading = false;
        var featRes = results[0];
        var pkgRes = results[1];
        if (!featRes.ok) {
          clear(listHost);
          listHost.appendChild(errorBlock(featRes, t("js.publisher.could-not-load-the-featured-list", null, "Could not load the featured list.")));
          return;
        }
        if (!pkgRes.ok) {
          clear(listHost);
          listHost.appendChild(errorBlock(pkgRes, t("js.publisher.could-not-load-the-published-app", null, "Could not load the published apps.")));
          return;
        }
        var items = (featRes.data && featRes.data.items) || [];
        st.items = items.map(function (it) { return { app_id: it.app_id, blurb: it.blurb || "" }; });
        var seen = {};
        var ids = [];
        ((pkgRes.data && pkgRes.data.packages) || []).forEach(function (pkg) {
          if (pkg && pkg.app_id && pkg.status === "published" && !seen[pkg.app_id]) {
            seen[pkg.app_id] = true;
            ids.push(pkg.app_id);
          }
        });
        ids.sort();
        st.published = ids;
        renderAddSelect();
        renderRows();
      }).catch(function () {
        st.loading = false;
        clear(listHost);
        listHost.appendChild(el("p", "publish-deny", t("js.publisher.network-error-loading-featured-s", null, "Network error loading featured settings.")));
      });
    }

    reload.addEventListener("click", loadAll);
    loadAll();
  }

  /* ---------- boot / load ---------- */

  function render(me) {
    clear(root);
    state.me = me;
    var roles = me.roles || [];
    var approved = me.role === "publisher" || roles.indexOf("publisher") !== -1 || roles.indexOf("admin") !== -1;
    if (approved) {
      state.activeTab = "overview";
      renderConsole(me);
      return;
    }
    var app = me.application;
    if (app && app.status === "pending") {
      renderPending(root, app);
    } else {
      renderApplicationForm(root, me, app && app.status === "rejected" ? app : null);
    }
  }

  function load() {
    request("GET", "/publisher/api/me").then(function (res) {
      if (res.status === 401) {
        clear(root);
        renderSignedOut(root);
        return;
      }
      if (!res.ok || !res.data) {
        clear(root);
        var c = card(t("js.publisher.publisher-service-unavailable", null, "Publisher service unavailable"));
        c.card.appendChild(el("p", "publish-deny", errorText(res, t("js.publisher.could-not-load-publisher-status", null, "Could not load publisher status."))));
        root.appendChild(c.wrap);
        return;
      }
      render(res.data);
    }).catch(function () {
      clear(root);
      var c = card(t("js.publisher.publisher-service-unavailable", null, "Publisher service unavailable"));
      c.card.appendChild(el("p", "publish-deny", t("js.publisher.network-error-loading-publisher", null, "Network error loading publisher status.")));
      root.appendChild(c.wrap);
    });
  }

  function boot() {
    if (!root) return;
    // The page is served at auth.playos.dev/publisher; if opened from another
    // host (e.g. the GitHub Pages copy), forward to the canonical origin.
    if (PUBLIC_ORIGIN) {
      try {
        if (new URL(PUBLIC_ORIGIN).host !== window.location.host) {
          window.location.replace(PUBLIC_ORIGIN + "/publisher");
          return;
        }
      } catch (e) { /* ignore */ }
    }
    load();
  }

  function startConsole() {
    var api = window.PlayOSI18n;
    if (api && api.ready && typeof api.ready.then === "function") {
      api.ready.then(boot);
    } else {
      boot();
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", startConsole);
  } else {
    startConsole();
  }
})();
