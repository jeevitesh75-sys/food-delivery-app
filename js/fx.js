/* ============================================================
   ELURU FOODS — Motion layer (load in <head>, no defer)
   1. Eluru Foods intro (once per app open / session)
   2. Smooth page wipe between pages
   3. Scroll-reveal for cards + tap feedback + add-to-cart fly
   ============================================================ */
(function () {
  if (window.__eluruFx) return;
  window.__eluruFx = true;

  var root = document.documentElement;
  var reduce = false;
  try { reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (e) {}
  function ss(k, v) {
    try { if (v === undefined) return sessionStorage.getItem(k); if (v === null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, v); } catch (e) {}
    return null;
  }

  var splashActive = false;

  /* ───────────── 1. ELURU FOODS INTRO ───────────── */
  function playSplash() {
    splashActive = true;
    var el = document.createElement("div");
    el.id = "fx-splash";
    el.setAttribute("aria-hidden", "true");
    var letters = "ELURU FOODS".split("").map(function (c, i) {
      return c === " " ? '<span class="gap"></span>' : '<span style="--i:' + i + '">' + c + "</span>";
    }).join("");
    el.innerHTML =
      '<div class="fxs-rays"></div>' +
      '<canvas class="fxs-fx"></canvas>' +
      '<div class="fxs-stage">' +
        '<div class="fxs-halo"></div>' +
        '<div class="fxs-orbit"><span>🍔</span><span>🍕</span><span>🍛</span><span>🍟</span></div>' +
        '<svg class="fxs-logo" viewBox="0 0 120 120" aria-hidden="true">' +
          '<circle cx="60" cy="60" r="57" fill="#fff"/>' +
          '<circle class="fxs-ring" cx="60" cy="60" r="42" fill="none" stroke="#bfe6cf" stroke-width="5"/>' +
          '<g transform="translate(60 60) scale(.62) translate(-300 -188)">' +
            '<path class="fxs-cut" d="M255 138v100M243 138v40a12 12 0 0 0 24 0v-40M340 138c-19 12-28 31-28 52h28v48" fill="none" stroke="#249B55" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/>' +
          '</g>' +
        '</svg>' +
      '</div>' +
      '<div class="fxs-name" aria-label="Eluru Foods">' + letters + '</div>' +
      '<div class="fxs-tag">Fresh · Fast · Fearless</div>' +
      '<div class="fxs-flash"></div>' +
      '<div class="fxs-skip">Tap to skip</div>';
    root.appendChild(el);

    // embers
    var cv = el.querySelector("canvas"), ctx = cv.getContext("2d"), parts = [], raf = 0, W = 0, H = 0, dpr = Math.min(window.devicePixelRatio || 1, 2);
    function size() { W = cv.width = innerWidth * dpr; H = cv.height = innerHeight * dpr; }
    size();
    for (var i = 0; i < (reduce ? 0 : 70); i++) {
      parts.push({ x: Math.random() * W, y: H * (0.5 + Math.random() * 0.6), r: (0.6 + Math.random() * 2.2) * dpr,
        vy: (0.25 + Math.random() * 0.9) * dpr, vx: (Math.random() - 0.5) * 0.4 * dpr, a: 0.2 + Math.random() * 0.7, p: Math.random() * 6.28 });
    }
    function tick() {
      ctx.clearRect(0, 0, W, H);
      for (var j = 0; j < parts.length; j++) {
        var p = parts[j];
        p.y -= p.vy; p.p += 0.03; p.x += p.vx + Math.sin(p.p) * 0.3 * dpr;
        if (p.y < -10) { p.y = H + 10; p.x = Math.random() * W; }
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.283);
        ctx.fillStyle = "rgba(255,244,200," + (p.a * (0.5 + 0.5 * Math.sin(p.p * 2))) + ")";
        ctx.shadowColor = "rgba(255,255,255,0.9)"; ctx.shadowBlur = 8 * dpr;
        ctx.fill();
      }
      raf = requestAnimationFrame(tick);
    }
    if (parts.length) tick();

    var done = false, timers = [];
    function later(fn, ms) { timers.push(setTimeout(fn, ms)); }

    function finish() {
      if (done) return; done = true;
      timers.forEach(clearTimeout);
      el.classList.add("fxs-flashing");
      // iris reveal: the app opens up from the centre of the poster
      var cx = "50%", cy = "46%", maxR = Math.hypot(innerWidth, innerHeight) * 0.75, t0 = 0, dur = reduce ? 1 : 950;
      function iris(ts) {
        if (!t0) t0 = ts;
        var k = Math.min(1, (ts - t0) / dur), e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2, r = e * maxR;
        var m = "radial-gradient(circle at " + cx + " " + cy + ", transparent " + r + "px, #000 " + (r + 70) + "px)";
        el.style.webkitMaskImage = m; el.style.maskImage = m;
        if (k < 1) requestAnimationFrame(iris);
        else { cancelAnimationFrame(raf); el.remove(); splashActive = false; root.classList.add("fx-splash-done"); document.dispatchEvent(new Event("fx:splash-end")); }
      }
      later(function () { requestAnimationFrame(iris); }, reduce ? 0 : 260);
      timers = [];
    }

    el.addEventListener("click", finish);
    var total = reduce ? 900 : 3300;
    later(finish, total);
    window.addEventListener("resize", size);
  }

  /* ───────────── 2. PAGE WIPE ───────────── */
  var wipe = document.createElement("div");
  wipe.id = "fx-wipe";
  wipe.innerHTML = '<div class="fxw-dots"><i></i><i></i><i></i></div>';
  root.appendChild(wipe);
  var bar = document.createElement("div");
  bar.id = "fx-bar";
  root.appendChild(bar);

  var fromWipe = ss("fxNav") === "1";
  ss("fxNav", null);
  var first = ss("fxSplash") !== "1";

  if (first) { ss("fxSplash", "1"); playSplash(); }
  else if (fromWipe) { wipe.classList.add("fxw-start"); }

  if (!first) root.classList.add("fx-page-in");
  function revealPage() {
    if (wipe.classList.contains("fxw-start")) {
      requestAnimationFrame(function () {
        wipe.classList.remove("fxw-start");
        wipe.classList.add("fxw-reveal");
        setTimeout(function () { wipe.className = ""; }, 800);
      });
    }
    setTimeout(function () { root.classList.remove("fx-page-in"); }, 1000);
  }
  function onReady() {
    bar.style.width = "100%"; setTimeout(function () { bar.style.opacity = "0"; }, 350);
    setTimeout(revealPage, fromWipe ? 120 : 0);
  }
  bar.style.width = "35%";
  if (document.readyState === "complete") onReady(); else window.addEventListener("load", onReady);
  setTimeout(function () { if (bar.style.opacity !== "0") { bar.style.width = "100%"; bar.style.opacity = "0"; } if (wipe.classList.contains("fxw-start")) revealPage(); }, 3500);

  var leaving = false;
  function go(url) {
    if (leaving) return; leaving = true;
    if (reduce) { location.href = url; return; }
    ss("fxNav", "1");
    wipe.className = "fxw-cover";
    bar.style.opacity = "1"; bar.style.width = "70%";
    setTimeout(function () { location.href = url; }, 360);
    setTimeout(function () { leaving = false; }, 4000);
  }
  window.fxGo = go;

  document.addEventListener("click", function (e) {
    if (e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    var a = e.target.closest && e.target.closest("a[href]");
    if (!a || splashActive) return;
    var href = a.getAttribute("href") || "";
    if (!href || href.charAt(0) === "#" || /^(mailto:|tel:|javascript:|sms:|whatsapp:)/i.test(href)) return;
    if (a.target && a.target !== "_self") return;
    if (a.hasAttribute("download")) return;
    var u; try { u = new URL(a.href, location.href); } catch (err) { return; }
    if (u.origin !== location.origin) return;
    if (u.pathname === location.pathname && u.search === location.search) return;
    e.preventDefault();
    go(u.href);
  }, true);

  window.addEventListener("pageshow", function (ev) {
    if (ev.persisted) { leaving = false; wipe.className = ""; bar.style.opacity = "0"; }
  });

  /* ───────────── 3. SCROLL REVEAL ───────────── */
  var SEL = ".res-card, .card, .food-card, .discover-card, .section-head-row, .order-card, .cart-item";
  var io = null, pending = 0;
  function visible(el) { el.classList.add("fx-visible"); }
  function track(el) {
    if (el.__fx) return; el.__fx = 1;
    el.classList.add("fx-reveal");
    var idx = pending++;
    el.style.setProperty("--fx-d", Math.min(idx % 8, 7) * 55 + "ms");
    if (io) io.observe(el); else visible(el);
    requestAnimationFrame(function () { pending = 0; });
  }
  function scan(node) {
    if (node.nodeType !== 1) return;
    if (node.matches && node.matches(SEL)) track(node);
    if (node.querySelectorAll) node.querySelectorAll(SEL).forEach(track);
  }
  function startReveal() {
    if (reduce) return;
    try {
      io = new IntersectionObserver(function (entries) {
        entries.forEach(function (en) { if (en.isIntersecting) { visible(en.target); io.unobserve(en.target); } });
      }, { threshold: 0.08, rootMargin: "0px 0px -4% 0px" });
    } catch (e) { io = null; }
    scan(document.body);
    new MutationObserver(function (muts) { muts.forEach(function (m) { m.addedNodes.forEach(scan); }); })
      .observe(document.body, { childList: true, subtree: true });
    // safety net: never leave anything invisible
    setTimeout(function () { document.querySelectorAll(".fx-reveal:not(.fx-visible)").forEach(function (n) {
      var r = n.getBoundingClientRect(); if (r.top < innerHeight * 1.3) visible(n); }); }, 3000);
  }
  if (document.body) startReveal(); else document.addEventListener("DOMContentLoaded", startReveal);

  /* ───────────── tap ripple + add-to-cart fly ───────────── */
  document.addEventListener("pointerdown", function (e) {
    var t = e.target.closest && e.target.closest("[data-fx-ripple]");
    if (!t) return;
    var r = t.getBoundingClientRect(), s = Math.max(r.width, r.height) * 2.2, d = document.createElement("span");
    d.className = "fx-ripple";
    d.style.cssText = "width:" + s + "px;height:" + s + "px;left:" + (e.clientX - r.left - s / 2) + "px;top:" + (e.clientY - r.top - s / 2) + "px";
    if (getComputedStyle(t).position === "static") t.style.position = "relative";
    t.style.overflow = t.style.overflow || "hidden";
    t.appendChild(d); setTimeout(function () { d.remove(); }, 650);
  }, { passive: true });

  var FOODS = ["🍔", "🍕", "🍛", "🍟", "🌮", "🍗", "🍜", "🥗"];
  window.fxFly = function (fromEl) {
    if (reduce || !fromEl) return;
    var to = document.querySelector('#bottom-nav [href="cart.html"], .nav-item[href="cart.html"]');
    var a = fromEl.getBoundingClientRect();
    var b = to ? to.getBoundingClientRect() : { left: innerWidth - 50, top: innerHeight - 40, width: 0, height: 0 };
    var n = document.createElement("div");
    n.className = "fx-fly"; n.textContent = FOODS[Math.floor(Math.random() * FOODS.length)];
    n.style.left = a.left + a.width / 2 - 13 + "px"; n.style.top = a.top + a.height / 2 - 13 + "px";
    document.body.appendChild(n);
    var dx = b.left + b.width / 2 - (a.left + a.width / 2), dy = b.top + b.height / 2 - (a.top + a.height / 2);
    var anim = n.animate([
      { transform: "translate(0,0) scale(1)", opacity: 1 },
      { transform: "translate(" + dx * 0.5 + "px," + (dy * 0.5 - 90) + "px) scale(1.5) rotate(120deg)", opacity: 1, offset: 0.5 },
      { transform: "translate(" + dx + "px," + dy + "px) scale(0.3) rotate(300deg)", opacity: 0.2 }
    ], { duration: 750, easing: "cubic-bezier(.5,0,.6,1)" });
    anim.onfinish = function () {
      n.remove();
      if (to) { to.animate([{ transform: "scale(1)" }, { transform: "scale(1.35)" }, { transform: "scale(1)" }], { duration: 350, easing: "ease-out" }); }
    };
  };
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest(".add-btn-kintsugi, .qty-box button:last-child");
    if (b) window.fxFly(b);
  }, true);
})();
