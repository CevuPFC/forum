// Novogodišnja tema: automatski od 1. decembra 2026. do 1. februara 2027. Isključuje se sa localStorage "glas.xmas" = "off".
(function () {
  var d = new Date();
  var on = d >= new Date(2026, 11, 1) && d < new Date(2027, 1, 1);
  try { if (localStorage.getItem("glas.xmas") === "off") on = false; } catch (e) { /* bez memorije */ }
  window.GLAS_XMAS = on;
  if (!on) return;
  document.documentElement.dataset.xmas = "1";
  document.addEventListener("DOMContentLoaded", function () {
    var l = document.createElement("div");
    l.className = "xmas-lights";
    l.setAttribute("aria-hidden", "true");
    document.body.appendChild(l);
  });
})();
