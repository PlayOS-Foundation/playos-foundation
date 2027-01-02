// SPDX-License-Identifier: MIT
/* PlayOS web gamepad input helper (Sprint 148).
 * Shared by the landing tour (assets/tour.js) and the interactive preview (assets/demo.js).
 * Progressive enhancement: only polls when navigator.getGamepads() exists, uses the W3C
 * "standard" mapping, and never emits actions while the user is typing in a field. */
(function () {
  "use strict";

  var BUTTONS = {
    accept: 0,
    back: 1,
    lb: 4,
    rb: 5,
    up: 12,
    down: 13,
    left: 14,
    right: 15
  };
  var POLL_MS = 80;
  var REPEAT_DELAY_MS = 300;
  var REPEAT_INTERVAL_MS = 120;

  function isEditable(el) {
    if (!el || !el.tagName) return false;
    var tag = el.tagName.toLowerCase();
    if (tag === "input" || tag === "textarea" || tag === "select") return true;
    return !!el.isContentEditable;
  }

  function available() {
    return typeof navigator !== "undefined" && typeof navigator.getGamepads === "function";
  }

  function firstConnectedPad() {
    if (!available()) return null;
    var pads = null;
    try {
      pads = navigator.getGamepads();
    } catch (err) {
      return null;
    }
    if (!pads) return null;
    for (var i = 0; i < pads.length; i++) {
      var pad = pads[i];
      if (pad && pad.connected !== false) return pad;
    }
    return null;
  }

  function emptyState() {
    return {
      accept: false, back: false, lb: false, rb: false,
      up: false, down: false, left: false, right: false
    };
  }

  /* Read the pressed state for the mapped buttons of a standard-mapped pad. */
  function readButtons(pad) {
    var state = emptyState();
    if (!pad || !pad.buttons) return state;
    if (pad.mapping !== "standard") return state;
    Object.keys(BUTTONS).forEach(function (name) {
      var b = pad.buttons[BUTTONS[name]];
      state[name] = !!(b && (b.pressed || b.value > 0.5));
    });
    return state;
  }

  /* Pure edge detector: which buttons transitioned between two pressed maps. */
  function diffActions(prev, next) {
    var pressed = [];
    var released = [];
    Object.keys(next).forEach(function (name) {
      var was = !!(prev && prev[name]);
      var is = !!next[name];
      if (is && !was) pressed.push(name);
      if (!is && was) released.push(name);
    });
    return { pressed: pressed, released: released };
  }

  function safeDocument() {
    return typeof document !== "undefined" ? document : null;
  }

  /* Create a controller that polls a connected standard pad and reports discrete
   * actions on press edges (plus optional held-direction repeat). */
  function create(options) {
    options = options || {};
    var repeatable = options.repeat || [];
    var interval = options.interval || POLL_MS;
    var actionListeners = [];
    var connectionListeners = [];
    var prev = emptyState();
    var holdStart = {};
    var lastRepeat = {};
    var timer = null;
    var connected = false;
    var currentId = null;
    var doc = safeDocument();

    function emitAction(action, repeat) {
      for (var i = 0; i < actionListeners.length; i++) {
        try {
          actionListeners[i](action, { repeat: !!repeat, pad: currentId });
        } catch (err) {
          /* a broken listener must not stop polling */
        }
      }
    }

    function setConnected(isConnected, pad) {
      if (isConnected === connected) return;
      connected = isConnected;
      currentId = isConnected && pad ? pad.id || "gamepad" : null;
      if (doc && doc.documentElement) {
        if (isConnected) doc.documentElement.classList.add("gamepad-connected");
        else doc.documentElement.classList.remove("gamepad-connected");
      }
      for (var i = 0; i < connectionListeners.length; i++) {
        try {
          connectionListeners[i](connected, currentId);
        } catch (err) {
          /* ignore */
        }
      }
    }

    function step() {
      var pad = firstConnectedPad();
      if (!pad) {
        setConnected(false, null);
        prev = emptyState();
        holdStart = {};
        lastRepeat = {};
        return;
      }
      setConnected(true, pad);
      var next = readButtons(pad);
      var edge = diffActions(prev, next);
      var now = Date.now();
      var editing = doc && isEditable(doc.activeElement);

      edge.released.forEach(function (name) {
        holdStart[name] = null;
        lastRepeat[name] = 0;
      });
      edge.pressed.forEach(function (name) {
        holdStart[name] = now;
        lastRepeat[name] = 0;
        if (!editing) emitAction(name, false);
      });
      if (!editing && repeatable.length) {
        repeatable.forEach(function (name) {
          if (!next[name] || !prev[name]) return;
          if (holdStart[name] == null) return;
          var heldFor = now - holdStart[name];
          if (heldFor < REPEAT_DELAY_MS) return;
          if (now - (lastRepeat[name] || 0) < REPEAT_INTERVAL_MS) return;
          lastRepeat[name] = now;
          emitAction(name, true);
        });
      }
      prev = next;
    }

    function onConnectEvent(ev) {
      step();
      if (ev && ev.gamepad) setConnected(true, ev.gamepad);
    }

    function onDisconnectEvent() {
      step();
    }

    return {
      available: available(),
      isConnected: function () { return connected; },
      padId: function () { return currentId; },
      onAction: function (fn) {
        if (typeof fn === "function") actionListeners.push(fn);
        return this;
      },
      onConnection: function (fn) {
        if (typeof fn === "function") connectionListeners.push(fn);
        return this;
      },
      start: function () {
        if (timer || !available()) return this;
        if (typeof window !== "undefined") {
          window.addEventListener("gamepadconnected", onConnectEvent);
          window.addEventListener("gamepaddisconnected", onDisconnectEvent);
        }
        timer = setInterval(step, interval);
        step();
        return this;
      },
      stop: function () {
        if (timer) {
          clearInterval(timer);
          timer = null;
        }
        if (typeof window !== "undefined") {
          window.removeEventListener("gamepadconnected", onConnectEvent);
          window.removeEventListener("gamepaddisconnected", onDisconnectEvent);
        }
        return this;
      },
      poll: step
    };
  }

  var api = {
    create: create,
    available: available,
    isEditable: isEditable,
    readButtons: readButtons,
    diffActions: diffActions
  };

  if (typeof window !== "undefined") {
    window.PlayOSGamepad = api;
  }
})();
