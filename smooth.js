/* Smooth scrolling (Lenis) driven by the GSAP ticker so the 3D map, ScrollTrigger and the page move as one.
   Touch screens keep their native scrolling. Off for reduced motion, or if the libraries did not load. */
(function () {
  if (!window.Lenis || !window.gsap || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  var lenis = new Lenis({ autoRaf: false, lerp: 0.1, wheelMultiplier: 0.95, smoothWheel: true, anchors: true });  // anchor offset comes from the CSS scroll-padding-top
  document.documentElement.classList.add("smooth");
  if (window.ScrollTrigger) lenis.on("scroll", ScrollTrigger.update);
  gsap.ticker.add(function (t) { lenis.raf(t * 1000); });
  gsap.ticker.lagSmoothing(0);
  // pause smooth scroll while the mobile drawer is open (app.js sets body.locked)
  new MutationObserver(function () {
    document.body.classList.contains("locked") ? lenis.stop() : lenis.start();
  }).observe(document.body, { attributes: true, attributeFilter: ["class"] });
  window.lenis = lenis;
})();
