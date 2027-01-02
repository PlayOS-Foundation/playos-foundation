// SPDX-License-Identifier: MIT
/* PlayOS web i18n loader (Sprint 150). Dependency-free.
 * Locale selection: ?lang= (validated + persisted) -> localStorage["playos.lang"]
 * -> navigator.language prefix -> <html lang> -> en. Loads /i18n/en.json and
 * /i18n/<locale>.json (same-origin fetch), applies [data-i18n] textContent and
 * [data-i18n-attr] attributes, sets <html lang>, injects the footer language
 * switcher and exposes window.PlayOSI18n = { t, locale, supported, setLocale,
 * ready }. Rendering is textContent/attribute writes only; missing keys fall
 * back to English and then to the caller's fallback text. */
(function () {
  "use strict";

  var SUPPORTED = ["en", "de"];
  var DEFAULT_LOCALE = "en";
  var STORAGE_KEY = "playos.lang";
  var dict = Object.create(null);
  var english = Object.create(null);
  var active = DEFAULT_LOCALE;
  var resolver = null;
  var ready = new Promise(function (resolve) { resolver = resolve; });

  function normalize(code) {
    if (typeof code !== "string") return "";
    var value = code.trim().toLowerCase();
    if (!value) return "";
    if (SUPPORTED.indexOf(value) !== -1) return value;
    var base = value.split("-")[0];
    return SUPPORTED.indexOf(base) !== -1 ? base : "";
  }

  function fromQuery() {
    try {
      return normalize(new URLSearchParams(window.location.search).get("lang"));
    } catch (err) {
      return "";
    }
  }

  function stored() {
    try {
      return normalize(window.localStorage.getItem(STORAGE_KEY));
    } catch (err) {
      return "";
    }
  }

  function remember(code) {
    try {
      window.localStorage.setItem(STORAGE_KEY, code);
    } catch (err) { /* ignore */ }
  }

  function pickLocale() {
    var q = fromQuery();
    if (q) {
      remember(q);
      return q;
    }
    var storedCode = stored();
    if (storedCode) return storedCode;
    var nav = normalize((window.navigator && window.navigator.language) || "");
    if (nav) return nav;
    return normalize(document.documentElement.getAttribute("lang")) || DEFAULT_LOCALE;
  }

  function fetchDict(code) {
    return fetch("/i18n/" + code + ".json", { credentials: "same-origin", cache: "no-cache" })
      .then(function (res) {
        if (!res.ok) throw new Error("i18n " + res.status);
        return res.json();
      })
      .then(function (data) { return data && typeof data === "object" ? data : {}; })
      .catch(function () { return null; });
  }

  function lookup(key) {
    if (Object.prototype.hasOwnProperty.call(dict, key)) {
      var v = dict[key];
      if (typeof v === "string" && v !== "") return v;
    }
    if (Object.prototype.hasOwnProperty.call(english, key)) {
      var e = english[key];
      if (typeof e === "string" && e !== "") return e;
    }
    return undefined;
  }

  function substitute(text, vars) {
    if (!vars) return text;
    return String(text).replace(/\{([a-zA-Z0-9_]+)\}/g, function (m, name) {
      return Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : m;
    });
  }

  function t(key, vars, fallback) {
    var value = lookup(key);
    if (value === undefined || value === null || value === "") value = fallback;
    if (value === undefined || value === null) return "";
    return substitute(String(value), vars);
  }

  function apply(root) {
    var nodes = (root || document).querySelectorAll("[data-i18n]");
    for (var i = 0; i < nodes.length; i++) {
      var node = nodes[i];
      var key = node.getAttribute("data-i18n");
      var value = lookup(key);
      if (value !== undefined) node.textContent = value;
    }
    var attrib = (root || document).querySelectorAll("[data-i18n-attr]");
    for (var j = 0; j < attrib.length; j++) {
      var el = attrib[j];
      var spec = el.getAttribute("data-i18n-attr") || "";
      var parts = spec.split(";");
      for (var k = 0; k < parts.length; k++) {
        var def = parts[k].trim();
        var idx = def.indexOf(":");
        if (idx <= 0) continue;
        var attr = def.slice(0, idx).trim();
        var akey = def.slice(idx + 1).trim();
        var aval = lookup(akey);
        if (aval !== undefined) el.setAttribute(attr, aval);
      }
    }
    if (root === document || !root) {
      document.documentElement.setAttribute("lang", active);
    }
  }

  function switcherHref(code) {
    try {
      var url = new URL(window.location.href);
      url.searchParams.set("lang", code);
      var qs = url.searchParams.toString();
      return url.pathname + (qs ? "?" + qs : "") + url.hash;
    } catch (err) {
      return "?lang=" + code;
    }
  }

  function injectSwitcher() {
    if (document.querySelector(".lang-switcher")) return;
    var host = document.querySelector(".footer-legal") || document.querySelector(".footer-bottom");
    var parent = host ? host.parentNode : (document.querySelector("footer .wrap") || document.querySelector("footer"));
    if (!parent) return;
    var nav = document.createElement("div");
    nav.className = "lang-switcher";
    var label = document.createElement("span");
    label.className = "lang-switcher-label";
    label.textContent = t("i18n.language", null, "Language");
    nav.appendChild(label);
    for (var i = 0; i < SUPPORTED.length; i++) {
      var code = SUPPORTED[i];
      var a = document.createElement("a");
      a.href = switcherHref(code);
      a.textContent = code === "de" ? "Deutsch" : "English";
      a.setAttribute("hreflang", code);
      a.setAttribute("lang", code);
      if (code === active) {
        a.className = "active";
        a.setAttribute("aria-current", "true");
      }
      nav.appendChild(a);
    }
    if (active !== DEFAULT_LOCALE) {
      var note = document.createElement("span");
      note.className = "lang-draft";
      note.textContent = t("i18n.draft_note", null, "Community translation draft — pending native review");
      nav.appendChild(note);
    }
    if (host && host.parentNode === parent) parent.insertBefore(nav, host.nextSibling);
    else parent.appendChild(nav);
  }

  function load() {
    active = pickLocale();
    var requests = [fetchDict(DEFAULT_LOCALE)];
    if (active !== DEFAULT_LOCALE) requests.push(fetchDict(active));
    return Promise.all(requests).then(function (results) {
      english = results[0] || {};
      var over = results[1];
      dict = Object.create(null);
      var key;
      for (key in english) {
        if (Object.prototype.hasOwnProperty.call(english, key) && key !== "_meta") dict[key] = english[key];
      }
      if (over) {
        for (key in over) {
          if (Object.prototype.hasOwnProperty.call(over, key) && key !== "_meta") dict[key] = over[key];
        }
      } else if (active !== DEFAULT_LOCALE) {
        active = DEFAULT_LOCALE;
      }
    });
  }

  function applyAll() {
    apply(document);
    injectSwitcher();
    try {
      document.dispatchEvent(new CustomEvent("playos:i18n", { detail: { locale: active } }));
    } catch (err) { /* ignore */ }
  }

  var api = {
    supported: SUPPORTED.slice(),
    t: t,
    ready: ready,
    getLocale: function () { return active; },
    setLocale: function (code) {
      var next = normalize(code);
      if (!next) return Promise.resolve(active);
      remember(next);
      active = next;
      return load().then(function () { applyAll(); return active; });
    }
  };
  window.PlayOSI18n = api;

  function boot() {
    load().then(function () {
      applyAll();
      resolver(api);
    }).catch(function () {
      active = DEFAULT_LOCALE;
      resolver(api);
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
