/* PlayOSUniverse session-aware Store links (Sprint 103, simplified in S141).
 * Sign-in / sign-up hand-off lives in auth-redirect.js; this script only makes
 * links marked [data-store-link] skip the login round-trip when the visitor is
 * already signed in, and provides a working fallback when the session check
 * cannot reach auth.playos.dev. */
(function () {
  "use strict";

  var PUBLIC_ORIGIN = (window.PLAYOS_PUBLIC_ORIGIN || "").replace(/\/+$/, "");
  var STORE_URL = "https://store.playos.dev/";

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
            window.location.assign(STORE_URL);
          } else {
            window.location.assign(storeFallback());
          }
        });
      });
    });
  }

  initStoreLinks();
})();
