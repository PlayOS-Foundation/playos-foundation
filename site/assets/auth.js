// SPDX-License-Identifier: MIT
/* PlayOSUniverse session-aware nav and Store links (Sprint 103, simplified in S141).
 * Sign-in / sign-up hand-off lives in auth-redirect.js; this script makes links
 * marked [data-store-link] skip the login round-trip when the visitor is already
 * signed in, and replaces the nav Sign in / Sign up links with an account menu
 * (Store, Publisher console for publisher/admin roles, Sign out) when the
 * visitor has a PlayOSUniverse session. Without a reachable session the static
 * links stay exactly as served. */
(function () {
  "use strict";

  function t(key, vars, fallback) {
    var api = typeof window !== "undefined" ? window.PlayOSI18n : null;
    if (api && typeof api.t === "function") return api.t(key, vars, fallback);
    return fallback !== undefined && fallback !== null ? fallback : key;
  }

  var PUBLIC_ORIGIN = (window.PLAYOS_PUBLIC_ORIGIN || "").replace(/\/+$/, "");
  var STORE_URL = "https://store.playos.dev/";
  var SITE_URL = "https://playos.dev/";

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function storeFallback() {
    if (PUBLIC_ORIGIN) {
      return PUBLIC_ORIGIN + "/auth/login?next=" + encodeURIComponent(STORE_URL);
    }
    return "signin.html?next=" + encodeURIComponent(STORE_URL);
  }

  function authSession(callback) {
    if (!PUBLIC_ORIGIN || typeof fetch !== "function") { callback(null); return; }
    var controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    var timer = controller ? window.setTimeout(function () { controller.abort(); }, 5000) : null;
    fetch(PUBLIC_ORIGIN + "/auth/session", {
      method: "GET",
      credentials: "include",
      headers: { "Accept": "application/json" },
      mode: "cors",
      signal: controller ? controller.signal : undefined
    }).then(function (res) {
      return res.ok ? res.json() : null;
    }).then(function (data) {
      if (timer) { window.clearTimeout(timer); }
      callback(data);
    }).catch(function () {
      if (timer) { window.clearTimeout(timer); }
      callback(null);
    });
  }

  function initStoreLinks() {
    var links = document.querySelectorAll("a[data-store-link]");
    Array.prototype.forEach.call(links, function (a) {
      a.addEventListener("click", function (ev) {
        if (ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey || ev.button > 0) { return; }
        ev.preventDefault();
        var fallback = a.getAttribute("href") || storeFallback();
        if (!PUBLIC_ORIGIN) { window.location.assign(fallback); return; }
        authSession(function (data) {
          if (data && data.authenticated) {
            window.location.assign(isEarlybird(data) ? welcomeUrl() : STORE_URL);
          } else {
            window.location.assign(storeFallback());
          }
        });
      });
    });
  }

  function initialFor(name) {
    var text = String(name || "").trim();
    return text ? text.charAt(0).toUpperCase() : "?";
  }

  function isPublisherRole(roles) {
    if (!Array.isArray(roles)) return false;
    return roles.indexOf("publisher") !== -1 || roles.indexOf("admin") !== -1;
  }

  // Sprint 176: Early Bird accounts are parked on the PlayOSUniverse welcome
  // page until the service opens; admin/publisher roles bypass the gate.
  function isEarlybird(session) {
    if (!session) return false;
    if (session.early_bird === true) return true;
    var roles = Array.isArray(session.roles) ? session.roles : [];
    return roles.indexOf("earlybird") !== -1 &&
      roles.indexOf("admin") === -1 && roles.indexOf("publisher") === -1;
  }

  function welcomeUrl() {
    return PUBLIC_ORIGIN + "/welcome";
  }

  function logoutUrl() {
    return PUBLIC_ORIGIN + "/auth/logout?next=" + encodeURIComponent(SITE_URL);
  }

  function findNavAuthLink(nav, path) {
    var links = nav.querySelectorAll("a");
    for (var i = 0; i < links.length; i++) {
      var href = links[i].getAttribute("href") || "";
      if (href.indexOf(PUBLIC_ORIGIN + path) === 0 || href.indexOf(path) === 0) return links[i];
    }
    return null;
  }

  function renderAccountMenu(nav, session) {
    var loginLink = findNavAuthLink(nav, "/auth/login");
    var registerLink = findNavAuthLink(nav, "/auth/register");
    if (!loginLink && !registerLink) return;

    var username = String(session.username || session.email || "Account");
    var roles = Array.isArray(session.roles) ? session.roles : [];
    var wrap = el("div", "auth-menu");

    var button = el("button", "auth-menu-button");
    button.type = "button";
    button.id = "nav-account-button";
    button.setAttribute("aria-haspopup", "menu");
    button.setAttribute("aria-expanded", "false");
    button.setAttribute("aria-label", "Account menu for " + username);
    var avatar = el("span", "auth-avatar");
    avatar.setAttribute("aria-hidden", "true");
    avatar.setAttribute("data-initial", initialFor(username));
    button.appendChild(avatar);
    button.appendChild(el("span", "auth-menu-name", username));
    var caret = el("span", "auth-menu-caret");
    caret.setAttribute("aria-hidden", "true");
    button.appendChild(caret);

    var menu = el("div", "auth-menu-list");
    menu.id = "nav-account-menu";
    menu.setAttribute("role", "menu");
    menu.hidden = true;
    if (isEarlybird(session)) {
      var early = el("a", "", t("js.auth.earlybird-coming-soon", null, "Early Bird — coming soon"));
      early.href = welcomeUrl();
      early.setAttribute("role", "menuitem");
      menu.appendChild(early);
    } else {
      var store = el("a", "", t("page.index.playos-store", null, "PlayOS Store"));
      store.href = STORE_URL;
      store.setAttribute("role", "menuitem");
      menu.appendChild(store);
    }
    if (isPublisherRole(roles)) {
      var publisher = el("a", "", t("page.developers.publisher-console", null, "Publisher console"));
      publisher.href = PUBLIC_ORIGIN + "/publisher";
      publisher.setAttribute("role", "menuitem");
      menu.appendChild(publisher);
    }
    var logout = el("a", "", t("js.auth.sign-out", null, "Sign out"));
    logout.href = logoutUrl();
    logout.setAttribute("role", "menuitem");
    menu.appendChild(logout);

    function setOpen(open) {
      menu.hidden = !open;
      button.setAttribute("aria-expanded", open ? "true" : "false");
      if (open) {
        var first = menu.querySelector("a");
        if (first) first.focus();
      }
    }

    button.addEventListener("click", function (ev) {
      ev.stopPropagation();
      setOpen(menu.hidden);
    });
    wrap.addEventListener("keydown", function (ev) {
      if (ev.key === "Escape" && !menu.hidden) {
        setOpen(false);
        button.focus();
      }
    });
    document.addEventListener("click", function (ev) {
      if (menu.hidden) return;
      if (!wrap.contains(ev.target)) setOpen(false);
    });

    wrap.appendChild(button);
    wrap.appendChild(menu);
    nav.insertBefore(wrap, loginLink || registerLink);
    if (loginLink) loginLink.parentNode.removeChild(loginLink);
    if (registerLink) registerLink.parentNode.removeChild(registerLink);
  }

  function initAccountMenu() {
    if (!PUBLIC_ORIGIN) return;
    var nav = document.getElementById("nav-links") || document.querySelector(".nav-links");
    if (!nav) return;
    authSession(function (data) {
      if (data && data.authenticated) renderAccountMenu(nav, data);
    });
  }

  function whenI18n(fn) {
    var api = typeof window !== "undefined" ? window.PlayOSI18n : null;
    if (api && api.ready && typeof api.ready.then === "function") api.ready.then(fn);
    else fn();
  }

  initStoreLinks();
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function () { whenI18n(initAccountMenu); });
  } else {
    whenI18n(initAccountMenu);
  }
})();
