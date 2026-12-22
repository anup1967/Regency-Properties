/* Scroll choreography: progress line, reveals, frame scale-downs, parallax, header state.
   transform and opacity only; disabled under prefers-reduced-motion. */
(function(){
  var reduce = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  var bar = document.querySelector(".progress i");
  var head = document.querySelector("header.site");
  var par = [].slice.call(document.querySelectorAll("[data-par]"));

  // Reveal on view (staggered via data-d delay in ms)
  var targets = document.querySelectorAll(".rv,.mask,.frame");
  if (reduce || !("IntersectionObserver" in window)) {
    targets.forEach(function(el){ el.classList.add("in"); });
  } else {
    var io = new IntersectionObserver(function(entries){
      entries.forEach(function(e){
        if (!e.isIntersecting) return;
        var d = +e.target.getAttribute("data-d") || 0;
        setTimeout(function(){ e.target.classList.add("in"); }, d);
        io.unobserve(e.target);
      });
    }, { rootMargin: "0px 0px -8% 0px", threshold: 0.12 });
    targets.forEach(function(el){ io.observe(el); });
  }

  var ticking = false;
  function frame(){
    ticking = false;
    var y = window.scrollY, h = document.documentElement.scrollHeight - innerHeight;
    if (bar) bar.style.transform = "scaleX(" + (h > 0 ? Math.min(1, y / h) : 0) + ")";
    if (head) head.classList.toggle("solid", y > 40);
    if (reduce) return;
    for (var i = 0; i < par.length; i++) {
      var el = par[i], r = el.parentNode.getBoundingClientRect();
      if (r.bottom < 0 || r.top > innerHeight) continue;
      var k = parseFloat(el.getAttribute("data-par")) || 0.08;
      var off = (r.top + r.height / 2 - innerHeight / 2) * -k;
      el.style.translate = "0 " + off.toFixed(1) + "px";
    }
  }
  function onScroll(){ if (!ticking) { ticking = true; requestAnimationFrame(frame); } }
  addEventListener("scroll", onScroll, { passive: true });
  addEventListener("resize", onScroll);
  frame();
})();
