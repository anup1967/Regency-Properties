/* =====================================================================
   Regency Properties — shared script for index.html and pay.html
   1. Trusted clock        5. Mobile drawer
   2. Config wiring        6. YouTube click-to-load facades
   3. Countdown            7. Scroll choreography
   4. Pay page pricing
   Everything reads from window.SITE (config.js).
   ===================================================================== */
(function () {
  "use strict";
  var S = window.SITE || {};
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var reduce = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  var esc = function (s) { return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };

  /* ---------- 1. Trusted clock ----------
     The deadline is a fixed date in config.js and is never stored in the browser,
     so refreshing or switching browsers cannot reset it. To defeat a changed
     device clock we read the real time from the web server's Date header. */
  var offset = 0;
  function now() { return Date.now() + offset; }
  try {
    var t0 = Date.now();
    fetch(location.href.split("#")[0], { method: "HEAD", cache: "no-store" }).then(function (r) {
      var d = r.headers.get("Date");
      if (!d) return;
      var diff = new Date(d).getTime() - (t0 + Date.now()) / 2;
      if (!isNaN(diff) && Math.abs(diff) > 5000) { offset = diff; tick(); } // header is accurate to 1 s
    }).catch(function () {});
  } catch (e) {}

  /* ---------- 2. Config wiring ---------- */
  var waBase = "https://wa.me/" + (S.whatsappChat || "") + "?text=";
  $$("[data-wa]").forEach(function (a) {
    var kind = a.getAttribute("data-wa");
    var msg = kind === "course" ? S.whatsappCourseMsg : kind === "pay" ? S.whatsappPayMsg : S.whatsappConsultMsg;
    a.href = waBase + encodeURIComponent(msg || "");
  });
  $$("[data-group]").forEach(function (a) { if (S.whatsappGroup) a.href = S.whatsappGroup; });
  $$("[data-phone]").forEach(function (a) {
    var p = (S.phones || [])[+a.getAttribute("data-phone")];
    if (!p) { a.hidden = true; return; }
    a.href = "tel:" + p.replace(/\s/g, "");
    if (!a.hasAttribute("data-keep")) a.textContent = p.replace(/^\+91\s*/, "");
  });
  $$("[data-email]").forEach(function (a) { if (S.email) { a.href = "mailto:" + S.email; a.innerHTML = ""; var p = S.email.split("@"); a.append(p[0], document.createElement("wbr"), "@" + p[1]); } });
  $$("[data-address]").forEach(function (el) { if (S.address) el.textContent = S.address; });
  $$("[data-youtube]").forEach(function (a) { if (S.youtube) a.href = S.youtube; });
  $$("[data-website]").forEach(function (a) { if (S.website) a.href = S.website; });
  $$("[data-checkout]").forEach(function (a) { a.href = S.checkoutUrl || "#"; });
  $$("[data-course]").forEach(function (el) { el.textContent = S.course || ""; });

  $$("[data-intent]").forEach(function (a) {
    var msg = (S.intents || {})[a.getAttribute("data-intent")] || S.whatsappConsultMsg || "";
    a.href = waBase + encodeURIComponent(msg);
  });

  /* Session memory for dismissals (never used for the countdown) */
  var mem = {
    get: function (k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } },
    set: function (k) { try { sessionStorage.setItem(k, "1"); } catch (e) {} }
  };

  /* Announcement strip */
  var ann = $("#announce");
  if (ann) {
    if (mem.get("rp-announce")) ann.remove();
    else {
      document.body.classList.add("has-announce");
      $(".announce-x", ann).addEventListener("click", function () {
        ann.remove(); document.body.classList.remove("has-announce"); mem.set("rp-announce");
      });
    }
  }

  /* ---------- 3. Countdown ---------- */
  var end = new Date(S.offerEnds).getTime();
  var pad = function (n) { return String(n).padStart(2, "0"); };
  var endsEl = $("[data-cd-ends]");
  if (endsEl && !isNaN(end)) {
    endsEl.textContent = "Valid until " + new Date(end).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "long", year: "numeric", hour: "numeric", minute: "2-digit" }) + " IST";
  }
  var timer = null, expired = false;
  function tick() {
    var left = end - now();
    if (!(left > 0)) {
      if (!expired) {
        expired = true;
        document.body.classList.add("offer-over");
        document.body.classList.remove("has-announce");
        $$("[data-cd-over]").forEach(function (el) { el.textContent = el.getAttribute("data-cd-over"); });
        setPrice(false);
      }
      if (timer) clearInterval(timer);
      return;
    }
    var t = Math.floor(left / 1000), d = Math.floor(t / 86400), h = Math.floor(t % 86400 / 3600), m = Math.floor(t % 3600 / 60), s = t % 60;
    var compact = (d ? d + "d " : "") + pad(h) + ":" + pad(m) + ":" + pad(s);
    $$("[data-cd]").forEach(function (el) { el.textContent = compact; });
    var parts = { d: pad(d), h: pad(h), m: pad(m), s: pad(s) };
    $$("[data-cd-part]").forEach(function (el) { el.textContent = parts[el.getAttribute("data-cd-part")]; });
  }

  /* ---------- 4. Pay page pricing ---------- */
  function inr(n) { return "₹" + Number(n).toLocaleString("en-IN"); }
  function setPrice(live) {
    var pay = $("#payBtn");
    if (!pay) return;
    var p = live ? S.price : S.mrp;
    $("#mrp").textContent = live ? inr(S.mrp) : "";
    $("#price").textContent = inr(p);
    $("#total").textContent = inr(p);
    $("#save").textContent = live ? "Inaugural offer · you save " + inr(S.mrp - S.price) : "";
    pay.innerHTML = "Proceed to pay " + inr(p) + ' <span class="arr" aria-hidden="true">→</span>';
  }
  setPrice(true);
  if (!isNaN(end)) { tick(); timer = setInterval(tick, 1000); }

  /* ---------- 5. Mobile drawer ---------- */
  var btn = $(".menu-btn"), drawer = $("#drawer"), scrim = $(".scrim");
  if (btn && drawer) {
    var lastFocus = null;
    var focusables = function () { return $$('a[href],button:not([disabled])', drawer); };
    var openDrawer = function () {
      lastFocus = document.activeElement;
      drawer.hidden = false;
      requestAnimationFrame(function () { drawer.classList.add("open"); scrim.classList.add("open"); });
      btn.setAttribute("aria-expanded", "true");
      document.body.classList.add("locked");
      setTimeout(function () { var f = focusables()[0]; if (f) f.focus(); }, 60);
    };
    var closeDrawer = function (restore) {
      drawer.classList.remove("open"); scrim.classList.remove("open");
      btn.setAttribute("aria-expanded", "false");
      document.body.classList.remove("locked");
      setTimeout(function () { if (!drawer.classList.contains("open")) drawer.hidden = true; }, 560);
      if (restore !== false && lastFocus) lastFocus.focus();
    };
    btn.addEventListener("click", function () { drawer.classList.contains("open") ? closeDrawer() : openDrawer(); });
    scrim.addEventListener("click", function () { closeDrawer(); });
    $(".drawer-close", drawer).addEventListener("click", function () { closeDrawer(); });
    $$("a", drawer).forEach(function (a) { a.addEventListener("click", function () { closeDrawer(false); }); });
    document.addEventListener("keydown", function (e) {
      if (!drawer.classList.contains("open")) return;
      if (e.key === "Escape") { e.preventDefault(); closeDrawer(); return; }
      if (e.key === "Tab") { // keep focus inside the drawer
        var f = focusables(), first = f[0], last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    });
    addEventListener("resize", function () { if (innerWidth > 1080 && drawer.classList.contains("open")) closeDrawer(false); });
  }

  /* ---------- 6. YouTube click-to-load facades ---------- */
  var reel = $("#reel");
  if (reel && S.videos) {
    reel.innerHTML = S.videos.map(function (v, i) {
      var id = encodeURIComponent(v[0]), title = esc(v[1]), topic = esc(v[2] || "Real estate"), q = esc(v[3] || v[1]);
      return '<article class="rv side-in" data-d="' + i * 120 + '">' +
        '<button class="yt" type="button" data-yt="' + id + '" aria-label="Play video: ' + title + '">' +
        '<img src="https://i.ytimg.com/vi/' + id + '/hqdefault.jpg" alt="" loading="lazy" width="480" height="360" onerror="this.style.visibility=\'hidden\'">' +
        '<span class="chip topic">' + topic + '</span><span class="chip lang">Hindi</span>' +
        '<span class="play"><i aria-hidden="true">▶</i><em>Play here</em></span>' +
        '<span class="cap">Plays right here</span></button>' +
        '<p class="q">' + q + '</p>' +
        '<h3>' + title + '</h3>' +
        '<a class="ulink" href="https://www.youtube.com/watch?v=' + id + '">Watch on YouTube <span class="arr" aria-hidden="true">→</span></a></article>';
    }).join("");
    /* YouTube refuses to play embeds that arrive without a referrer (Error 153).
       We send one explicitly, and where a page cannot send one at all (a sandboxed
       preview with an opaque origin) we open the video on YouTube instead. */
    var canEmbed = location.protocol.indexOf("http") === 0 && location.origin && location.origin !== "null" &&
      !/claude\.ai|claudeusercontent|anthropic/.test(location.hostname);
    reel.addEventListener("click", function (e) {
      var b = e.target.closest(".yt");
      if (!b || b.querySelector("iframe")) return;
      var id = b.getAttribute("data-yt");
      if (!canEmbed) { window.open("https://www.youtube.com/watch?v=" + id, "_blank", "noopener"); return; }
      var f = document.createElement("iframe");
      f.src = "https://www.youtube.com/embed/" + id + "?autoplay=1&rel=0&playsinline=1&origin=" + encodeURIComponent(location.origin);
      f.title = (b.getAttribute("aria-label") || "Video").replace("Play video: ", "");
      f.setAttribute("referrerpolicy", "strict-origin-when-cross-origin");
      f.allow = "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share";
      f.allowFullscreen = true;
      b.innerHTML = ""; b.appendChild(f); b.removeAttribute("aria-label");
    });
    var step = function () { var a = $("article", reel); return a ? a.getBoundingClientRect().width + 24 : 300; };
    var prev = $("#prev"), next = $("#next");
    if (prev) prev.addEventListener("click", function () { reel.scrollBy({ left: -step(), behavior: reduce ? "auto" : "smooth" }); });
    if (next) next.addEventListener("click", function () { reel.scrollBy({ left: step(), behavior: reduce ? "auto" : "smooth" }); });
  }

  /* ---------- 6a. Hero finder: tabs + fields compose a WhatsApp message to Atish ---------- */
  var finder = $("#finder");
  if (finder) {
    var mode = "buy", bsel = finder.elements.budget;
    var fillBudget = function () {
      var list = (bsel.getAttribute(mode === "rent" ? "data-rent" : "data-buy") || "").split("|");
      bsel.innerHTML = list.map(function (o) { return "<option>" + o + "</option>"; }).join("");
      bsel.closest(".fld").hidden = mode === "sell";
    };
    $$(".finder-tabs button", finder).forEach(function (b) {
      b.addEventListener("click", function () {
        mode = b.getAttribute("data-mode");
        $$(".finder-tabs button", finder).forEach(function (x) { x.setAttribute("aria-selected", x === b ? "true" : "false"); });
        fillBudget();
      });
    });
    fillBudget();
    finder.addEventListener("submit", function (e) {
      e.preventDefault();
      var t = finder.elements.type.value.toLowerCase().replace("row house / villa", "row house or villa").replace("plot / land", "plot"), l = finder.elements.loc.value, bud = bsel.value;
      var art = /^[aeiou]/.test(t) ? "an " : "a ";
      var where = l.indexOf("Anywhere") === 0 ? "anywhere in Navi Mumbai" : "in " + l;
      var verb = { buy: "I am looking to buy " + art + t + " " + where, rent: "I am looking to rent " + art + t + " " + where,
                   sell: "I would like to sell my " + t + " " + where, invest: "I would like to invest in " + art + t + " " + where }[mode];
      var msg = "Hello Atish, " + verb + (mode !== "sell" && bud && bud !== "Any budget" ? ", budget " + bud : "") + ". Please guide me.";
      window.open(waBase + encodeURIComponent(msg), "_blank", "noopener");
    });
  }

  /* the 3D map comes forward while the hero is on screen */
  var heroEl = $(".hero");
  if (heroEl) {
    var heroH = 0, heroQ = false, wasOn = null;
    var measureHero = function () { heroH = heroEl.offsetTop + heroEl.offsetHeight; };
    var heroOn = function () {
      heroQ = false;
      var on = heroH - scrollY > innerHeight * .35;
      if (on !== wasOn) { document.documentElement.classList.toggle("hero-on", on); wasOn = on; }
    };
    measureHero(); addEventListener("resize", measureHero); addEventListener("load", measureHero);
    addEventListener("scroll", function () { if (!heroQ) { heroQ = true; requestAnimationFrame(heroOn); } }, { passive: true }); heroOn();
  }

  /* ---------- 6b. WhatsApp nudge: appears once per visit after reading half the page ---------- */
  var nudge = $("#nudge");
  if (nudge && !mem.get("rp-nudge")) {
    var shown = false;
    var check = function () {
      if (shown) return;
      var h = document.documentElement.scrollHeight - innerHeight;
      if (h > 0 && scrollY / h > 0.45 && !document.body.classList.contains("locked")) {
        shown = true; nudge.hidden = false;
        requestAnimationFrame(function () { nudge.classList.add("show"); });
        removeEventListener("scroll", check);
      }
    };
    var hideNudge = function () {
      nudge.classList.remove("show"); mem.set("rp-nudge");
      setTimeout(function () { nudge.hidden = true; }, 600);
    };
    // tuck the card away whenever the visitor is back at the top of the page
    var atTop = function () { document.documentElement.classList.toggle("at-top", scrollY < innerHeight * .7); };
    addEventListener("scroll", atTop, { passive: true }); atTop();
    $(".nudge-x", nudge).addEventListener("click", hideNudge);
    $("a", nudge).addEventListener("click", function () { mem.set("rp-nudge"); });
    addEventListener("scroll", check, { passive: true });
  }

  /* ---------- 6c. Background map: load once, then let scroll drive it ---------- */
  var mapBox = $("#mapbg"), map = null, svgLoaded = false;
  /* Flat SVG map: used only when the 3D map (map3d.js) cannot run */
  window.loadSvgMap = function () {
    if (!mapBox || svgLoaded) return; svgLoaded = true;
    fetch("assets/ulwe-map.svg").then(function (r) { return r.ok ? r.text() : ""; }).then(function (t) {
      if (!t) return;
      mapBox.innerHTML = t;
      var svg = $("svg", mapBox), route = $("#map-route", mapBox);
      var len = route ? route.getTotalLength() : 0;
      if (route) { route.style.strokeDasharray = len; route.style.strokeDashoffset = reduce ? 0 : len; }
      map = { svg: svg, route: route, len: len, labels: $$(".ml[data-at]", mapBox) };
      if (reduce) map.labels.forEach(function (l) { l.classList.add("on"); });
      frame();
    }).catch(function () {});
  };
  // if the 3D module never starts (no WebGL, blocked CDN), fall back after a moment
  if (!window.SITE_LITE) setTimeout(function () { if (!document.documentElement.classList.contains("map3d") && !window.map3dPending) window.loadSvgMap(); }, 3500);   // phones use pictures, no background map

  /* Journey section: highlight each step and bring the map forward */
  var journey = $("#journey");
  if (journey) {
    var steps = $$(".jstep", journey), jbar = $(".jbar", journey);
    // phones: a picture story instead of the 3D flight (pictures load only on phones)
    var pics = [];
    var picsOn = function () {   // the picture story runs only in the picture-based phone design
      if (pics.length || !document.documentElement.classList.contains("nofl")) return;
      pics = $$(".jpics i", journey);
      pics.forEach(function (p) { p.style.backgroundImage = "url(" + p.getAttribute("data-bg") + ")"; });
    };
    var jQ = false;
    var jUpdate = function () {
      jQ = false; picsOn();
      var r = journey.getBoundingClientRect(), span = r.height - innerHeight;
      var jp = span > 0 ? Math.max(0, Math.min(1, -r.top / span)) : 0;
      var inside = r.top < innerHeight * .35 && r.bottom > innerHeight * .65;
      document.documentElement.classList.toggle("journey-on", inside);
      if (jbar) jbar.style.setProperty("--jp", jp.toFixed(3));
      var k = jp < .28 ? 0 : jp < .55 ? 1 : 2;
      steps.forEach(function (s, i) { s.classList.toggle("on", i === k); });
      if (pics.length) {
        // each picture slowly pushes in and drifts while it is on screen, then crossfades to the next
        var seg = jp * 3;
        pics.forEach(function (p, i) {
          var local = Math.max(0, Math.min(1, seg - i));
          var op = i === 0 ? 1 : Math.max(0, Math.min(1, (seg - i + .18) / .36));
          p.style.opacity = op.toFixed(3);
          p.style.transform = "translate3d(" + (-3 * local).toFixed(2) + "%," + (-4 * local).toFixed(2) + "%,0) scale(" + (1.06 + .14 * local).toFixed(4) + ")";
        });
      }
    };
    var jOnScroll = function () { if (!jQ) { jQ = true; requestAnimationFrame(jUpdate); } };
    addEventListener("scroll", jOnScroll, { passive: true }); addEventListener("resize", jOnScroll); jUpdate();
    // phones: the hero picture drifts gently with the scroll
    var hw = window.SITE_LITE ? $(".hero-window") : null, hQ = false;   // (only styled in the picture design)
    if (hw) addEventListener("scroll", function () {
      if (hQ) return; hQ = true;
      requestAnimationFrame(function () { hQ = false; var y = Math.min(scrollY, innerHeight); hw.style.setProperty("--hp", (y / innerHeight).toFixed(3)); });
    }, { passive: true });
  }

  function driveMap(p, vh) {
    if (!map || reduce) return;
    var travel = Math.max(0, map.svg.getBoundingClientRect().height / (parseFloat(getComputedStyle(map.svg).getPropertyValue("--ms")) || 1.06) - vh);
    map.svg.style.setProperty("--my", (-travel * p * 0.85).toFixed(1) + "px");
    map.svg.style.setProperty("--ms", (1.06 - p * 0.06).toFixed(4));
    map.svg.style.setProperty("--mr", ((p - .5) * 2.4).toFixed(3) + "deg");
    if (map.route) map.route.style.strokeDashoffset = (map.len * (1 - Math.min(1, Math.max(0, (p - .15) / .35)))).toFixed(1);
    map.labels.forEach(function (l) { l.classList.toggle("on", p + .04 >= parseFloat(l.getAttribute("data-at"))); });
  }

  /* ---------- 7. Scroll choreography (transform and opacity only) ---------- */
  var bar = $(".progress i"), head = $(".site-head:not(.static)");
  var par = $$("[data-par]"), scrub = $$("[data-scrub]");

  function countUp(el) {
    var to = parseFloat(el.getAttribute("data-count")), from = parseFloat(el.getAttribute("data-from") || 0);
    var suf = el.getAttribute("data-suffix") || "", t0 = null;
    (function step(t) {
      if (!t0) t0 = t;
      var k = Math.min(1, (t - t0) / 1600), e = 1 - Math.pow(1 - k, 3);
      el.textContent = Math.round(from + (to - from) * e) + suf;
      if (k < 1) requestAnimationFrame(step);
    })(performance.now());
  }

  var targets = $$(".rv,.mask,.frame,.draw,.lift,[data-count]");
  if (reduce || !("IntersectionObserver" in window)) {
    targets.forEach(function (el) { el.classList.add("in"); });
  } else {
    $$("[data-count]").forEach(function (el) { el.textContent = (el.getAttribute("data-from") || 0) + (el.getAttribute("data-suffix") || ""); });
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (!e.isIntersecting) return;
        var el = e.target;
        setTimeout(function () { el.classList.add("in"); if (el.hasAttribute("data-count")) countUp(el); }, +el.getAttribute("data-d") || 0);
        io.unobserve(el);
      });
    }, { rootMargin: "0px 0px -8% 0px", threshold: 0.12 });
    targets.forEach(function (el) { io.observe(el); });
  }

  var ticking = false;
  function frame() {
    ticking = false;
    var y = scrollY, vh = innerHeight, h = document.documentElement.scrollHeight - vh;
    if (bar) bar.style.transform = "scaleX(" + (h > 0 ? Math.min(1, y / h) : 0) + ")";
    if (head) head.classList.toggle("solid", y > 40);
    driveMap(h > 0 ? Math.min(1, y / h) : 0, vh);
    if (reduce) return;
    scrub.forEach(function (s) {
      var r = s.getBoundingClientRect();
      if (r.bottom < -vh * .2 || r.top > vh * 1.2) return;
      s.style.setProperty("--p", Math.max(0, Math.min(1, (vh - r.top) / (vh + r.height))).toFixed(4));
      s.style.setProperty("--x", Math.max(0, Math.min(1, -r.top / Math.max(1, r.height))).toFixed(4));
    });
    par.forEach(function (el) {
      var r = el.parentNode.getBoundingClientRect();
      if (r.bottom < 0 || r.top > vh) return;
      el.style.translate = "0 " + ((r.top + r.height / 2 - vh / 2) * -(parseFloat(el.getAttribute("data-par")) || .08)).toFixed(1) + "px";
    });
  }
  addEventListener("scroll", function () { if (!ticking) { ticking = true; requestAnimationFrame(frame); } }, { passive: true });
  addEventListener("resize", frame);
  frame();
})();
