// Service worker za Glas: omogućava instalaciju kao aplikacije i prikazuje već viđeni sajt kad nema interneta.
// Strategija: prvo mreža (da nova verzija sajta stigne odmah posle otpremanja na GitHub), a keš je rezerva.
// Firebase, Cloudinary i drugi spoljni zahtevi se ne diraju.
const CACHE = "glas-shell-v2-darkmatter";
const SHELL = [
  "./", "index.html", "style.css", "darkmatter.css", "customize.js", "app.js", "db.js", "communities.js", "seed.js", "games.js", "chess-engine.js", "chat.js",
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
    fetch(req)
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
