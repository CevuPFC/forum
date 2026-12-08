// "App osećaj" na telefonu: gornja traka sa naslovom i dugmetom nazad, prelazi između ekrana, vibracija na dodir.
// Samo dodaje ponašanje iznad postojećeg sajta; ne menja ostatak aplikacije.
import { isNative } from "./native.js";

const root = document.documentElement;
if (isNative) root.classList.add("is-native");
const phone = () => window.matchMedia("(max-width: 760px)").matches;

/* ---- gornja traka: dugme nazad + naslov ekrana ---- */
const inner = document.querySelector(".topbar-inner");
const back = document.createElement("button");
back.type = "button";
back.className = "app-back";
back.setAttribute("aria-label", "Nazad");
back.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>';
const title = document.createElement("span");
title.className = "app-title";
inner.prepend(title);
inner.prepend(back);
back.addEventListener("click", () => (history.length > 1 ? history.back() : (location.hash = "#/")));

const isSub = () => !/^#?\/?$/.test(location.hash);
function syncBar() {
  root.dataset.sub = isSub() ? "1" : "0";
  title.textContent = document.title.replace(/^\(\d+\)\s*/, "").replace(/\s*\|\s*Glas$/, "").replace(/^Glas:.*$/, "");
}
new MutationObserver(syncBar).observe(document.querySelector("title"), { childList: true });
syncBar();

/* ---- prelaz između ekrana: unapred klizi sa desne strane, unazad sa leve ---- */
const stack = [location.hash];
window.addEventListener("hashchange", () => {
  const h = location.hash;
  const isBack = stack.length > 1 && stack[stack.length - 2] === h;
  if (isBack) stack.pop(); else stack.push(h);
  if (stack.length > 50) stack.shift();
  syncBar();
  if (!phone()) return;
  const main = document.getElementById("main");
  main.classList.remove("page-in", "page-back");
  if (/^#\/cet\/./.test(h)) return; // čet je preko celog ekrana, bez prelaza (vidi style.css)
  void main.offsetWidth; // ponovo pokreni animaciju
  main.classList.add(isBack ? "page-back" : "page-in");
});

/* ---- kratka vibracija na dodir važnih dugmadi (radi u aplikaciji; u browseru samo gde ga podržava) ---- */
const TAP = ".vote, .bn-item, .bn-plus, .btn-primary, .c-send button, .pill, .app-back";
if (navigator.vibrate && window.matchMedia("(pointer: coarse)").matches) {
  document.addEventListener("click", (e) => {
    if (e.target.closest(TAP) && root.dataset.dmLite !== "on") navigator.vibrate(8);
  }, { passive: true });
}
