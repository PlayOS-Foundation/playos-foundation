/* PlayOSUniverse auth frontend.
 *
 * Static deployment (GitHub Pages, no BFF):
 *   - client-side validation (email format, password >= 10 chars on signup,
 *     confirm-password match), inline field errors, password visibility toggles
 *   - submit shows the honest "accounts are not live yet" state
 *
 * Live deployment:
 *   - GitHub Pages configures window.PLAYOS_PUBLIC_ORIGIN (e.g.
 *     https://auth.playos.dev) in assets/config.js; the forms redirect directly
 *     to <origin>/auth/register and <origin>/auth/login (Keycloak handles the
 *     credentials) and links/device notes point at the public origin.
 *   - On a same-origin BFF deployment (LAN/dev), /auth/session detects the live
 *     backend and the same redirects use root-relative paths.
 *
 * No storage (no localStorage, no password caching) and no fake success state.
 *
 * Backend-ready contract (Part XV / Part XVI): forms carry the OIDC client id
 * "playos-web" (authorization code + PKCE public client) and use the exact
 * field names `email` and `password`.
 */
(function () {
  'use strict';

  var OIDC_CLIENT_ID = 'playos-web';
  var PUBLIC_ORIGIN = (window.PLAYOS_PUBLIC_ORIGIN || '').replace(/\/+$/, '');
  var STORE_URL = 'https://store.playos.dev/';
  var NEXT = sanitizeNext(new URLSearchParams(window.location.search).get('next'));
  var liveBackend = false;
  var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  var MIN_PASSWORD_LENGTH = 10;

  var STATUS_NOT_LIVE = 'PlayOSUniverse accounts are not live yet — this will connect to the identity backend when it ships.';

  function sanitizeNext(raw) {
    if (!raw) { return '/'; }
    if (raw.charAt(0) === '/' && raw.slice(0, 2) !== '//' &&
        raw.indexOf('\\') === -1 && !/[\r\n]/.test(raw)) {
      return raw;
    }
    try {
      var u = new URL(raw);
      if (u.protocol === 'https:' && u.host === 'store.playos.dev' &&
          !u.username && !u.password) {
        return u.href;
      }
    } catch (e) { /* rejected below */ }
    return '/';
  }

  function storeFallback() {
    if (PUBLIC_ORIGIN) {
      return PUBLIC_ORIGIN + '/auth/login?next=' + encodeURIComponent(STORE_URL);
    }
    return 'signin.html?next=' + encodeURIComponent(STORE_URL);
  }

  function authSession(callback) {
    if (!PUBLIC_ORIGIN) { callback(null); return; }
    var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = controller ? window.setTimeout(function () { controller.abort(); }, 5000) : null;
    fetch(PUBLIC_ORIGIN + '/auth/session', {
      method: 'GET',
      credentials: 'include',
      headers: { 'Accept': 'application/json' },
      mode: 'cors',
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

  function fieldError(input, message) {
    var field = input.closest('.field');
    var errorEl = field ? field.querySelector('.field-error') : null;
    input.classList.toggle('invalid', !!message);
    input.setAttribute('aria-invalid', message ? 'true' : 'false');
    if (errorEl) {
      errorEl.textContent = message || '';
      if (message) {
        input.setAttribute('aria-describedby', errorEl.id);
      } else {
        input.removeAttribute('aria-describedby');
      }
    }
    return !message;
  }

  function showStatus(form, message, kind) {
    var el = form.querySelector('.auth-status');
    if (!el) { return; }
    el.textContent = message;
    el.className = 'auth-status auth-status-' + (kind || 'info');
    el.hidden = false;
  }

  function hideStatus(form) {
    var el = form.querySelector('.auth-status');
    if (el) { el.hidden = true; }
  }

  function validateEmail(form, emailInput) {
    var value = emailInput.value.trim();
    if (!value) {
      return fieldError(emailInput, 'Enter your email address.');
    }
    if (!EMAIL_RE.test(value)) {
      return fieldError(emailInput, 'Enter a valid email address, like you@example.com.');
    }
    return fieldError(emailInput, '');
  }

  function validatePassword(form, passwordInput, requireLength) {
    var value = passwordInput.value;
    if (!value) {
      return fieldError(passwordInput, 'Enter a password.');
    }
    if (requireLength && value.length < MIN_PASSWORD_LENGTH) {
      return fieldError(passwordInput, 'Use at least ' + MIN_PASSWORD_LENGTH + ' characters.');
    }
    return fieldError(passwordInput, '');
  }

  function validateSignup(form) {
    var email = form.querySelector('[name="email"]');
    var password = form.querySelector('[name="password"]');
    var confirm = form.querySelector('[name="password_confirm"]');
    var ok = validateEmail(form, email);
    ok = validatePassword(form, password, true) && ok;
    if (confirm) {
      if (!confirm.value) {
        ok = fieldError(confirm, 'Confirm your password.') && ok;
      } else if (confirm.value !== password.value) {
        ok = fieldError(confirm, 'Passwords do not match.') && ok;
      } else {
        ok = fieldError(confirm, '') && ok;
      }
    }
    return ok;
  }

  function validateSignin(form) {
    var email = form.querySelector('[name="email"]');
    var password = form.querySelector('[name="password"]');
    var ok = validateEmail(form, email);
    ok = validatePassword(form, password, false) && ok;
    return ok;
  }

  /* The single documented submit entry point. On a live BFF the valid branch
     redirects to the `playos-web` authorization-code + PKCE flow; on a static
     deployment it keeps the honest not-live state. */
  function submitAuth(form) {
    var mode = form.getAttribute('data-auth-form') || 'signin';

    if (PUBLIC_ORIGIN || liveBackend) {
      var base = PUBLIC_ORIGIN;
      if (mode === 'signup') {
        window.location.assign(base + '/auth/register?next=' + encodeURIComponent(NEXT));
        return false;
      }
      var emailInput = form.querySelector('[name="email"]');
      if (!validateEmail(form, emailInput)) { return false; }
      var params = [];
      if (emailInput.value.trim()) {
        params.push('login_hint=' + encodeURIComponent(emailInput.value.trim()));
      }
      params.push('next=' + encodeURIComponent(NEXT));
      window.location.assign(base + '/auth/login?' + params.join('&'));
      return false;
    }

    var valid = (mode === 'signup') ? validateSignup(form) : validateSignin(form);

    if (!valid) { return false; }

    showStatus(form, STATUS_NOT_LIVE, 'info');
    return false;
  }

  window.submitAuth = submitAuth;

  /* Forms: novalidate so our inline errors show; submit goes through the stub. */
  Array.prototype.forEach.call(document.querySelectorAll('form[data-auth-form]'), function (form) {
    form.setAttribute('novalidate', 'novalidate');
    form.setAttribute('data-oidc-client', OIDC_CLIENT_ID);
    form.addEventListener('submit', function (event) {
      event.preventDefault();
      submitAuth(form);
    });

    /* Clear a field's error as soon as the visitor edits it. */
    Array.prototype.forEach.call(form.querySelectorAll('input'), function (input) {
      input.addEventListener('input', function () {
        fieldError(input, '');
        hideStatus(form);
      });
    });
  });

  /* Enable the live UI: credentials are handled by the Keycloak-hosted pages,
     so hide the local password fields and rewrite auth links/notes. */
  function enableLive() {
    liveBackend = true;
    var base = PUBLIC_ORIGIN;
    var form = document.querySelector('form[data-auth-form]');
    var isSignup = form && form.getAttribute('data-auth-form') === 'signup';
    var sub = document.getElementById('auth-sub');
    if (sub) {
      sub.textContent = isSignup
        ? 'Create your PlayOSUniverse account to link devices and carry your profile online.'
        : 'Sign in with your PlayOSUniverse account.';
    }
    if (form) {
      if (isSignup) {
        Array.prototype.forEach.call(form.querySelectorAll('.field, .divider'), function (el) {
          el.style.display = 'none';
        });
        var submit = form.querySelector('button[type="submit"]');
        if (submit) { submit.textContent = 'Continue to PlayOSUniverse'; }
      } else {
        var pass = form.querySelector('[name="password"]');
        var passField = pass ? pass.closest('.field') : null;
        if (passField) { passField.style.display = 'none'; }
        var submitIn = form.querySelector('button[type="submit"]');
        if (submitIn) { submitIn.textContent = 'Continue'; }
      }
    }
    var note = document.getElementById('auth-device-note');
    if (note) {
      var activate = base + '/activate';
      note.innerHTML = 'Linking a device? Enter the code shown on your PlayOS device at <a href="' +
        activate + '"><code>' + activate + '</code></a>.';
    }
    Array.prototype.forEach.call(document.querySelectorAll('a[href$="signup.html"]'), function (a) {
      a.setAttribute('href', base + '/auth/register?next=' + encodeURIComponent(NEXT));
    });
    Array.prototype.forEach.call(document.querySelectorAll('a[href$="signin.html"]'), function (a) {
      a.setAttribute('href', base + '/auth/login?next=' + encodeURIComponent(NEXT));
    });
    if (NEXT.indexOf(STORE_URL) === 0 && sub) {
      sub.textContent = 'Sign in with your PlayOSUniverse account to continue to the PlayOS Store.';
    }
  }

  function initStoreLinks() {
    Array.prototype.forEach.call(document.querySelectorAll('a[data-store-link]'), function (a) {
      a.addEventListener('click', function (ev) {
        if (ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey || ev.button > 0) { return; }
        ev.preventDefault();
        var fallback = a.getAttribute('href') || storeFallback();
        if (!PUBLIC_ORIGIN) { window.location.assign(fallback); return; }
        authSession(function (data) {
          if (data && data.authenticated) { window.location.assign(STORE_URL); }
          else { window.location.assign(storeFallback()); }
        });
      });
    });
  }

  if (PUBLIC_ORIGIN) {
    enableLive();
    var authFormEl = document.querySelector('form[data-auth-form]');
    if (authFormEl) {
      /* Credentials are handled by the PlayOS-themed Keycloak login page.
       * Skip the intermediate form: authenticated sessions go straight to
       * `next`, everyone else to the hosted login/register flow with next. */
      var authPath = authFormEl.getAttribute('data-auth-form') === 'signup'
        ? '/auth/register' : '/auth/login';
      authSession(function (data) {
        if (data && data.authenticated) {
          window.location.replace(NEXT);
        } else {
          window.location.replace(PUBLIC_ORIGIN + authPath + '?next=' + encodeURIComponent(NEXT));
        }
      });
    }
  } else {
    /* Same-origin BFF deployment (LAN/dev): detect via /auth/session. Static
       GitHub Pages without a configured origin keeps the not-live state. */
    fetch('/auth/session', {
      headers: { 'Accept': 'application/json' },
      credentials: 'same-origin'
    }).then(function (res) {
      return res.ok ? res.json() : null;
    }).then(function (data) {
      if (data && data.enabled) { enableLive(); }
    }).catch(function () { /* static deployment keeps the not-live copy */ });
  }

  initStoreLinks();

  /* Password visibility toggles. */
  Array.prototype.forEach.call(document.querySelectorAll('.toggle-password'), function (btn) {
    btn.addEventListener('click', function () {
      var targetId = btn.getAttribute('aria-controls');
      var input = document.getElementById(targetId);
      if (!input) { return; }
      var show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      btn.setAttribute('aria-pressed', show ? 'true' : 'false');
      btn.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
    });
  });
})();
