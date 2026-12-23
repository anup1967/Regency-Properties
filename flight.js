/* Phones: the 3D flight over Navi Mumbai, pre-rendered as frames and played back by scroll.
   Light on the phone (no 3D, no shaders): while you scroll, the page blends through mid-size AVIF
   frames; when you stop, the camera settles on the nearest frame and a full-resolution (1080 x 2340)
   version fades in, so the resting picture is as sharp as the screen. Live clouds and place names sit
   on top. Frames load nearest-first, and only a few are kept decoded at a time. */
(function () {
  "use strict";
  var root = document.documentElement;
  var DIR = "assets/flight/";
  var AVIF = "data:image/avif;base64,AAAAIGZ0eXBhdmlmAAAAAGF2aWZtaWYxbWlhZk1BMUIAAADrbWV0YQAAAAAAAAAhaGRscgAAAAAAAAAAcGljdAAAAAAAAAAAAAAAAAAAAAAOcGl0bQAAAAAAAQAAAB5pbG9jAAAAAEQAAAEAAQAAAAEAAAETAAAAIQAAAChpaW5mAAAAAAABAAAAGmluZmUCAAAAAAEAAGF2MDFDb2xvcgAAAABqaXBycAAAAEtpcGNvAAAAFGlzcGUAAAAAAAAAAQAAAAEAAAAQcGl4aQAAAAADCAgIAAAADGF2MUOBAAwAAAAAE2NvbHJuY2x4AAEADQAGgAAAABdpcG1hAAAAAAAAAAEAAQQBAoMEAAAAKW1kYXQSAAoIGAAGiAhoNCAyExxHh4Xd0000wsAAAJA1jjx9F1A=";

  function fallback() {
    // the picture-based phone design takes over
    root.classList.remove("flight", "map3d", "map3d-ready", "flight-ready");
    root.classList.add("nofl");
    window.flightPending = false;
  }
  if (!root.classList.contains("flight")) return;
  window.flightPending = true;

  var conn = navigator.connection || {};
  var light = /3g/.test(conn.effectiveType || "");        // slower networks: about a third of the frames
  var pData = fetch(DIR + "flight.json").then(function (r) { if (!r.ok) throw 0; return r.json(); });

  var test = new Image();
  test.onerror = fallback;
  test.onload = function () { if (!test.width) return fallback(); pData.then(boot, fallback); };
  test.src = AVIF;

  function boot(D) {
    if (!window.createImageBitmap || !window.fetch) return fallback();
    var ready = function (fn) { if (document.readyState !== "loading") fn(); else document.addEventListener("DOMContentLoaded", fn); };
    ready(function () { start(D); });
  }

  function start(D) {
    var box = document.getElementById("mapbg");
    if (!box) return fallback();
    var N = D.n, FW = D.cw, FH = D.ch, SEG = D.seg;      // SEG: intro, a (hero), b (journey), c (rest of page): [first, last] frame
    var PY = D.py, LAB = D.labels;

    /* ---------- layers ---------- */
    box.innerHTML = "";
    var stage = document.createElement("div"); stage.className = "fl-stage"; box.appendChild(stage);
    var cv = document.createElement("canvas"); cv.className = "fl"; cv.width = FW; cv.height = FH; stage.appendChild(cv);
    var ctx = cv.getContext("2d", { alpha: false }); ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high";
    ctx.fillStyle = "#DCE6EA"; ctx.fillRect(0, 0, FW, FH);
    var labLayer = document.createElement("div"); labLayer.className = "map-labels"; stage.appendChild(labLayer);
    var fly = document.createElement("canvas"); fly.className = "cloud-fly"; box.appendChild(fly);
    var fctx = fly.getContext("2d");
    var cloudVeil = document.querySelector(".cloud-veil"), mapVeil = document.querySelector(".map-veil");

    // one element per place name, matched across frames by its text
    var labEls = {};
    LAB.forEach(function (fr) { fr.forEach(function (l) {
      var key = l[0] + "|" + l[1];
      if (!labEls[key]) { var el = document.createElement("span"); el.className = "mlab " + l[0]; el.textContent = l[1]; labLayer.appendChild(el); labEls[key] = { el: el, os: "" }; }
    }); });

    /* ---------- frame loading: nearest first, a coarse pass over the whole flight, then the gaps ---------- */
    var blobs = new Array(N), bmps = {}, bmpOrder = [], decoding = {};
    var loaded = new Array(N);
    var order = [], seen = {};
    function want(i) { if (i >= 0 && i < N && !seen[i]) { seen[i] = 1; order.push(i); } }
    for (var i = SEG.intro[0]; i <= SEG.intro[1]; i++) want(i);                  // the arrival plays first
    [8, 4, 2, 1].forEach(function (step, pass) {
      if (light && pass > 1) return;
      for (var j = 0; j < N; j += step) want(j);
    });
    want(N - 1);
    function name(i) { return "f" + (i < 10 ? "0" : "") + i + ".avif"; }
    var inflight = 0, next = 0, MAXQ = 4;
    function pump() {
      while (inflight < MAXQ && next < order.length) {
        (function (i) {
          inflight++;
          fetch(DIR + "s/" + name(i)).then(function (r) { if (!r.ok) throw 0; return r.blob(); })
            .then(function (b) { blobs[i] = b; loaded[i] = 1; dirty = true; onLoaded(); })
            .catch(function () {})
            .then(function () { inflight--; pump(); });
        })(order[next++]);
      }
    }
    pump();

    // keep only the frames around the current position decoded (about 24 MB at most)
    var KEEP = 12;
    function bitmap(i) {
      if (bmps[i]) return bmps[i];
      if (!blobs[i] || decoding[i]) return null;
      decoding[i] = 1;
      createImageBitmap(blobs[i]).then(function (bm) {
        decoding[i] = 0; bmps[i] = bm; bmpOrder.push(i); dirty = true;
        while (bmpOrder.length > KEEP) {
          // drop the decoded frame farthest from where we are
          var far = 0, fd = -1;
          for (var k = 0; k < bmpOrder.length; k++) { var d = Math.abs(bmpOrder[k] - f); if (d > fd) { fd = d; far = k; } }
          var drop = bmpOrder.splice(far, 1)[0]; if (bmps[drop]) { bmps[drop].close && bmps[drop].close(); delete bmps[drop]; }
        }
        kick();
      }, function () { decoding[i] = 0; });
      return null;
    }
    function prefetch(c, dir) {
      for (var k = -3; k <= 3; k++) { var j = Math.round(c) + k + (dir > 0 ? 1 : dir < 0 ? -1 : 0); if (j >= 0 && j < N && loaded[j]) bitmap(j); }
    }
    function nearestReady(c, down) {
      // the closest frame at or below (down) / at or above c that is decoded
      for (var k = 0; k < N; k++) {
        var j = down ? Math.floor(c) - k : Math.ceil(c) + k;
        if (j < 0 || j >= N) break;
        if (bmps[j]) return j;
        if (loaded[j]) bitmap(j);
      }
      return -1;
    }

    /* ---------- full-resolution frames, fetched for the frame the camera rests on ---------- */
    var hdBlob = {}, hdBmp = {}, hdOrder = [], hdShown = -1, hdA = 0;
    function hd(i) {
      if (hdBmp[i]) return hdBmp[i];
      if (light || hdBlob[i] !== undefined) return null;
      hdBlob[i] = null;
      fetch(DIR + "hd/" + name(i)).then(function (r) { return r.ok ? r.blob() : null; }).then(function (b) {
        if (!b) return;
        return createImageBitmap(b).then(function (bm) {
          hdBmp[i] = bm; hdOrder.push(i);
          while (hdOrder.length > 3) {                    // keep at most three (about 30 MB)
            var d = hdOrder.shift();
            if (d === hdShown) { hdOrder.push(d); continue; }
            if (hdBmp[d].close) hdBmp[d].close(); delete hdBmp[d]; delete hdBlob[d];
          }
          kick();
        });
      }).catch(function () {});
      return null;
    }

    /* ---------- scroll position → frame ---------- */
    var journey = document.getElementById("journey");
    var jTop = 0, jH = 0, docH = 0, vh = innerHeight;
    function measure() {
      vh = innerHeight; docH = document.documentElement.scrollHeight;
      if (journey) { var r = journey.getBoundingClientRect(); jTop = r.top + scrollY; jH = r.height; }
    }
    measure(); addEventListener("resize", measure); addEventListener("load", measure); setInterval(measure, 2500);
    var lerp = function (a, b, p) { return a + (b - a) * Math.max(0, Math.min(1, p)); };
    function target() {
      var y = scrollY;
      if (!journey) return lerp(SEG.a[0], SEG.a[1], y / Math.max(1, docH - vh));
      if (y < jTop) return lerp(SEG.a[0], SEG.a[1], y / Math.max(1, jTop));
      var jEnd = jTop + jH - vh;
      if (y < jEnd) return lerp(SEG.b[0], SEG.b[1], (y - jTop) / Math.max(1, jEnd - jTop));
      return lerp(SEG.c[0], SEG.c[1], (y - jEnd) / Math.max(1, docH - vh - jEnd));
    }

    /* ---------- clouds the camera passes through at the start and the end ---------- */
    var puffImg = (function () {
      var c = document.createElement("canvas"); c.width = c.height = 256; var g = c.getContext("2d");
      for (var i = 0; i < 22; i++) {
        var a = Math.random() * Math.PI * 2, d = Math.random() * 60, x = 128 + Math.cos(a) * d * 1.4, y = 135 + Math.sin(a) * d * .7, r = 35 + Math.random() * 45;
        var gr = g.createRadialGradient(x, y, 0, x, y, r);
        gr.addColorStop(0, "rgba(255,255,255,.95)"); gr.addColorStop(.55, "rgba(255,255,255,.55)"); gr.addColorStop(1, "rgba(255,255,255,0)");
        g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
      }
      var sh = g.createLinearGradient(0, 100, 0, 210); sh.addColorStop(0, "rgba(0,0,0,0)"); sh.addColorStop(1, "rgba(120,128,140,.18)");
      g.globalCompositeOperation = "source-atop"; g.fillStyle = sh; g.fillRect(0, 0, 256, 256);
      return c;
    })();
    var puffs = []; for (var p = 0; p < 22; p++) puffs.push({ x: (Math.random() - .5) * 2.6, y: (Math.random() - .5) * 1.7, d: .12 + Math.random() * .95, s: .35 + Math.random() * .5 });
    puffs.sort(function (a, b) { return b.d - a.d; });
    var flyW = 0, flyH = 0, flyShown = false;
    function drawClouds(fl, t) {
      var W = box.clientWidth, H = box.clientHeight;
      if (flyW !== W || flyH !== H) { fly.width = W; fly.height = H; flyW = W; flyH = H; }
      if (fl <= .001) { if (flyShown) { fctx.clearRect(0, 0, W, H); flyShown = false; } return; }
      flyShown = true; fctx.clearRect(0, 0, W, H);
      var sc = Math.max(W, H);
      for (var i = 0; i < puffs.length; i++) {
        var q = puffs[i], z = q.d - (1 - fl) * 1.08;
        if (z <= .03) continue;
        var size = q.s / z * sc * .55, x = W / 2 + (q.x + Math.sin(t * .05 + q.d * 9) * .03) / z * W * .32, y = H / 2 + q.y / z * H * .32;
        fctx.globalAlpha = Math.min(1, z / .14) * Math.min(1, (1.3 - z) * 1.6) * .92;
        fctx.drawImage(puffImg, x - size / 2, y - size * .35, size, size * .7);
      }
      fctx.globalAlpha = 1;
    }

    /* ---------- drawing ---------- */
    var f = SEG.intro[0], drawnF = -1, drawnA = -1, drawnB = -1, dirty = true, running = false, last = performance.now();
    var introT = -1, INTRO = 4.2;                      // seconds, as on desktop
    var started = false, t0 = performance.now();

    function place(fa, fb, w) {
      // object-fit: cover maps frame coordinates to the screen
      var W = box.clientWidth, H = box.clientHeight, s = Math.max(W / FW, H / FH), ox = (W - FW * s) / 2, oy = (H - FH * s) / 2;
      var A = {}, B = {}, k;
      (LAB[fa] || []).forEach(function (l) { A[l[0] + "|" + l[1]] = l; });
      (LAB[fb] || []).forEach(function (l) { B[l[0] + "|" + l[1]] = l; });
      for (k in labEls) {
        var a = A[k], b = B[k], o = labEls[k];
        var op = (a ? a[4] : 0) * (1 - w) + (b ? b[4] : 0) * w;
        var os = op.toFixed(2);
        if (o.os !== os) { o.el.style.opacity = os; o.os = os; }
        if (op <= 0) continue;
        var x = a && b ? a[2] + (b[2] - a[2]) * w : (a || b)[2], y = a && b ? a[3] + (b[3] - a[3]) * w : (a || b)[3];
        var sx = ox + x * FW * s, sy = oy + y * FH * s;
        if (o.el.classList.contains("office")) { var hw = (o.hw || (o.hw = o.el.offsetWidth / 2)) + 10; sx = Math.min(Math.max(sx, hw), W - hw); }
        o.el.style.transform = "translate3d(calc(" + sx.toFixed(1) + "px - 50%),calc(" + sy.toFixed(1) + "px - 50%),0)";
      }
    }

    function render(t) {
      var a = nearestReady(f, true), b = nearestReady(f, false);
      if (a < 0 && b < 0) return false;
      if (a < 0) a = b; if (b < 0) b = a;
      var w = a === b ? 0 : (f - a) / (b - a);
      w = w * w * (3 - 2 * w);                         // soften the blend between frames
      if (a !== drawnA || b !== drawnB || Math.abs(w - drawnF) > .004 || dirty) {
        ctx.globalAlpha = 1; ctx.drawImage(bmps[a], 0, 0, FW, FH);
        if (b !== a && w > .004) { ctx.globalAlpha = w; ctx.drawImage(bmps[b], 0, 0, FW, FH); ctx.globalAlpha = 1; }
        if (hdShown >= 0 && a === hdShown && b === hdShown && hdBmp[hdShown] && hdA > 0) { ctx.globalAlpha = hdA; ctx.drawImage(hdBmp[hdShown], 0, 0, FW, FH); ctx.globalAlpha = 1; }
        drawnA = a; drawnB = b; drawnF = w; dirty = false;
        place(a, b, w);
        if (!root.classList.contains("map3d-ready")) root.classList.add("map3d-ready");
      }
      // altitude decides how thick the clouds are
      var py = PY[a] + (PY[b] - PY[a]) * w;
      var fl = Math.max(0, Math.min(1, (py - 2000) / 1400));
      drawClouds(fl, t);
      if (cloudVeil) { var co = fl * fl * .55; if (Math.abs(co - (cloudVeil._o || 0)) > .005) { cloudVeil.style.opacity = co.toFixed(3); cloudVeil._o = co; } }
      if (mapVeil) {
        var vo = !root.classList.contains("hero-on") && fl > .01 ? (1 - fl * .8).toFixed(3) : "";
        if (mapVeil.style.opacity !== vo) mapVeil.style.opacity = vo;
      }
      return fl > .001;
    }

    var lastT = target(), dirPrev = 0;
    function loop(now) {
      var dt = Math.min(.1, (now - last) / 1000); last = now;
      var t = (now - t0) / 1000;
      var goal = target();
      var resting = introT < 0 && now - lastInput > 220;
      if (resting) goal = Math.round(goal);                            // at rest, settle on a whole frame
      dirPrev = goal > lastT ? 1 : goal < lastT ? -1 : dirPrev; lastT = goal;
      if (introT >= 0) {
        introT += dt;
        var ip = Math.min(1, introT / INTRO);
        f = SEG.intro[0] + (SEG.intro[1] - SEG.intro[0]) * ip;
        if (ip >= 1 || goal > SEG.a[0] + 1.5) introT = -1;           // a quick scroll ends the arrival early
      } else {
        f += (goal - f) * (1 - Math.exp(-dt * 7));                     // ease towards the scroll position
        if (Math.abs(goal - f) < .002) f = goal;
      }
      prefetch(f, dirPrev);
      var fading = false;
      if (resting && f === goal) {
        if (hdShown !== goal) { hdShown = goal; hdA = 0; }
        if (hd(goal) && hdA < 1) { hdA = Math.min(1, hdA + dt * 3.5); dirty = true; fading = hdA < 1; }
      } else if (hdShown >= 0) { hdShown = -1; hdA = 0; dirty = true; }
      var clouds = render(t);
      var moving = introT >= 0 || Math.abs(goal - f) > .002 || clouds || fading || (resting && f !== goal);
      if (moving) requestAnimationFrame(loop);
      else if (!resting) { running = false; setTimeout(kick, 240); }          // wake up to settle once scrolling stops
      else running = false;
    }
    function kick() { if (!running && started) { running = true; last = performance.now(); requestAnimationFrame(loop); } }
    var lastInput = 0;
    addEventListener("scroll", function () { lastInput = performance.now(); kick(); }, { passive: true });
    addEventListener("touchmove", function () { lastInput = performance.now(); }, { passive: true });
    addEventListener("resize", function () { dirty = true; kick(); });
    document.addEventListener("visibilitychange", function () { if (!document.hidden) kick(); });

    // start once the arrival frames are in (or after a short wait with whatever has arrived)
    var go = function () {
      if (started) return;
      var any = false; for (var i = 0; i < N; i++) if (loaded[i]) { any = true; break; }
      if (!any) return fallback();
      started = true; hd(SEG.intro[1]);                                    // the first resting frame, ready in full resolution
      if (scrollY < 40) introT = 0; else f = target();
      root.classList.add("flight-ready"); window.flightPending = false;
      kick();
    };
    function onLoaded() {
      if (started) { kick(); return; }
      for (var i = SEG.intro[0]; i <= SEG.intro[1]; i++) if (!loaded[i]) return;
      // decode the first frames before the curtain lifts
      bitmap(SEG.intro[0]); bitmap(SEG.intro[0] + 1); bitmap(SEG.intro[0] + 2);
      setTimeout(go, 120);
    }
    setTimeout(go, 6000);
  }
})();
