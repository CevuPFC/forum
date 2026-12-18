import * as siteConfig from "./firebase-config.js";
const { firebaseConfig, settings } = siteConfig;
import { initStickers, pickSticker, stkInline, stkLabel } from "./stickers.js";
import { COMMUNITIES, isNsfw, ALL_FORUMS, FORUM_LIMITS, FORUM_COLORS, FORUM_EMOJIS, getCommunity, setCustomForums } from "./communities.js";
import { createBackend, LIMITS, PHOTO_MAX, BANNER_MAX } from "./db.js";
import { uploads } from "./uploads-config.js";
import { isNative, APK_URL, initNative } from "./native.js";
import "./appfeel.js";
import { reactionsHtml } from "./reactions.js";
import { achievementList, currentStreak, STREAK_BADGES } from "./achievements.js";
import { qrSvg } from "./qr.js";
import { mountGames, unmountGames, gameName, loadWinners } from "./games.js";
import { initCalls } from "./call.js";
import { mountChat, unmountChat, chatUnread, visibleChats, chatTitle } from "./chat.js";

/* ------------------------------------------------------------------ */
/* Stanje                                                              */
/* ------------------------------------------------------------------ */

let backend = null;

const state = {
  user: null,
  authReady: false,
  posts: [],
  postsLoaded: false,
  postsError: null,
  forumsLoaded: false,
  myVotes: {},
  route: { name: "feed" },
  sort: "hot",
  commentSort: "best",
  query: "",
  post: undefined, // undefined = učitava se, null = ne postoji
  comments: [],
  commentsLoaded: false,
  reports: [],
  collapsed: new Set(),
  reply: null, // { id, text }
  draftComment: "",
  draft: { community: "", title: "", body: "", url: "", image: "" },
  busy: new Set(),
  uploading: false,
  notifs: [],
  matches: [],
  chats: [],
  friends: [], // [{ id, name }] moji prijatelji, po abecedi
  blocks: [], // [{ id, name }] blokirani korisnici
  saved: [], // [id objave] sačuvane objave, najnovije prve
  savedReady: false,
  savedExtra: {}, // id -> objava (ili null) za sačuvane objave koje nisu među poslednjih 300
  muted: [], // [id četa] utišani četovi
  staff: new Set(),
};

let unsubPosts = null;
let unsubForums = null;
let unsubVotes = null;
let unsubReports = null;
let unsubNotifs = null;
let unsubMatches = null;
let matchSeen = null; // ID-evi partija koje su već stigle (da se za nove pozive pokaže poruka)
const matchListeners = new Set();
let unsubChats = null;
let unsubCalls = null;
let calls = null; // pozivi (glas i video), samo uz pravu bazu
let chatSeen = null; // zadnje poznato vreme poslednje poruke po četu (za obaveštenje o novoj poruci)
const chatListeners = new Set();
let unsubFriends = null;
let unsubBlocks = null;
let unsubSaved = null;
let unsubMuted = null;
const savedSubbed = new Set(); // id-ovi sačuvanih objava koje nisu u glavnom spisku pa ih pratimo pojedinačno
const friendListeners = new Set();
let unsubStaff = null;
let notifSeen = null; // ID-evi notifikacija koje su već stigle (da se za nove pokaže poruka)
let routeSubs = [];

/* ------------------------------------------------------------------ */
/* Pomoćne funkcije                                                    */
/* ------------------------------------------------------------------ */

const $ = (sel, root = document) => root.querySelector(sel);
const enc = encodeURIComponent;

const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function ago(ms) {
  const s = Math.max(1, Math.floor((Date.now() - ms) / 1000));
  if (s < 60) return "upravo sada";
  const m = Math.floor(s / 60);
  if (m < 60) return `pre ${m} min`;
  const h = Math.floor(m / 60);
  if (h < 24) return `pre ${h} h`;
  const d = Math.floor(h / 24);
  if (d < 30) return `pre ${d} ${d === 1 ? "dan" : "dana"}`;
  return new Date(ms).toLocaleDateString("sr-Latn-RS");
}

const pluralComments = (n) => `${n} ${n % 10 === 1 && n % 100 !== 11 ? "komentar" : "komentara"}`;
const pluralPosts = (n) =>
  `${n} ${n % 10 === 1 && n % 100 !== 11 ? "objava" : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? "objave" : "objava"}`;

function formatBody(text) {
  return stkInline(esc(text)).replace(/(https?:\/\/[^\s<]+)|(^|[\s(])@([A-Za-z0-9_.]{3,20})/g, (m, link, pre, at) => {
    if (at) {
      const name = at.replace(/\.+$/, "");
      return `${pre}<a class="mention" href="#/u/${enc(name)}">@${name}</a>${at.slice(name.length)}`;
    }
    const trail = (m.match(/[.,;:!?)]+$/) || [""])[0];
    const url = trail ? m.slice(0, -trail.length) : m;
    const own = url.startsWith(`${location.origin}${location.pathname}#/`);
    return `<a href="${url}"${own ? "" : ' target="_blank" rel="noopener noreferrer nofollow"'}>${url}</a>${trail}`;
  });
}

function domainOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch (_) {
    return url;
  }
}

const uploadsEnabled = Boolean(uploads && uploads.cloudName && uploads.uploadPreset);
const MEDIA_LIMITS = { image: 10 * 1024 * 1024, video: 100 * 1024 * 1024 }; // ograničenja besplatnog Cloudinary naloga

function isAudioUrl(url) {
  try {
    const u = new URL(url);
    return /^https?:$/.test(u.protocol) && /\.(mp3|m4a|wav|ogg|oga|aac|flac|opus)$/i.test(u.pathname);
  } catch (_) {
    return false;
  }
}

const AUDIO_EXT = /\.(mp3|m4a|wav|ogg|oga|aac|flac|opus)$/i;

function isVideoUrl(url) {
  try {
    const u = new URL(url);
    return /^https?:$/.test(u.protocol) && /\.(mp4|webm|mov|m4v|ogv)$/i.test(u.pathname);
  } catch (_) {
    return false;
  }
}

function isImageUrl(url) {
  try {
    const u = new URL(url);
    return /^https?:$/.test(u.protocol) && /\.(png|jpe?g|gif|webp|avif)$/i.test(u.pathname);
  } catch (_) {
    return false;
  }
}

function snippet(text, n = 220) {
  const t = String(text || "").replace(/\s+/g, " ").trim();
  return t.length > n ? t.slice(0, n).trimEnd() + "…" : t;
}

let toastTimer = null;
function toast(msg) {
  const el = $("#toast");
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 3200);
}

const svg = (path, size = 16, extra = "") =>
  `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ${extra}>${path}</svg>`;

const icon = {
  up: svg('<path d="M12 4l8 10h-5v6H9v-6H4z"/>', 18),
  down: svg('<path d="M12 20L4 10h5V4h6v6h5z"/>', 18),
  comment: svg('<path d="M4 5h16v11H9l-5 4z"/>'),
  flag: svg('<path d="M5 21V4h12l-2 4 2 4H5"/>'),
  trash: svg('<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>'),
  reply: svg('<path d="M9 14L4 9l5-5M4 9h9a7 7 0 017 7v3"/>'),
  share: svg('<circle cx="18" cy="5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="19" r="2.5"/><path d="M8.2 10.8l7.6-4.4M8.2 13.2l7.6 4.4"/>'),
  link: svg('<path d="M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1"/>', 15),
  sun: svg('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>', 18),
  moon: svg('<path d="M20 14.5A8 8 0 019.5 4 8 8 0 1020 14.5z"/>', 18),
  home: svg('<path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z"/>', 22),
  grid: svg('<rect x="4" y="4" width="7" height="7" rx="2"/><rect x="13" y="4" width="7" height="7" rx="2"/><rect x="4" y="13" width="7" height="7" rx="2"/><rect x="13" y="13" width="7" height="7" rx="2"/>', 22),
  plus: svg('<path d="M12 5v14M5 12h14"/>', 26, 'stroke-width="2.6"'),
  user: svg('<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/>', 22),
  chat: svg('<path d="M21 12a8 8 0 01-11.6 7.1L4 20l1-4.6A8 8 0 1121 12z"/>', 22),
  games: svg('<path d="M7 8h10a4 4 0 014 4v2a3 3 0 01-5.3 1.9L14 14h-4l-1.7 1.9A3 3 0 013 14v-2a4 4 0 014-4z"/><path d="M8 11v3M6.5 12.5h3M16 11.5h.01M18 13.5h.01"/>', 22),
};

function hue(name) {
  let h = 0;
  for (const ch of String(name)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h % 360;
}
// Profilne slike: ime (malim slovima) -> data URL, ili "" ako nema slike. Učitavaju se po potrebi.
const photos = {};
const photoPending = new Set();
// Baner profila se učitava samo kad se otvori profil tog korisnika.
const banners = {};
const bannerPending = new Set();
const stats = {}; // ime malim slovima -> {posts, comments} za nivo na profilu
const statsPending = new Set();
const ach = {}; // ime malim slovima -> {streak, best, lastDay, scores} (serija i dostignuća na profilu), null ako ne može da se učita
const achPending = new Set();
const lvls = {}; // ime malim slovima -> XP (ili null ako ga još nema), za bedž nivoa pored imena
const lvlPending = new Set();

/* ---------- Nivoi i bedževi (računaju se iz broja objava, komentara i glasova) ---------- */
const LEVELS = [
  [0, "Novajlija", "🌱"], [20, "Posmatrač", "👀"], [60, "Sagovornik", "💬"], [120, "Redovni", "📌"], [220, "Glasni", "📣"],
  [400, "Iskusni", "⭐"], [700, "Veteran", "🛡️"], [1100, "Legenda", "🏆"], [1700, "Mudrac", "🧠"], [2500, "Glas Glasa", "👑"],
];
const BADGES = [
  ["📝", "Prva tema", "Pokrenuo je prvu temu", (s) => s.posts >= 1],
  ["✍️", "Pisac", "10 tema", (s) => s.posts >= 10],
  ["💬", "Prvi komentar", "Napisao je prvi komentar", (s) => s.comments >= 1],
  ["🗣️", "Pričalica", "50 komentara", (s) => s.comments >= 50],
  ["🔥", "Hit objava", "Objava sa 10+ glasova", (s) => s.top >= 10],
  ["⭐", "Omiljen", "50+ glasova na objavama", (s) => s.karma >= 50],
  ["🏛️", "Stub zajednice", "200 objava i komentara", (s) => s.posts + s.comments >= 200],
  ["🛡️", "Moderator", "Čuva red na Glasu", (s) => s.staff],
];

const dana = (n) => (n % 10 === 1 && n % 100 !== 11 ? "dan" : "dana");

function streakPill(name) {
  const cur = currentStreak(ach[String(name).toLowerCase()]);
  return cur >= 2 ? `<span class="mod-pill win-pill" title="Dana zaredom na Glasu">🔥 Serija: ${cur} ${dana(cur)}</span>` : "";
}

function achCard(name) {
  const a = ach[name.toLowerCase()];
  if (!a) return `<section class="panel level-card"><p class="feed-desc">${a === null ? "Dostignuća trenutno nisu dostupna." : "Učitavam dostignuća…"}</p></section>`;
  const cur = currentStreak(a);
  const next = STREAK_BADGES.find(([n]) => n > cur);
  return `<section class="panel level-card ach-card">
    <div class="level-top">
      <span class="level-emoji" aria-hidden="true">🔥</span>
      <div class="level-info"><b>Serija: ${cur} ${dana(cur)}</b>
        <span>Rekord: ${a.best} ${dana(a.best)}${next ? ` · još ${next[0] - cur} do „${next[2]}“` : ""}</span></div>
    </div>
    <p class="level-why">Svaki dan kad otvoriš Glas računa se u seriju. Preskočen dan ga prekida.</p>
    <ul class="badges">${achievementList(a).map(([e, n, d, ok]) => `<li class="${ok ? "got" : ""}" title="${esc(d)}"><span aria-hidden="true">${e}</span>${esc(n)}</li>`).join("")}</ul>
  </section>`;
}

function levelOf(xp) {
  let i = 0;
  while (i + 1 < LEVELS.length && xp >= LEVELS[i + 1][0]) i++;
  const next = LEVELS[i + 1];
  return { n: i + 1, name: LEVELS[i][1], emoji: LEVELS[i][2], next,
    pct: next ? (xp - LEVELS[i][0]) / (next[0] - LEVELS[i][0]) : 1 };
}

function levelCard(name, own) {
  const st = stats[name.toLowerCase()];
  if (!st) return `<section class="panel level-card"><p class="feed-desc">${st === null ? "Nivo trenutno nije dostupan." : "Računam nivo…"}</p></section>`;
  const scores = own.map((p) => p.score || 0);
  const s = { ...st, karma: scores.reduce((a, b) => a + b, 0), top: Math.max(0, ...scores), staff: isStaff(name) };
  const xp = s.posts * 10 + s.comments * 3 + Math.max(0, s.karma) * 2;
  const lv = levelOf(xp);
  return `<section class="panel level-card">
    <div class="level-top">
      <span class="level-emoji" aria-hidden="true">${lv.emoji}</span>
      <div class="level-info"><b>Nivo ${lv.n} · ${lv.name}</b>
        <span>${xp} XP${lv.next ? ` · još ${lv.next[0] - xp} do nivoa „${lv.next[1]}“` : " · najviši nivo!"}</span></div>
    </div>
    <div class="level-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(lv.pct * 100)}"><i style="width:${(lv.pct * 100).toFixed(1)}%"></i></div>
    <p class="level-why">${s.posts} tema · ${s.comments} ${s.comments % 10 === 1 && s.comments % 100 !== 11 ? "komentar" : "komentara"} · ${s.karma} ${s.karma % 10 === 1 && s.karma % 100 !== 11 ? "glas" : "glasova"} na objavama</p>
    <ul class="badges">${BADGES.map(([e, n, d, ok]) => `<li class="${ok(s) ? "got" : ""}" title="${esc(d)}"><span aria-hidden="true">${e}</span>${esc(n)}</li>`).join("")}</ul>
  </section>`;
}

/* ---------- Pitanje dana ---------- */
const QOTD = [
  "Koja ti je omiljena igrica svih vremena i zašto?", "Da možeš da imaš jednu supermoć, koju bi izabrao?",
  "Koja pesma ti je trenutno na repeat-u?", "Najbolja serija koju si gledao ove godine?",
  "Šta bi uradio sa milion evra?", "Pica ili burger?", "Koji predmet u školi bi ukinuo, a koji bi dodao?",
  "Gde bi otputovao da možeš sutra, besplatno?", "Najbolji film za gledanje sa društvom?",
  "Šta te najviše nervira kod društvenih mreža?", "Koju veštinu bi voleo da naučiš ove godine?",
  "Jutarnji tip ili noćna ptica?", "Koji ti je najbolji savet koji si ikad dobio?",
  "Mačke ili psi?", "Koja aplikacija ti oduzima najviše vremena?", "Tvoj omiljeni sport za gledanje ili igranje?",
  "Da možeš da razgovaraš sa bilo kojom osobom iz istorije, ko bi to bio?", "Šta je tvoj idealan vikend?",
  "Koja hrana je potcenjena?", "Kakav posao bi voleo da radiš za 10 godina?", "Najbolja knjiga ili strip koji si pročitao?",
  "Leto ili zima?", "Koji je tvoj omiljeni mim ove nedelje?", "Šta bi izmislio da možeš?",
  "Najsmešnija stvar koja ti se desila u školi?", "Koji izvođač je najbolji uživo?", "Telefon: Android ili iPhone?",
  "Da si glavni u školi jedan dan, šta bi promenio?", "Koja igra je najbolja za igranje sa drugarima?",
  "Šta te uvek oraspoloži?", "Najbolji crtani film iz detinjstva?", "Koji grad u Srbiji je najlepši?",
  "Da možeš da živiš u bilo kojoj igrici ili filmu, gde bi?", "Kafa, čaj ili energetsko piće?",
  "Šta bi poručio sebi od pre 3 godine?", "Najbolji YouTuber ili striming kanal?", "Šta treba dodati na Glas?",
  "Koja tehnologija će najviše promeniti svet za 10 godina?", "Najteži test koji si ikad imao?", "Kakvu muziku slušaš dok učiš?",
];
const qotdDay = () => new Date().toLocaleDateString("sv-SE"); // GGGG-MM-DD po lokalnom vremenu
const qotdQuestion = (day) => QOTD[Math.floor(Date.parse(day + "T00:00:00Z") / 864e5) % QOTD.length];
const qotd = { day: "", question: "", list: null, all: false, loading: false };

function loadQotd(force) {
  const day = qotdDay();
  if (!backend || (!force && qotd.day === day && (qotd.list || qotd.loading))) return;
  if (qotd.day !== day) { qotd.list = null; qotd.question = ""; }
  qotd.day = day;
  qotd.loading = true;
  backend.loadQotd(day).then((r) => { qotd.question = r.question; qotd.list = r.list; }, () => { qotd.list = qotd.list || []; })
    .finally(() => { qotd.loading = false; renderData(); });
}

const pluralAnswers = (n) => {
  const o = n % 10;
  return `${n} ${o === 1 && n % 100 !== 11 ? "odgovor" : "odgovora"}`;
};

function qotdCard() {
  loadQotd();
  const list = (qotd.list || []).filter((a) => !isBlocked(a.name));
  const me = state.user;
  const mine = me && list.find((a) => a.id === me.uid);
  const shown = qotd.all ? list : list.slice(0, 4);
  const value = state.draft.qotd !== undefined ? state.draft.qotd : mine ? mine.text : "";
  return `<section class="panel qotd">
    <div class="qotd-head"><span class="qotd-tag">☀️ Pitanje dana</span>${qotd.list ? `<span class="qotd-count">${pluralAnswers(list.length)}</span>` : ""}</div>
    <h2 class="qotd-q">${esc(qotd.question || qotdQuestion(qotd.day || qotdDay()))}</h2>
    ${me && me.isAdmin && qotd.list ? `<p class="qotd-admin">${qotd.question ? "Pitanje je postavio administrator." : "Pitanje je automatsko iz liste."}
      <button class="btn btn-small" type="button" data-action="qotd-set">✏️ Postavi pitanje</button></p>` : ""}
    ${me ? `<form class="qotd-form" data-form="qotd">
        <input id="qotd-input" type="text" name="text" maxlength="200" data-draft="qotd" autocomplete="off" aria-label="Tvoj odgovor"
          placeholder="${mine ? "Izmeni svoj odgovor" : "Tvoj odgovor…"}" value="${esc(value)}">
        <button class="btn btn-primary" type="submit">${mine ? "Izmeni" : "Odgovori"}</button></form>`
      : `<p class="qotd-empty"><button class="btn btn-small" type="button" data-action="auth" data-value="login">Prijavi se</button> da odgovoriš.</p>`}
    ${qotd.list === null ? `<p class="qotd-empty">Učitavam odgovore…</p>`
      : shown.length ? `<ul class="qotd-list">${shown.map((a) => `<li>${avatar(a.name, "sm")}<div class="qotd-a">
          <a class="qotd-name" href="#/u/${enc(a.name)}">${esc(a.name)}</a>${staffMark(a.name)} <span class="qotd-time">${ago(a.createdAt)}</span>
          <p>${formatBody(a.text)}</p></div>
          ${me && (a.id === me.uid || me.isAdmin) ? `<button class="notif-del" type="button" data-action="qotd-del" data-id="${esc(a.id)}" aria-label="Obriši odgovor">×</button>` : ""}</li>`).join("")}</ul>`
      : `<p class="qotd-empty">Još niko nije odgovorio. Budi prvi!</p>`}
    ${list.length > 4 ? `<button class="btn btn-small" type="button" data-action="qotd-all">${qotd.all ? "Prikaži manje" : `Prikaži sve (${list.length})`}</button>` : ""}
  </section>`;
}
const bannerOf = (name) => banners[String(name || "").toLowerCase()] || "";

const photoOf = (name) => photos[String(name || "").toLowerCase()] || "";

const avatar = (name, size = "") => {
  const ph = photoOf(name);
  return `<span class="avatar ${size}" style="background:hsl(${hue(name)} 90% 68%)" aria-hidden="true">${
    ph ? `<img src="${esc(ph)}" alt="">` : esc(String(name || "?").charAt(0).toUpperCase())
  }</span>`;
};
const emo = (c, size = "") =>
  `<span class="emo ${size}" style="--c:${esc(c.color)}" aria-hidden="true">${esc(c.emoji)}</span>`;

/* ------------------------------------------------------------------ */
/* Tema                                                                */
/* ------------------------------------------------------------------ */

const currentTheme = () => (document.documentElement.dataset.theme === "light" ? "light" : "dark");

function renderThemeButton() {
  const btn = $("#theme-btn");
  btn.innerHTML = currentTheme() === "dark" ? icon.sun : icon.moon;
  btn.title = currentTheme() === "dark" ? "Svetla tema" : "Tamna tema";
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = currentTheme() === "dark" ? "#0c0e12" : "#dfe7f0";
}
function toggleTheme() {
  const next = currentTheme() === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = next;
  try { localStorage.setItem("glas.theme", next); } catch (_) { /* ignore */ }
  renderThemeButton();
}

/* ------------------------------------------------------------------ */
/* Ruta                                                                */
/* ------------------------------------------------------------------ */

function parseRoute() {
  const parts = location.hash.replace(/^#\/?/, "").split("/").map((p) => {
    try { return decodeURIComponent(p); } catch (_) { return p; }
  });
  switch (parts[0]) {
    case "f": return { name: "feed", community: parts[1] || "" };
    case "p": return { name: "post", id: parts[1] || "" };
    case "u": return { name: "user", username: parts[1] || "" };
    case "novo": return { name: "new", community: parts[1] || "" };
    case "prijave": return { name: "reports" };
    case "igre": return { name: "games", game: parts[1] || "", match: parts[2] || "" };
    case "cet": return { name: "chat", chat: parts[1] || "" };
    case "ljudi": return { name: "people" };
    case "sacuvano": return { name: "saved" };
    case "pozovi": return { name: "invite", from: parts[1] || "" };
    default: return { name: "feed", community: "" };
  }
}

// Pozivi koje čekaju moj odgovor i partije u kojima sam ja na potezu
const gamesPending = () => {
  const me = state.user && state.user.uid;
  return me ? state.matches.filter((m) => (m.status === "invited" && m.guest === me) || (m.status === "active" && m.turnUid === me)).length : 0;
};

const chatsUnread = () => chatUnread(state.chats, state.user, state.blocks);

const readingAllowed = () => !settings.requireLoginToRead || Boolean(state.user);

function clearRouteSubs() {
  routeSubs.forEach((u) => u && u());
  routeSubs = [];
}

function onRoute() {
  const prev = state.route;
  state.route = parseRoute();
  clearRouteSubs();
  unmountGames();
  unmountChat();
  state.reply = null;
  savedSubbed.clear();
  state.savedExtra = {};

  if (state.route.name === "saved") ensureSavedSubs();

  if (state.route.name === "post") {
    state.post = undefined;
    state.comments = [];
    state.commentsLoaded = false;
    state.draftComment = "";
    if (backend && readingAllowed()) {
      routeSubs.push(
        backend.subscribePost(state.route.id, (p) => { state.post = p; renderData(); }, () => { state.post = null; renderData(); }),
        backend.subscribeComments(state.route.id, (c) => { state.comments = c; state.commentsLoaded = true; renderData(); })
      );
    }
  }

  if (state.route.name === "new") {
    const wanted = state.route.community;
    const ok = COMMUNITIES.find((c) => c.id === wanted);
    if (prev.name !== "new" || (ok && state.draft.community !== wanted)) {
      state.draft = { community: ok ? wanted : state.draft.community || "", title: "", body: "", url: "", image: "" };
    }
  }

  window.scrollTo(0, 0);
  render();
}

/* ------------------------------------------------------------------ */
/* Pretplate na podatke                                                */
/* ------------------------------------------------------------------ */

function syncPostsSub() {
  if (!backend) return;
  if (readingAllowed() && !unsubStaff) {
    unsubStaff = backend.subscribeStaff((names) => { state.staff = new Set(names.map((n) => n.toLowerCase())); renderData(); });
  } else if (!readingAllowed() && unsubStaff) {
    unsubStaff();
    unsubStaff = null;
    state.staff = new Set();
  }
  if (readingAllowed() && !unsubForums) {
    unsubForums = backend.subscribeForums(
      (list) => { setCustomForums(list); state.forumsLoaded = true; renderData(); },
      () => { state.forumsLoaded = true; renderData(); }
    );
  } else if (!readingAllowed() && unsubForums) {
    unsubForums();
    unsubForums = null;
    setCustomForums([]);
    state.forumsLoaded = false;
  }
  if (readingAllowed() && !unsubPosts) {
    unsubPosts = backend.subscribePosts(
      (posts) => { state.posts = posts; state.postsLoaded = true; state.postsError = null; renderData(); syncXp(); },
      (err) => { state.postsError = err; state.postsLoaded = true; renderData(); }
    );
  } else if (!readingAllowed() && unsubPosts) {
    unsubPosts();
    unsubPosts = null;
    state.posts = [];
    state.postsLoaded = false;
  }
}

// Upiši današnji dan u seriju (najviše jednom dnevno) i javi kad se dostigne novi bedž za seriju.
function touchStreak() {
  if (!state.user || state.user.emailVerified === false) return;
  const key = state.user.username.toLowerCase();
  backend.touchStreak().then((r) => {
    syncXp();
    if (!r || !r.changed) return;
    delete ach[key];
    if (STREAK_BADGES.some(([n]) => n === r.streak)) toast(`🔥 ${r.streak} dana zaredom na Glasu!`);
    if (state.route.name === "user") renderData();
  }, () => {});
}

// Izračunaj svoj XP (isto kao na profilu) i upiši ga, da drugi vide bedž nivoa pored imena. Najviše jednom po prijavi.
let xpSyncedFor = "";
async function syncXp() {
  if (!state.user || state.user.emailVerified === false || !state.postsLoaded || xpSyncedFor === state.user.uid) return;
  xpSyncedFor = state.user.uid;
  const me = state.user.username;
  const key = me.toLowerCase();
  try {
    const st = await backend.userStats(key);
    const karma = state.posts.filter((p) => p.authorName.toLowerCase() === key).reduce((a, p) => a + (p.score || 0), 0);
    const xp = Math.max(0, st.posts * 10 + st.comments * 3 + Math.max(0, karma) * 2);
    if (lvls[key] !== xp) { await backend.setXp(xp); lvls[key] = xp; renderData(); }
  } catch (_) {
    xpSyncedFor = ""; // zapis serije još ne postoji ili nema mreže; pokušaće se ponovo
  }
}

function syncUserSubs() {
  if (unsubVotes) { unsubVotes(); unsubVotes = null; }
  if (unsubReports) { unsubReports(); unsubReports = null; }
  state.myVotes = {};
  state.reports = [];
  if (unsubNotifs) { unsubNotifs(); unsubNotifs = null; }
  state.notifs = [];
  notifSeen = null;
  if (unsubMatches) { unsubMatches(); unsubMatches = null; }
  state.matches = [];
  matchSeen = null;
  if (unsubChats) { unsubChats(); unsubChats = null; }
  if (unsubCalls) { unsubCalls(); unsubCalls = null; }
  if (calls) { calls.stop(); calls = null; }
  state.chats = [];
  chatSeen = null;
  if (unsubFriends) { unsubFriends(); unsubFriends = null; }
  state.friends = [];
  if (unsubBlocks) { unsubBlocks(); unsubBlocks = null; }
  state.blocks = [];
  if (unsubSaved) { unsubSaved(); unsubSaved = null; }
  state.saved = [];
  state.savedReady = false;
  if (unsubMuted) { unsubMuted(); unsubMuted = null; }
  state.muted = [];
  const cr = $("#main .chat-root");
  if (cr) delete cr.dataset.mounted;
  // Prijava ili odjava menja šta igre smeju da prikažu: ponovo ih pokreni pri sledećem iscrtavanju.
  const gr = $("#main .games-root");
  if (gr) delete gr.dataset.mounted;
  if (state.user) {
    unsubFriends = backend.subscribeFriends(state.user.uid, (list) => {
      state.friends = list;
      friendListeners.forEach((fn) => fn());
      if (state.route.name === "user") renderData();
    });
    unsubBlocks = backend.subscribeBlocks(state.user.uid, (list) => {
      state.blocks = list;
      friendListeners.forEach((fn) => fn());
      chatListeners.forEach((fn) => fn());
      renderSidebar();
      renderBottomNav();
      renderData();
    });
    touchStreak();
    unsubSaved = backend.subscribeSaved(state.user.uid, (ids) => {
      state.saved = ids;
      state.savedReady = true;
      ensureSavedSubs();
      renderData();
    });
    unsubMuted = backend.subscribeMuted(state.user.uid, (ids) => {
      state.muted = ids;
      chatListeners.forEach((fn) => fn());
      renderData();
    });
    if (backend.startCall && !calls) {
      calls = initCalls({ backend, user: () => state.user, chats: () => state.chats, toast });
      unsubCalls = backend.subscribeCalls(state.user.uid, (list) => calls && calls.onCalls(list));
    }
    unsubChats = backend.subscribeChats(state.user.uid, (list) => {
      const me = state.user && state.user.username;
      if (chatSeen) {
        const viewing = state.route.name === "chat" ? state.route.chat : "";
        const fresh = list.find((c) => c.lastBy && c.lastBy !== me && !isBlocked(c.lastBy) && !state.muted.includes(c.id) && c.id !== viewing && c.lastAt > (chatSeen.get(c.id) || 0));
        if (fresh) toast(`${fresh.lastBy}: ${fresh.lastText.slice(0, 40)}`);
      }
      chatSeen = new Map(list.map((c) => [c.id, c.lastAt]));
      state.chats = list;
      chatListeners.forEach((fn) => fn());
      renderSidebar();
      renderBottomNav();
    });
    unsubMatches = backend.subscribeMatches(state.user.uid, (list) => {
      const me = state.user && state.user.uid;
      if (matchSeen) {
        const fresh = list.filter((m) => m.status === "invited" && m.guest === me && !matchSeen.has(m.id));
        if (fresh.length) toast(fresh.length === 1 ? `${fresh[0].hostName} te poziva na ${gameName(fresh[0].game).toLowerCase()}. Pogledaj u Igrama.` : `${fresh.length} nova poziva na igru`);
      }
      matchSeen = new Set(list.map((m) => m.id));
      state.matches = list;
      renderSidebar();
      renderBottomNav();
      matchListeners.forEach((fn) => fn());
    });
    unsubNotifs = backend.subscribeNotifications(state.user.uid, (list) => {
      if (notifSeen) {
        const fresh = list.filter((n) => !n.read && !notifSeen.has(n.id));
        if (fresh.length) toast(fresh.length === 1 ? notifPlain(fresh[0]) : `${fresh.length} nove notifikacije`);
      }
      notifSeen = new Set(list.map((n) => n.id));
      state.notifs = list;
      renderAuthBox();
      updateTitle();
      if ($("#dlg").open && $("#dlg").dataset.kind === "notifs") notifsDialog();
    });
    unsubVotes = backend.subscribeMyVotes(state.user.uid, (map) => { state.myVotes = map; renderData(); });
    if (state.user.isAdmin) {
      unsubReports = backend.subscribeReports((r) => { state.reports = r; renderData(); }, () => {});
    }
  }
}

/* ------------------------------------------------------------------ */
/* Iscrtavanje                                                         */
/* ------------------------------------------------------------------ */

let renderScheduled = false;
function renderData() {
  if (renderScheduled) return;
  renderScheduled = true;
  requestAnimationFrame(() => {
    renderScheduled = false;
    // Dok korisnik piše novu objavu, podaci iz baze ne smeju da mu prepišu formu.
    if (state.route.name !== "new") render();
  });
}

function captureFocus() {
  const ae = document.activeElement;
  const main = $("#main");
  if (!ae || !ae.id || !main.contains(ae)) return () => {};
  const id = ae.id;
  const sel = typeof ae.selectionStart === "number" ? [ae.selectionStart, ae.selectionEnd] : null;
  return () => {
    const el = document.getElementById(id);
    if (!el) return;
    el.focus({ preventScroll: true });
    if (sel && el.setSelectionRange) {
      try { el.setSelectionRange(sel[0], sel[1]); } catch (_) { /* ignore */ }
    }
  };
}

function render() {
  const restore = captureFocus();
  renderAuthBox();
  renderSidebar();
  renderAside();
  renderBottomNav();

  let html;
  if (!state.authReady) html = loadingView();
  else if (state.route.name === "invite" && !state.user) html = inviteView();
  else if (!readingAllowed()) html = gateView();
  else {
    switch (state.route.name) {
      case "post": html = postView(); break;
      case "new": html = newPostView(); break;
      case "user": html = userView(); break;
      case "reports": html = reportsView(); break;
      case "games": html = gamesView(); break;
      case "chat": html = chatView(); break;
      case "people": html = peopleView(); break;
      case "saved": html = savedView(); break;
      case "invite": setTimeout(() => { location.hash = "#/"; }, 0); html = loadingView(); break; // već ima nalog
      default: html = feedView();
    }
  }
  if (html === null) { /* igra je već pokrenuta, ne diramo je */ }
  else { unmountGames(); unmountChat(); $("#main").innerHTML = html; }
  updateTitle();
  restore();
  ensurePhotos();
  if (state.route.name === "user") ensureWinners();
  observeImages();
}

// Pobednici prošle nedelje za bedž na profilu (učitava se kad se prvi put otvori profil)
function ensureWinners() {
  if (state.winners || !backend || !readingAllowed()) return;
  state.winners = [];
  loadWinners(backend).then((w) => { state.winners = w; if (state.route.name === "user") render(); });
}
const winnerPills = (name) => (state.winners || []).filter((w) => w.name.toLowerCase() === String(name).toLowerCase())
  .map((w) => `<span class="mod-pill win-pill" title="Prvo mesto prošle nedelje">🏆 Pobednik nedelje: ${esc(gameName(w.game))}</span>`).join(" ");

function ensurePhotos() {
  if (!backend || !readingAllowed()) return;
  const names = new Set();
  const add = (n) => { if (n) names.add(String(n).toLowerCase()); };
  state.posts.forEach((p) => add(p.authorName));
  state.comments.forEach((c) => !c.deleted && add(c.authorName));
  if (state.post) add(state.post.authorName);
  if (state.user) add(state.user.username);
  if (state.route.name === "user") add(state.route.username);
  if (state.route.name === "user") {
    const key = String(state.route.username).toLowerCase();
    if (!(key in stats) && !statsPending.has(key)) {
      statsPending.add(key);
      backend.userStats(key).then(
        (s) => { stats[key] = s; statsPending.delete(key); renderData(); },
        () => { stats[key] = null; statsPending.delete(key); renderData(); }
      );
    }
    if (!(key in ach) && !achPending.has(key)) {
      achPending.add(key);
      backend.loadAchievements(key).then(
        (a) => { ach[key] = a; achPending.delete(key); renderData(); },
        () => { ach[key] = null; achPending.delete(key); renderData(); }
      );
    }
    if (!(key in banners) && !bannerPending.has(key)) {
      bannerPending.add(key);
      backend.loadBanner(key).then(
        (b) => { banners[key] = b || ""; bannerPending.delete(key); renderData(); },
        () => { banners[key] = ""; bannerPending.delete(key); }
      );
    }
  }
  const lv = [...names].filter((n) => !(n in lvls) && !lvlPending.has(n)).slice(0, 90);
  if (lv.length) {
    lv.forEach((n) => lvlPending.add(n));
    backend.loadLevels(lv).then(
      (map) => { lv.forEach((n) => { lvls[n] = map[n]; lvlPending.delete(n); }); renderData(); },
      () => { lv.forEach((n) => lvlPending.delete(n)); }
    );
  }
  const todo = [...names].filter((n) => !(n in photos) && !photoPending.has(n)).slice(0, 80);
  if (!todo.length) return;
  todo.forEach((n) => photoPending.add(n));
  backend.loadPhotos(todo).then(
    (map) => { todo.forEach((n) => { photos[n] = map[n] || ""; photoPending.delete(n); }); renderData(); },
    () => { todo.forEach((n) => { photos[n] = ""; photoPending.delete(n); }); }
  );
}

function updateTitle() {
  const r = state.route;
  let t = "Glas: mesto za razgovor mladih";
  if (r.name === "feed" && r.community) t = `${getCommunity(r.community).name} | Glas`;
  else if (r.name === "post" && state.post) t = `${state.post.title} | Glas`;
  else if (r.name === "new") t = "Nova objava | Glas";
  else if (r.name === "user") t = `${r.username} | Glas`;
  else if (r.name === "reports") t = "Prijave | Glas";
  else if (r.name === "chat") t = "Četovi | Glas";
  else if (r.name === "people") t = "Ljudi | Glas";
  else if (r.name === "saved") t = "Sačuvano | Glas";
  else if (r.name === "invite") t = "Poziv | Glas";
  else if (r.name === "games") t = `${gameName(r.game) || "Igre"} | Glas`;
  const u = unreadCount();
  document.title = u ? `(${u}) ${t}` : t;
}

const newPostHref = () => `#/novo${state.route.name === "feed" && state.route.community ? "/" + enc(state.route.community) : ""}`;

const isStaff = (name) => state.staff.has(String(name || "").toLowerCase());
const shieldIcon = svg('<path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6z"/><path d="M9 12l2 2 4-4"/>', 14);
// Bedž nivoa pored imena (XP upisuje vlasnik pri prijavi, pa se pojavi tek posle njegove prve prijave)
function lvlMark(name) {
  const xp = lvls[String(name).toLowerCase()];
  if (typeof xp !== "number") return "";
  const lv = levelOf(xp);
  return `<span class="lvl-mark" title="Nivo ${lv.n} · ${lv.name}" aria-label="Nivo ${lv.n}">${lv.emoji}</span>`;
}

const staffMark = (name) =>
  (isStaff(name) ? `<span class="staff-mark" title="Moderator" aria-label="Moderator">${shieldIcon}</span>` : "") + lvlMark(name);

const unreadCount = () => state.notifs.filter((n) => !n.read).length;

const NOTIF_TEXT = { reply: "je odgovorio na tvoj komentar u", mention: "te je spomenuo u", comment: "je komentarisao tvoju objavu" };
const notifPlain = (n) =>
  n.type === "reply" ? `${n.fromName} je odgovorio na tvoj komentar` : n.type === "mention" ? `${n.fromName} te je spomenuo` : `${n.fromName} je komentarisao tvoju objavu`;

const bellIcon = svg('<path d="M6 9a6 6 0 0112 0c0 5 2 6 2 7H4c0-1 2-2 2-7M10 20a2 2 0 004 0"/>', 20);

function renderAuthBox() {
  const box = $("#authbox");
  if (!state.authReady) { box.innerHTML = ""; return; }
  const newBtn = `<a class="btn btn-primary hide-sm" href="${newPostHref()}">Nova objava</a>`;
  if (state.user) {
    const unread = unreadCount();
    box.innerHTML = `${newBtn}
      <button class="icon-btn bell" type="button" data-action="notifs" aria-label="Notifikacije${unread ? `, ${unread} nepročitanih` : ""}">${bellIcon}${unread ? `<span class="bell-badge">${unread > 9 ? "9+" : unread}</span>` : ""}</button>
      <a class="user-link" href="#/u/${enc(state.user.username)}">${avatar(state.user.username, "sm")}<span class="user-name">${esc(state.user.username)}</span></a>
      <button class="btn hide-sm" type="button" data-action="logout">Odjavi se</button>`;
  } else {
    box.innerHTML = `${newBtn}
      <button class="btn" type="button" data-action="auth" data-value="login">Prijavi se</button>`;
  }
}

const newForumButton = () =>
  `<button class="btn wide new-forum-btn" type="button" data-action="new-forum">+ Novi forum</button>`;

const canDeleteForum = (c) =>
  Boolean(c && c.custom && state.user && (state.user.isAdmin || c.createdBy === state.user.uid));

// Svoj forum menja autor, a sve forume (i ugrađene) moderator.
const canEditForum = (c) =>
  Boolean(c && state.user && (state.user.isAdmin || (c.custom && c.createdBy === state.user.uid)));

function renderSidebar() {
  const r = state.route;
  const cur = (cond) => (cond ? ' aria-current="page"' : "");
  const reportsLink = state.user && state.user.isAdmin
    ? `<li><a class="side-link" href="#/prijave"${cur(r.name === "reports")}>${emo({ emoji: "🚩", color: "#FF4FA3" })}Prijave${state.reports.length ? `<span class="count">${state.reports.length}</span>` : ""}</a></li>`
    : "";
  $("#sidebar").innerHTML = `
    <h2 class="side-h">Forumi</h2>
    <ul>
      <li><a class="side-link" href="#/"${cur(r.name === "feed" && !r.community)}>${emo(ALL_FORUMS)}Sve objave</a></li>
      ${COMMUNITIES.map((c) => `<li><a class="side-link" href="#/f/${c.id}"${cur(r.name === "feed" && r.community === c.id)}>${emo(c)}${esc(c.name)}${nsfwTag(c)}</a></li>`).join("")}
      ${reportsLink}
    </ul>
    <h2 class="side-h">Zabava</h2>
    <ul>
      <li><a class="side-link" href="#/cet"${cur(r.name === "chat")}>${emo({ emoji: "💬", color: "#2FB4FF" })}Četovi${chatsUnread() ? `<span class="count">${chatsUnread()}</span>` : ""}</a></li>
      <li><a class="side-link" href="#/igre"${cur(r.name === "games")}>${emo({ emoji: "🎮", color: "#6D4AFF" })}Igre${gamesPending() ? `<span class="count">${gamesPending()}</span>` : ""}</a></li>
      <li><a class="side-link" href="#/ljudi"${cur(r.name === "people")}>${emo({ emoji: "🔎", color: "#22C39A" })}Ljudi</a></li>
      <li><a class="side-link" href="#/sacuvano"${cur(r.name === "saved")}>${emo({ emoji: "⭐", color: "#F5B301" })}Sačuvano${state.saved.length ? `<span class="count">${state.saved.length}</span>` : ""}</a></li>
    </ul>
    ${newForumButton()}`;
}

function renderAside() {
  const c = state.route.name === "feed" && state.route.community ? getCommunity(state.route.community) : null;
  $("#aside").innerHTML = `
    <div class="panel">
      <h2>${c ? esc(c.name) : "O Glasu"}</h2>
      <p>${c ? esc(c.desc) : "Šmekerski forum za razgovor o svemu i igranju šmekerskih mini igara."}</p>
      <a class="btn btn-primary wide" href="${newPostHref()}">Šta ima novo?</a>
      <button class="btn wide" type="button" data-action="invite" style="margin-top:8px">Pozovi prijatelje</button>
    </div>
    <div class="panel">
      <h2>Pravila foruma</h2>
      <ol>
        <li><b>BEZ OBJAVLJIVANJA PORNIĆA ILI BILO ČEGA BOLESNOG VAN NSFW FORUMA.</b></li>
        <li>Bez spamovanja.</li>
        <li>Ne deli ničije lične podatke, slike ili bilo šta slično.</li>
      </ol>
      <p class="rules-sign">- срдачно, модератори Напаљени Кер и Чеву</p>
    </div>`;
}

function renderBottomNav() {
  const r = state.route;
  const cur = (cond) => (cond ? ' aria-current="page"' : "");
  const chats = chatsUnread();
  $("#bottom-nav").innerHTML = `
    <a class="bn-item" href="#/"${cur(r.name === "feed")}>${icon.home}Početna</a>
    <button class="bn-item" type="button" data-action="forums">${icon.grid}Forumi</button>
    <a class="bn-plus" href="${newPostHref()}" aria-label="Nova objava">${icon.plus}</a>
    <a class="bn-item" href="#/cet"${cur(r.name === "chat")}>${icon.chat}Četovi${chats ? `<span class="bn-badge">${chats}</span>` : ""}</a>
    <a class="bn-item" href="#/igre"${cur(r.name === "games")}>${icon.games}Igre${gamesPending() ? `<span class="bn-badge">${gamesPending()}</span>` : ""}</a>`;
}

function renderBanner() {
  const el = $("#banner");
  let html = "";
  if (backend.initError) {
    html = `<div class="banner error"><strong>Firebase nije mogao da se učita.</strong> Proveri internet vezu i firebase-config.js. Zasad se prikazuje demo režim: teme se čuvaju samo u ovom pregledaču.</div>`;
  } else if (backend.mode === "demo") {
    html = `<div class="banner"><strong>Demo režim.</strong> Teme se čuvaju samo u ovom pregledaču. Da Glas bude zajednički za sve, popuni firebase-config.js (uputstvo je u README.md).</div>`;
  }
  if (state.user && state.user.emailVerified === false) {
    html += `<div class="banner verify"><strong>Potvrdi email adresu da bi mogao da pišeš.</strong> Dok ne potvrdiš, možeš samo da čitaš. Poslali smo link na ${esc(state.user.email || "tvoj email")}, pogledaj i spam.
      <span class="banner-btns"><button class="btn btn-small" type="button" data-action="verify-resend">Pošalji ponovo</button>
      <button class="btn btn-small btn-primary" type="button" data-action="verify-check">Potvrdio sam</button></span></div>`;
  }
  el.innerHTML = html;
}

/* ---------- Pogledi ---------- */

// Igre imaju sopstveni tajmer i stanje, pa ih ne iscrtavamo iznova pri svakoj izmeni podataka.
function gamesView() {
  const main = $("#main");
  const root = main.querySelector(".games-root");
  const { game = "", match = "" } = state.route;
  const key = match ? `${game}/${match}` : game;
  if (root && root.dataset.game === key && root.dataset.mounted === "1") return null;
  main.innerHTML = `<div class="games-root" data-game="${esc(key)}"></div>`;
  const el = main.querySelector(".games-root");
  mountGames(el, game, {
    matchId: match,
    backend,
    user: () => state.user,
    matches: () => state.matches,
    chats: () => state.chats,
    onMatches: (fn) => { matchListeners.add(fn); return () => matchListeners.delete(fn); },
    friends: () => state.friends,
    onFriends: (fn) => { friendListeners.add(fn); return () => friendListeners.delete(fn); },
    toast,
    login: () => authDialog("login", "Prijavi se da igraš sa drugim korisnicima."),
  });
  el.dataset.game = key;
  el.dataset.mounted = "1";
  return null;
}

// Pretraga korisnika ima polje za kucanje, pa se ne iscrtava iznova pri svakoj izmeni podataka.
// Stranica na koju vodi link za pozivanje: poziv sa imenom onoga ko poziva i dugmad za nalog
function inviteView() {
  const who = state.route.from;
  return `<div class="panel empty"><h2>${who ? `<b>${esc(who)}</b> te poziva na Glas` : "Dobrodošao na Glas"}</h2>
    <p>Mesto za razgovor društva: teme, četovi, igre i tabele rezultata.</p>
    <p><button class="btn btn-primary" type="button" data-action="auth" data-value="register">Napravi nalog</button>
    <button class="btn" type="button" data-action="auth" data-value="login">Već imam nalog</button></p></div>`;
}

const postLink = (id) => `${location.origin}${location.pathname}#/p/${enc(id)}`;

// Deljenje objave: prvo četovi i prijatelji u Glasu, pa druge aplikacije (WhatsApp, Viber, Telegram, "Više…" sa telefona).
function shareDialog(p) {
  const url = postLink(p.id);
  const msg = encodeURIComponent(`${p.title} ${url}`);
  let rows = "";
  if (state.user) {
    const chats = visibleChats(state.chats, state.user.uid, state.blocks).sort((a, b) => b.lastAt - a.lastAt).slice(0, 12);
    const withDm = new Set(chats.filter((c) => c.type === "dm").map((c) => chatTitle(c, state.user.uid).toLowerCase()));
    rows = chats.map((c) => {
      const t = chatTitle(c, state.user.uid);
      return `<li><button class="share-row" type="button" data-action="share-to" data-id="${esc(p.id)}" data-chat="${esc(c.id)}" data-label="${esc(t)}">${c.type === "group" ? "👥" : avatar(t, "sm")}<span>${esc(t)}</span></button></li>`;
    }).join("") + state.friends.filter((f) => !withDm.has(f.id)).slice(0, 12).map((f) =>
      `<li><button class="share-row" type="button" data-action="share-to" data-id="${esc(p.id)}" data-friend="${esc(f.name || f.id)}" data-label="${esc(f.name || f.id)}">${avatar(f.name || f.id, "sm")}<span>${esc(f.name || f.id)}</span></button></li>`).join("");
  }
  openDialog(`<h2>Podeli objavu</h2>
    <p class="share-title">${esc(p.title)}</p>
    ${state.user ? `<h3 class="share-h">U Glasu</h3>${rows ? `<ul class="share-list">${rows}</ul>` : `<p class="share-none">Još nemaš četove ni prijatelje. Pošalji link na drugi način.</p>`}` : ""}
    <h3 class="share-h">Drugde</h3>
    <div class="share-apps">
      <a class="btn" href="https://wa.me/?text=${msg}" target="_blank" rel="noopener noreferrer">WhatsApp</a>
      <a class="btn" href="viber://forward?text=${msg}">Viber</a>
      <a class="btn" href="https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(p.title)}" target="_blank" rel="noopener noreferrer">Telegram</a>
      <button class="btn" type="button" data-action="share-copy" data-id="${esc(p.id)}">Kopiraj link</button>
      ${navigator.share ? `<button class="btn btn-primary" type="button" data-action="share-more" data-id="${esc(p.id)}">Više… (Instagram i ostalo)</button>` : ""}
    </div>
    <div class="row"><button class="btn" type="button" data-action="close-dialog">Zatvori</button></div>`);
}

function inviteLink() {
  return `${location.origin}${location.pathname}#/pozovi/${enc(state.user.username)}`;
}

function inviteDialog() {
  const link = inviteLink();
  openDialog(`<h2>Pozovi prijatelje</h2>
    <p>Pošalji link ili pokaži QR kod. Kad ga otvore, odmah mogu da naprave nalog.</p>
    <div class="qr">${qrSvg(link)}</div>
    <input id="invite-link" class="invite-link" type="text" readonly value="${esc(link)}" aria-label="Link za pozivanje">
    <div class="row"><button class="btn btn-primary" type="button" data-action="invite-copy">Kopiraj link</button>
    ${navigator.share ? `<button class="btn" type="button" data-action="invite-share">Podeli</button>` : ""}
    <button class="btn" type="button" data-action="close-dialog">Zatvori</button></div>`);
}

// Sačuvane objave koje nisu u glavnom spisku (poslednjih 300) prate se pojedinačno, da se i one osvežavaju.
function ensureSavedSubs() {
  if (state.route.name !== "saved" || !backend || !state.user) return;
  const inFeed = new Set(state.posts.map((p) => p.id));
  state.saved.filter((id) => !inFeed.has(id) && !savedSubbed.has(id)).forEach((id) => {
    savedSubbed.add(id);
    const set = (p) => { state.savedExtra[id] = p; renderData(); };
    routeSubs.push(backend.subscribePost(id, set, () => set(null)));
  });
}

function savedView() {
  if (!state.user) {
    return `<div class="panel empty"><h2>Sačuvano</h2><p>Prijavi se da vidiš objave koje si sačuvao.</p><button class="btn btn-primary" type="button" data-action="auth" data-value="login">Prijavi se</button></div>`;
  }
  if (!state.savedReady) return loadingView();
  const list = state.saved
    .map((id) => state.posts.find((p) => p.id === id) || state.savedExtra[id])
    .filter((p) => p && !isBlocked(p.authorName) && (nsfwOk() || !isNsfw(p.community)));
  const head = `<section class="feed-head"><div class="feed-title">${emo({ emoji: "⭐", color: "#F5B301" }, "lg")}<h1>Sačuvano</h1></div>
    <p class="feed-desc">Objave koje si sačuvao zvezdicom. Vidiš ih samo ti.</p></section>`;
  return head + (list.length
    ? `<div class="feed">${list.map(postRow).join("")}</div>`
    : `<div class="panel empty"><h2>Još ništa nisi sačuvao</h2><p>Dodirni ☆ ispod objave da je sačuvaš za kasnije.</p><a class="btn" href="#/">Na objave</a></div>`);
}

function peopleView() {
  const main = $("#main");
  const old = main.querySelector(".people-root");
  if (old && old.dataset.mounted === "1") return null;
  main.innerHTML = `<div class="people-root"><div class="g-wrap">
    <h1 class="g-title"><span aria-hidden="true">🔎</span> Ljudi</h1>
    <p class="g-sub">Upiši početak korisničkog imena. Odavde možeš da otvoriš profil, pošalješ poruku ili dodaš prijatelja.</p>
    <p><button class="btn" type="button" data-action="invite">Pozovi prijatelje</button></p>
    <form class="g-invite" autocomplete="off">
      <input name="q" type="search" placeholder="Korisničko ime" maxlength="21" aria-label="Pretraga korisnika" autocapitalize="off" spellcheck="false">
      <button type="submit" class="btn btn-primary">Traži</button>
    </form>
    <ul class="p-list" aria-live="polite"></ul></div></div>`;
  const root = main.querySelector(".people-root");
  root.dataset.mounted = "1";
  const form = root.querySelector("form");
  const input = form.elements.q;
  const ul = root.querySelector(".p-list");
  let results = null;
  let msg = "";
  let seq = 0;
  let timer = null;

  const row = (r) => {
    let btns = "";
    if (state.user) {
      btns = isBlocked(r.name)
        ? `<span class="g-note">blokiran</span><button class="btn btn-small" type="button" data-action="unblock-user" data-id="${esc(r.name)}">Odblokiraj</button>`
        : `<button class="btn btn-small" type="button" data-action="message-user" data-id="${esc(r.name)}">Poruka</button>${isFriend(r.name)
          ? `<button class="btn btn-small" type="button" data-action="remove-friend" data-id="${esc(r.name)}">Ukloni</button>`
          : `<button class="btn btn-small btn-primary" type="button" data-action="add-friend" data-id="${esc(r.name)}">Dodaj</button>`}`;
    }
    return `<li class="p-row">${avatar(r.name)}<a class="p-name" href="#/u/${enc(r.name)}">${esc(r.name)}</a>${staffMark(r.name)}<span class="p-btns">${btns}</span></li>`;
  };

  function draw() {
    if (!root.isConnected) { friendListeners.delete(draw); return; }
    if (msg) { ul.innerHTML = `<li class="g-note">${esc(msg)}</li>`; return; }
    if (results === null) { ul.innerHTML = ""; return; }
    const me = state.user && state.user.username.toLowerCase();
    const list = results.filter((r) => r.id !== me);
    ul.innerHTML = list.length ? list.map(row).join("") : `<li class="g-note">Nema korisnika sa tim imenom.</li>`;
  }

  async function search() {
    const q = input.value.trim().replace(/^@/, "");
    const mine = ++seq;
    if (!q) { results = null; msg = ""; draw(); return; }
    if (q.length < 2) { results = null; msg = "Upiši bar 2 slova."; draw(); return; }
    try {
      const r = await backend.searchUsers(q);
      if (mine !== seq) return;
      msg = ""; results = r; draw();
      const todo = r.map((x) => x.id).filter((n) => !(n in photos));
      if (todo.length) {
        backend.loadPhotos(todo).then((map) => { todo.forEach((n) => { photos[n] = map[n] || ""; }); draw(); }, () => {});
      }
    } catch (e) {
      if (mine === seq) { results = null; msg = e.message || "Pretraga nije uspela."; draw(); }
    }
  }

  input.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(search, 300); });
  form.addEventListener("submit", (e) => { e.preventDefault(); clearTimeout(timer); search(); });
  friendListeners.add(draw);
  input.focus();
  return null;
}

// Četovi imaju polje za pisanje i sopstvenu pretplatu, pa se ne iscrtavaju iznova pri svakoj izmeni podataka.
function chatView() {
  const main = $("#main");
  const root = main.querySelector(".chat-root");
  const id = state.route.chat || "";
  if (root && root.dataset.chat === id && root.dataset.mounted === "1") return null;
  main.innerHTML = `<div class="chat-root" data-chat="${esc(id)}"></div>`;
  const el = main.querySelector(".chat-root");
  mountChat(el, {
    backend,
    user: () => state.user,
    chats: () => state.chats,
    onChats: (fn) => { chatListeners.add(fn); return () => chatListeners.delete(fn); },
    friends: () => state.friends,
    onFriends: (fn) => { friendListeners.add(fn); return () => friendListeners.delete(fn); },
    blocks: () => state.blocks,
    muted: () => state.muted,
    setMuted: (cid, on) => backend.setMuted(cid, on, state.muted),
    refresh: () => { renderSidebar(); renderBottomNav(); },
    toast,
    format: formatBody,
    photo: photoOf,
    // učitaj slike za imena koja još nemamo, pa javi kad stignu
    loadPhotos: (names, done) => {
      const todo = [...new Set(names.map((n) => String(n || "").toLowerCase()))].filter((n) => n && !(n in photos)).slice(0, 80);
      if (!todo.length) return;
      backend.loadPhotos(todo).then((map) => { todo.forEach((n) => { photos[n] = map[n] || ""; }); done(); }, () => {});
    },
    mark: lvlMark,
    loadLevels: (names, done) => {
      const todo = [...new Set(names.map((n) => String(n || "").toLowerCase()))].filter((n) => n && !(n in lvls) && !lvlPending.has(n)).slice(0, 90);
      if (!todo.length) return;
      todo.forEach((n) => lvlPending.add(n));
      backend.loadLevels(todo).then((map) => { todo.forEach((n) => { lvls[n] = map[n]; lvlPending.delete(n); }); done(); }, () => todo.forEach((n) => lvlPending.delete(n)));
    },
    login: () => authDialog("login", "Prijavi se da šalješ poruke."),
    calls,
  }, id);
  el.dataset.mounted = "1";
  return null;
}

const loadingView = () => `<div aria-busy="true" aria-label="Učitavam">${'<div class="panel skeleton"><span></span><span></span><span></span></div>'.repeat(3)}</div>`;

function gateView() {
  return `<div class="panel empty">
    <h2>Glas je za članove</h2>
    <p>Prijavi se da vidiš teme i da učestvuješ u razgovoru.</p>
    <button class="btn btn-primary" type="button" data-action="auth" data-value="login">Prijavi se</button>
  </div>`;
}

function hotRank(p) {
  const ageH = Math.max(0, (Date.now() - p.createdAt) / 3600000);
  return (p.score + 1) / Math.pow(ageH + 2, 1.4);
}

function sortPosts(list) {
  const arr = [...list];
  if (state.sort === "new") arr.sort((a, b) => b.createdAt - a.createdAt);
  else if (state.sort === "top") arr.sort((a, b) => b.score - a.score || b.createdAt - a.createdAt);
  else arr.sort((a, b) => hotRank(b) - hotRank(a));
  return arr;
}

function votePill(kind, id, score, my, small = false) {
  const cls = score > 0 ? "pos" : score < 0 ? "neg" : "";
  return `<div class="votes ${small ? "sm" : ""}" role="group" aria-label="Glasanje">
    <button class="vote up ${my === 1 ? "on" : ""}" id="vote-${kind}-${esc(id)}-up" type="button" data-action="vote" data-kind="${kind}" data-id="${esc(id)}" data-value="1" aria-pressed="${my === 1}" aria-label="Glasaj za">${icon.up}</button>
    <span class="score ${cls}">${score}</span>
    <button class="vote down ${my === -1 ? "on" : ""}" id="vote-${kind}-${esc(id)}-down" type="button" data-action="vote" data-kind="${kind}" data-id="${esc(id)}" data-value="-1" aria-pressed="${my === -1}" aria-label="Glasaj protiv">${icon.down}</button>
  </div>`;
}

const canDelete = (item) => state.user && (state.user.uid === item.authorId || state.user.isAdmin);
const canReport = (item) => !state.user || state.user.uid !== item.authorId;

function postHead(p) {
  const c = getCommunity(p.community);
  return `<header class="post-head">
    ${avatar(p.authorName)}
    <div class="who">
      <a class="name" href="#/u/${enc(p.authorName)}">${esc(p.authorName)}</a>${staffMark(p.authorName)}
      <div class="sub">
        <a class="chip" href="#/f/${esc(c.id)}">${emo(c, "sm")}${esc(c.name)}</a>
        <time datetime="${new Date(p.createdAt).toISOString()}">${ago(p.createdAt)}</time>
        ${p.editedAt ? `<span class="edited" title="Izmenjeno ${esc(ago(p.editedAt))}">izmenjeno</span>` : ""}
      </div>
    </div>
  </header>`;
}

function postMedia(p) {
  const own = p.imageId
    ? (images[p.imageId]
        ? `<img class="post-img" src="${esc(images[p.imageId])}" alt="Slika uz objavu">`
        : p.imageId in images ? "" : `<div class="post-img img-ph" data-img-id="${esc(p.imageId)}" aria-label="Slika se učitava"></div>`)
    : "";
  if (!p.url) return own;
  const yt = youtubeId(p.url);
  const img = yt
    ? `<div class="yt"><iframe src="https://www.youtube-nocookie.com/embed/${yt}" title="YouTube video" loading="lazy" referrerpolicy="strict-origin-when-cross-origin" allow="encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe></div>`
    : isImageUrl(p.url)
    ? `<img class="post-img" src="${esc(p.url)}" alt="Slika uz objavu" loading="lazy" referrerpolicy="no-referrer">`
    : isVideoUrl(p.url)
      ? `<video class="post-video" src="${esc(p.url)}" controls preload="metadata" playsinline></video>`
      : isAudioUrl(p.url)
        ? `<audio class="post-audio" src="${esc(p.url)}" controls preload="none"></audio>`
        : "";
  return `${own}${img}<a class="link-out" href="${esc(p.url)}" target="_blank" rel="noopener noreferrer nofollow">${icon.link}${esc(img ? domainOf(p.url) : p.url.length > 60 ? domainOf(p.url) : p.url)}</a>`;
}

// Anketa: svaka opcija je dugme sa trakom koja pokazuje procenat; klik daje (ili menja) glas
function pollHtml(p) {
  if (!Array.isArray(p.poll)) return "";
  const votes = Object.values(p.pollVotes || {});
  const total = votes.length;
  const mine = state.user ? (p.pollVotes || {})[state.user.uid] : undefined;
  return `<div class="poll" role="group" aria-label="Anketa">${p.poll.map((o, i) => {
    const n = votes.filter((v) => v === i).length;
    const pct = total ? Math.round((n * 100) / total) : 0;
    return `<button type="button" class="poll-opt${mine === i ? " on" : ""}" data-action="poll" data-id="${esc(p.id)}" data-value="${i}" style="--pct:${pct}%" aria-pressed="${mine === i}">
      <span class="poll-t">${mine === i ? "✓ " : ""}${esc(o)}</span><b>${pct}%</b></button>`;
  }).join("")}<p class="poll-n"><b>${total}</b> <span>${total === 1 ? "glas" : "glasova"}</span></p></div>`;
}

function savePill(id) {
  const on = state.saved.includes(id);
  return `<button class="pill ghost save${on ? " on" : ""}" type="button" data-action="save-post" data-id="${esc(id)}" aria-pressed="${on}" aria-label="${on ? "Ukloni iz sačuvanih" : "Sačuvaj objavu"}">${on ? "★" : "☆"}</button>`;
}

function postFoot(p, full) {
  return `<footer class="post-foot">
    ${votePill("posts", p.id, p.score, state.myVotes[p.id] || 0)}
    ${full
      ? `<span class="pill" aria-label="${pluralComments(p.commentCount || 0)}">${icon.comment} ${p.commentCount || 0}</span>`
      : `<a class="pill" href="#/p/${esc(p.id)}" aria-label="${pluralComments(p.commentCount || 0)}">${icon.comment} ${p.commentCount || 0}</a>`}
    ${state.user ? savePill(p.id) : ""}
    <button class="pill ghost" type="button" data-action="share-post" data-id="${esc(p.id)}">${icon.share} Podeli</button>
    ${canReport(p) ? `<button class="pill ghost" type="button" data-action="report" data-type="post" data-id="${esc(p.id)}">${icon.flag} Prijavi</button>` : ""}
    ${full && canEdit(p) ? `<button class="pill ghost" type="button" data-action="edit-post" data-id="${esc(p.id)}">✎ Izmeni</button>` : ""}
    ${canDelete(p) ? `<button class="pill ghost danger" type="button" data-action="delete-post" data-id="${esc(p.id)}">${icon.trash} Obriši</button>` : ""}
  </footer>
  ${reactionsHtml(p.reactions, state.user && state.user.uid, p.id, state.reactOpen === p.id, "data-action", true)}`;
}

function postRow(p) {
  return `<article class="post">
    ${postHead(p)}
    <h2 class="post-title"><a href="#/p/${esc(p.id)}">${esc(p.title)}</a></h2>
    ${postMedia(p)}
    ${p.body ? `<p class="post-snippet">${esc(stkLabel(snippet(p.body)))}</p>` : ""}
    ${pollHtml(p)}
    ${postFoot(p, false)}
  </article>`;
}

function sortBar() {
  const tabs = [["hot", "Popularno"], ["new", "Novo"], ["top", "Najbolje"]];
  return `<div class="toolbar"><div class="seg" role="group" aria-label="Redosled">
    ${tabs.map(([v, l]) => `<button type="button" data-action="sort" data-value="${v}" aria-pressed="${state.sort === v}">${l}</button>`).join("")}
  </div></div>`;
}

// NSFW forumi (18+): potvrda se pamti na ovom uređaju
const nsfwOk = () => { try { return localStorage.getItem("glas.nsfw18") === "1"; } catch (_) { return false; } };
const nsfwTag = (c) => (c && c.nsfw ? '<span class="nsfw-tag">18+</span>' : "");
const nsfwGate = (c) => `<div class="panel empty nsfw-gate"><h2>🔞 Sadržaj samo za odrasle</h2><p><b>${esc(c.name)}</b></p><p>Ovaj forum je označen kao NSFW i može da sadrži neprimeren sadržaj. Nastavi samo ako imaš 18 ili više godina.</p><div class="row"><a class="btn" href="#/">Nazad</a><button class="btn btn-primary" type="button" data-action="nsfw-ok">Imam 18+ i želim da vidim</button></div></div>`;

function feedView() {
  const r = state.route;
  if (r.community && !COMMUNITIES.some((c) => c.id === r.community)) {
    if (!state.forumsLoaded) return loadingView();
    return `<div class="panel empty"><h2>Ovaj forum ne postoji</h2><p>Izaberi neki od foruma.</p><a class="btn" href="#/">Sve objave</a></div>`;
  }
  const c = r.community ? getCommunity(r.community) : null;
  const q = state.query.trim().toLowerCase();

  let list = state.posts.filter((p) => (c ? p.community === c.id : !isNsfw(p.community)) && !isBlocked(p.authorName));
  if (q) list = list.filter((p) => `${p.title} ${p.body} ${p.authorName}`.toLowerCase().includes(q));
  list = sortPosts(list);

  const head = `<section class="feed-head">
    <div class="feed-title">${emo(c || ALL_FORUMS, "lg")}<h1>${c ? esc(c.name) : "Sve objave"}${nsfwTag(c)}</h1></div>
    ${c ? `<p class="feed-desc">${esc(c.desc)}</p>` : ""}
    ${canEditForum(c) || canDeleteForum(c) ? `<div class="forum-tools">
      ${canEditForum(c) ? `<button class="btn btn-small" type="button" data-action="edit-forum" data-id="${esc(c.id)}">Uredi forum</button>` : ""}
      ${canDeleteForum(c) ? `<button class="btn btn-small" type="button" data-action="delete-forum" data-id="${esc(c.id)}">Obriši forum</button>` : ""}
    </div>` : ""}
  </section>`;

  let body;
  if (c && c.nsfw && !nsfwOk()) {
    body = nsfwGate(c);
  } else if (state.postsError) {
    body = `<div class="panel empty"><h2>Objave nisu učitane</h2><p>${esc(state.postsError.message)}</p></div>`;
  } else if (!state.postsLoaded) {
    body = loadingView();
  } else if (!list.length) {
    body = q
      ? `<div class="panel empty"><h2>Nema rezultata za „${esc(state.query.trim())}“</h2><p>Probaj drugu reč ili pogledaj sve forume.</p></div>`
      : `<div class="panel empty"><h2>Ovde je još tiho</h2><p>Pokreni prvu temu${c ? ` na forumu ${esc(c.name)}` : ""}.</p><a class="btn btn-primary" href="${newPostHref()}">Šta ima novo?</a></div>`;
  } else {
    body = `<div class="feed">${list.map(postRow).join("")}</div>`;
  }
  return head + (!c && !q ? qotdCard() : "") + sortBar() + body;
}

const isFriend = (name) => state.friends.some((f) => f.id === String(name).toLowerCase());

const isBlocked = (name) => state.blocks.some((b) => b.id === String(name || "").toLowerCase());

function friendButtons(name) {
  if (isBlocked(name)) {
    return `<button class="btn" type="button" data-action="unblock-user" data-id="${esc(name)}">Odblokiraj</button>`;
  }
  const msg = `<button class="btn" type="button" data-action="message-user" data-id="${esc(name)}">Pošalji poruku</button>`;
  const fr = isFriend(name)
    ? `<button class="btn" type="button" data-action="remove-friend" data-id="${esc(name)}">Ukloni iz prijatelja</button>`
    : `<button class="btn btn-primary" type="button" data-action="add-friend" data-id="${esc(name)}">Dodaj u prijatelje</button>`;
  return `${msg}${fr}<button class="btn ghost" type="button" data-action="block-user" data-id="${esc(name)}">Blokiraj</button>`;
}

function userView() {
  const name = state.route.username;
  const list = sortPosts(state.posts.filter((p) => p.authorName.toLowerCase() === name.toLowerCase() && !isNsfw(p.community)));
  const mine = state.user && state.user.username.toLowerCase() === name.toLowerCase();
  const canBanner = mine || (state.user && state.user.isAdmin);
  const bn = bannerOf(name);
  const head = `<div class="profile-card"><div class="profile-banner" style="--h:${hue(name)}">
      ${bn ? `<img src="${esc(bn)}" alt="">` : ""}
      ${canBanner ? `<div class="banner-tools">
        ${mine ? `<label class="btn btn-small" for="banner-input" tabindex="0">${bn ? "Promeni baner" : "Dodaj baner"}</label>
          <input id="banner-input" type="file" accept="image/*" hidden>` : ""}
        ${bn ? `<button class="btn btn-small" type="button" data-action="remove-banner" data-id="${esc(name)}">Ukloni baner</button>` : ""}
      </div>` : ""}
    </div>
    <section class="profile-head">
    ${avatar(name, "xxl")}
    <div>
      <h1>${esc(name)}${lvlMark(name)}</h1>
      ${isStaff(name) ? `<span class="mod-pill" title="Moderator Glasa">${shieldIcon}Moderator</span>` : ""}
      ${winnerPills(name)}${streakPill(name)}
      <p class="feed-desc">${pluralPosts(list.length)} među poslednjih 300 na Glasu.</p>
    </div>
    <div class="profile-actions">
      ${mine ? `<label class="btn" for="photo-input" tabindex="0">${photoOf(name) ? "Promeni sliku" : "Dodaj sliku"}</label>
        <input id="photo-input" type="file" accept="image/*" hidden>` : ""}
      ${(mine || (state.user && state.user.isAdmin)) && photoOf(name)
        ? `<button class="btn" type="button" data-action="remove-photo" data-id="${esc(name)}">Ukloni sliku</button>` : ""}
      ${mine ? `<button class="btn" type="button" data-action="logout">Odjavi se</button>` : ""}
      ${!mine && state.user ? friendButtons(name) : ""}
    </div>
  </section></div>${mine ? `<div class="form-error" id="photo-error" role="alert"></div>` : ""}${levelCard(name, list)}${achCard(name)}`;
  const body = !state.postsLoaded
    ? loadingView()
    : list.length
      ? `<div class="feed">${list.map(postRow).join("")}</div>`
      : `<div class="panel empty"><h2>Nema objava</h2><p>Ovaj korisnik još nije pokrenuo nijednu temu.</p></div>`;
  return head + sortBar() + body;
}

/* ---------- Objava i komentari ---------- */

function postView() {
  if (state.post === undefined) return loadingView();
  if (state.post === null) {
    return `<div class="panel empty"><h2>Objava ne postoji</h2><p>Možda je obrisana ili je link pogrešan.</p><a class="btn" href="#/">Nazad na sve objave</a></div>`;
  }
  const p = state.post;
  const c = getCommunity(p.community);
  if (c.nsfw && !nsfwOk()) return nsfwGate(c);

  const article = `<article class="post post-full">
    ${postHead(p)}
    <h1 class="post-title">${esc(p.title)}</h1>
    ${postMedia(p)}
    ${p.body ? `<div class="prose">${formatBody(p.body)}</div>` : ""}
    ${pollHtml(p)}
    ${postFoot(p, true)}
  </article>`;

  const composer = state.user
    ? `<form class="panel composer" data-form="comment">
        <h2>Dodaj komentar</h2>
        <textarea id="new-comment" name="body" rows="4" maxlength="${LIMITS.comment}" placeholder="Šta ti je na umu?" aria-label="Komentar">${esc(state.draftComment)}</textarea>
        <div class="form-error" role="alert"></div>
        <div class="row"><button class="btn btn-primary" type="submit">Komentariši</button><button class="btn" type="button" data-action="pick-sticker" data-target="new-comment">🏷 Sličica</button></div>
      </form>`
    : `<div class="panel composer"><h2>Dodaj komentar</h2><p style="color:var(--ink-2);margin:6px 0 12px">Prijavi se da uđeš u razgovor.</p><button class="btn btn-primary" type="button" data-action="auth" data-value="login">Prijavi se</button></div>`;

  const count = state.comments.length;
  const comments = `<section class="panel comments" aria-label="Komentari">
    <div class="comments-head">
      <h2>${count ? pluralComments(count) : "Komentari"}</h2>
      <div class="seg" role="group" aria-label="Redosled komentara">
        <button type="button" data-action="csort" data-value="best" aria-pressed="${state.commentSort === "best"}">Najbolji</button>
        <button type="button" data-action="csort" data-value="new" aria-pressed="${state.commentSort === "new"}">Najnoviji</button>
      </div>
    </div>
    ${!state.commentsLoaded ? '<div class="skeleton"><span></span><span></span></div>' : count ? buildCommentTree() : `<p style="color:var(--ink-2)">Još nema komentara. Napiši prvi.</p>`}
  </section>`;

  return `<p class="crumbs"><a href="#/f/${esc(c.id)}">Nazad na ${esc(c.name)}</a></p>${article}${composer}${comments}`;
}

function buildCommentTree() {
  const byParent = {};
  const ids = new Set(state.comments.map((c) => c.id));
  state.comments.forEach((c) => {
    const key = c.parentId && ids.has(c.parentId) ? c.parentId : "root";
    (byParent[key] = byParent[key] || []).push(c);
  });
  const cmp = state.commentSort === "new"
    ? (a, b) => b.createdAt - a.createdAt
    : (a, b) => b.score - a.score || a.createdAt - b.createdAt;
  Object.values(byParent).forEach((arr) => arr.sort(cmp));

  // Posle MAX nivoa odgovori se više ne uvlače (inače na telefonu tekst ostane širok jedno slovo),
  // nego idu jedan ispod drugog sa oznakom „↳ ime“ kome se odgovara.
  const MAX = window.matchMedia("(max-width: 760px)").matches ? 3 : 6;
  const node = (c, depth, replyTo) => {
    const kids = byParent[c.id] || [];
    const folded = state.collapsed.has(c.id);
    const nest = depth + 1 < MAX;
    const my = state.myVotes[c.id] || 0;
    const cls = ["comment", kids.length && !folded && nest ? "" : "leaf"].filter(Boolean).join(" ");
    const parentName = c.deleted ? "[obrisano]" : c.authorName;
    const author = c.deleted ? "[obrisano]" : `<span class="c-who"><a class="author" href="#/u/${enc(c.authorName)}">${esc(c.authorName)}</a>${staffMark(c.authorName)}</span>`;
    const av = c.deleted ? `<span class="avatar sm" style="background:var(--surface-2)" aria-hidden="true"></span>` : avatar(c.authorName, "sm");

    let content = "";
    if (!folded) {
      const actions = c.deleted || isBlocked(c.authorName) ? "" : `<div class="c-actions">
          ${votePill("comments", c.id, c.score, my, true)}
          <button class="pill ghost" type="button" data-action="reply-open" data-id="${esc(c.id)}">${icon.reply} Odgovori</button>
          ${canReport(c) ? `<button class="pill ghost" type="button" data-action="report" data-type="comment" data-id="${esc(c.id)}">${icon.flag} Prijavi</button>` : ""}
          ${canDelete(c) ? `<button class="pill ghost danger" type="button" data-action="delete-comment" data-id="${esc(c.id)}">${icon.trash} Obriši</button>` : ""}
        </div>`;
      const replyForm = state.reply && state.reply.id === c.id
        ? `<form class="reply-form" data-form="reply" data-parent="${esc(c.id)}">
            <textarea id="reply-input" name="body" rows="3" maxlength="${LIMITS.comment}" placeholder="Tvoj odgovor" aria-label="Tvoj odgovor">${esc(state.reply.text)}</textarea>
            <div class="form-error" role="alert"></div>
            <div class="row"><button class="btn btn-primary" type="submit">Odgovori</button><button class="btn" type="button" data-action="pick-sticker" data-target="reply-input">🏷 Sličica</button><button class="btn" type="button" data-action="reply-cancel">Otkaži</button></div>
          </form>`
        : "";
      const hidden = !c.deleted && isBlocked(c.authorName);
      content = `<div class="c-body prose ${c.deleted || hidden ? "removed" : ""}">${c.deleted ? "[obrisano]" : hidden ? "Komentar blokiranog korisnika je sakriven." : formatBody(c.body)}</div>
        ${actions}${replyForm}
        <div class="children">${nest ? kids.map((k) => node(k, depth + 1)).join("") : ""}</div>`;
    }

    return `<div class="${cls}" id="c-${esc(c.id)}">
      <button class="thread" type="button" data-action="collapse" data-id="${esc(c.id)}" aria-label="${folded ? "Prikaži nit" : "Sakrij nit"}" aria-expanded="${!folded}">${av}</button>
      <div class="c-main">
        <div class="c-head">${author}${replyTo ? `<span class="reply-to">↳ ${esc(replyTo)}</span>` : ""}<time>${ago(c.createdAt)}</time>
          ${folded ? `<button class="collapse-note" type="button" data-action="collapse" data-id="${esc(c.id)}">Prikaži komentar${kids.length ? ` i ${kids.length} ${kids.length === 1 ? "odgovor" : "odgovora"}` : ""}</button>` : ""}
        </div>
        ${content}
      </div>
    </div>${!nest && !folded ? kids.map((k) => node(k, depth, parentName)).join("") : ""}`;
  };

  return (byParent.root || []).map((c) => node(c, 0)).join("");
}

/* ---------- Nova objava ---------- */

/* ---------- Otpremanje na Cloudinary (kad je podešen u uploads-config.js) ---------- */

const PICK_HINT = () => (uploadsEnabled ? "Slika do 10 MB, video ili audio do 100 MB." : "Slika se automatski smanji.");

function downscaleImage(file) {
  // Fotografije se smanje na najviše 1600 px pre slanja: brže je i staje u ograničenje.
  return new Promise((resolve) => {
    if (file.type === "image/gif") return resolve(file);
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const k = Math.min(1, 1600 / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * k);
      c.height = Math.round(img.height * k);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      c.toBlob((b) => resolve(b && b.size < file.size ? new File([b], "slika.jpg", { type: "image/jpeg" }) : file), "image/jpeg", 0.86);
    };
    img.onerror = () => { URL.revokeObjectURL(url); resolve(file); };
    img.src = url;
  });
}

function sendToCloudinary(file, onProgress) {
  return new Promise((resolve, reject) => {
    const fd = new FormData();
    fd.append("file", file);
    fd.append("upload_preset", uploads.uploadPreset);
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `https://api.cloudinary.com/v1_1/${encodeURIComponent(uploads.cloudName)}/auto/upload`);
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100)); };
    xhr.onerror = () => reject(new Error("Otpremanje nije uspelo. Proveri internet vezu."));
    xhr.onload = () => {
      let res = null;
      try { res = JSON.parse(xhr.responseText); } catch (_) { /* ignore */ }
      if (xhr.status >= 200 && xhr.status < 300 && res && res.public_id) return resolve(res);
      const msg = res && res.error && res.error.message;
      reject(new Error(msg ? `Otpremanje nije uspelo: ${msg}` : "Otpremanje nije uspelo. Probaj ponovo."));
    };
    xhr.send(fd);
  });
}

function mediaUrlFrom(res, audio = false) {
  const base = `https://res.cloudinary.com/${encodeURIComponent(uploads.cloudName)}`;
  const v = res.version ? `v${res.version}/` : "";
  if (audio) {
    // Cloudinary audio vodi kao "video"; formati koje pregledač ne svira se pretvaraju u mp3.
    const ok = /^(mp3|m4a|wav|ogg|aac|opus)$/i.test(res.format || "");
    return `${base}/video/upload/${v}${res.public_id}.${ok ? res.format : "mp3"}`;
  }
  if (res.resource_type === "video") {
    const ok = /^(mp4|webm|ogv)$/i.test(res.format || "");
    return `${base}/video/upload/${v}${res.public_id}.${ok ? res.format : "mp4"}`;
  }
  return `${base}/image/upload/c_limit,w_1600,q_auto/${v}${res.public_id}.${res.format === "gif" ? "gif" : "jpg"}`;
}

async function uploadMedia(file) {
  const say = (t, err = false) => { const s = document.getElementById("np-upload-status"); if (s) { s.textContent = t; s.classList.toggle("err", err); } };
  if (state.uploading) return;
  const isAudio = /^audio\//.test(file.type) || (!file.type && AUDIO_EXT.test(file.name));
  const isVideo = !isAudio && /^video\//.test(file.type);
  const isImage = !isAudio && /^image\//.test(file.type);
  if (!isVideo && !isImage && !isAudio) return say("Izaberi sliku, video ili audio fajl.", true);
  if ((isVideo || isAudio) && file.size > MEDIA_LIMITS.video) return say("Fajl je veći od 100 MB. Izaberi manji.", true);
  state.uploading = true;
  const btn = document.querySelector('form[data-form="newpost"] button[type="submit"]');
  if (btn) btn.disabled = true;
  try {
    say("Priprema…");
    const toSend = isImage ? await downscaleImage(file) : file;
    if (isImage && toSend.size > MEDIA_LIMITS.image) throw new Error("Slika je veća od 10 MB. Izaberi manju.");
    const res = await sendToCloudinary(toSend, (p) => say(`Otpremanje ${p}%`));
    const url = mediaUrlFrom(res, isAudio);
    if (url.length > LIMITS.url) throw new Error("Adresa fajla je predugačka. Probaj drugi fajl.");
    state.draft.url = url;
    state.draft.image = "";
    const input = document.getElementById("np-url");
    if (input) input.value = url;
    const pv = document.getElementById("np-preview");
    if (pv) pv.innerHTML = draftPreview();
    say("Gotovo. Fajl će biti uz objavu.");
  } catch (e) {
    say(e.message || "Otpremanje nije uspelo.", true);
  } finally {
    state.uploading = false;
    if (btn) btn.disabled = false;
  }
}

function pickMedia(file) {
  return uploadsEnabled ? uploadMedia(file) : pickPostImage(file);
}

/* ---------- Slike uz objavu (čuvaju se u bazi kad Cloudinary nije podešen) ---------- */

const IMAGE_MAX_CHARS = 250000; // data URL; pravila baze dozvoljavaju do 300000

// Fotografija se smanji (najduža strana do 1000 px) i čuva kao JPEG koji staje u dokument baze.
function shrinkImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      try {
        for (const [max, q] of [[1000, 0.8], [1000, 0.65], [800, 0.6], [640, 0.5], [480, 0.5]]) {
          const k = Math.min(1, max / Math.max(img.width, img.height));
          const c = document.createElement("canvas");
          c.width = Math.max(1, Math.round(img.width * k));
          c.height = Math.max(1, Math.round(img.height * k));
          const ctx = c.getContext("2d");
          ctx.fillStyle = "#fff";
          ctx.fillRect(0, 0, c.width, c.height);
          ctx.drawImage(img, 0, 0, c.width, c.height);
          const out = c.toDataURL("image/jpeg", q);
          if (out.length <= IMAGE_MAX_CHARS) return resolve(out);
        }
        reject(new Error("Slika je prevelika. Probaj drugu."));
      } catch (e) { reject(e); }
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("Ovu sliku ne mogu da otvorim. Probaj JPG ili PNG.")); };
    img.src = url;
  });
}

async function pickPostImage(file) {
  const say = (t, err = false) => { const s = document.getElementById("np-upload-status"); if (s) { s.textContent = t; s.classList.toggle("err", err); } };
  if (!/^image\//.test(file.type)) return say("Izaberi sliku (JPG, PNG ili WebP).", true);
  try {
    say("Priprema slike…");
    state.draft.image = await shrinkImage(file);
    const pv = document.getElementById("np-preview");
    if (pv) pv.innerHTML = draftPreview();
    say("Slika je spremna.");
  } catch (e) {
    say(e.message || "Slika nije učitana.", true);
  }
}

// Slike iz baze se učitavaju tek kad se približe ekranu, da lista objava ostane brza.
const images = {};
const imagePending = new Set();
let imageObserver = null;

function loadImage(id) {
  if (id in images || imagePending.has(id) || !backend) return;
  imagePending.add(id);
  backend.loadImages([id]).then(
    (m) => { images[id] = m[id] || ""; imagePending.delete(id); renderData(); },
    () => { images[id] = ""; imagePending.delete(id); renderData(); }
  );
}

function observeImages() {
  if (imageObserver) imageObserver.disconnect();
  const nodes = [...document.querySelectorAll("[data-img-id]")].filter((n) => !(n.dataset.imgId in images));
  if (!nodes.length) return;
  if (!("IntersectionObserver" in window)) return nodes.forEach((n) => loadImage(n.dataset.imgId));
  imageObserver = new IntersectionObserver((entries) => {
    entries.forEach((e) => { if (e.isIntersecting) { loadImage(e.target.dataset.imgId); imageObserver.unobserve(e.target); } });
  }, { rootMargin: "500px" });
  nodes.forEach((n) => imageObserver.observe(n));
}

function youtubeId(url) {
  try {
    const u = new URL(url);
    const h = u.hostname.replace(/^www\.|^m\./, "");
    let id = "";
    if (h === "youtu.be") id = u.pathname.slice(1).split("/")[0];
    else if (h === "youtube.com" || h === "music.youtube.com") {
      if (u.pathname === "/watch") id = u.searchParams.get("v") || "";
      else { const m = u.pathname.match(/^\/(?:shorts|embed|live)\/([^/]+)/); id = m ? m[1] : ""; }
    }
    return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : "";
  } catch (_) {
    return "";
  }
}

function draftPreview() {
  const d = state.draft;
  let el = "";
  if (d.image) el = `<img class="upload-preview" src="${esc(d.image)}" alt="Pregled slike">`;
  else if (isImageUrl(d.url)) el = `<img class="upload-preview" src="${esc(d.url)}" alt="Pregled slike" referrerpolicy="no-referrer">`;
  else if (isVideoUrl(d.url)) el = `<video class="upload-preview" src="${esc(d.url)}" controls preload="metadata" playsinline></video>`;
  else if (isAudioUrl(d.url)) el = `<audio class="post-audio" src="${esc(d.url)}" controls preload="none"></audio>`;
  return el ? `${el}<button class="btn btn-small" type="button" data-action="clear-media">Ukloni</button>` : "";
}

function newPostView() {
  if (!state.user) {
    return `<div class="panel empty"><h2>Prijavi se da pokreneš temu</h2><p>Nalog se pravi za minut.</p>
      <button class="btn btn-primary" type="button" data-action="auth" data-value="login">Prijavi se</button></div>`;
  }
  const d = state.draft;
  const options = COMMUNITIES.filter((c) => !c.adminOnly || state.user.isAdmin);
  return `<form class="panel new-post" data-form="newpost" novalidate>
    <h1>Šta ima novo?</h1>
    <label class="field"><span>Forum</span>
      <select id="np-community" name="community" data-draft="community" required>
        <option value="" ${d.community ? "" : "selected"} disabled>Izaberi forum</option>
        ${options.map((c) => `<option value="${c.id}" ${d.community === c.id ? "selected" : ""}>${c.emoji} ${esc(c.name)}</option>`).join("")}
      </select>
    </label>
    <label class="field"><span>Naslov</span>
      <input id="np-title" name="title" type="text" maxlength="${LIMITS.title}" data-draft="title" value="${esc(d.title)}" placeholder="O čemu hoćeš da pričaš?" required>
    </label>
    <label class="field"><span>Tekst (nije obavezan)</span>
      <textarea id="np-body" name="body" rows="8" maxlength="${LIMITS.body}" data-draft="body" placeholder="Ovde možeš detaljnije">${esc(d.body)}</textarea>
    </label>
    <div class="field"><button class="btn btn-small" type="button" data-action="pick-sticker" data-target="np-body">🏷 Dodaj sličicu u tekst</button></div>
    <div class="field">
      <span>Anketa (nije obavezno)</span>
      ${[0, 1, 2, 3].map((i) => `<input class="np-poll" name="poll${i}" type="text" maxlength="40" data-draft="poll${i}" value="${esc(d["poll" + i] || "")}" placeholder="Opcija ${i + 1}${i < 2 ? "" : " (nije obavezna)"}" aria-label="Opcija ankete ${i + 1}">`).join("")}
      <small>Popuni bar dve opcije da se objavi anketa. Svako može da glasa jednom, a glas može da promeni.</small>
    </div>
    <div class="field">
      <span>${uploadsEnabled ? "Slika, video ili audio (nije obavezno)" : "Slika (nije obavezno)"}</span>
      <div class="upload-row">
        <label class="btn" for="np-file" tabindex="0">${uploadsEnabled ? "Dodaj fajl" : "Dodaj sliku"}</label>
        <input id="np-file" type="file" accept="${uploadsEnabled ? "image/*,video/*,audio/*,.mp3,.m4a,.wav,.ogg,.oga,.aac,.opus,.flac" : "image/*"}" hidden>
        <span class="upload-status" id="np-upload-status" aria-live="polite">${state.uploading ? "Otpremanje u toku…" : PICK_HINT()}</span>
      </div>
      <div id="np-preview">${draftPreview()}</div>
    </div>
    <label class="field"><span>Link (nije obavezno)</span>
      <input id="np-url" name="url" type="url" maxlength="${LIMITS.url}" data-draft="url" value="${esc(d.url)}" placeholder="https://">
      <small>YouTube link se prikazuje kao video. Link do slike (.jpg, .png, .gif, .webp) ili audio fajla (.mp3) prikazuje se direktno u objavi. Ne objavljuj lične podatke, svoje ni tuđe.</small>
    </label>
    <div class="form-error" role="alert"></div>
    <div class="form-actions">
      <button class="btn btn-primary" type="submit">Objavi</button>
      <a class="btn" href="#/${state.draft.community ? "f/" + state.draft.community : ""}">Otkaži</a>
    </div>
  </form>`;
}

/* ---------- Prijave (admin) ---------- */

function reportsView() {
  if (!state.user || !state.user.isAdmin) {
    return `<div class="panel empty"><h2>Samo za administratore</h2><p>Ovu stranicu mogu da vide samo moderatori.</p><a class="btn" href="#/">Nazad na Glas</a></div>`;
  }
  const head = `<section class="feed-head"><div class="feed-title">${emo({ emoji: "🚩", color: "#FF4FA3" }, "lg")}<h1>Prijave</h1></div>
    <p class="feed-desc">Sadržaj koji su članovi prijavili. Obriši ga ili odbaci prijavu.</p></section>`;
  if (!state.reports.length) {
    return head + `<div class="panel empty"><h2>Nema prijava</h2><p>Kad neko prijavi objavu ili komentar, pojaviće se ovde.</p></div>`;
  }
  return head + `<div class="panel reports-list">${state.reports.map((r) => `
    <div class="report">
      <strong>${r.targetType === "post" ? "Objava" : r.targetType === "message" ? "Poruka u četu" : "Komentar"}</strong> <span style="color:var(--ink-3)">${ago(r.createdAt)}</span>
      <p>Razlog: ${esc(r.reason || "nije naveden")}</p>
      <p class="snippet">${esc(r.snippet)}</p>
      <div class="row">
        ${r.targetType === "message" ? "" : `<a class="btn" href="#/p/${esc(r.postId)}">Otvori</a>
        <button class="btn btn-danger" type="button" data-action="remove-reported" data-type="${esc(r.targetType)}" data-id="${esc(r.targetId)}" data-report="${esc(r.id)}">Obriši sadržaj</button>`}
        <button class="btn" type="button" data-action="dismiss-report" data-report="${esc(r.id)}">Odbaci prijavu</button>
      </div>
    </div>`).join("")}</div>`;
}

/* ------------------------------------------------------------------ */
/* Dijalozi                                                            */
/* ------------------------------------------------------------------ */

function openDialog(html) {
  const d = $("#dlg");
  delete d.dataset.kind;
  d.innerHTML = `<div class="dlg">${html}</div>`;
  if (!d.open) d.showModal();
  const first = d.querySelector("input, textarea, select");
  if (first) first.focus();
}
function closeDialog() {
  const d = $("#dlg");
  if (d.open) d.close();
}

function notifsDialog() {
  const list = state.notifs;
  openDialog(`<h2>Notifikacije</h2>
    <button class="btn wide push-entry" type="button" data-action="push-settings">📱 Obaveštenja na telefonu</button>
    ${list.length
      ? `<ul class="notif-list">${list.map((n) => `<li><a href="#/p/${esc(n.postId)}" data-notif="${esc(n.id)}" class="${n.read ? "" : "unread"}">
          <span class="notif-text"><b>${esc(n.fromName)}</b> ${NOTIF_TEXT[n.type] || NOTIF_TEXT.comment} „${esc(n.postTitle)}“</span>
          <span class="notif-time">${ago(n.createdAt)}</span></a>
          <button class="notif-del" type="button" data-action="notif-delete" data-id="${esc(n.id)}" aria-label="Obriši notifikaciju">×</button></li>`).join("")}</ul>`
      : `<p>Za sada nema ništa novo. Ovde se pojavljuje kad neko komentariše tvoju objavu, odgovori na tvoj komentar ili te spomene sa @ime.</p>`}
    <div class="row">
      ${unreadCount() ? `<button class="btn" type="button" data-action="notifs-read-all">Označi sve kao pročitano</button>` : ""}
      ${list.length ? `<button class="btn" type="button" data-action="notifs-clear">Obriši sve</button>` : ""}
      <button class="btn btn-primary" type="button" data-action="close-dialog">Zatvori</button>
    </div>`);
  $("#dlg").dataset.kind = "notifs";
}

const PUSH_LABELS = { messages: "Poruke u četovima", games: "Igre: poziv, prihvaćen poziv i tvoj potez", comments: "Komentari, odgovori i kad te neko spomene sa @ime", qotd: "Pitanje dana, svakog dana u 18h" };
const PUSH_WHY = {
  config: "Push još nije podešen na ovom sajtu: u firebase-config.js treba popuniti pushConfig (uputstvo je u README.md).",
  ios: "Na iPhone-u prvo dodaj Glas na početni ekran (Podeli → Dodaj na početni ekran) i otvori ga sa ikonice.",
  browser: "Ovaj pregledač ne podržava obaveštenja. Probaj Chrome.",
  demo: "Obaveštenja na telefonu rade samo kad je povezan Firebase.",
};

async function pushDialog() {
  if (needLogin("Prijavi se da uključiš obaveštenja na telefonu.")) return;
  openDialog(`<h2>Obaveštenja na telefonu</h2><p>Učitavam…</p>`);
  $("#dlg").dataset.kind = "push";
  let st = { on: false, denied: false, prefs: { messages: true, games: true, comments: true } };
  try { st = await backend.pushState(); } catch (e) { toast(e.message); }
  if (!$("#dlg").open || $("#dlg").dataset.kind !== "push") return;
  const why = PUSH_WHY[backend.pushAvailable()] || "";
  const note = why || (st.denied ? (isNative
    ? "Obaveštenja su isključena za aplikaciju. Podešavanja telefona → Aplikacije → Glas → Obaveštenja → uključi."
    : "Obaveštenja su blokirana u pregledaču. Klikni na katanac pored adrese sajta → Obaveštenja → Dozvoli, pa osveži stranicu.") : "");
  openDialog(`<h2>Obaveštenja na telefonu</h2>
    <p>Stižu i kad je Glas zatvoren: na zaključanom ekranu i u traci sa obaveštenjima.</p>
    ${note ? `<p class="note">${esc(note)}</p>` : ""}
    ${!isNative && /android/i.test(navigator.userAgent) ? `<p class="note">📱 Imaš Android? <a href="${APK_URL}">Preuzmi Glas aplikaciju</a>: obaveštenja tamo rade najpouzdanije.</p>` : ""}
    <p>Na ovom uređaju: <b>${st.on ? "uključena ✅" : "isključena"}</b></p>
    <h3 style="font-size:1rem;margin:16px 0 8px">Šta da stiže</h3>
    ${Object.keys(PUSH_LABELS).map((k) => `<label class="check"><input type="checkbox" data-push-pref="${k}"${st.prefs[k] ? " checked" : ""}> ${PUSH_LABELS[k]}</label>`).join("")}
    <p style="font-size:.85rem;color:var(--ink-3)">Izbor važi za sve tvoje uređaje.</p>
    <div class="row" style="flex-wrap:wrap">
      ${why ? "" : st.on
        ? `<button class="btn" type="button" data-action="push-test">Pošalji probno</button><button class="btn" type="button" data-action="push-off">Isključi ovde</button>`
        : `<button class="btn btn-primary" type="button" data-action="push-on">Uključi na ovom uređaju</button>`}
      <button class="btn" type="button" data-action="close-dialog">Zatvori</button>
    </div>`);
  $("#dlg").dataset.kind = "push";
}

const pushPrefsFromDialog = () => {
  const prefs = {};
  document.querySelectorAll("#dlg [data-push-pref]").forEach((c) => { prefs[c.dataset.pushPref] = c.checked; });
  return prefs;
};

function forumsDialog() {
  const r = state.route;
  const cur = (cond) => (cond ? ' aria-current="page"' : "");
  openDialog(`<h2>Forumi</h2>
    <ul class="forum-list sidebar-list" style="list-style:none;padding:0;margin:0">
      <li><a class="side-link" href="#/"${cur(r.name === "feed" && !r.community)}>${emo(ALL_FORUMS)}Sve objave</a></li>
      ${COMMUNITIES.map((c) => `<li><a class="side-link" href="#/f/${c.id}"${cur(r.name === "feed" && r.community === c.id)}>${emo(c)}${esc(c.name)}${nsfwTag(c)}</a></li>`).join("")}
      ${state.user ? `<li><a class="side-link" href="#/sacuvano">${emo({ emoji: "⭐", color: "#F5B301" })}Sačuvano</a></li>` : ""}
      ${state.user && state.user.isAdmin ? `<li><a class="side-link" href="#/prijave">${emo({ emoji: "🚩", color: "#FF4FA3" })}Prijave</a></li>` : ""}
    </ul>
    ${newForumButton()}`);
}

function authDialog(mode = "login", note = "") {
  const reg = mode === "register";
  const demoHint = backend.mode === "demo" && !reg
    ? `<p class="demo-hint">Demo nalozi: <code>admin@demo.rs</code> / <code>admin123</code> (administrator) ili <code>luka_g@demo.rs</code> / <code>demo123</code>. Možeš i da napraviš svoj nalog.</p>`
    : "";
  openDialog(`
    <div class="tabs" role="tablist">
      <button class="tab ${reg ? "" : "on"}" type="button" role="tab" aria-selected="${!reg}" data-action="auth" data-value="login">Prijava</button>
      <button class="tab ${reg ? "on" : ""}" type="button" role="tab" aria-selected="${reg}" data-action="auth" data-value="register">Registracija</button>
    </div>
    ${note ? `<p class="note">${esc(note)}</p>` : ""}
    <form data-form="${mode}" novalidate>
      ${reg ? `<label class="field"><span>Korisničko ime</span>
        <input name="username" type="text" autocomplete="username" maxlength="20" required>
        <small>3–20 znakova: slova bez dijakritika, brojevi, tačka i donja crta. Vidljivo je svima, pa ne moraš da koristiš pravo ime.</small></label>` : ""}
      <label class="field"><span>Email</span><input name="email" type="email" autocomplete="email" required></label>
      <label class="field"><span>Lozinka</span><input name="password" type="password" autocomplete="${reg ? "new-password" : "current-password"}" minlength="6" required>${reg ? "<small>Najmanje 6 znakova.</small>" : ""}</label>
      <div class="form-error" role="alert"></div>
      <button class="btn btn-primary wide" type="submit">${reg ? "Napravi nalog" : "Prijavi se"}</button>
    </form>
    ${demoHint}`);
}

function forumDialog(edit = null) {
  const colors = edit && !FORUM_COLORS.includes(edit.color) ? [edit.color, ...FORUM_COLORS] : FORUM_COLORS;
  const pick = edit ? edit.color : FORUM_COLORS[0];
  const sw = colors.map((c) =>
    `<label class="swatch" style="--c:${esc(c)}"><input type="radio" name="color" value="${esc(c)}" ${c === pick ? "checked" : ""}><span></span></label>`).join("");
  const em = FORUM_EMOJIS.map((e) => `<button class="emoji-pick" type="button" data-action="pick-emoji" data-value="${e}">${e}</button>`).join("");
  openDialog(`<h2>${edit ? "Uredi forum" : "Novi forum"}</h2>
    <p>${edit ? "Adresa foruma ostaje ista, a objave se ne diraju." : "Forum se odmah pojavljuje u listi svima. Možeš da ga obrišeš kad god hoćeš."}</p>
    <form data-form="forum" novalidate>
      ${edit ? `<input type="hidden" name="id" value="${esc(edit.id)}">` : ""}
      <label class="field"><span>Naziv</span>
        <input name="name" type="text" maxlength="${FORUM_LIMITS.name}" placeholder="npr. Anime" value="${edit ? esc(edit.name) : ""}" required>
      </label>
      <label class="field"><span>Opis (nije obavezan)</span>
        <input name="desc" type="text" maxlength="${FORUM_LIMITS.desc}" placeholder="O čemu se ovde priča?" value="${edit ? esc(edit.desc) : ""}">
      </label>
      <div class="field"><span>Ikonica</span>
        <input id="forum-emoji" name="emoji" type="text" maxlength="8" value="${edit ? esc(edit.emoji) : "💬"}" class="emoji-input" aria-label="Emoji">
        <div class="emoji-row">${em}</div>
      </div>
      <div class="field"><span>Boja</span><div class="swatches">${sw}</div></div>
      ${state.user && state.user.isAdmin && (!edit || edit.custom) ? `<label class="check"><input name="adminOnly" type="checkbox" ${edit && edit.adminOnly ? "checked" : ""}> Objavljuju samo moderatori (kao Novosti)</label>` : ""}
      ${!edit || (edit.custom && state.user && state.user.isAdmin) ? `<label class="check"><input name="nsfw" type="checkbox" ${edit && edit.nsfw ? "checked" : ""}> 🔞 NSFW forum (18+): objave se ne vide u „Sve objave“, pretrazi ni na profilima</label>` : ""}
      <div class="form-error" role="alert"></div>
      <div class="row">
        <button class="btn" type="button" data-action="close-dialog">Otkaži</button>
        <button class="btn btn-primary" type="submit">${edit ? "Sačuvaj" : "Napravi forum"}</button>
      </div>
    </form>`);
}

const canEdit = (item) => Boolean(state.user && state.user.uid === item.authorId);

function editPostDialog(p) {
  openDialog(`<h2>Izmeni objavu</h2>
    <p>Forum i slika ostaju isti. Pored objave će pisati da je izmenjena.</p>
    <form data-form="editpost" data-id="${esc(p.id)}" novalidate>
      <label class="field"><span>Naslov</span>
        <input name="title" type="text" maxlength="${LIMITS.title}" value="${esc(p.title)}" required>
      </label>
      <label class="field"><span>Tekst</span>
        <textarea name="body" rows="8" maxlength="${LIMITS.body}">${esc(p.body || "")}</textarea>
      </label>
      <label class="field"><span>Link (nije obavezan)</span>
        <input name="url" type="text" maxlength="${LIMITS.url}" value="${esc(p.url || "")}">
      </label>
      <div class="form-error" role="alert"></div>
      <div class="row">
        <button class="btn" type="button" data-action="close-dialog">Otkaži</button>
        <button class="btn btn-primary" type="submit">Sačuvaj</button>
      </div>
    </form>`);
}

function confirmDialog({ title, text, action, data, label = "Obriši" }) {
  openDialog(`<h2>${esc(title)}</h2><p>${esc(text)}</p>
    <div class="row">
      <button class="btn" type="button" data-action="close-dialog">Otkaži</button>
      <button class="btn btn-danger" type="button" data-action="${action}" ${Object.entries(data || {}).map(([k, v]) => `data-${k}="${esc(v)}"`).join(" ")}>${esc(label)}</button>
    </div>`);
}

function reportDialog(type, id) {
  openDialog(`<h2>Prijavi ${type === "post" ? "objavu" : "komentar"}</h2>
    <p>Moderatori će pregledati prijavu. Tvoje ime se ne prikazuje drugim članovima.</p>
    <form data-form="report" data-type="${esc(type)}" data-id="${esc(id)}">
      <label class="field"><span>Razlog</span>
        <select name="reason" required>
          <option>Vređanje ili maltretiranje</option>
          <option>Neprimeren sadržaj</option>
          <option>Lični podaci</option>
          <option>Spam</option>
          <option>Nešto drugo</option>
        </select>
      </label>
      <div class="form-error" role="alert"></div>
      <div class="row">
        <button class="btn" type="button" data-action="close-dialog">Otkaži</button>
        <button class="btn btn-primary" type="submit">Prijavi</button>
      </div>
    </form>`);
}

/* ------------------------------------------------------------------ */
/* Radnje                                                              */
/* ------------------------------------------------------------------ */

// Slika se smanji na 128x128 (centrirano) i čuva kao mali JPEG, pa ne treba poseban prostor za slike.
function resizeToJpeg(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      try {
        for (const [side, q] of [[128, 0.82], [128, 0.65], [96, 0.7], [96, 0.5]]) {
          const c = document.createElement("canvas");
          c.width = c.height = side;
          const ctx = c.getContext("2d");
          const s = Math.min(img.width, img.height);
          ctx.fillStyle = "#fff";
          ctx.fillRect(0, 0, side, side);
          ctx.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, side, side);
          const out = c.toDataURL("image/jpeg", q);
          if (out.length <= PHOTO_MAX) return resolve(out);
        }
        reject(new Error("Slika je prevelika. Probaj drugu."));
      } catch (e) { reject(e); }
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("Ovu sliku ne mogu da otvorim. Probaj JPG ili PNG.")); };
    img.src = url;
  });
}

// Baner: isečak odnosa 3:1, 900x300, JPEG koji staje u dokument baze.
// crop = {x, y, w, h} (deo slike od 0 do 1); bez njega se uzima centriran isečak.
function bannerFromFile(file, crop) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      try {
        for (const [w, q] of [[900, 0.82], [900, 0.68], [720, 0.62], [600, 0.55], [480, 0.5]]) {
          const h = Math.round(w / 3);
          const c = document.createElement("canvas");
          c.width = w;
          c.height = h;
          const ctx = c.getContext("2d");
          ctx.fillStyle = "#fff";
          ctx.fillRect(0, 0, w, h);
          const k = Math.max(w / img.width, h / img.height); // popuni ceo baner
          let sw = w / k, sh = h / k, sx = (img.width - sw) / 2, sy = (img.height - sh) / 2;
          if (crop) {
            sw = Math.min(img.width, crop.w * img.width); sh = Math.min(img.height, crop.h * img.height);
            sx = Math.min(img.width - sw, Math.max(0, crop.x * img.width)); sy = Math.min(img.height - sh, Math.max(0, crop.y * img.height));
          }
          ctx.drawImage(img, sx, sy, sw, sh, 0, 0, w, h);
          const out = c.toDataURL("image/jpeg", q);
          if (out.length <= BANNER_MAX) return resolve(out);
        }
        reject(new Error("Slika je prevelika. Probaj drugu."));
      } catch (e) { reject(e); }
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("Ovu sliku ne mogu da otvorim. Probaj JPG ili PNG.")); };
    img.src = url;
  });
}

// Izbor dela slike za baner: prevuci sliku i približi je klizačem.
function cropBannerDialog(file) {
  if (!/^image\//.test(file.type)) { toast("Izaberi sliku (JPG, PNG ili WebP)."); return; }
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.onerror = () => { URL.revokeObjectURL(url); toast("Ovu sliku ne mogu da otvorim. Probaj JPG ili PNG."); };
  img.onload = () => {
    openDialog(`<h2>Izaberi deo slike za baner</h2>
      <p>Prevuci sliku da namestiš kadar, a klizačem je približi.</p>
      <div class="crop-frame" id="crop-frame"><img id="crop-img" src="${url}" alt="" draggable="false"></div>
      <label class="field"><span>Zumiranje</span><input id="crop-zoom" type="range" min="1" max="4" step="0.01" value="1"></label>
      <div class="row">
        <button class="btn" type="button" data-action="close-dialog">Otkaži</button>
        <button class="btn btn-primary" type="button" id="crop-save">Sačuvaj baner</button>
      </div>`);
    $("#dlg").addEventListener("close", () => URL.revokeObjectURL(url), { once: true });
    const frame = $("#crop-frame"), im = $("#crop-img"), zoom = $("#crop-zoom");
    const fw = frame.clientWidth, fh = frame.clientHeight;
    const base = Math.max(fw / img.width, fh / img.height); // najmanje zumiranje: slika popunjava ceo okvir
    let k = base, ox = (fw - img.width * k) / 2, oy = (fh - img.height * k) / 2;
    const paint = () => {
      ox = Math.min(0, Math.max(fw - img.width * k, ox));
      oy = Math.min(0, Math.max(fh - img.height * k, oy));
      im.style.width = img.width * k + "px"; im.style.height = img.height * k + "px";
      im.style.transform = `translate(${ox}px, ${oy}px)`;
    };
    const setZoom = (z) => { // zumira oko središta okvira
      const cx = (fw / 2 - ox) / k, cy = (fh / 2 - oy) / k;
      k = base * z; ox = fw / 2 - cx * k; oy = fh / 2 - cy * k;
      paint();
    };
    paint();
    zoom.addEventListener("input", () => setZoom(Number(zoom.value)));
    frame.addEventListener("wheel", (e) => {
      e.preventDefault();
      zoom.value = String(Math.min(4, Math.max(1, Number(zoom.value) - e.deltaY / 500)));
      setZoom(Number(zoom.value));
    }, { passive: false });
    let drag = null;
    frame.addEventListener("pointerdown", (e) => { drag = { id: e.pointerId, x: e.clientX, y: e.clientY, ox, oy }; frame.setPointerCapture(e.pointerId); });
    frame.addEventListener("pointermove", (e) => {
      if (!drag || drag.id !== e.pointerId) return;
      ox = drag.ox + e.clientX - drag.x; oy = drag.oy + e.clientY - drag.y;
      paint();
    });
    const stop = () => { drag = null; };
    frame.addEventListener("pointerup", stop);
    frame.addEventListener("pointercancel", stop);
    $("#crop-save").addEventListener("click", () => {
      const crop = { x: -ox / k / img.width, y: -oy / k / img.height, w: fw / k / img.width, h: fh / k / img.height };
      closeDialog();
      uploadBanner(file, crop);
    });
  };
  img.src = url;
}

async function uploadBanner(file, crop) {
  const box = document.getElementById("photo-error");
  if (box) box.textContent = "";
  try {
    if (!state.user) return;
    if (!/^image\//.test(file.type)) throw new Error("Izaberi sliku (JPG, PNG ili WebP).");
    const dataUrl = await bannerFromFile(file, crop);
    await backend.setBanner(dataUrl);
    banners[state.user.username.toLowerCase()] = dataUrl;
    toast("Baner je promenjen");
    render();
  } catch (e) {
    if (box) box.textContent = e.message || "Baner nije sačuvan.";
    else toast(e.message || "Baner nije sačuvan.");
  }
}

async function uploadPhoto(file) {
  const box = document.getElementById("photo-error");
  if (box) box.textContent = "";
  try {
    if (!state.user) return;
    if (!/^image\//.test(file.type)) throw new Error("Izaberi sliku (JPG, PNG ili WebP).");
    const dataUrl = await resizeToJpeg(file);
    await backend.setPhoto(dataUrl);
    photos[state.user.username.toLowerCase()] = dataUrl;
    toast("Slika je promenjena");
    render();
  } catch (e) {
    if (box) box.textContent = e.message || "Slika nije sačuvana.";
    else toast(e.message || "Slika nije sačuvana.");
  }
}

// Ko dobija notifikaciju kad komentarišem: autor komentara na koji odgovaram, pa autor objave.
function notifyTargets(parentId) {
  const out = [];
  const me = state.user && state.user.uid;
  const parent = parentId ? state.comments.find((c) => c.id === parentId) : null;
  if (parent && parent.authorId && parent.authorId !== me && !parent.deleted) out.push({ uid: parent.authorId, type: "reply" });
  const owner = state.post && state.post.authorId;
  if (owner && owner !== me && !out.some((t) => t.uid === owner)) out.push({ uid: owner, type: "comment" });
  return out;
}

function needLogin(note) {
  if (state.user) return false;
  authDialog("login", note);
  return true;
}

async function handleVote(kind, id, value) {
  if (needLogin("Prijavi se da bi glasao.")) return;
  const key = kind + id;
  if (state.busy.has(key)) return;
  const my = state.myVotes[id] || 0;
  const next = my === value ? 0 : value;
  state.busy.add(key);
  try {
    await backend.vote(kind, id, next);
  } catch (e) {
    toast(e.message);
  } finally {
    state.busy.delete(key);
  }
}

function findContent(type, id) {
  if (type === "post") return state.post && state.post.id === id ? state.post : state.posts.find((p) => p.id === id) || state.savedExtra[id];
  return state.comments.find((c) => c.id === id);
}

async function runAction(el) {
  const a = el.dataset.action;
  const id = el.dataset.id;
  const v = el.dataset.value;

  switch (a) {
    case "auth": return authDialog(v);
    case "forums": return forumsDialog();
    case "clear-media": {
      state.draft.image = "";
      if (isImageUrl(state.draft.url) || isVideoUrl(state.draft.url) || isAudioUrl(state.draft.url)) {
        state.draft.url = "";
        const input = document.getElementById("np-url");
        if (input) input.value = "";
      }
      const pv = document.getElementById("np-preview");
      if (pv) pv.innerHTML = draftPreview();
      const st = document.getElementById("np-upload-status");
      if (st) { st.textContent = PICK_HINT(); st.classList.remove("err"); }
      return;
    }
    case "new-forum":
      if (needLogin("Prijavi se da napraviš forum.")) return;
      return forumDialog();
    case "pick-emoji": { const i = document.getElementById("forum-emoji"); if (i) i.value = v; return; }
    case "notifs": return notifsDialog();
    case "push-settings": return pushDialog();
    case "qotd-all": qotd.all = !qotd.all; return render();
    case "qotd-set":
      openDialog(`<h2>Pitanje dana</h2>
        <form data-form="qotd-set">
          <label class="field"><span>Današnje pitanje (${esc(qotd.day)})</span>
            <input id="qotd-q-input" type="text" name="question" minlength="5" maxlength="200" required value="${esc(qotd.question || qotdQuestion(qotd.day))}"></label>
          <div class="row" style="flex-wrap:wrap">
            <button class="btn" type="button" data-action="qotd-random">🎲 Nasumično</button>
            <button class="btn btn-primary" type="submit">Postavi</button>
            <button class="btn" type="button" data-action="close-dialog">Otkaži</button>
          </div>
        </form>`);
      return;
    case "qotd-random": {
      const input = $("#qotd-q-input");
      let q;
      do q = QOTD[Math.floor(Math.random() * QOTD.length)]; while (q === input.value && QOTD.length > 1);
      input.value = q;
      return;
    }
    case "qotd-del":
      try { await backend.deleteQotd(qotd.day, id); toast("Odgovor je obrisan"); } catch (e) { toast(e.message); }
      return loadQotd(true);
    case "push-on":
      el.disabled = true;
      try { await backend.enablePush(pushPrefsFromDialog()); toast("Obaveštenja su uključena"); } catch (e) { toast(e.message); }
      return pushDialog();
    case "push-off":
      try { await backend.disablePush(); toast("Obaveštenja su isključena na ovom uređaju"); } catch (e) { toast(e.message); }
      return pushDialog();
    case "push-test":
      el.disabled = true;
      try { toast(await backend.testPush()); } catch (e) { toast(e.message); }
      el.disabled = false;
      return;
    case "notif-delete":
      try { await backend.deleteNotifications([id]); } catch (e) { toast(e.message); }
      return;
    case "notifs-clear":
      try { await backend.clearNotifications(); toast("Notifikacije obrisane"); } catch (e) { toast(e.message); }
      return;
    case "notifs-read-all":
      backend.markNotificationsRead(state.notifs.filter((n) => !n.read).map((n) => n.id));
      return;
    case "nsfw-ok":
      try { localStorage.setItem("glas.nsfw18", "1"); } catch (_) { /* bez memorije */ }
      renderData();
      return;
    case "pick-sticker": {
      if (!state.user) return;
      const sid = await pickSticker(state.user, toast);
      const ta = document.getElementById(el.dataset.target);
      if (!sid || !ta) return;
      const tag = `[st:${sid}]`;
      const s = ta.selectionStart == null ? ta.value.length : ta.selectionStart;
      const e2 = ta.selectionEnd == null ? s : ta.selectionEnd;
      ta.value = ta.value.slice(0, s) + tag + ta.value.slice(e2);
      ta.selectionStart = ta.selectionEnd = s + tag.length;
      ta.dispatchEvent(new Event("input", { bubbles: true }));
      ta.focus();
      return;
    }
    case "edit-forum": {
      const c = COMMUNITIES.find((x) => x.id === id);
      if (c && canEditForum(c)) forumDialog(c);
      return;
    }
    case "delete-forum":
      return confirmDialog({ title: "Obrisati forum?", text: "Forum nestaje iz liste. Objave iz njega ostaju i vide se u „Sve objave“. Ovo ne može da se vrati.", action: "do-delete-forum", data: { id } });
    case "do-delete-forum":
      try {
        await backend.deleteForum(id);
        closeDialog();
        toast("Forum obrisan");
        if (state.route.name === "feed" && state.route.community === id) location.hash = "#/";
      } catch (e) { closeDialog(); toast(e.message); }
      return;
    case "invite":
      if (needLogin("Prijavi se da bi pozvao prijatelje.")) return;
      return inviteDialog();
    case "invite-copy": {
      const link = inviteLink();
      try { await navigator.clipboard.writeText(link); } catch (_) { const i = $("#invite-link"); i.select(); document.execCommand("copy"); }
      return toast("Link je kopiran");
    }
    case "share-post": {
      const p = state.post && state.post.id === id ? state.post : state.posts.find((x) => x.id === id) || state.savedExtra[id];
      if (p) shareDialog(p);
      return;
    }
    case "share-to": {
      const p = state.post && state.post.id === id ? state.post : state.posts.find((x) => x.id === id) || state.savedExtra[id];
      if (!p || !state.user) return;
      el.disabled = true;
      try {
        const cid = el.dataset.chat || (await backend.openDm(el.dataset.friend));
        await backend.sendMessage(cid, `${p.title}\n${postLink(p.id)}`, null, "");
        closeDialog();
        toast(`Poslato: ${el.dataset.label}`);
      } catch (e) { el.disabled = false; toast(e.message || "Nije poslato."); }
      return;
    }
    case "share-copy":
      try { await navigator.clipboard.writeText(postLink(id)); toast("Link objave je kopiran"); } catch (_) { toast(postLink(id)); }
      return;
    case "share-more": {
      const p = state.post && state.post.id === id ? state.post : state.posts.find((x) => x.id === id) || state.savedExtra[id];
      try { await navigator.share({ title: p ? p.title : "Glas", url: postLink(id) }); } catch (_) { /* odustao */ }
      return;
    }
    case "invite-share":
      try { await navigator.share({ title: "Glas", text: "Dođi na Glas", url: inviteLink() }); } catch (_) { /* odustao */ }
      return;
    case "close-dialog": return closeDialog();
    case "logout":
      await backend.logout();
      toast("Odjava uspešna");
      if (["new", "reports", "user"].includes(state.route.name)) location.hash = "#/";
      return;
    case "vote": return handleVote(el.dataset.kind, id, Number(v));
    case "save-post":
      if (needLogin("Prijavi se da sačuvaš objavu.")) return;
      try { await backend.savePost(id, !state.saved.includes(id), state.saved.length); } catch (e) { toast(e.message); }
      return;
    case "poll":
      if (needLogin("Prijavi se da bi glasao.")) return;
      try { await backend.votePoll(id, Number(v)); } catch (e) { toast(e.message); }
      return;
    case "react-open":
      state.reactOpen = state.reactOpen === id ? "" : id;
      return render();
    case "react": {
      if (needLogin("Prijavi se da bi reagovao.")) return;
      const p = findContent("post", id);
      const mine = p && p.reactions && p.reactions[state.user.uid];
      state.reactOpen = "";
      render();
      try { await backend.reactPost(id, mine === v ? "" : v); } catch (e) { toast(e.message); }
      return;
    }
    case "sort": state.sort = v; return render();
    case "csort": state.commentSort = v; return render();
    case "collapse":
      if (state.collapsed.has(id)) state.collapsed.delete(id); else state.collapsed.add(id);
      return render();
    case "reply-open":
      if (needLogin("Prijavi se da bi odgovorio.")) return;
      state.reply = { id, text: "" };
      render();
      { const t = document.getElementById("reply-input"); if (t) t.focus(); }
      return;
    case "reply-cancel": state.reply = null; return render();
    case "report":
      if (needLogin("Prijavi se da bi prijavio sadržaj.")) return;
      return reportDialog(el.dataset.type, id);
    case "delete-post":
      return confirmDialog({ title: "Obrisati objavu?", text: "Objava i komentari ispod nje više se neće videti. Ovo ne može da se vrati.", action: "do-delete-post", data: { id } });
    case "delete-comment":
      return confirmDialog({ title: "Obrisati komentar?", text: "Umesto teksta pisaće „[obrisano]“. Odgovori ispod ostaju. Ovo ne može da se vrati.", action: "do-delete-comment", data: { id } });
    case "do-delete-post":
      try {
        await backend.deletePost(id);
        closeDialog();
        toast("Obrisano");
        if (state.route.name === "post") location.hash = "#/";
      } catch (e) { closeDialog(); toast(e.message); }
      return;
    case "do-delete-comment":
      try {
        await backend.deleteComment(id);
        closeDialog();
        toast("Obrisano");
      } catch (e) { closeDialog(); toast(e.message); }
      return;
    case "remove-reported":
      try {
        if (el.dataset.type === "post") await backend.deletePost(id);
        else await backend.deleteComment(id);
        await backend.dismissReport(el.dataset.report);
        toast("Obrisano");
      } catch (e) { toast(e.message); }
      return;
    case "remove-banner":
      try {
        await backend.removeBanner(id);
        banners[String(id).toLowerCase()] = "";
        toast("Baner uklonjen");
        render();
      } catch (e) { toast(e.message); }
      return;
    case "remove-photo":
      try {
        await backend.removePhoto(id);
        photos[String(id).toLowerCase()] = "";
        toast("Slika uklonjena");
        render();
      } catch (e) { toast(e.message); }
      return;
    case "add-friend":
      try {
        await backend.addFriend(id, state.friends.length);
        toast(`${id} je dodat u prijatelje`);
      } catch (e) { toast(e.message); }
      return;
    case "remove-friend":
      try {
        await backend.removeFriend(id);
        toast(`${id} je uklonjen iz prijatelja`);
      } catch (e) { toast(e.message); }
      return;
    case "message-user":
      try {
        const cid = await backend.openDm(id);
        location.hash = `#/cet/${cid}`;
      } catch (e) { toast(e.message); }
      return;
    case "block-user":
      return confirmDialog({
        title: `Blokirati ${id}?`,
        text: "Neće moći da ti piše ni da te poziva u igru, a njegove objave i komentari biće sakriveni kod tebe. Možeš da ga odblokiraš kad god hoćeš.",
        action: "do-block-user", data: { id }, label: "Blokiraj",
      });
    case "do-block-user":
      try {
        await backend.blockUser(id, state.blocks.length);
        closeDialog();
        toast(`${id} je blokiran`);
      } catch (e) { closeDialog(); toast(e.message); }
      return;
    case "unblock-user":
      try {
        await backend.unblockUser(id);
        toast(`${id} je odblokiran`);
      } catch (e) { toast(e.message); }
      return;
    case "verify-resend":
      try {
        await backend.sendVerification();
        toast("Poslali smo novi link. Proveri i spam.");
      } catch (e) { toast(e.message); }
      return;
    case "verify-check":
      try {
        toast(await backend.refreshVerification() ? "Email je potvrđen. Hvala!" : "Još nije potvrđeno. Otvori link iz mejla, pa probaj ponovo.");
      } catch (e) { toast(e.message); }
      return;
    case "edit-post": {
      const p = state.post && state.post.id === id ? state.post : state.posts.find((x) => x.id === id);
      if (p && canEdit(p)) editPostDialog(p);
      return;
    }
    case "dismiss-report":
      try {
        await backend.dismissReport(el.dataset.report);
        toast("Prijava odbačena");
      } catch (e) { toast(e.message); }
      return;
  }
}

async function submitForm(form) {
  const kind = form.dataset.form;
  const errBox = form.querySelector(".form-error");
  const btn = form.querySelector('button[type="submit"]');
  const setError = (m) => { if (errBox) errBox.textContent = m || ""; };
  const fd = new FormData(form);
  setError("");
  if (btn) btn.disabled = true;

  try {
    switch (kind) {
      case "login":
        await backend.login({ email: String(fd.get("email")).trim(), password: String(fd.get("password")) });
        closeDialog();
        toast("Prijava uspešna");
        break;
      case "register":
        await backend.register({
          username: String(fd.get("username")).trim(),
          email: String(fd.get("email")).trim(),
          password: String(fd.get("password")),
        });
        closeDialog();
        toast("Nalog je napravljen");
        break;
      case "editpost":
        await backend.updatePost(form.dataset.id, {
          title: String(fd.get("title")),
          body: String(fd.get("body")),
          url: String(fd.get("url")),
        });
        closeDialog();
        toast("Izmena je sačuvana");
        break;
      case "forum": {
        if (fd.get("id")) {
          const fid = String(fd.get("id"));
          await backend.updateForum(fid, {
            name: String(fd.get("name")),
            desc: String(fd.get("desc")),
            emoji: String(fd.get("emoji")),
            color: String(fd.get("color")),
            adminOnly: fd.get("adminOnly") === "on",
            nsfw: fd.get("nsfw") === "on",
          });
          closeDialog();
          toast("Forum je sačuvan");
          break;
        }
        const id = await backend.createForum({
          name: String(fd.get("name")),
          desc: String(fd.get("desc")),
          emoji: String(fd.get("emoji")),
          color: String(fd.get("color")),
          adminOnly: fd.get("adminOnly") === "on",
            nsfw: fd.get("nsfw") === "on",
        });
        closeDialog();
        toast("Forum je napravljen");
        location.hash = `#/f/${enc(id)}`;
        break;
      }
      case "newpost": {
        if (state.uploading) throw new Error("Sačekaj da se otpremanje završi.");
        const id = await backend.createPost({
          imageData: state.draft.image || "",
          title: String(fd.get("title")),
          body: String(fd.get("body")),
          url: String(fd.get("url")),
          community: String(fd.get("community") || ""),
          poll: [0, 1, 2, 3].map((i) => String(fd.get("poll" + i) || "")),
        });
        state.draft = { community: state.draft.community, title: "", body: "", url: "", image: "" };
        delete stats[state.user.username.toLowerCase()];
        toast("Objavljeno");
        location.hash = `#/p/${id}`;
        break;
      }
      case "qotd-set":
        await backend.setQotdQuestion(qotd.day, String(fd.get("question")));
        closeDialog();
        toast("Pitanje dana je postavljeno");
        loadQotd(true);
        break;
      case "qotd":
        await backend.answerQotd(qotdDay(), String(fd.get("text")));
        delete state.draft.qotd;
        toast("Odgovor je sačuvan");
        loadQotd(true);
        break;
      case "comment":
        await backend.createComment({
          postId: state.route.id, parentId: null, body: String(fd.get("body")),
          postTitle: state.post ? state.post.title : "", notify: notifyTargets(null),
        });
        state.draftComment = "";
        delete stats[state.user.username.toLowerCase()];
        toast("Komentarisano");
        render();
        break;
      case "reply":
        await backend.createComment({
          postId: state.route.id, parentId: form.dataset.parent, body: String(fd.get("body")),
          postTitle: state.post ? state.post.title : "", notify: notifyTargets(form.dataset.parent),
        });
        state.reply = null;
        toast("Odgovoreno");
        render();
        break;
      case "report": {
        const item = findContent(form.dataset.type, form.dataset.id);
        await backend.report({
          targetType: form.dataset.type,
          targetId: form.dataset.id,
          postId: form.dataset.type === "post" ? form.dataset.id : state.route.id || (item && item.postId) || "",
          reason: String(fd.get("reason")),
          snippet: item ? snippet(item.title ? `${item.title}. ${item.body}` : item.body, 200) : "",
        });
        closeDialog();
        toast("Prijavljeno. Moderator će pregledati.");
        break;
      }
    }
  } catch (e) {
    setError(e.message || "Došlo je do greške.");
    if (btn) btn.disabled = false;
  }
}

/* ------------------------------------------------------------------ */
/* Događaji                                                            */
/* ------------------------------------------------------------------ */

function bindEvents() {
  document.addEventListener("click", (e) => {
    // Linkovi u dijalogu (npr. lista foruma) zatvaraju dijalog i normalno prate adresu.
    if (e.target.closest("#dlg a")) {
      const n = e.target.closest("[data-notif]");
      if (n && backend) backend.markNotificationsRead([n.dataset.notif]);
      closeDialog();
      return;
    }
    const el = e.target.closest("[data-action]");
    if (!el) return;
    e.preventDefault();
    runAction(el);
  });

  document.addEventListener("submit", (e) => {
    const form = e.target.closest("form[data-form]");
    if (!form) return;
    e.preventDefault();
    submitForm(form);
  });

  document.addEventListener("input", (e) => {
    const t = e.target;
    if (t.id === "new-comment") state.draftComment = t.value;
    else if (t.id === "reply-input" && state.reply) state.reply.text = t.value;
    else if (t.dataset && t.dataset.draft) state.draft[t.dataset.draft] = t.value;
  });
  document.addEventListener("change", (e) => {
    const t = e.target;
    if (t.dataset && t.dataset.draft) state.draft[t.dataset.draft] = t.value;
    if (t.dataset && t.dataset.pushPref) backend.setPushPrefs(pushPrefsFromDialog()).then(() => toast("Sačuvano"), (err) => toast(err.message));
  });

  // Slika koja se ne učita ne sme da ostavi prazan okvir.
  document.addEventListener("error", (e) => {
    const t = e.target;
    if (t && t.classList && t.classList.contains("post-img")) t.style.display = "none";
  }, true);

  $("#dlg").addEventListener("click", (e) => {
    if (e.target === $("#dlg")) closeDialog();
  });

  document.addEventListener("change", (e) => {
    if (e.target.id === "np-file" && e.target.files && e.target.files[0]) {
      pickMedia(e.target.files[0]);
      e.target.value = "";
      return;
    }
    if (e.target.id === "banner-input" && e.target.files && e.target.files[0]) {
      cropBannerDialog(e.target.files[0]);
      e.target.value = "";
      return;
    }
    if (e.target.id === "photo-input" && e.target.files && e.target.files[0]) {
      uploadPhoto(e.target.files[0]);
      e.target.value = "";
    }
  });

  $("#theme-btn").addEventListener("click", toggleTheme);

  $("#search-form").addEventListener("submit", (e) => e.preventDefault());
  $("#q").addEventListener("input", (e) => {
    state.query = e.target.value;
    if (state.route.name !== "feed") location.hash = "#/";
    else render();
  });

  window.addEventListener("hashchange", onRoute);
}

/* ------------------------------------------------------------------ */
/* Pokretanje                                                          */
/* ------------------------------------------------------------------ */

async function init() {
  renderThemeButton();
  bindEvents();
  state.route = parseRoute();
  render();

  backend = await createBackend(firebaseConfig, siteConfig.pushConfig);
  initStickers(backend);
  initNative().catch((e) => console.warn("Aplikacija:", e && e.message));
  renderBanner();

  backend.onAuth((user) => {
    state.user = user;
    state.authReady = true;
    renderBanner();
    syncUserSubs();
    syncPostsSub();
    // Nakon prijave ponovo pokreni pretplate vezane za rutu (npr. kad je čitanje dozvoljeno samo prijavljenima).
    if (state.route.name === "post" && !routeSubs.length) onRoute();
    else render();
  });
}

init();
