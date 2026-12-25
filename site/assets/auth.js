/* PlayOSUniverse auth frontend.
 *
 * Static deployment (GitHub Pages, no BFF):
 *   - client-side validation (email format, password >= 10 chars on signup,
 *     confirm-password match), inline field errors, password visibility toggles
 *   - submit shows the honest "accounts are not live yet" state
 *
 * Live deployment (PlayOSUniverse BFF at the same origin):
 *   - credentials are collected once by the Keycloak-hosted pages: sign-up
 *     hides the local fields and sends the visitor straight to /auth/register,
 *     sign-in keeps only the email as `login_hint` and continues to /auth/login
 *   - /auth/session is queried once to detect the BFF; sign-up links are
 *     rewritten to /auth/register so there is no intermediary page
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
  var liveBackend = false;
  var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  var MIN_PASSWORD_LENGTH = 10;

  var STATUS_NOT_LIVE = 'PlayOSUniverse accounts are not live yet — this will connect to the identity backend when it ships.';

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

    if (liveBackend) {
      if (mode === 'signup') {
        window.location.assign('/auth/register?next=' + encodeURIComponent('/'));
        return false;
      }
      var emailInput = form.querySelector('[name="email"]');
      if (!validateEmail(form, emailInput)) { return false; }
      var params = [];
      if (emailInput.value.trim()) {
        params.push('login_hint=' + encodeURIComponent(emailInput.value.trim()));
      }
      params.push('next=' + encodeURIComponent('/'));
      window.location.assign('/auth/login?' + params.join('&'));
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

  /* Detect a live PlayOSUniverse BFF on this origin. Static GitHub Pages has
     no /auth/session endpoint, so the pages keep the not-live state there. */
  fetch('/auth/session', {
    headers: { 'Accept': 'application/json' },
    credentials: 'same-origin'
  }).then(function (res) {
    return res.ok ? res.json() : null;
  }).then(function (data) {
    if (!data || !data.enabled) { return; }
    liveBackend = true;
    var form = document.querySelector('form[data-auth-form]');
    var isSignup = form && form.getAttribute('data-auth-form') === 'signup';
    var sub = document.getElementById('auth-sub');
    if (sub) {
      sub.textContent = isSignup
        ? 'Create your PlayOSUniverse account to link devices and carry your profile online.'
        : 'Sign in with your PlayOSUniverse account.';
    }
    /* Credentials are handled by the Keycloak-hosted pages, so do not ask
       for a password here and then again on the identity provider. */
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
      note.innerHTML = 'Linking a device? Enter the code shown on your PlayOS device at <a href="/activate">/activate</a>.';
    }
    Array.prototype.forEach.call(document.querySelectorAll('a[href$="signup.html"]'), function (a) {
      a.setAttribute('href', '/auth/register');
    });
  }).catch(function () { /* static deployment keeps the not-live copy */ });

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
