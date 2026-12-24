/* Phones: the desktop 3D flight, recorded as a short video and played by scroll.
   Phones decode video in dedicated hardware, so this stays smooth on any phone and needs no 3D at all.
   The video is encoded with a keyframe every few frames, so jumping to any point while scrolling is
   quick. Place names and the clouds the camera passes through are drawn live on top.
   If the video can't play, the pre-rendered picture flight (flight.js) takes over. */
(function () {
  "use strict";
  var root = document.documentElement;
  var DIR = "assets/flight/";
  if (!root.classList.contains("vflight")) return;
  window.flightPending = true;

  function handOver() {
    // fall back to the picture flight, which itself falls back to the picture design
    root.classList.remove("vflight");
    var box = document.getElementById("mapbg"); if (box) box.innerHTML = "";
    var s = document.createElement("script"); s.src = "flight.js"; s.async = true; document.head.appendChild(s);
  }

  var pData = fetch(DIR + "video.json").then(function (r) { if (!r.ok) throw 0; return r.json(); });
  var ready = function (fn) { if (document.readyState !== "loading") fn(); else document.addEventListener("DOMContentLoaded", fn); };
  pData.then(function (D) { ready(function () { start(D); }); }, handOver);

  function start(D) {
    var box = document.getElementById("mapbg");
    if (!box) return handOver();
    var FPS = D.fps, VF = D.vfps || D.fps, N = D.n, FW = D.w, FH = D.h, SEG = D.seg, PY = D.py, LAB = D.labels;

    /* ---------- layers ---------- */
    box.innerHTML = "";
    var stage = document.createElement("div"); stage.className = "fl-stage"; box.appendChild(stage);
    var v = document.createElement("video");
    v.className = "fl"; v.muted = true; v.defaultMuted = true; v.playsInline = true; v.preload = "auto";
    v.setAttribute("muted", ""); v.setAttribute("playsinline", ""); v.setAttribute("webkit-playsinline", ""); v.setAttribute("disablepictureinpicture", "");
    v.poster = DIR + "video-poster.webp";
    stage.appendChild(v);
    // download the whole video once and play it from memory, so any jump while scrolling is instant
    // (no waiting on the network for the part that hasn't arrived yet)
    fetch(DIR + "flight.mp4").then(function (r) { if (!r.ok) throw 0; return r.blob(); })
      .then(function (b) { v.src = URL.createObjectURL(b); try { v.load(); } catch (e) {} })
      .catch(function () { v.src = DIR + "flight.mp4"; try { v.load(); } catch (e) {} });
    var labLayer = document.createElement("div"); labLayer.className = "map-labels"; stage.appendChild(labLayer);
    var fly = document.createElement("canvas"); fly.className = "cloud-fly"; box.appendChild(fly);
    var fctx = fly.getContext("2d");
    var cloudVeil = document.querySelector(".cloud-veil"), mapVeil = document.querySelector(".map-veil");

    var labEls = {};
    LAB.forEach(function (fr) { fr.forEach(function (l) {
      var key = l[0] + "|" + l[1];
      if (!labEls[key]) { var el = document.createElement("span"); el.className = "mlab " + l[0]; el.textContent = l[1]; labLayer.appendChild(el); labEls[key] = { el: el, os: "" }; }
    }); });

    /* ---------- scroll position -> frame ---------- */
    var journey = document.getElementById("journey");
    var jTop = 0, jH = 0, docH = 0, vh = innerHeight, W = 0, H = 0;
    function measure() {
      vh = innerHeight; docH = root.scrollHeight; W = box.clientWidth; H = box.clientHeight;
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

    /* ---------- clouds ---------- */
    var puffImg = (function () {
      var c = document.createElement("canvas"); c.width = c.height = 256; var g = c.getContext("2d");
      for (var i = 0; i < 22; i++) {
        var a = Math.random() * Math.PI * 2, d = Math.random() * 60, x = 128 + Math.cos(a) * d * 1.4, y = 135 + Math.sin(a) * d * .7, r = 35 + Math.random() * 45;
        var gr = g.createRadialGradient(x, y, 0, x, y, r);
        gr.addColorStop(0, "rgba(255,255,255,.95)"); gr.addColorStop(.55, "rgba(255,255,255,.55)"); gr.addColorStop(1, "rgba(255,255,255,0)");
        g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
      }
      return c;
    })();
    var puffs = []; for (var p = 0; p < 22; p++) puffs.push({ x: (Math.random() - .5) * 2.6, y: (Math.random() - .5) * 1.7, d: .12 + Math.random() * .95, s: .35 + Math.random() * .5 });
    puffs.sort(function (a, b) { return b.d - a.d; });
    var flyShown = false;
    function drawClouds(fl, t) {
      if (fly.width !== W || fly.height !== H) { fly.width = W; fly.height = H; }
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

    /* ---------- place names: follow the frame shown ---------- */
    function place(f) {
      var a = Math.max(0, Math.min(N - 1, Math.floor(f))), b = Math.min(N - 1, a + 1), w = f - a;
      var s = Math.max(W / FW, H / FH), ox = (W - FW * s) / 2, oy = (H - FH * s) / 2, A = {}, B = {}, k;
      (LAB[a] || []).forEach(function (l) { A[l[0] + "|" + l[1]] = l; });
      (LAB[b] || []).forEach(function (l) { B[l[0] + "|" + l[1]] = l; });
      for (k in labEls) {
        var la = A[k], lb = B[k], o = labEls[k];
        var op = (la ? la[4] : 0) * (1 - w) + (lb ? lb[4] : 0) * w, os = op.toFixed(2);
        if (o.os !== os) { o.el.style.opacity = os; o.os = os; }
        if (op <= 0) continue;
        var x = la && lb ? la[2] + (lb[2] - la[2]) * w : (la || lb)[2], y = la && lb ? la[3] + (lb[3] - la[3]) * w : (la || lb)[3];
        var sx = ox + x * FW * s, sy = oy + y * FH * s;
        if (o.el.classList.contains("office")) { var hw = (o.hw || (o.hw = o.el.offsetWidth / 2)) + 10; sx = Math.min(Math.max(sx, hw), W - hw); }
        o.el.style.transform = "translate3d(calc(" + sx.toFixed(1) + "px - 50%),calc(" + sy.toFixed(1) + "px - 50%),0)";
      }
      var py = PY[a] + (PY[b] - PY[a]) * w, fl = Math.max(0, Math.min(1, (py - 2000) / 1400));
      return fl;
    }

    /* ---------- playback ---------- */
    var f = SEG.intro[0], shown = -1, seeking = false, last = performance.now(), t0 = last, running = false, started = false;
    var introT = -1, INTRO = 4.2, veilC = "", veilM = "";
    v.addEventListener("seeked", function () { seeking = false; });
    v.addEventListener("error", function () { if (!started) handOver(); });
    var seekAt = 0;
    function seek(fr) {
      // only one seek at a time: the next one goes out when the video has shown the last
      // frame numbers are the recorded 30 fps frames; the video carries in-between frames at 60 fps
      var t = Math.max(0, Math.min(N - 1, fr)) / FPS + .5 / VF;
      if (v.duration) t = Math.min(t, v.duration - .5 / VF);
      if (seeking && performance.now() - seekAt > 400) seeking = false;      // never wait on a lost seek
      if (seeking || v.readyState < 1 || Math.abs(v.currentTime - t) < .5 / VF) return;
      seeking = true; seekAt = performance.now();
      if (v.fastSeek && Math.abs(v.currentTime - t) > 2) v.fastSeek(t); else v.currentTime = t;
    }
    function loop(now) {
      var dt = Math.min(.1, (now - last) / 1000); last = now;
      var goal = target();
      if (introT >= 0) {
        introT += dt;
        var ip = Math.min(1, introT / INTRO); ip = ip < .5 ? 2 * ip * ip : 1 - Math.pow(-2 * ip + 2, 2) / 2;
        f = SEG.intro[0] + (SEG.intro[1] - SEG.intro[0]) * ip;
        if (introT >= INTRO || goal > SEG.a[0] + 3) introT = -1;
      } else {
        f += (goal - f) * (1 - Math.exp(-dt * 6));
        if (Math.abs(goal - f) < .01) f = goal;
      }
      seek(f);
      var fl = place(f);
      drawClouds(fl, (now - t0) / 1000);
      var co = (fl * fl * .55).toFixed(3); if (cloudVeil && co !== veilC) { cloudVeil.style.opacity = co; veilC = co; }
      var mo = !root.classList.contains("hero-on") && fl > .01 ? (1 - fl * .8).toFixed(3) : ""; if (mapVeil && mo !== veilM) { mapVeil.style.opacity = mo; veilM = mo; }
      var moving = introT >= 0 || Math.abs(goal - f) > .01 || seeking || fl > .001;
      if (moving) requestAnimationFrame(loop); else running = false;
    }
    function kick() { if (!running && started) { running = true; last = performance.now(); requestAnimationFrame(loop); } }
    addEventListener("scroll", kick, { passive: true });
    addEventListener("resize", function () { measure(); kick(); });

    var go = function () {
      if (started) return;
      started = true;
      if (scrollY < 40) introT = 0; else f = target();
      root.classList.add("map3d-ready", "flight-ready"); window.flightPending = false;
      measure(); kick();
    };
    // ready once the first frame can be shown; iOS needs a load() nudge to fetch a muted video early
    v.addEventListener("loadeddata", function () { seek(SEG.intro[0]); go(); }, { once: true });
    setTimeout(function () { if (!started) { if (v.readyState >= 1) go(); else handOver(); } }, 9000);
  }
})();
