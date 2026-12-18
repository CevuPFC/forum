// Service worker za Glas: omogućava instalaciju kao aplikacije i prikazuje već viđeni sajt kad nema interneta.
// Strategija: prvo mreža (da nova verzija sajta stigne odmah posle otpremanja na GitHub), a keš je rezerva.
// Firebase, Cloudinary i drugi spoljni zahtevi se ne diraju.
const CACHE = "glas-shell-v53-ludo";
const SHELL = [
  "./", "index.html", "style.css", "darkmatter.css", "customize.js", "app.js", "db.js", "communities.js", "seed.js", "games.js", "chess-engine.js", "chat.js", "voice.js", "call.js", "ludo.js", "ludo-engine.js", "native.js", "appfeel.js", "reactions.js", "stickers.js", "qr.js", "img.js", "achievements.js", "xmas.js", "xmas.css", "i18n.js", "i18n-en.js",
  "firebase-config.js", "uploads-config.js", "manifest.json", "icons/icon-192.png", "icons/icon-512.png",
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => Promise.allSettled(SHELL.map((u) => c.add(u)))).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  e.respondWith(
    fetch(req, { cache: "no-cache" }) // pitaj server za svežu verziju (kratak upit), ne traži od keša pregledača
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req).then((hit) => hit || (req.mode === "navigate" ? caches.match("index.html") : Response.error()))),
  );
});

// Push obaveštenja: stižu preko Firebase Cloud Messaging-a sa Glas push servera (vidi README).
self.addEventListener("push", (e) => {
  let p = {};
  try { p = e.data ? e.data.json() : {}; } catch (_) { return; }
  const d = p.data || p;
  if (!d.title) return;
  e.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      // Ako je Glas upravo otvoren i ispred, ne smetamo: zvonce u aplikaciji već pokazuje novo.
      if (list.some((c) => c.focused && c.visibilityState === "visible")) return;
      return self.registration.showNotification(d.title, {
        body: d.body || "", tag: d.tag || undefined, renotify: Boolean(d.tag),
        icon: "icons/icon-192.png", badge: "icons/icon-192.png", data: { link: d.link || "#/" },
      });
    }),
  );
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.link) || "#/", self.registration.scope).href;
  e.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      const win = list.find((c) => c.url.startsWith(self.registration.scope));
      if (win) return win.focus().then((w) => (w || win).navigate(url)).catch(() => self.clients.openWindow(url));
      return self.clients.openWindow(url);
    }),
  );
});
