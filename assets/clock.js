/* Trusted clock for the countdown.
   The offer deadline is a fixed date in config.js, so the timer is the same in every
   browser, on every device and after every refresh. This file also corrects for a
   visitor's wrong or changed device clock by reading the real time from the web
   server's "Date" header. */
(function(){
  var offset = 0;
  window.serverNow = function(){ return Date.now() + offset; };
  try {
    var t0 = Date.now();
    fetch(location.href.split("#")[0], { method: "HEAD", cache: "no-store" })
      .then(function(r){
        var d = r.headers.get("Date");
        if (!d) return;
        var server = new Date(d).getTime();
        var diff = server - (t0 + Date.now()) / 2;
        // Only correct a clock that is genuinely wrong (the header is accurate to 1 second)
        if (!isNaN(diff) && Math.abs(diff) > 5000) offset = diff;
      })
      .catch(function(){});
  } catch (e) {}
})();
