// SPDX-License-Identifier: MIT
/* PlayOS landing screenshot tour + controller navigation (Sprint 148).
 * Upgrades the screenshot carousel (per-slide captions, counter, pause/play,
 * next-slide preload, full-size lightbox with thumbnails and a focus trap) and
 * wires the Gamepad API: hero A/B actions, DOM-order section jumps, carousel
 * and lightbox control, and the status-bar connected indicator. */
(function () {
  "use strict";

  function t(key, vars, fallback) {
    var api = typeof window !== "undefined" ? window.PlayOSI18n : null;
    if (api && typeof api.t === "function") return api.t(key, vars, fallback);
    return fallback !== undefined && fallback !== null ? fallback : key;
  }

  var SECTION_IDS = ["what", "today", "shipped", "screenshots", "spotlight", "coming", "publishers", "developers"];
  var GITHUB_URL = "https://github.com/PlayOS-Foundation";
  var AUTOPLAY_MS = 5000;
  var SIZES = "(max-width: 960px) 100vw, 960px";

  function reducedMotion() {
    return !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function webpSrcset(name) {
    return "assets/screenshots/" + name + "-640.webp 640w, " +
      "assets/screenshots/" + name + "-1280.webp 1280w, " +
      "assets/screenshots/" + name + "-1920.webp 1920w";
  }

  function scrollToSection(id) {
    var target = document.getElementById(id);
    if (!target) return false;
    target.scrollIntoView({ behavior: reducedMotion() ? "auto" : "smooth", block: "start" });
    return true;
  }

  function scrollY() {
    return window.scrollY || window.pageYOffset || 0;
  }

  function currentSectionIndex() {
    var probe = scrollY() + Math.min(window.innerHeight * 0.35, 240);
    var found = 0;
    for (var i = 0; i < SECTION_IDS.length; i++) {
      var node = document.getElementById(SECTION_IDS[i]);
      if (!node) continue;
      var top = node.getBoundingClientRect().top + scrollY();
      if (top <= probe + 4) found = i;
    }
    return found;
  }

  function stepSection(direction) {
    var next = currentSectionIndex() + direction;
    if (next < 0) next = 0;
    if (next >= SECTION_IDS.length) next = SECTION_IDS.length - 1;
    scrollToSection(SECTION_IDS[next]);
  }

  function isEditable(el) {
    if (!el || !el.tagName) return false;
    var tag = el.tagName.toLowerCase();
    if (tag === "input" || tag === "textarea" || tag === "select") return true;
    return !!el.isContentEditable;
  }

  function activateFocused() {
    var active = document.activeElement;
    if (!active || active === document.body || active === document.documentElement) return false;
    if (isEditable(active)) return true;
    var tag = active.tagName ? active.tagName.toLowerCase() : "";
    if (tag === "button" || tag === "a" || tag === "summary") {
      active.click();
      return true;
    }
    if (tag === "input" && active.type && ["checkbox", "radio", "submit", "button"].indexOf(active.type) !== -1) {
      active.click();
      return true;
    }
    return false;
  }

  function openGithub() {
    if (typeof window.open === "function") {
      window.open(GITHUB_URL, "_blank", "noopener");
    }
  }

  function initTour() {
    var carousel = document.getElementById("screenshot-carousel");
    if (!carousel) return null;
    var track = carousel.querySelector(".carousel-track");
    var slides = carousel.querySelectorAll(".carousel-slide");
    var dotsWrap = carousel.querySelector(".carousel-dots");
    var prevBtn = carousel.querySelector(".carousel-prev");
    var nextBtn = carousel.querySelector(".carousel-next");
    var toggleBtn = document.getElementById("carousel-toggle");
    var counter = document.getElementById("carousel-counter");
    var caption = document.getElementById("carousel-caption-text");
    var openBtn = document.getElementById("tour-open");
    var viewport = carousel.querySelector(".carousel-viewport");
    var count = slides.length;
    var index = 0;
    var timer = null;
    var userPaused = reducedMotion();
    var preloadLink = null;
    var dots = [];

    function captionFor(i) {
      var slide = slides[i];
      var text = slide.getAttribute("data-caption");
      if (text) return text;
      var img = slide.querySelector("img");
      return img ? img.getAttribute("alt") || "" : "";
    }

    function nameFor(i) {
      return slides[i].getAttribute("data-name") || "";
    }

    function updateToggle() {
      if (!toggleBtn) return;
      var label = toggleBtn.querySelector(".carousel-toggle-label");
      if (reducedMotion()) {
        toggleBtn.disabled = true;
        toggleBtn.setAttribute("aria-pressed", "true");
        toggleBtn.setAttribute("aria-label", t("js.tour.autoplay-disabled-reduced-motion", null, "Autoplay disabled (reduced motion)"));
        if (label) label.textContent = t("js.tour.paused", null, "Paused");
        return;
      }
      toggleBtn.disabled = false;
      toggleBtn.setAttribute("aria-pressed", userPaused ? "true" : "false");
      toggleBtn.setAttribute("aria-label", userPaused ? t("js.tour.play-slideshow", null, "Play slideshow") : t("page.index.pause-slideshow", null, "Pause slideshow"));
      if (label) label.textContent = userPaused ? t("js.tour.play", null, "Play") : t("page.index.pause", null, "Pause");
    }

    function goTo(n, userInitiated) {
      index = ((n % count) + count) % count;
      track.style.transform = "translateX(-" + (index * 100) + "%)";
      for (var i = 0; i < count; i++) {
        dots[i].classList.toggle("active", i === index);
        if (i === index) dots[i].setAttribute("aria-current", "true");
        else dots[i].removeAttribute("aria-current");
      }
      if (counter) counter.textContent = (index + 1) + " / " + count;
      if (caption) caption.textContent = captionFor(index);
      preloadNext();
      if (userInitiated) restart();
    }

    function next() { goTo(index + 1, true); }
    function prev() { goTo(index - 1, true); }
    function current() { return index; }

    function stop() {
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
    }

    function start() {
      if (reducedMotion() || userPaused || lightbox.isOpen()) return;
      stop();
      timer = setInterval(function () { goTo(index + 1, false); }, AUTOPLAY_MS);
    }

    function restart() { start(); }

    function preloadNext() {
      var nextIndex = (index + 1) % count;
      var name = nameFor(nextIndex);
      if (!name) return;
      if (!preloadLink) {
        preloadLink = document.createElement("link");
        preloadLink.id = "tour-preload";
        preloadLink.rel = "preload";
        preloadLink.as = "image";
        document.head.appendChild(preloadLink);
      }
      preloadLink.setAttribute("imagesrcset", webpSrcset(name));
      preloadLink.setAttribute("imagesizes", SIZES);
    }

    for (var i = 0; i < count; i++) {
      (function (n) {
        var dot = el("button", "carousel-dot");
        dot.type = "button";
        dot.setAttribute("aria-label", "Go to screenshot " + (n + 1) + " of " + count);
        dot.addEventListener("click", function () { goTo(n, true); });
        if (dotsWrap) dotsWrap.appendChild(dot);
        dots.push(dot);
      })(i);
    }

    if (prevBtn) prevBtn.addEventListener("click", prev);
    if (nextBtn) nextBtn.addEventListener("click", next);
    if (toggleBtn) {
      toggleBtn.addEventListener("click", function () {
        if (reducedMotion()) return;
        userPaused = !userPaused;
        updateToggle();
        if (userPaused) stop();
        else start();
      });
    }

    carousel.addEventListener("mouseenter", stop);
    carousel.addEventListener("mouseleave", function () { if (!userPaused) start(); });
    carousel.addEventListener("focusin", stop);
    carousel.addEventListener("focusout", function () { if (!userPaused) start(); });

    carousel.addEventListener("keydown", function (ev) {
      if (ev.key === "ArrowLeft") { prev(); ev.preventDefault(); }
      else if (ev.key === "ArrowRight") { next(); ev.preventDefault(); }
    });

    var pointerStartX = null;
    carousel.addEventListener("pointerdown", function (ev) {
      pointerStartX = ev.clientX;
      stop();
    });
    carousel.addEventListener("pointerup", function (ev) {
      if (pointerStartX === null) return;
      var dx = ev.clientX - pointerStartX;
      pointerStartX = null;
      if (dx > 40) prev();
      else if (dx < -40) next();
      else restart();
    });
    carousel.addEventListener("pointercancel", function () {
      pointerStartX = null;
      restart();
    });

    if (viewport) {
      viewport.addEventListener("click", function (ev) {
        if (ev.target && ev.target.closest && ev.target.closest("button")) return;
        openLightbox(index, openBtn);
      });
    }
    if (openBtn) {
      openBtn.addEventListener("click", function () { openLightbox(index, openBtn); });
      openBtn.disabled = count === 0;
    }

    /* ---------- Full-size lightbox ---------- */

    var lightbox = (function () {
      var root = el("div", "lightbox");
      root.id = "tour-lightbox";
      root.setAttribute("role", "dialog");
      root.setAttribute("aria-modal", "true");
      root.setAttribute("aria-labelledby", "lightbox-caption");
      root.hidden = true;

      var backdrop = el("div", "lightbox-backdrop");
      backdrop.addEventListener("click", function () { close(); });
      root.appendChild(backdrop);

      var panel = el("div", "lightbox-panel");
      var head = el("div", "lightbox-head");
      var counterEl = el("span", "lightbox-counter", "1 / " + count);
      counterEl.id = "lightbox-counter";
      var closeBtn = el("button", "btn btn-ghost lightbox-close", t("js.tour.close", null, "Close"));
      closeBtn.type = "button";
      closeBtn.setAttribute("aria-label", t("js.tour.close-full-size-view", null, "Close full-size view"));
      closeBtn.addEventListener("click", function () { close(); });
      head.appendChild(counterEl);
      head.appendChild(closeBtn);

      var stage = el("div", "lightbox-stage");
      var prevBtnL = el("button", "carousel-btn lightbox-prev");
      prevBtnL.type = "button";
      prevBtnL.setAttribute("aria-label", t("page.index.previous-screenshot", null, "Previous screenshot"));
      prevBtnL.textContent = "‹";
      prevBtnL.addEventListener("click", function () { lbStep(-1); });
      var nextBtnL = el("button", "carousel-btn lightbox-next");
      nextBtnL.type = "button";
      nextBtnL.setAttribute("aria-label", t("page.index.next-screenshot", null, "Next screenshot"));
      nextBtnL.textContent = "›";
      nextBtnL.addEventListener("click", function () { lbStep(1); });

      var picture = document.createElement("picture");
      var source = document.createElement("source");
      source.type = "image/webp";
      var img = document.createElement("img");
      img.className = "lightbox-img";
      img.width = 1920;
      img.height = 1080;
      img.alt = "";
      picture.appendChild(source);
      picture.appendChild(img);
      stage.appendChild(prevBtnL);
      stage.appendChild(picture);
      stage.appendChild(nextBtnL);

      var captionEl = el("p", "lightbox-caption", "");
      captionEl.id = "lightbox-caption";
      var thumbs = el("div", "lightbox-thumbs");
      thumbs.setAttribute("role", "group");
      thumbs.setAttribute("aria-label", t("page.index.screenshots", null, "Screenshots"));

      panel.appendChild(head);
      panel.appendChild(stage);
      panel.appendChild(captionEl);
      panel.appendChild(thumbs);
      root.appendChild(panel);
      document.body.appendChild(root);

      var state = { open: false, trigger: null, index: 0, built: false };

      function buildThumbs() {
        if (state.built) return;
        state.built = true;
        for (var ti = 0; ti < count; ti++) {
          (function (n) {
            var btn = el("button", "lightbox-thumb");
            btn.type = "button";
            btn.setAttribute("data-thumb", String(n));
            btn.setAttribute("aria-label", "Show screenshot " + (n + 1) + " of " + count + ": " + captionFor(n));
            var thumbImg = document.createElement("img");
            thumbImg.src = "assets/screenshots/" + nameFor(n) + "-640.webp";
            thumbImg.width = 160;
            thumbImg.height = 90;
            thumbImg.alt = "";
            thumbImg.loading = "lazy";
            btn.appendChild(thumbImg);
            btn.addEventListener("click", function () { show(n); });
            thumbs.appendChild(btn);
          })(ti);
        }
      }

      function focusable() {
        var nodes = root.querySelectorAll("button, a[href], [tabindex]:not([tabindex=\"-1\"])");
        var out = [];
        for (var k = 0; k < nodes.length; k++) {
          if (!nodes[k].disabled && nodes[k].getClientRects().length > 0) out.push(nodes[k]);
        }
        return out;
      }

      function trapTab(ev) {
        var nodes = focusable();
        if (!nodes.length) return;
        var first = nodes[0];
        var last = nodes[nodes.length - 1];
        if (ev.shiftKey && (document.activeElement === first || !root.contains(document.activeElement))) {
          ev.preventDefault();
          last.focus();
        } else if (!ev.shiftKey && (document.activeElement === last || !root.contains(document.activeElement))) {
          ev.preventDefault();
          first.focus();
        }
      }

      function show(n) {
        state.index = ((n % count) + count) % count;
        var name = nameFor(state.index);
        var text = captionFor(state.index);
        if (name) {
          source.setAttribute("srcset", webpSrcset(name));
          source.setAttribute("sizes", SIZES);
          img.setAttribute("src", "assets/screenshots/" + name + ".png");
        }
        img.alt = text;
        captionEl.textContent = text;
        counterEl.textContent = (state.index + 1) + " / " + count;
        var thumbBtns = thumbs.querySelectorAll(".lightbox-thumb");
        for (var k = 0; k < thumbBtns.length; k++) {
          if (k === state.index) thumbBtns[k].setAttribute("aria-current", "true");
          else thumbBtns[k].removeAttribute("aria-current");
        }
      }

      function open(n, trigger) {
        if (state.open) { show(n); return; }
        stop();
        buildThumbs();
        state.open = true;
        state.trigger = trigger || document.activeElement;
        root.hidden = false;
        document.documentElement.classList.add("lightbox-open");
        show(n);
        closeBtn.focus();
      }

      function close() {
        if (!state.open) return;
        state.open = false;
        root.hidden = true;
        document.documentElement.classList.remove("lightbox-open");
        var trigger = state.trigger;
        state.trigger = null;
        if (trigger && typeof trigger.focus === "function") trigger.focus();
        if (!userPaused) start();
      }

      return {
        isOpen: function () { return state.open; },
        current: function () { return state.index; },
        show: show,
        open: function (n, trigger) { open(n, trigger); },
        close: close,
        step: function (dir) { show(state.index + dir); },
        trapTab: trapTab,
        closeBtn: closeBtn,
        root: root
      };
    })();

    function openLightbox(n, trigger) { lightbox.open(n, trigger); }
    function lbStep(dir) { lightbox.step(dir); }

    document.addEventListener("keydown", function (ev) {
      if (!lightbox.isOpen()) return;
      if (ev.key === "Escape") {
        ev.preventDefault();
        lightbox.close();
      } else if (ev.key === "ArrowLeft") {
        ev.preventDefault();
        lbStep(-1);
      } else if (ev.key === "ArrowRight") {
        ev.preventDefault();
        lbStep(1);
      } else if (ev.key === "Tab") {
        lightbox.trapTab(ev);
      }
    });

    updateToggle();
    goTo(0, false);
    start();

    return {
      next: next,
      prev: prev,
      current: current,
      lightbox: lightbox,
      stop: stop
    };
  }

  function initLandingGamepad(tour) {
    var G = window.PlayOSGamepad;
    var indicator = document.querySelector("[data-gamepad-status]");
    if (!G || !G.available || !G.available()) return;

    var controller = G.create();
    controller.onConnection(function (connected) {
      if (indicator) indicator.hidden = !connected;
    });
    controller.onAction(function (action) {
      if (tour && tour.lightbox && tour.lightbox.isOpen()) {
        if (action === "back") { tour.lightbox.close(); return; }
        if (action === "left" || action === "lb") { tour.lightbox.step(-1); return; }
        if (action === "right" || action === "rb") { tour.lightbox.step(1); return; }
        if (action === "accept") { activateFocused(); return; }
        return;
      }
      if (action === "accept") {
        if (!activateFocused()) scrollToSection("today");
        return;
      }
      if (action === "back") {
        openGithub();
        return;
      }
      if (action === "up") { stepSection(-1); return; }
      if (action === "down") { stepSection(1); return; }
      if ((action === "left" || action === "lb") && tour) { tour.prev(); return; }
      if ((action === "right" || action === "rb") && tour) { tour.next(); return; }
    });
    controller.start();
  }

  function boot() {
    if (!document.getElementById("screenshot-carousel")) return;
    var tour = initTour();
    initLandingGamepad(tour);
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
