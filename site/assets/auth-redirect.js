// SPDX-License-Identifier: MIT
/* PlayOSUniverse auth hand-off (Sprint 141).
 * Loaded by signin.html / signup.html after config.js with data-mode="signin"
 * or data-mode="signup".  Forwards immediately to the hosted Keycloak flow on
 * PLAYOS_PUBLIC_ORIGIN, keeping only a relative ?next= path or the PlayOS
 * Store origin.  The page body remains a readable fallback with direct links. */
(function () {
  "use strict";

  var STORE_HOST = "store.playos.dev";
  var script = document.currentScript;
  var mode = script && script.getAttribute("data-mode") === "signup" ? "register" : "login";
  var origin = (window.PLAYOS_PUBLIC_ORIGIN || "").replace(/\/+$/, "");
  if (!origin) { return; }

  var raw = new URLSearchParams(window.location.search).get("next") || "/";
  var next = "/";
  if (raw.charAt(0) === "/" && raw.slice(0, 2) !== "//" && raw.indexOf("\\") === -1 &&
      !/[\r\n]/.test(raw)) {
    next = raw;
  } else {
    try {
      var u = new URL(raw);
      if (u.protocol === "https:" && u.host === STORE_HOST && !u.username && !u.password) {
        next = u.href;
      }
    } catch (err) {
      /* fall back to '/' */
    }
  }
  window.location.replace(origin + "/auth/" + mode + "?next=" + encodeURIComponent(next));
})();
