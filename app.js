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
  /* Layout is measured once and again only when the page changes size; scrolling then only does
     arithmetic and writes styles, never reads layout, so every frame stays cheap. */
  var measurers = [], mq0 = false;
  var onMeasure = function (fn) { measurers.push(fn); fn(); };
  var remeasure = function () { if (mq0) return; mq0 = true; requestAnimationFrame(function () { mq0 = false; measurers.forEach(function (fn) { fn(); }); }); };
  addEventListener("resize", remeasure); addEventListener("load", remeasure);
  if (window.ResizeObserver) document.addEventListener("DOMContentLoaded", function () { new ResizeObserver(remeasure).observe(document.body); });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(remeasure);
  var docH = 0; onMeasure(function () { docH = document.documentElement.scrollHeight; });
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
  /* hidden way in for the owner: tap the header logo 5 times in quick succession */
  var logo = $(".site-head .brand-link");
  if (logo) {
    var taps = 0, lastTap = 0, navT = null, home = logo.getAttribute("href") || "";
    logo.addEventListener("click", function (e) {
      var t = Date.now(); taps = t - lastTap < 800 ? taps + 1 : 1; lastTap = t;
      if (taps >= 5) { e.preventDefault(); clearTimeout(navT); taps = 0; location.href = "admin.html"; return; }
      if (home.charAt(0) === "#") return;               // home page: the logo just scrolls to the top
      e.preventDefault(); clearTimeout(navT);            // other pages: go home unless more taps follow
      navT = setTimeout(function () { if (Date.now() - lastTap >= 600) location.href = home; }, 650);
    });
  }
  /* office map: directions link, and Google Maps loads only when the preview is tapped */
  var mq = encodeURIComponent(S.mapsQuery || ("Regency Properties, " + (S.address || "Sector 20, Ulwe, Navi Mumbai")));
  $$("[data-directions]").forEach(function (a) { a.href = "https://www.google.com/maps/dir/?api=1&destination=" + mq; });
  $$("[data-maplink]").forEach(function (a) { a.href = S.mapsLink || "https://www.google.com/maps/search/?api=1&query=" + mq; });
  $$("[data-map-load]").forEach(function (b) {
    b.addEventListener("click", function () {
      var f = document.createElement("iframe");
      f.src = "https://www.google.com/maps?q=" + mq + "&z=17&output=embed";
      f.title = "Regency Properties office on Google Maps"; f.loading = "lazy"; f.referrerPolicy = "no-referrer-when-downgrade";
      f.setAttribute("allowfullscreen", "");
      b.replaceWith(f);
    }, { once: true });
  });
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

  /* ---------- 3. Offers and countdowns ----------
     Every course or webinar is one offer: a title, prices, a fixed end date and time (IST), and two
     payment links (one at the offer price, one at the regular price). The owner keeps them in a Google
     Sheet published as CSV (config.js: offersSheet), which the site reads on every visit; without it the
     offers in config.js are used. Deadlines are fixed dates and are never stored in the browser, so
     refreshing, switching browsers or changing the phone clock cannot reset a timer. */
  var pad = function (n) { return String(n).padStart(2, "0"); };
  function inr(n) { return "₹" + Number(n).toLocaleString("en-IN"); }
  var arrow = ' <span class="arr" aria-hidden="true">→</span>';
  var IST = 330 * 60000;
  function parseWhen(v) {
    var s = String(v == null ? "" : v).trim(); if (!s) return NaN;
    // 31/12/2026 23:59, 31-12-2026 11:59 pm, 31/12/2026 (end of day): read as IST
    var m = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})(?:[ T,]+(\d{1,2})(?::(\d{2}))?(?::\d{2})?\s*(am|pm)?)?$/i);
    if (m) {
      var h = m[4] != null ? +m[4] : 23, mi = m[5] != null ? +m[5] : (m[4] != null ? 0 : 59), ap = (m[6] || "").toLowerCase();
      if (ap === "pm" && h < 12) h += 12; if (ap === "am" && h === 12) h = 0;
      return Date.UTC(+m[3], +m[2] - 1, +m[1], h, mi) - IST;
    }
    // 2026-12-31 23:59 without a zone: IST; with a zone (…+05:30): as written
    var p = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{1,2}):(\d{2}))?(?::\d{2})?$/);
    if (p) return Date.UTC(+p[1], +p[2] - 1, +p[3], p[4] != null ? +p[4] : 23, p[5] != null ? +p[5] : 59) - IST;
    return new Date(s).getTime();
  }
  var num = function (v) { var n = parseFloat(String(v == null ? "" : v).replace(/[^\d.]/g, "")); return isNaN(n) ? 0 : n; };
  var yes = function (v) { return !/^(no|n|false|0|hide|hidden|off)$/i.test(String(v == null ? "" : v).trim()); };
  var slug = function (s) { return String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "offer"; };
  function normalise(o, i) {
    return {
      id: slug(o.id || o.title || "offer-" + (i + 1)), title: String(o.title || "").trim() || "Course", type: String(o.type || "").trim() || "Course",
      details: String(o.details || "").trim(), mrp: num(o.mrp), price: num(o.price), ends: parseWhen(o.ends),
      offerLink: String(o.offerLink || "").trim(), regularLink: String(o.regularLink || "").trim(),
      close: /clos|stop|hide/i.test(o.afterEnd || ""), show: o.show === false ? false : yes(o.show),
      includes: Array.isArray(o.includes) ? o.includes.filter(Boolean) : [], video: String(o.video || ""), thumb: String(o.thumbUrl || "")
    };
  }
  function parseCSV(text) {
    var rows = [], row = [], cell = "", q = false;
    for (var i = 0; i < text.length; i++) {
      var c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
      else if (c === '"') q = true;
      else if (c === ",") { row.push(cell); cell = ""; }
      else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(cell); rows.push(row); row = []; cell = ""; }
      else cell += c;
    }
    if (cell || row.length) { row.push(cell); rows.push(row); }
    return rows.filter(function (r) { return r.some(function (x) { return String(x).trim(); }); });
  }
  function fromSheet(text) {
    var rows = parseCSV(text); if (rows.length < 2) return [];
    var keys = rows[0].map(function (h) {
      h = String(h).toLowerCase();
      if (/link|url|checkout/.test(h)) return /regular|normal|full/.test(h) ? "regularLink" : "offerLink";
      if (/after/.test(h)) return "afterEnd";
      if (/end|deadline|till|until/.test(h)) return "ends";
      if (/regular|mrp|normal|full/.test(h)) return "mrp";
      if (/price|fee|amount/.test(h)) return "price";
      if (/title|name/.test(h)) return "title";
      if (/type|kind/.test(h)) return "type";
      if (/detail|descr|about/.test(h)) return "details";
      if (/show|active|visible|live/.test(h)) return "show";
      if (/^\s*(id|code|slug)/.test(h)) return "id";
      return "";
    });
    return rows.slice(1).map(function (r) { var o = {}; keys.forEach(function (k, i) { if (k) o[k] = r[i]; }); return o; })
      .filter(function (o) { return o.title || o.price; });
  }
  var defaults = S.offers && S.offers.length ? S.offers : [{
    id: "course", title: S.course, type: "Course", mrp: S.mrp, price: S.price, ends: S.offerEnds,
    offerLink: S.checkoutUrl, regularLink: S.regularCheckoutUrl || "", afterEnd: "regular"
  }];

  var offers = [], featured = null, pageOffer = null, isPay = !!$("#payBtn"), wasLive = {};
  function choose() {
    var vis = offers.filter(function (o) { return o.show; });
    var live = vis.filter(function (o) { return o.ends > now(); }).sort(function (a, b) { return a.ends - b.ends; });
    featured = live[0] || vis[0] || offers[0] || null;
    var want = new URLSearchParams(location.search).get("offer");
    pageOffer = (want && offers.filter(function (o) { return o.id === slug(want); })[0]) || featured;
  }
  function endsText(o) {
    return isNaN(o.ends) ? "" : new Date(o.ends).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "long", year: "numeric", hour: "numeric", minute: "2-digit" }) + " IST";
  }
  function setPrice(o, live) {
    var pay = $("#payBtn");
    if (!pay || !o) return;
    var p = live ? o.price : o.mrp || o.price, deal = live && o.mrp > o.price;
    $("#mrp").textContent = deal ? inr(o.mrp) : "";
    $("#price").textContent = !live && o.close ? "—" : inr(p);
    $("#total").textContent = !live && o.close ? "—" : inr(p);
    $("#save").textContent = deal ? "Offer · you save " + inr(o.mrp - o.price) : "";
    var feeLabel = $(".card .line span"); if (feeLabel) feeLabel.textContent = o.type + " fee";
    // the button always charges what the page shows: the offer link while the timer runs, the regular link after
    var link = live ? o.offerLink : (o.close ? "" : o.regularLink);
    if (link) { pay.href = link; pay.innerHTML = "Proceed to pay " + inr(p) + arrow; }
    else {
      pay.href = waBase + encodeURIComponent("Hello, I would like to enrol in " + o.title + ".");
      pay.innerHTML = (!live && o.close ? "Enrolment closed · ask on WhatsApp" : "Enrol on WhatsApp") + arrow;
    }
  }
  var ytId = function (u) { var m = String(u || "").match(/(?:youtu\.be\/|v=|embed\/|shorts\/|live\/)([\w-]{11})/); return m ? m[1] : ""; };
  var picOf = function (o) { return o.thumb || (ytId(o.video) ? "https://i.ytimg.com/vi/" + ytId(o.video) + "/hqdefault.jpg" : ""); };
  function renderMedia(o) {
    // pay page: the offer's picture (plays its video when tapped) and what's included
    var box = $("#ofrMedia"), inc = $("#ofrInc");
    if (box) {
      var pic = picOf(o), vid = ytId(o.video);
      box.hidden = !pic;
      box.innerHTML = pic ? '<button type="button" class="ofr-pic"' + (vid ? "" : " disabled") + ' aria-label="' + (vid ? "Play the video" : esc(o.title)) + '"><img src="' + esc(pic) + '" alt="" loading="lazy">' + (vid ? '<span class="ofr-play" aria-hidden="true"></span>' : "") + "</button>" : "";
      var b = $(".ofr-pic", box);
      if (b && vid) b.addEventListener("click", function () {
        var f = document.createElement("iframe");
        f.src = "https://www.youtube-nocookie.com/embed/" + vid + "?autoplay=1&rel=0&playsinline=1";
        f.allow = "autoplay; encrypted-media; picture-in-picture; fullscreen"; f.title = o.title; f.setAttribute("allowfullscreen", "");
        b.replaceWith(f);
      }, { once: true });
    }
    if (inc) { inc.hidden = !o.includes.length; inc.innerHTML = o.includes.map(function (x) { return "<li>" + esc(x) + "</li>"; }).join(""); }
  }
  function renderList() {
    var box = $("#offers"); if (!box) return;
    var vis = offers.filter(function (o) { return o.show && !(o.close && !(o.ends > now())); });
    if (vis.length < 2) { box.hidden = true; return; }        // one offer: the course section already shows it
    box.hidden = false;
    box.innerHTML = '<p class="label">Upcoming courses and webinars</p><div class="offer-grid">' + vis.map(function (o) {
      var live = o.ends > now(), deal = live && o.mrp > o.price;
      var pic = picOf(o);
      return '<a class="offer-card" href="pay.html?offer=' + encodeURIComponent(o.id) + '">' + (pic ? '<span class="oc-pic"><img src="' + esc(pic) + '" alt="" loading="lazy"></span>' : "") + '<span class="label">' + esc(o.type) + '</span><h3>' + esc(o.title) + '</h3>' +
        (o.details ? '<p class="muted">' + esc(o.details) + '</p>' : "") +
        '<span class="op num">' + (deal ? "<s>" + inr(o.mrp) + "</s> " : "") + inr(live ? o.price : o.mrp || o.price) + '</span>' +
        (live ? '<span class="ocd">Offer ends in <b class="num" data-ocd="' + esc(o.id) + '">--</b></span>' : '<span class="ocd">Regular fee</span>') +
        '<span class="ulink">View and enrol' + arrow + '</span></a>';
    }).join("") + "</div>";
  }
  function apply() {
    choose();
    var o = isPay ? pageOffer : featured; if (!o) return;
    $$("[data-course]").forEach(function (el) { el.textContent = o.title; });
    $$('a[href="pay.html"]').forEach(function (a) { a.href = "pay.html?offer=" + encodeURIComponent(featured.id); });
    var ann = $(".announce .long"); if (ann && featured) ann.textContent = featured.type + " · " + featured.title;
    var ends = $("[data-cd-ends]"); if (ends) ends.textContent = endsText(o) ? "Valid until " + endsText(o) : "";
    $$("[data-cd-over]").forEach(function (el) { el.setAttribute("data-cd-over", o.close ? "Enrolment for this offer has closed." : "The offer has concluded. The regular fee applies."); });
    renderList();
    if (isPay) renderMedia(o);
    wasLive = {};
    tick();
    if (!timer) timer = setInterval(tick, 1000);
  }
  var timer = null;
  function parts(left) {
    var t = Math.max(0, Math.floor(left / 1000));
    return { d: Math.floor(t / 86400), h: Math.floor(t % 86400 / 3600), m: Math.floor(t % 3600 / 60), s: t % 60 };
  }
  function tick() {
    var o = isPay ? pageOffer : featured; if (!o) return;
    var left = o.ends - now(), live = left > 0;
    if (wasLive[o.id] !== live) {
      wasLive[o.id] = live;
      document.body.classList.toggle("offer-over", !live);
      if (!live) {
        document.body.classList.remove("has-announce");
        $$("[data-cd-over]").forEach(function (el) { el.textContent = el.getAttribute("data-cd-over"); });
      }
      setPrice(o, live);
    }
    if (live) {
      var q = parts(left), compact = (q.d ? q.d + "d " : "") + pad(q.h) + ":" + pad(q.m) + ":" + pad(q.s);
      $$("[data-cd]").forEach(function (el) { el.textContent = compact; });
      $$("[data-cd-part]").forEach(function (el) { el.textContent = pad(q[el.getAttribute("data-cd-part")]); });
    }
    $$("[data-ocd]").forEach(function (el) {
      var x = offers.filter(function (y) { return y.id === el.getAttribute("data-ocd"); })[0]; if (!x) return;
      var l = x.ends - now(); if (l <= 0) { renderList(); return; }
      var r = parts(l); el.textContent = (r.d ? r.d + "d " : "") + pad(r.h) + ":" + pad(r.m) + ":" + pad(r.s);
    });
  }
  offers = defaults.map(normalise);
  if (S.offersApi) {
    // courses and webinars the owner adds on his private page (admin.html)
    var fin = false, take = function (list) { if (fin) return; fin = true; if (list && list.length) offers = list.map(normalise); apply(); };
    setTimeout(function () { take(null); }, 3500);
    fetch(S.offersApi.replace(/\/+$/, "") + "/offers").then(function (r) { if (!r.ok) throw 0; return r.json(); }).then(function (d) {
      var list = (d.offers || []).map(function (o) { o.thumbUrl = o.thumb ? d.img + o.thumb : ""; return o; });
      if (fin && list.length) { offers = list.map(normalise); apply(); } else take(list);
    }).catch(function () { take(null); });
  } else if (S.offersSheet) {
    // the owner's sheet; if it can't be reached in time, the offers in config.js stand in
    var done = false, use = function (list) { if (done) return; done = true; if (list && list.length) offers = list.map(normalise); apply(); };
    setTimeout(function () { use(null); }, 3500);
    fetch(S.offersSheet + (S.offersSheet.indexOf("?") < 0 ? "?" : "&") + "t=" + Math.floor(Date.now() / 60000), { cache: "no-store" })
      .then(function (r) { if (!r.ok) throw 0; return r.text(); })
      .then(function (t) { var list = fromSheet(t); if (done && list.length) { offers = list.map(normalise); apply(); } else use(list); })
      .catch(function () { use(null); });
  } else apply();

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
    onMeasure(function () { measureHero(); heroOn(); });
    addEventListener("scroll", function () { if (!heroQ) { heroQ = true; requestAnimationFrame(heroOn); } }, { passive: true }); heroOn();
  }

  /* ---------- 6b. WhatsApp nudge: appears once per visit after reading half the page ---------- */
  var nudge = $("#nudge");
  if (nudge && !mem.get("rp-nudge")) {
    var shown = false;
    var check = function () {
      if (shown) return;
      var h = docH - innerHeight;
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
    var topWas = null;
    var atTop = function () { var t = scrollY < innerHeight * .7; if (t !== topWas) { document.documentElement.classList.toggle("at-top", t); topWas = t; } };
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
    var jQ = false, jT = 0, jHt = 0, jIn = null, jK = -1, jPs = "";
    onMeasure(function () { var r = journey.getBoundingClientRect(); jT = r.top + scrollY; jHt = r.height; });
    var jUpdate = function () {
      jQ = false; picsOn();
      var top = jT - scrollY, vh = innerHeight, span = jHt - vh;
      var jp = span > 0 ? Math.max(0, Math.min(1, -top / span)) : 0;
      var inside = top < vh * .35 && top + jHt > vh * .65;
      if (inside !== jIn) { document.documentElement.classList.toggle("journey-on", inside); jIn = inside; }
      var ps = jp.toFixed(3); if (jbar && ps !== jPs) { jbar.style.setProperty("--jp", ps); jPs = ps; }
      var k = jp < .28 ? 0 : jp < .55 ? 1 : 2;
      if (k !== jK) { steps.forEach(function (s, i) { s.classList.toggle("on", i === k); }); jK = k; }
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

  var ticking = false, solid = null, scrubG = [], parG = [];
  onMeasure(function () {
    var y = scrollY;
    scrubG = scrub.map(function (s) { var r = s.getBoundingClientRect(); return { el: s, t: r.top + y, h: r.height, p: "", x: "" }; });
    parG = par.map(function (el) { var r = el.parentNode.getBoundingClientRect(); return { el: el, t: r.top + y, h: r.height, k: parseFloat(el.getAttribute("data-par")) || .08, v: "" }; });
  });
  function frame() {
    ticking = false;
    var y = scrollY, vh = innerHeight, h = docH - vh;
    if (bar) bar.style.transform = "scaleX(" + (h > 0 ? Math.min(1, y / h) : 0).toFixed(4) + ")";
    var sd = y > 40; if (head && sd !== solid) { head.classList.toggle("solid", sd); solid = sd; }
    driveMap(h > 0 ? Math.min(1, y / h) : 0, vh);
    if (reduce) return;
    scrubG.forEach(function (g) {
      var top = g.t - y;
      if (top + g.h < -vh * .2 || top > vh * 1.2) return;
      var p = Math.max(0, Math.min(1, (vh - top) / (vh + g.h))).toFixed(4), x = Math.max(0, Math.min(1, -top / Math.max(1, g.h))).toFixed(4);
      if (p !== g.p) { g.el.style.setProperty("--p", p); g.p = p; }
      if (x !== g.x) { g.el.style.setProperty("--x", x); g.x = x; }
    });
    parG.forEach(function (g) {
      var top = g.t - y;
      if (top + g.h < 0 || top > vh) return;
      var v = "0 " + ((top + g.h / 2 - vh / 2) * -g.k).toFixed(1) + "px";
      if (v !== g.v) { g.el.style.translate = v; g.v = v; }
    });
  }
  addEventListener("scroll", function () { if (!ticking) { ticking = true; requestAnimationFrame(frame); } }, { passive: true });
  addEventListener("resize", frame);
  frame();
})();
