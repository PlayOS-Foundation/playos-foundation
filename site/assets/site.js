// SPDX-License-Identifier: MIT
/* PlayOS site behaviour (Sprint 141): mobile nav, boot-terminal reveal,
 * copy buttons and progressive rendering of the committed data snapshots.
 * Dependency-free; every value from JSON is rendered with textContent and
 * URLs are restricted to the PlayOS hosts. Pages stay readable without JS. */
(function () {
  "use strict";

  function t(key, vars, fallback) {
    var api = typeof window !== "undefined" ? window.PlayOSI18n : null;
    if (api && typeof api.t === "function") return api.t(key, vars, fallback);
    return fallback !== undefined && fallback !== null ? fallback : key;
  }

  var GITHUB_HOST = "github.com";
  var STORE_HOST = "store.playos.dev";

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function formatSize(bytes) {
    var n = Number(bytes);
    if (!isFinite(n) || n <= 0) return "";
    if (n < 1024) return n + " B";
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + " KB";
    if (n < 1024 * 1024 * 1024) return (n / (1024 * 1024)).toFixed(1) + " MB";
    return (n / (1024 * 1024 * 1024)).toFixed(2) + " GB";
  }

  function allowedUrl(raw, hosts) {
    if (!raw || typeof raw !== "string") return null;
    try {
      var u = new URL(raw);
      if (u.protocol !== "https:" || u.username || u.password) return null;
      if (hosts && hosts.indexOf(u.hostname) === -1) return null;
      return u.href;
    } catch (err) {
      return null;
    }
  }

  function isStoreUrl(raw) {
    return !!allowedUrl(raw, [STORE_HOST]);
  }

  function isReleaseUrl(raw) {
    var href = allowedUrl(raw, [GITHUB_HOST]);
    return href && href.indexOf("https://github.com/PlayOS-Foundation/playos-refdistro/releases/") === 0;
  }

  /* ---------- Privacy-friendly funnel events (Sprint 144) ---------- */

  function trackEvent(name) {
    try {
      if (window.goatcounter && typeof window.goatcounter.count === "function") {
        window.goatcounter.count({ path: "/event/" + name, title: name });
      }
    } catch (err) { /* analytics must never break navigation */ }
  }

  document.addEventListener("click", function (ev) {
    var node = ev.target && ev.target.closest ? ev.target.closest("[data-gc-event]") : null;
    if (node) trackEvent(node.getAttribute("data-gc-event"));
  });

  /* ---------- Mobile nav ---------- */

  function initNav() {
    var toggle = document.getElementById("nav-toggle");
    var links = document.getElementById("nav-links");
    if (!toggle || !links) return;
    toggle.addEventListener("click", function () {
      var open = links.classList.toggle("open");
      toggle.setAttribute("aria-expanded", open ? "true" : "false");
    });
  }

  /* ---------- Hero boot terminal ---------- */

  function initTerminal() {
    var terminal = document.querySelector("[data-hero-terminal]");
    if (!terminal) return;
    var lines = Array.prototype.slice.call(terminal.querySelectorAll(".terminal-line"));
    if (!lines.length) return;
    var replay = terminal.querySelector("[data-terminal-replay]");
    var reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    var timer = null;

    function showAll() {
      lines.forEach(function (line) { line.classList.add("show"); });
      terminal.classList.add("terminal-live");
      terminal.classList.add("terminal-done");
    }

    function reveal() {
      if (timer) { window.clearInterval(timer); timer = null; }
      if (reduce) { showAll(); return; }
      terminal.classList.add("terminal-live");
      terminal.classList.remove("terminal-done");
      lines.forEach(function (line) { line.classList.remove("show"); });
      var next = 0;
      timer = window.setInterval(function () {
        if (next >= lines.length) {
          window.clearInterval(timer);
          timer = null;
          terminal.classList.add("terminal-done");
          return;
        }
        lines[next].classList.add("show");
        next += 1;
      }, 240);
    }

    reveal();
    if (replay) {
      replay.hidden = false;
      replay.addEventListener("click", reveal);
    }
  }

  /* ---------- Copy buttons ---------- */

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

  function initCopy() {
    var buttons = document.querySelectorAll(".copy-btn");
    Array.prototype.forEach.call(buttons, function (btn) {
      btn.addEventListener("click", function () {
        var text = "";
        var target = btn.getAttribute("data-copy-target");
        if (target) {
          var node = document.querySelector(target);
          if (node) text = (node.textContent || "").trim();
        } else if (btn.hasAttribute("data-copy-text")) {
          text = btn.getAttribute("data-copy-text") || "";
        }
        if (!text) return;
        var original = btn.getAttribute("data-label") || btn.textContent || "Copy";
        btn.setAttribute("data-label", original);
        copyText(text).then(function () {
          btn.textContent = t("js.site.copied", null, "Copied");
          btn.classList.add("copied");
          window.setTimeout(function () {
            btn.textContent = original;
            btn.classList.remove("copied");
          }, 1600);
        }).catch(function () {
          btn.textContent = t("js.site.copy-failed", null, "Copy failed");
          window.setTimeout(function () { btn.textContent = original; }, 1600);
        });
      });
    });
  }

  /* ---------- Data snapshots ---------- */

  var loaded = {};

  function loadData(name) {
    if (!loaded[name]) {
      loaded[name] = fetch("data/" + name + ".json", {
        headers: { "Accept": "application/json" },
        cache: "no-cache"
      }).then(function (res) {
        if (!res.ok) throw new Error("data request failed: " + res.status);
        return res.json();
      });
    }
    return loaded[name];
  }

  function appendSha(host, sha) {
    if (!sha || !/^[0-9a-f]{64}$/.test(sha)) return;
    var row = el("div", "sha-row");
    row.appendChild(el("span", "sha-label", t("js.site.sha-256", null, "SHA-256")));
    row.appendChild(el("code", "sha-value", sha));
    host.appendChild(row);
  }

  function renderShipped(host, doc) {
    var items = (doc && doc.items) || [];
    if (!items.length) return;
    host.textContent = "";
    var list = el("div", "shipped-list");
    items.forEach(function (item) {
      var card = el("div", "shipped-item");
      card.appendChild(el("h3", "", item.title || ""));
      card.appendChild(el("p", "", item.text || ""));
      var link = item.link || "";
      if (link) {
        var a = el("a", "shipped-link");
        if (/^https:\/\//.test(link)) {
          a.href = allowedUrl(link, ["playos-foundation.github.io"]) || link;
          a.target = "_blank";
          a.rel = "noopener";
        } else {
          a.href = link;
        }
        a.setAttribute("data-gc-event", /^https:\/\//.test(link) ? "docs-link" : (link.indexOf("publishers") !== -1 ? "become-publisher" : "docs-link"));
        a.textContent = t("page.index.learn-more", null, "Learn more →");
        card.appendChild(a);
      }
      list.appendChild(card);
    });
    host.appendChild(list);
  }

  function initialFor(name) {
    var s = String(name || "?").trim();
    return s ? s.charAt(0).toUpperCase() : "?";
  }

  function renderSnapshot(host, doc) {
    var items = (doc && doc.items) || [];
    var section = host.closest("[data-spotlight-section]");
    if (!items.length) {
      if (section) section.hidden = true;
      return;
    }
    host.textContent = "";
    var grid = el("div", "spot-grid");
    items.forEach(function (item) {
      if (!item || typeof item.app_id !== "string") return;
      var href = "https://store.playos.dev/app/" + encodeURIComponent(item.app_id);
      var card = el("a", "spot-card");
      card.href = href;
      card.setAttribute("data-gc-event", "open-store");
      var icon = el("div", "spot-icon");
      var iconUrl = isStoreUrl(item.icon_url) ? allowedUrl(item.icon_url, [STORE_HOST]) : null;
      if (iconUrl) {
        var img = document.createElement("img");
        img.src = iconUrl;
        img.alt = "";
        img.loading = "lazy";
        img.decoding = "async";
        img.addEventListener("error", function () { icon.textContent = initialFor(item.name); });
        icon.appendChild(img);
      } else {
        icon.textContent = initialFor(item.name);
      }
      card.appendChild(icon);
      var body = el("div", "spot-body");
      body.appendChild(el("h3", "spot-name", item.name || item.app_id));
      var meta = el("div", "spot-meta");
      if (item.version) meta.appendChild(el("span", "pill", "v" + item.version));
      var size = formatSize(item.size);
      if (size) meta.appendChild(el("span", "", size));
      body.appendChild(meta);
      if (item.description) body.appendChild(el("p", "spot-desc", item.description));
      card.appendChild(body);
      grid.appendChild(card);
    });
    host.appendChild(grid);
  }

  function renderInstallImages(host, doc) {
    var images = doc && doc.install_images;
    if (!images || !images.assets || !images.assets.length) {
      host.textContent = t("js.site.no-tagged-install-image-is-publi", null, "No tagged install image is published yet — see the releases page.");
      return;
    }
    host.textContent = "";
    var intro = el("p", "data-note");
    intro.appendChild(document.createTextNode(t("js.site.latest-tagged-install-images", null, "Latest tagged install images: ")));
    var tagLink = el("a", "", images.tag || "release");
    var page = allowedUrl(images.page_url, [GITHUB_HOST]);
    tagLink.href = page || "https://github.com/PlayOS-Foundation/playos-refdistro/releases";
    tagLink.target = "_blank";
    tagLink.rel = "noopener";
    tagLink.setAttribute("data-gc-event", "install-download");
    intro.appendChild(tagLink);
    if (images.published_at) {
      intro.appendChild(document.createTextNode(" · " + String(images.published_at).slice(0, 10)));
    }
    host.appendChild(intro);

    var table = el("div", "download-list");
    images.assets.forEach(function (asset) {
      var url = isReleaseUrl(asset.url) ? asset.url : null;
      if (!url || !asset.name) return;
      var row = el("div", "download-row");
      var main = el("div", "download-main");
      var link = el("a", "download-name", asset.name);
      link.href = url;
      link.setAttribute("data-gc-event", "install-download");
      main.appendChild(link);
      var size = formatSize(asset.size);
      if (size) main.appendChild(el("span", "download-size", size));
      row.appendChild(main);
      appendSha(row, asset.sha256);
      table.appendChild(row);
    });
    host.appendChild(table);
  }

  function renderDevBundle(host, doc) {
    var dev = doc && doc.dev;
    if (!dev || !dev.bundle) { host.textContent = t("js.site.release-data-unavailable", null, "Release data unavailable."); return; }
    host.textContent = "";
    var head = el("p", "data-note");
    head.appendChild(document.createTextNode(t("js.site.current-dev-channel", null, "Current dev channel: ")));
    head.appendChild(el("strong", "", "PlayOS " + dev.version));
    host.appendChild(head);
    var row = el("div", "download-row");
    var main = el("div", "download-main");
    var link = el("a", "download-name", dev.bundle.name);
    link.href = isReleaseUrl(dev.bundle.url) ? dev.bundle.url : "#";
    link.setAttribute("data-gc-event", "install-download");
    main.appendChild(link);
    var size = formatSize(dev.bundle.size);
    if (size) main.appendChild(el("span", "download-size", size));
    row.appendChild(main);
    appendSha(row, dev.bundle.sha256);
    host.appendChild(row);
    var manifest = allowedUrl(dev.manifest_url, [GITHUB_HOST]);
    if (manifest) {
      var note = el("p", "data-note");
      note.appendChild(document.createTextNode(t("js.site.update-manifest", null, "Update manifest: ")));
      var a = el("a", "", t("js.site.playos-update-json", null, "playos-update.json"));
      a.href = manifest;
      a.target = "_blank";
      a.rel = "noopener";
      a.setAttribute("data-gc-event", "install-download");
      note.appendChild(a);
      host.appendChild(note);
    }
  }

  function renderProduction(host, doc) {
    var prod = doc && doc.production;
    host.textContent = "";
    if (!prod || !prod.tag) {
      host.appendChild(el("p", "data-note", (prod && prod.note) || "No production release is published yet."));
    } else {
      var p = el("p", "data-note");
      p.appendChild(document.createTextNode(t("js.site.latest-production-release", null, "Latest production release: ")));
      var link = el("a", "", prod.tag);
      link.href = allowedUrl(prod.page_url, [GITHUB_HOST]) || "https://github.com/PlayOS-Foundation/playos-refdistro/releases";
      link.target = "_blank";
      link.rel = "noopener";
      link.setAttribute("data-gc-event", "install-download");
      p.appendChild(link);
      host.appendChild(p);
    }
  }

  function renderSdk(host, doc) {
    var sdk = doc && doc.dev && doc.dev.sdk;
    if (!sdk || !sdk.url) { host.textContent = t("js.site.sdk-download-unavailable-right-n", null, "SDK download unavailable right now."); return; }
    host.textContent = "";
    var row = el("div", "download-row");
    var main = el("div", "download-main");
    var link = el("a", "download-name", sdk.name);
    link.href = isReleaseUrl(sdk.url) ? sdk.url : "#";
    link.setAttribute("data-gc-event", "sdk-download");
    main.appendChild(link);
    var size = formatSize(sdk.size);
    if (size) main.appendChild(el("span", "download-size", size));
    row.appendChild(main);
    appendSha(row, sdk.sha256);
    host.appendChild(row);
    var checksum = allowedUrl(sdk.sha256_url, [GITHUB_HOST]);
    if (checksum) {
      var note = el("p", "data-note");
      note.appendChild(document.createTextNode(t("js.site.checksum-sidecar", null, "Checksum sidecar: ")));
      var a = el("a", "", sdk.name + ".sha256");
      a.href = checksum;
      a.target = "_blank";
      a.rel = "noopener";
      a.setAttribute("data-gc-event", "sdk-download");
      note.appendChild(a);
      host.appendChild(note);
    }
  }

  var RENDERERS = {
    "install-images": renderInstallImages,
    "dev-bundle": renderDevBundle,
    "production": renderProduction,
    "sdk": renderSdk
  };

  function initData() {
    var hosts = document.querySelectorAll("[data-site-data]");
    Array.prototype.forEach.call(hosts, function (host) {
      var name = host.getAttribute("data-site-data");
      var target = host.getAttribute("data-render-target") || "";
      if (name === "releases" && RENDERERS[target]) {
        loadData(name).then(function (doc) { RENDERERS[target](host, doc); }).catch(function () {});
        return;
      }
      if (name === "shipped") {
        loadData(name).then(function (doc) { renderShipped(host, doc); }).catch(function () {});
        return;
      }
      if (name === "store-snapshot") {
        loadData(name).then(function (doc) { renderSnapshot(host, doc); }).catch(function () {});
      }
    });
  }

  /* ---------- Reveal on scroll ---------- */

  function initReveal() {
    var reveals = document.querySelectorAll(".reveal");
    if (!reveals.length) return;
    if (!("IntersectionObserver" in window)) {
      Array.prototype.forEach.call(reveals, function (node) { node.classList.add("is-visible"); });
      return;
    }
    var observer = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add("is-visible");
          observer.unobserve(entry.target);
        }
      });
    }, { threshold: 0.1 });
    Array.prototype.forEach.call(reveals, function (node) { observer.observe(node); });
  }

  function boot() {
    initNav();
    initTerminal();
    initCopy();
    initData();
    initReveal();
  }

  function whenI18n(fn) {
    var api = typeof window !== "undefined" ? window.PlayOSI18n : null;
    if (api && api.ready && typeof api.ready.then === "function") api.ready.then(fn);
    else fn();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function () { whenI18n(boot); });
  } else {
    whenI18n(boot);
  }
})();
