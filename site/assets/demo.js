// SPDX-License-Identifier: MIT
/* PlayOS interactive OpenXMB preview (Sprint 148).
 * Dependency-free mock of the shell's Home rail, Library grid and Store list.
 * Driven by keyboard (arrows/HJKL, Enter/Space, Escape/Backspace) and a standard
 * gamepad via assets/gamepad.js. No network calls, no external data. */
(function () {
  "use strict";

  function t(key, vars, fallback) {
    var api = typeof window !== "undefined" ? window.PlayOSI18n : null;
    if (api && typeof api.t === "function") return api.t(key, vars, fallback);
    return fallback !== undefined && fallback !== null ? fallback : key;
  }

  var DATA = {
    rail: ["Games", "Store", "Media", "Settings"],
    shelves: {
      Games: {
        title: "Continue playing",
        items: [
          { name: "Rehearsal Run", meta: "Arcade · 12 min played" },
          { name: "Creepers Crawl", meta: "Adventure · 4 h played" },
          { name: "Parallel Pixels", meta: "Puzzle · 1 h played" }
        ]
      },
      Store: {
        title: "From the PlayOS Store",
        items: [
          { name: "Cel Shading", meta: "Game · 42 MB" },
          { name: "Colors Palette", meta: "Tool · 8 MB" },
          { name: "Controller Visualizer", meta: "Demo · 5 MB" }
        ]
      },
      Media: null,
      Settings: null
    },
    library: [
      { name: "Rehearsal Run", meta: "Arcade" },
      { name: "Creepers Crawl", meta: "Adventure" },
      { name: "Parallel Pixels", meta: "Puzzle" },
      { name: "Cel Shading", meta: "Demo" },
      { name: "Colors Palette", meta: "Tool" },
      { name: "Audio Sine", meta: "Sample" }
    ],
    store: [
      { name: "Cel Shading", meta: "Game · 42 MB · Free", detail: "A cel-shaded courtyard demo with controller camera." },
      { name: "Colors Palette", meta: "Tool · 8 MB · Free", detail: "Sample the PlayOS palette and copy hex values." },
      { name: "Controller Visualizer", meta: "Demo · 5 MB · Free", detail: "Watch every button and stick on a connected pad." },
      { name: "Background Scrolling", meta: "Demo · 3 MB · Free", detail: "A tiled parallax background rendered at 60 fps." }
    ]
  };

  var app = document.getElementById("demo-app");
  if (!app) return;

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function clear(node) {
    while (node && node.firstChild) node.removeChild(node.firstChild);
  }

  var state = {
    scene: "home",
    rail: 0,
    zone: "rail",
    card: 0,
    lib: 0,
    store: 0,
    message: ""
  };

  /* ---------- shell skeleton ---------- */

  clear(app);
  app.classList.add("demo-ready");
  app.setAttribute("tabindex", "-1");

  var statusbar = el("div", "demo-statusbar");
  statusbar.setAttribute("aria-hidden", "true");
  var mode = el("span", "demo-status-mode");
  mode.appendChild(el("span", "status-dot"));
  mode.appendChild(document.createTextNode(t("js.demo.game-mode", null, "Game Mode")));
  var right = el("span", "demo-status-right");
  var padIndicator = el("span", "demo-pad-status");
  padIndicator.setAttribute("data-gamepad-status", "");
  padIndicator.hidden = true;
  padIndicator.textContent = t("js.demo.controller-connected", null, "Controller connected");
  var clock = el("span", "demo-clock", "--:--");
  clock.id = "demo-clock";
  right.appendChild(padIndicator);
  right.appendChild(clock);
  statusbar.appendChild(mode);
  statusbar.appendChild(right);

  var screen = el("div", "demo-screen");
  var rail = el("div", "demo-rail");
  rail.id = "demo-rail";
  rail.setAttribute("role", "tablist");
  rail.setAttribute("aria-orientation", "vertical");
  rail.setAttribute("aria-label", t("js.demo.categories", null, "Categories"));
  var stage = el("div", "demo-stage");
  stage.id = "demo-stage";
  stage.setAttribute("role", "tabpanel");
  screen.appendChild(rail);
  screen.appendChild(stage);

  var caption = el("p", "demo-caption", "");
  caption.id = "demo-caption";
  caption.setAttribute("role", "status");
  caption.setAttribute("aria-live", "polite");

  app.appendChild(statusbar);
  app.appendChild(screen);
  app.appendChild(caption);

  function tick() {
    var d = new Date();
    var pad = function (n) { return (n < 10 ? "0" : "") + n; };
    clock.textContent = pad(d.getHours()) + ":" + pad(d.getMinutes());
  }
  tick();
  window.setInterval(tick, 30000);

  /* ---------- render ---------- */

  function selectedRail() {
    if (state.scene === "library") return 0;
    if (state.scene === "store") return 1;
    return state.rail;
  }

  function shelf() {
    return DATA.shelves[DATA.rail[state.rail]] || null;
  }

  function shelfItems() {
    var s = shelf();
    return s ? s.items : [];
  }

  function renderRail() {
    clear(rail);
    var selected = selectedRail();
    DATA.rail.forEach(function (label, i) {
      var b = el("button", "demo-rail-item", label);
      b.type = "button";
      b.id = "demo-rail-" + i;
      b.setAttribute("role", "tab");
      b.setAttribute("aria-selected", selected === i ? "true" : "false");
      b.setAttribute("aria-controls", "demo-stage");
      var focused = state.scene === "home" && state.zone === "rail" && state.rail === i;
      if (focused) b.classList.add("is-focused");
      b.tabIndex = focused ? 0 : -1;
      b.addEventListener("click", function () {
        state.message = "";
        if (state.scene !== "home") {
          state.scene = "home";
          state.zone = "rail";
          state.rail = i;
          state.card = 0;
        }
        state.zone = "rail";
        state.rail = i;
        accept();
      });
      rail.appendChild(b);
    });
  }

  function cardButton(name, meta, focused, onClick) {
    var b = el("button", "demo-card" + (focused ? " is-focused" : ""));
    b.type = "button";
    if (focused) b.setAttribute("tabindex", "0");
    else b.setAttribute("tabindex", "-1");
    b.appendChild(el("span", "demo-card-name", name));
    b.appendChild(el("span", "demo-card-meta", meta));
    b.addEventListener("click", onClick);
    return b;
  }

  function renderStage() {
    clear(stage);
    stage.setAttribute("aria-labelledby", "demo-rail-" + selectedRail());

    if (state.scene === "home") {
      var s = shelf();
      stage.appendChild(el("h3", "demo-scene-title", "Home · " + DATA.rail[state.rail]));
      if (!s) {
        stage.appendChild(el("p", "demo-empty", t("js.demo.the-preview-covers-home-library", null, "The preview covers Home, Library and Store. Use Left/Right to open the shelf, or A on Games/Store.")));
        return;
      }
      stage.appendChild(el("p", "demo-scene-sub", s.title));
      var list = el("div", "demo-cards");
      s.items.forEach(function (item, i) {
        var focused = state.zone === "shelf" && state.card === i;
        var btn = cardButton(item.name, item.meta, focused, function () {
          state.zone = "shelf";
          state.card = i;
          state.message = "";
          accept();
        });
        list.appendChild(btn);
      });
      stage.appendChild(list);
    } else if (state.scene === "library") {
      stage.appendChild(el("h3", "demo-scene-title", t("js.demo.library-games", null, "Library · Games")));
      var grid = el("div", "demo-grid");
      DATA.library.forEach(function (item, i) {
        var focused = state.lib === i;
        var btn = cardButton(item.name, item.meta, focused, function () {
          state.lib = i;
          state.message = "";
          accept();
        });
        grid.appendChild(btn);
      });
      stage.appendChild(grid);
    } else if (state.scene === "store") {
      stage.appendChild(el("h3", "demo-scene-title", t("js.demo.store-featured", null, "Store · Featured")));
      var wrap = el("div", "demo-store");
      var listWrap = el("div", "demo-store-list");
      DATA.store.forEach(function (row, i) {
        var focused = state.store === i;
        var b = el("button", "demo-store-row" + (focused ? " is-focused" : ""));
        b.type = "button";
        b.setAttribute("tabindex", focused ? "0" : "-1");
        b.appendChild(el("span", "demo-store-name", row.name));
        b.appendChild(el("span", "demo-store-meta", row.meta));
        b.addEventListener("click", function () {
          state.store = i;
          state.message = "";
          accept();
        });
        listWrap.appendChild(b);
      });
      var detail = el("aside", "demo-detail");
      var cur = DATA.store[state.store];
      detail.appendChild(el("strong", "", cur ? cur.name : ""));
      detail.appendChild(el("p", "", cur ? cur.detail : ""));
      wrap.appendChild(listWrap);
      wrap.appendChild(detail);
      stage.appendChild(wrap);
    }
  }

  function describe() {
    if (state.scene === "home") {
      if (state.zone === "rail") {
        return "Home · Category: " + DATA.rail[state.rail] + " — Up/Down selects, Right or A opens";
      }
      var items = shelfItems();
      var item = items[state.card];
      return "Home · " + (item ? item.name : "") + " — A opens, B returns to the rail";
    }
    if (state.scene === "library") {
      var libItem = DATA.library[state.lib];
      return "Library · " + (libItem ? libItem.name : "") + " — arrows move, A opens, B goes back";
    }
    var row = DATA.store[state.store];
    return "Store · " + (row ? row.name + " — " + row.meta : "") + " — Up/Down moves, A selects, B goes back";
  }

  function updateCaption() {
    caption.textContent = state.message || describe();
  }

  function focusCurrent() {
    var node = app.querySelector(".is-focused");
    if (!node) return;
    try {
      node.focus({ preventScroll: true });
    } catch (err) {
      node.focus();
    }
  }

  function render() {
    app.setAttribute("data-scene", state.scene);
    renderRail();
    renderStage();
    updateCaption();
  }

  /* ---------- actions ---------- */

  function enterLibrary() {
    state.scene = "library";
    state.lib = 0;
    state.message = "";
    render();
    focusCurrent();
  }

  function enterStore() {
    state.scene = "store";
    state.store = 0;
    state.message = "";
    render();
    focusCurrent();
  }

  function accept() {
    if (state.scene === "home") {
      if (state.zone === "rail") {
        if (state.rail === 0) { enterLibrary(); return; }
        if (state.rail === 1) { enterStore(); return; }
        state.message = "Home · " + DATA.rail[state.rail] + " — the preview covers Home, Library and Store.";
      } else {
        var items = shelfItems();
        var item = items[state.card];
        if (item) state.message = "Home · Opened " + item.name + " — press B to return to the rail.";
      }
    } else if (state.scene === "library") {
      var libItem = DATA.library[state.lib];
      if (libItem) state.message = "Library · Opened " + libItem.name + " — press B to go back to Home.";
    } else if (state.scene === "store") {
      var row = DATA.store[state.store];
      if (row) state.message = "Store · Selected " + row.name + " — " + row.meta + ". Press B to go back.";
    }
    render();
    focusCurrent();
  }

  function back() {
    if (state.scene === "library" || state.scene === "store") {
      var was = state.scene;
      state.scene = "home";
      state.zone = "rail";
      state.rail = was === "store" ? 1 : 0;
      state.message = "";
    } else if (state.scene === "home" && state.zone === "shelf") {
      state.zone = "rail";
      state.message = "";
    } else {
      state.zone = "rail";
      state.message = "";
    }
    render();
    focusCurrent();
  }

  function move(dir) {
    state.message = "";
    if (state.scene === "home") {
      if (state.zone === "rail") {
        if (dir === "up") state.rail = Math.max(0, state.rail - 1);
        else if (dir === "down") state.rail = Math.min(DATA.rail.length - 1, state.rail + 1);
        else if (dir === "right") {
          if (shelfItems().length) {
            state.zone = "shelf";
            state.card = 0;
          }
        }
      } else {
        var items = shelfItems();
        if (dir === "left") state.card = Math.max(0, state.card - 1);
        else if (dir === "right") state.card = Math.min(items.length - 1, state.card + 1);
        else if (dir === "up") state.zone = "rail";
      }
    } else if (state.scene === "library") {
      var cols = 3;
      if (dir === "left") state.lib = Math.max(0, state.lib - 1);
      else if (dir === "right") state.lib = Math.min(DATA.library.length - 1, state.lib + 1);
      else if (dir === "up") state.lib = Math.max(0, state.lib - cols);
      else if (dir === "down") state.lib = Math.min(DATA.library.length - 1, state.lib + cols);
    } else if (state.scene === "store") {
      if (dir === "up") state.store = Math.max(0, state.store - 1);
      else if (dir === "down") state.store = Math.min(DATA.store.length - 1, state.store + 1);
    }
    render();
    focusCurrent();
  }

  /* ---------- keyboard ---------- */

  app.addEventListener("keydown", function (ev) {
    if (ev.altKey || ev.ctrlKey || ev.metaKey) return;
    var key = ev.key;
    var target = ev.target;
    var onButton = target && target.tagName && target.tagName.toLowerCase() === "button";
    if (key === "ArrowLeft" || key === "h" || key === "H") {
      ev.preventDefault();
      move("left");
    } else if (key === "ArrowRight" || key === "l" || key === "L") {
      ev.preventDefault();
      move("right");
    } else if (key === "ArrowUp" || key === "k" || key === "K") {
      ev.preventDefault();
      move("up");
    } else if (key === "ArrowDown" || key === "j" || key === "J") {
      ev.preventDefault();
      move("down");
    } else if (key === "Enter" || key === " ") {
      if (onButton) return;
      ev.preventDefault();
      accept();
    } else if (key === "Escape" || key === "Backspace") {
      ev.preventDefault();
      back();
    }
  });

  /* ---------- gamepad ---------- */

  var G = window.PlayOSGamepad;
  if (G && G.available && G.available()) {
    var controller = G.create({ repeat: ["up", "down", "left", "right"] });
    controller.onConnection(function (connected) {
      padIndicator.hidden = !connected;
    });
    controller.onAction(function (action) {
      if (action === "accept") {
        var active = document.activeElement;
        if (active && app.contains(active) && active.tagName && active.tagName.toLowerCase() === "button") {
          active.click();
        } else {
          accept();
        }
        return;
      }
      if (action === "back") { back(); return; }
      if (action === "up" || action === "down" || action === "left" || action === "right") move(action);
    });
    controller.start();
  }

  render();

  window.PlayOSDemo = {
    getState: function () {
      return {
        scene: state.scene,
        zone: state.zone,
        rail: state.rail,
        card: state.card,
        lib: state.lib,
        store: state.store,
        caption: caption.textContent
      };
    },
    setState: function (patch) {
      Object.keys(patch || {}).forEach(function (k) { state[k] = patch[k]; });
      render();
      focusCurrent();
    }
  };
})();
