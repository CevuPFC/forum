// Novogodišnja tema: automatski od 1. decembra 2026. do 1. februara 2027. (podrazumevano uključena, ali opciona).
// Korisnik je isključuje u panelu "Prilagodi izgled" → Tema → "Božićna tema" (pamti se u localStorage "glas.xmas" = "off" / "on").
(function () {
  var d = new Date();
  var season = d >= new Date(2026, 11, 1) && d < new Date(2027, 1, 1);
  var pref = null;
  try { pref = localStorage.getItem("glas.xmas"); } catch (e) { /* bez memorije */ }
  var on = season && pref !== "off";
  window.GLAS_XMAS_SEASON = season;
  window.GLAS_XMAS = on;

  function lights(show) {
    var el = document.querySelector(".xmas-lights");
    if (show && !el && document.body) {
      el = document.createElement("div");
      el.className = "xmas-lights";
      el.setAttribute("aria-hidden", "true");
      document.body.appendChild(el);
    } else if (!show && el) el.remove();
  }
  function apply() {
    if (window.GLAS_XMAS) document.documentElement.dataset.xmas = "1";
    else delete document.documentElement.dataset.xmas;
    lights(window.GLAS_XMAS);
  }
  // Uključivanje i isključivanje bez osvežavanja stranice.
  window.GLAS_XMAS_SET = function (value) {
    window.GLAS_XMAS = !!value && season;
    try { localStorage.setItem("glas.xmas", window.GLAS_XMAS ? "on" : "off"); } catch (e) { /* bez memorije */ }
    apply();
  };

  if (on) document.documentElement.dataset.xmas = "1";
  document.addEventListener("DOMContentLoaded", function () { lights(window.GLAS_XMAS); });
})();
