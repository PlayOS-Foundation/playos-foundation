/* PlayOS Store publisher onboarding (Sprint 126).
 * Same-origin on https://auth.playos.dev/publisher; calls the BFF proxy
 * endpoints under /publisher/api/* (session cookie; no tokens in the browser).
 * All server data is rendered with textContent. */
(function () {
  "use strict";

  var PUBLIC_ORIGIN = (window.PLAYOS_PUBLIC_ORIGIN || "").replace(/\/+$/, "");
  var root = document.getElementById("publisher-root");

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); }

  function card(title) {
    var wrap = el("div", "publish-card");
    var c = el("div", "auth-card");
    if (title) c.appendChild(el("h2", "publish-h2", title));
    wrap.appendChild(c);
    return { wrap: wrap, card: c };
  }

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

  function errorText(res, fallback) {
    if (res && res.data && res.data.error) {
      return res.data.error.message || res.data.error.code || fallback;
    }
    return fallback;
  }

  function authLink(label, path, className) {
    var href = (PUBLIC_ORIGIN || "") + path;
    var a = el("a", className || "btn btn-primary", label);
    a.href = href;
    return a;
  }

  function renderSignedOut(host) {
    var c = card("Sign in to apply");
    c.card.appendChild(el("p", "auth-note",
      "Use your PlayOSUniverse account to apply for a publisher account or check your application status."));
    var row = el("div", "publish-row");
    row.appendChild(authLink("Sign in", "/auth/login?next=%2Fpublisher"));
    row.appendChild(authLink("Create account", "/auth/register?next=%2Fpublisher", "btn btn-ghost"));
    c.card.appendChild(row);
    host.appendChild(c.wrap);
  }

  function field(labelText, input) {
    var f = el("div", "field");
    var id = "pub-" + Math.random().toString(36).slice(2, 8);
    input.id = id;
    var l = el("label", "", labelText);
    l.setAttribute("for", id);
    f.appendChild(l);
    f.appendChild(input);
    return f;
  }

  function renderApplicationForm(host, me, existingRejected) {
    var c = card(existingRejected ? "Apply again" : "Apply to become a publisher");
    if (existingRejected) {
      c.card.appendChild(el("p", "auth-status auth-status-error",
        "Your previous application was rejected" +
        (existingRejected.reject_reason ? ": " + existingRejected.reject_reason : ".")));
    }
    var form = el("form", "");
    form.setAttribute("novalidate", "novalidate");

    var name = document.createElement("input");
    name.type = "text";
    name.name = "publisher_name";
    name.maxLength = 80;
    name.required = true;
    name.placeholder = "Alice Studio";
    name.autocomplete = "organization";
    form.appendChild(field("Publisher name (2–80 characters)", name));

    var site = document.createElement("input");
    site.type = "url";
    site.name = "website";
    site.maxLength = 200;
    site.placeholder = "https://example.com (optional)";
    site.autocomplete = "url";
    form.appendChild(field("Website (optional, https)", site));

    var reason = document.createElement("textarea");
    reason.name = "reason";
    reason.className = "publish-textarea";
    reason.maxLength = 1000;
    reason.required = true;
    reason.placeholder = "Tell us what you want to publish on the PlayOS Store.";
    form.appendChild(field("What will you publish? (10–1000 characters)", reason));

    var status = el("p", "auth-status");
    status.hidden = true;
    form.appendChild(status);

    var submit = el("button", "btn btn-primary", "Submit application");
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
        status.textContent = errorText(res, "Could not submit the application.");
        status.className = "auth-status auth-status-error";
        status.hidden = false;
      }).catch(function () {
        submit.disabled = false;
        status.textContent = "Network error — please try again.";
        status.className = "auth-status auth-status-error";
        status.hidden = false;
      });
    });
    c.card.appendChild(form);
    c.card.appendChild(el("p", "auth-note",
      "Applications are reviewed by a PlayOS admin. Approval grants your account the publisher role for the SDK CLI."));
    host.appendChild(c.wrap);
  }

  function renderPending(host, app) {
    var c = card("Application pending");
    c.card.appendChild(el("p", "publish-muted",
      "Your publisher application has been submitted and is waiting for admin review."));
    var dl = el("dl", "publish-kv");
    function kv(k, v) {
      if (!v) return;
      dl.appendChild(el("dt", "", k));
      dl.appendChild(el("dd", "", v));
    }
    kv("Publisher name", app.publisher_name);
    kv("Website", app.website);
    kv("Reason", app.reason);
    kv("Submitted", app.created_at ? new Date(app.created_at).toLocaleString() : "");
    c.card.appendChild(dl);
    host.appendChild(c.wrap);
  }

  function renderPublisher(host, me) {
    var c = card("You're a PlayOS publisher");
    c.card.appendChild(el("p", "auth-note",
      "Your account has publisher access. Sign the CLI in once, then publish packages to the Store."));
    var steps = el("pre", "publish-steps");
    steps.textContent =
      "playos auth login\n" +
      "playos publish --store https://store.playos.dev app.gpk\n" +
      "# optional channels + metadata:\n" +
      "playos publish --store https://store.playos.dev --channel beta \\\n" +
      "  --release-notes-file notes.md --category puzzle app.gpk";
    c.card.appendChild(steps);
    c.card.appendChild(el("p", "publish-muted",
      "If you were just approved, run `playos auth login` again so the fresh token carries the publisher role."));
    var row = el("div", "publish-row");
    var store = el("a", "btn btn-primary", "Open the Store");
    store.href = "https://store.playos.dev/";
    row.appendChild(store);
    var docs = el("a", "btn btn-ghost", "Publishing docs");
    docs.href = "https://playos-foundation.github.io/playos-spec/marketplace.html";
    docs.target = "_blank";
    docs.rel = "noopener";
    row.appendChild(docs);
    c.card.appendChild(row);
    host.appendChild(c.wrap);
  }

  function renderAdmin(host) {
    var c = card("Admin — pending applications");
    var list = el("div", "publish-list");
    list.appendChild(el("p", "publish-muted", "Loading pending applications…"));
    c.card.appendChild(list);
    host.appendChild(c.wrap);

    function refresh() {
      request("GET", "/publisher/api/admin/applications?status=pending").then(function (res) {
        clear(list);
        if (!res.ok) {
          list.appendChild(el("p", "publish-deny", errorText(res, "Could not load applications.")));
          return;
        }
        var apps = (res.data && res.data.applications) || [];
        if (!apps.length) {
          list.appendChild(el("p", "publish-muted", "No pending applications."));
          return;
        }
        apps.forEach(function (app) {
          var item = el("div", "publish-item");
          item.appendChild(el("h3", "", app.publisher_name));
          item.appendChild(el("div", "publish-item-meta",
            "@" + app.username + " · " + app.email + (app.website ? " · " + app.website : "") +
            (app.created_at ? " · " + new Date(app.created_at).toLocaleString() : "")));
          item.appendChild(el("p", "", app.reason));
          var actions = el("div", "publish-actions");
          var approve = el("button", "btn btn-primary", "Approve");
          approve.type = "button";
          var reasonInput = document.createElement("input");
          reasonInput.type = "text";
          reasonInput.placeholder = "Reject reason (optional)";
          reasonInput.maxLength = 500;
          var reject = el("button", "btn btn-ghost", "Reject");
          reject.type = "button";
          var msg = el("p", "publish-muted");
          item.appendChild(actions);
          actions.appendChild(approve);
          actions.appendChild(reasonInput);
          actions.appendChild(reject);
          item.appendChild(msg);
          approve.addEventListener("click", function () {
            approve.disabled = true;
            msg.textContent = "Approving and granting the publisher role…";
            request("POST", "/publisher/api/admin/applications/" + app.id + "/approve", {}).then(function (r) {
              if (r.ok) { msg.textContent = "Approved."; refresh(); }
              else { approve.disabled = false; msg.textContent = errorText(r, "Approval failed."); msg.className = "publish-deny"; }
            }).catch(function () { approve.disabled = false; msg.textContent = "Network error."; });
          });
          reject.addEventListener("click", function () {
            reject.disabled = true;
            msg.textContent = "Rejecting…";
            request("POST", "/publisher/api/admin/applications/" + app.id + "/reject",
              { reason: reasonInput.value }).then(function (r) {
              if (r.ok) { msg.textContent = "Rejected."; refresh(); }
              else { reject.disabled = false; msg.textContent = errorText(r, "Rejection failed."); msg.className = "publish-deny"; }
            }).catch(function () { reject.disabled = false; msg.textContent = "Network error."; });
          });
          list.appendChild(item);
        });
      }).catch(function () {
        clear(list);
        list.appendChild(el("p", "publish-deny", "Network error loading applications."));
      });
    }
    refresh();
  }

  function render(me) {
    clear(root);
    var isAdmin = (me.roles || []).indexOf("admin") !== -1;
    if (isAdmin) renderAdmin(root);
    if (me.role === "publisher") {
      renderPublisher(root, me);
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
        var c = card("Publisher service unavailable");
        c.card.appendChild(el("p", "publish-deny", errorText(res, "Could not load publisher status.")));
        root.appendChild(c.wrap);
        return;
      }
      render(res.data);
    }).catch(function () {
      clear(root);
      var c = card("Publisher service unavailable");
      c.card.appendChild(el("p", "publish-deny", "Network error loading publisher status."));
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

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
