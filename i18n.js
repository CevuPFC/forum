/* Izbor jezika (sr / en). Engleski prevod se učitava samo kad je izabran. */
(function () {
  var lang = "sr";
  try { lang = localStorage.getItem("glas.lang") === "en" ? "en" : "sr"; } catch (e) {}
  window.GlasLang = {
    lang: lang,
    toggle: function () {
      try { localStorage.setItem("glas.lang", lang === "en" ? "sr" : "en"); } catch (e) {}
      location.reload();
    },
  };
  document.addEventListener("DOMContentLoaded", function () {
    var b = document.getElementById("lang-btn");
    if (!b) return;
    b.textContent = lang === "en" ? "SR" : "EN";
    b.title = lang === "en" ? "Srpski" : "English";
    b.addEventListener("click", window.GlasLang.toggle);
  });
  if (lang === "en") document.write('<script src="i18n-en.js"><\/script>');
})();
