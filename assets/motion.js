/* Scroll choreography for Regency Properties.
   - hairline progress bar, header state
   - reveals (.rv, .mask, .frame) and drawn hairlines (.draw)
   - count-up figures ([data-count])
   - scroll-scrubbed effects ([data-scrub]) driven by --p (0→1 through the viewport)
     and --x (0→1 as the element leaves the top)
   - parallax ([data-par])
   transform and opacity only; everything is static under prefers-reduced-motion. */
(function(){
  var reduce = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  var bar = document.querySelector(".progress i");
  var head = document.querySelector("header.site");
  var par = [].slice.call(document.querySelectorAll("[data-par]"));
  var scrub = [].slice.call(document.querySelectorAll("[data-scrub]"));

  function countUp(el){
    var to = parseFloat(el.getAttribute("data-count")), from = parseFloat(el.getAttribute("data-from") || 0);
    var suf = el.getAttribute("data-suffix") || "", dur = 1600, t0 = null;
    function step(t){
      if (!t0) t0 = t;
      var k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3);
      el.textContent = Math.round(from + (to - from) * e) + suf;
      if (k < 1) requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  }

  var targets = document.querySelectorAll(".rv,.mask,.frame,.draw,[data-count]");
  if (reduce || !("IntersectionObserver" in window)) {
    targets.forEach(function(el){ el.classList.add("in"); });
  } else {
    document.querySelectorAll("[data-count]").forEach(function(el){
      el.textContent = (el.getAttribute("data-from") || 0) + (el.getAttribute("data-suffix") || "");
    });
    var io = new IntersectionObserver(function(entries){
      entries.forEach(function(e){
        if (!e.isIntersecting) return;
        var el = e.target, d = +el.getAttribute("data-d") || 0;
        setTimeout(function(){
          el.classList.add("in");
          if (el.hasAttribute("data-count")) countUp(el);
        }, d);
        io.unobserve(el);
      });
    }, { rootMargin: "0px 0px -8% 0px", threshold: 0.12 });
    targets.forEach(function(el){ io.observe(el); });
  }

  var ticking = false;
  function frame(){
    ticking = false;
    var y = window.scrollY, vh = innerHeight, h = document.documentElement.scrollHeight - vh;
    if (bar) bar.style.transform = "scaleX(" + (h > 0 ? Math.min(1, y / h) : 0) + ")";
    if (head) head.classList.toggle("solid", y > 40);
    if (reduce) return;
    for (var i = 0; i < scrub.length; i++) {
      var s = scrub[i], r = s.getBoundingClientRect();
      if (r.bottom < -vh * .2 || r.top > vh * 1.2) continue;
      var p = (vh - r.top) / (vh + r.height);
      var x = -r.top / Math.max(1, r.height);
      s.style.setProperty("--p", Math.max(0, Math.min(1, p)).toFixed(4));
      s.style.setProperty("--x", Math.max(0, Math.min(1, x)).toFixed(4));
    }
    for (var j = 0; j < par.length; j++) {
      var el = par[j], rr = el.parentNode.getBoundingClientRect();
      if (rr.bottom < 0 || rr.top > vh) continue;
      var k = parseFloat(el.getAttribute("data-par")) || 0.08;
      el.style.translate = "0 " + ((rr.top + rr.height / 2 - vh / 2) * -k).toFixed(1) + "px";
    }
  }
  function onScroll(){ if (!ticking) { ticking = true; requestAnimationFrame(frame); } }
  addEventListener("scroll", onScroll, { passive: true });
  addEventListener("resize", onScroll);
  frame();
})();
