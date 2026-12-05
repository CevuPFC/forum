// Glas kao Android aplikacija (repo glas-app, Capacitor). U običnom pregledaču ovde se ništa ne dešava.
// Aplikacija učitava ovaj sajt uživo i ubaci window.Capacitor, preko koga sajt koristi telefon.

export const isNative = Boolean(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
export const APK_URL = "https://github.com/CevuPFC/glas-app/releases/latest/download/Glas.apk";

// Glavna verzija (8) mora da se poklapa sa @capacitor/* u glas-app/package.json.
const CORE = "https://cdn.jsdelivr.net/npm/@capacitor/core@8/+esm";
let ready = null;

// Vraća običan objekat sa dodacima; sam dodatak se ne vraća iz async funkcije jer ga Promise pogrešno vidi kao „then“.
export function nativePlugins() {
  if (!ready) ready = import(CORE).then(({ registerPlugin }) => ({
    Push: registerPlugin("PushNotifications"),
    App: registerPlugin("App"),
  }));
  return ready;
}

export async function initNative() {
  if (!isNative) return;
  const { Push, App } = await nativePlugins();
  // Dodir na obaveštenje otvara ono na šta se odnosi.
  Push.addListener("pushNotificationActionPerformed", (a) => {
    const link = a && a.notification && a.notification.data && a.notification.data.link;
    if (typeof link === "string" && link.startsWith("#/")) location.hash = link;
  });
  // Dugme Nazad: prvo zatvori prozorčić ili panel, pa se vrati nazad; na početku samo skloni aplikaciju.
  App.addListener("backButton", ({ canGoBack }) => {
    const dlg = document.querySelector("dialog[open]");
    if (dlg) return dlg.close();
    if (document.querySelector(".dm-drawer.on")) return document.querySelector(".dm-scrim").click();
    if (canGoBack) history.back();
    else App.minimizeApp();
  });
}
