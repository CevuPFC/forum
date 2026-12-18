// Podatkovni sloj. Isti interfejs ima dve implementacije:
//  - Firebase (Auth + Firestore) kada je firebase-config.js popunjen
//  - Demo (localStorage) kada nije, da forum može odmah da se isproba
//
// Interfejs:
//  mode, initError
//  onAuth(cb)                         cb({uid, username, isAdmin} | null)
//  register({username,email,password}), login({email,password}), logout()
//  subscribePosts(cb, errCb), subscribePost(id, cb, errCb)
//  subscribeComments(postId, cb, errCb), subscribeMyVotes(uid, cb)
//  subscribeReports(cb, errCb)                          (samo admin)
//  createPost({title,body,url,community,imageData}) -> id   (imageData: JPEG data URL, nije obavezno)
//  loadImages(ids) -> {id: dataUrl|""}
//  deletePost(id), createComment({postId,parentId,body}), deleteComment(id)
//  votePoll(postId, indeks)   glas u anketi (polja poll i pollVotes {uid: indeks} na objavi)
//  reactPost(id, emoji), reactMessage(cid, mid, emoji)   emoji iz REACTIONS, a "" skida moju reakciju
//  vote(kind, id, value)              kind: "posts" | "comments", value: -1 | 0 | 1
//  report({targetType,targetId,postId,reason,snippet}), dismissReport(id)
//  subscribeStaff(cb)                 cb(["admin", ...]) korisnička imena moderatora (za bedž)
//  subscribeForums(cb, errCb)         forumi koje su napravili moderatori
//  createForum({name,desc,emoji,color,adminOnly,nsfw}) -> id    (svaki prijavljen korisnik; adminOnly samo admin)
//  updateForum(id, {name,desc,emoji,color,adminOnly,nsfw})   (autor foruma ili admin; ugrađene forume samo admin; nsfw menja samo admin)
//  deleteForum(id)                    (autor foruma ili admin; ugrađeni se ne brišu)
//  subscribeNotifications(uid, cb), markNotificationsRead(ids), deleteNotifications(ids), clearNotifications()
//  createComment({postId,parentId,body,postTitle,notify:[{uid,type}]})   type: "comment" | "reply"
//  loadPhotos(imena) -> {ime: dataUrl|""}, setPhoto(dataUrl), removePhoto(ime)   (profilne slike)
//  loadBanner(ime) -> dataUrl|"", setBanner(dataUrl), removeBanner(ime)            (baner na profilu)
//  subscribeFriends(uid, cb), addFriend(ime, trenutniBroj), removeFriend(ime)          (lista prijatelja, najviše FRIENDS_MAX)
//  sendVerification(), refreshVerification() -> bool   (potvrda email adrese; profil ima emailVerified)
//  loadScores(igra) -> [{id,name,score}], submitScore(igra, rezultat), removeScore(igra, id)   (tabela rezultata: zmijice, blast, tetris, letac)
//  loadWeekly(igra, nedeljaUnazad=0), submitWeekly(igra, rezultat), removeWeekly(igra, id)   (nedeljna tabela, isto što i gore ali za tekuću nedelju)
//  searchUsers(pocetakImena) -> [{id,name}]            (pretraga korisnika po početku imena)
//  loadLevels(imena) -> {ime: xp|null}, setXp(xp)   (XP za bedž nivoa pored imena; upisuje ga vlasnik)
//  touchStreak() -> {streak, best, lastDay, changed}, loadAchievements(ime) -> {streak, best, lastDay, scores}   (serija dana i dostignuća)
//  userStats(ime) -> {posts, comments}                 (za nivo i bedževe na profilu)
//  loadQotd(dan) -> {question, list:[{id,name,text,createdAt}]}, answerQotd(dan, tekst), deleteQotd(dan, uid),
//  setQotdQuestion(dan, pitanje)                      (Pitanje dana; pitanje postavlja administrator)
//  loadSticker(id) -> data URL|null, listStickers(uid|"") -> [{id,data,authorId,authorName}], addSticker(dataUrl) -> id, deleteSticker(id)   (sličice, vidi stickers.js)
//  subscribeSaved(uid, cb) -> [id objave], savePost(id, on, trenutniBroj) (sačuvane objave, najviše SAVED_MAX)
//  subscribeMuted(uid, cb) -> [id četa], setMuted(chatId, on, trenutnaLista)   (utišani četovi: nema obaveštenja za njih)
//  subscribeBlocks(uid, cb), blockUser(ime, trenutniBroj), unblockUser(ime)   (blokirani korisnici, najviše BLOCKS_MAX)
//  updatePost(id, {title,body,url})                     (izmena objave, samo autor)
//  subscribeMatches(uid, cb), inviteToGame({game,username}) -> id, answerInvite(id, "accept"|"decline"|"cancel")
//  playMatch(id,{moves,status,result,turnUid}), resignMatch(id, "host"|"guest"), removeMatch(id)   (online igre)
//  subscribeChats(uid, cb), subscribeMessages(cid, cb), openDm(ime) -> id, createGroup({name,usernames}) -> {id,failed}
//  addGroupMember(cid, ime), leaveChat(cid), sendMessage(cid, tekst, odgovor, slika, glas), deleteMessage(cid, mid), cleanupMessages(cid)   (četovi)
//  pushAvailable() -> "ok"|"config"|"browser"|"ios", pushState() -> {on, denied, prefs}, enablePush(prefs), disablePush(), setPushPrefs(prefs)
//                                     (obaveštenja na telefonu; šalje ih server iz foldera glas-push)

import { COMMUNITIES, FORUM_LIMITS, isBuiltin, slugify } from "./communities.js";
import { buildSeed } from "./seed.js";
import { isNative, nativePlugins } from "./native.js";
import { nextStreak } from "./achievements.js";

const FIREBASE_VERSION = "10.12.2";
const CDN = `https://www.gstatic.com/firebasejs/${FIREBASE_VERSION}/`;

export const USERNAME_RE = /^[A-Za-z0-9_.]{3,20}$/;
export const CHAT_DAYS = 7; // poruke u četu se brišu posle ovoliko dana
export const ONLINE_GAMES = ["sah", "iksoks"];
export const LIMITS = { title: 150, body: 5000, url: 500, comment: 2000, reason: 300 };

export async function createBackend(config, push) {
  const configured = Boolean(config && config.apiKey && config.projectId);
  if (!configured) return createDemoBackend();
  try {
    return await createFirebaseBackend(config, push || {});
  } catch (err) {
    console.error("Firebase nije učitan:", err);
    const demo = createDemoBackend();
    demo.initError = err;
    return demo;
  }
}

/* ------------------------------------------------------------------ */
/* Zajedničke pomoćne funkcije                                         */
/* ------------------------------------------------------------------ */

function fail(message) {
  const e = new Error(message);
  e.userFacing = true;
  return e;
}

function friendlyError(e) {
  if (e && e.userFacing) return e;
  const code = (e && e.code) || "";
  const map = {
    "auth/email-already-in-use": "Ovaj email je već registrovan. Probaj da se prijaviš.",
    "auth/invalid-email": "Email adresa nije ispravna.",
    "auth/weak-password": "Lozinka mora imati bar 6 znakova.",
    "auth/invalid-credential": "Pogrešan email ili lozinka.",
    "auth/wrong-password": "Pogrešan email ili lozinka.",
    "auth/user-not-found": "Pogrešan email ili lozinka.",
    "auth/too-many-requests": "Previše pokušaja. Probaj ponovo za nekoliko minuta.",
    "auth/network-request-failed": "Nema veze sa internetom. Proveri konekciju i probaj ponovo.",
    "auth/operation-not-allowed":
      "Prijava preko emaila nije uključena. U Firebase konzoli uključi Authentication > Email/Password.",
    "permission-denied": "Nemaš dozvolu za ovu radnju.",
    unavailable: "Server trenutno nije dostupan. Probaj ponovo.",
  };
  const err = new Error(map[code] || (e && e.message) || "Došlo je do greške. Probaj ponovo.");
  err.userFacing = true;
  err.code = code;
  return err;
}

export const POLL_MAX = 4;
function validatePoll(poll) {
  const o = (Array.isArray(poll) ? poll : []).map((x) => String(x || "").trim()).filter(Boolean);
  if (!o.length) return null;
  if (o.length < 2 || o.length > POLL_MAX) throw fail(`Anketa mora imati od 2 do ${POLL_MAX} opcije.`);
  if (o.some((x) => x.length > 40)) throw fail("Opcija ankete može imati najviše 40 znakova.");
  return o;
}

function validatePost({ title, body, url, community, poll }, isAdmin) {
  const t = (title || "").trim();
  if (t.length < 3) throw fail("Naslov mora imati bar 3 znaka.");
  if (t.length > LIMITS.title) throw fail(`Naslov može imati najviše ${LIMITS.title} znakova.`);
  if ((body || "").length > LIMITS.body) throw fail(`Tekst može imati najviše ${LIMITS.body} znakova.`);
  const u = (url || "").trim();
  if (u && !/^https?:\/\/.+/i.test(u)) throw fail("Link mora da počinje sa http:// ili https://");
  if (u.length > LIMITS.url) throw fail("Link je predug.");
  const c = COMMUNITIES.find((x) => x.id === community);
  if (!c) throw fail("Izaberi forum.");
  if (c.adminOnly && !isAdmin) throw fail("Na ovom forumu objavljuju samo administratori.");
  const options = validatePoll(poll);
  return { title: t, body: (body || "").trim(), url: u, community, ...(options ? { poll: options } : {}) };
}

export const IMAGE_MAX = 300000; // najviše znakova u data URL-u slike uz objavu
export const PHOTO_MAX = 20000;
export const BANNER_MAX = 150000; // najviše znakova u data URL-u banera // najviše znakova u data URL-u (oko 15 KB slike)

function validateImageData(dataUrl) {
  if (!dataUrl) return "";
  if (typeof dataUrl !== "string" || !/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(dataUrl))
    throw fail("Slika nije ispravna. Izaberi JPG, PNG ili WebP.");
  if (dataUrl.length > IMAGE_MAX) throw fail("Slika je prevelika. Probaj drugu.");
  return dataUrl;
}

function validateBanner(dataUrl) {
  if (typeof dataUrl !== "string" || !/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(dataUrl))
    throw fail("Slika nije ispravna. Izaberi JPG, PNG ili WebP.");
  if (dataUrl.length > BANNER_MAX) throw fail("Slika je prevelika. Probaj drugu.");
  return dataUrl;
}

const STICKER_RE = /^data:image\/(webp|png);base64,[A-Za-z0-9+/=]+$/;
const STICKER_CHARS = 60000, STICKER_LIMIT = 30;
const stickerId = () => Array.from({ length: 14 }, () => "abcdefghijklmnopqrstuvwxyz0123456789"[Math.floor(Math.random() * 36)]).join("");
function checkSticker(data) {
  if (typeof data !== "string" || !STICKER_RE.test(data)) throw fail("Sličica nije ispravna. Izaberi PNG ili WebP.");
  if (data.length > STICKER_CHARS) throw fail("Sličica je prevelika. Probaj jednostavniju sliku.");
  return data;
}

function validatePhoto(dataUrl) {
  if (typeof dataUrl !== "string" || !/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(dataUrl))
    throw fail("Slika nije ispravna. Izaberi JPG, PNG ili WebP.");
  if (dataUrl.length > PHOTO_MAX) throw fail("Slika je prevelika. Probaj drugu.");
  return dataUrl;
}

// Zajednička provera polja foruma (naziv, opis, ikonica, boja).
function forumFields({ name, desc, emoji, color }) {
  const n = (name || "").trim().replace(/\s+/g, " ");
  if (n.length < 2) throw fail("Naziv mora imati bar 2 znaka.");
  if (n.length > FORUM_LIMITS.name) throw fail(`Naziv može imati najviše ${FORUM_LIMITS.name} znakova.`);
  const d = (desc || "").trim();
  if (d.length > FORUM_LIMITS.desc) throw fail(`Opis može imati najviše ${FORUM_LIMITS.desc} znakova.`);
  const e = (emoji || "").trim() || "💬";
  if (e.length > 8) throw fail("Za ikonu upiši samo jedan emoji.");
  const col = /^#[0-9A-Fa-f]{6}$/.test(color || "") ? color : "#6D4AFF";
  return { name: n, desc: d, emoji: e, color: col };
}

function validateForum(input, isAdmin) {
  const f = forumFields(input);
  const id = slugify(f.name);
  if (id.length < 2) throw fail("Naziv mora sadržati bar dva slova ili broja.");
  if (isBuiltin(id) || COMMUNITIES.some((c) => c.id === id)) throw fail("Forum sa tim imenom već postoji.");
  return { id, ...f, adminOnly: isAdmin && Boolean(input.adminOnly), nsfw: Boolean(input.nsfw) };
}

// Pri izmeni naziva proveri da ga ne nosi neki drugi forum.
function checkRename(id, name) {
  const key = name.toLowerCase();
  if (COMMUNITIES.some((c) => c.id !== id && (c.name.toLowerCase() === key || slugify(c.name) === slugify(name))))
    throw fail("Forum sa tim imenom već postoji.");
}

const NOTIF_TYPES = ["comment", "reply", "mention"];

// @ime u tekstu: najviše 5 različitih imena (malim slovima).
export const MENTION_RE = /(^|[^A-Za-z0-9_.@\/])@([A-Za-z0-9_.]{3,20})/g;
export function mentionsIn(text) {
  const out = new Set();
  for (const m of String(text || "").matchAll(MENTION_RE)) {
    out.add(m[2].replace(/\.+$/, "").toLowerCase());
    if (out.size >= 5) break;
  }
  return [...out].filter((n) => n.length >= 3);
}

function cleanNotify(list, meUid) {
  const seen = new Set();
  return (Array.isArray(list) ? list : []).filter((t) => {
    if (!t || typeof t.uid !== "string" || !NOTIF_TYPES.includes(t.type) || t.uid === meUid || seen.has(t.uid)) return false;
    seen.add(t.uid);
    return true;
  });
}

function validateQuestion(text) {
  const q = String(text || "").trim();
  if (q.length < 5) throw fail("Pitanje mora imati bar 5 znakova.");
  if (q.length > 200) throw fail("Pitanje može imati najviše 200 znakova.");
  return q;
}

function validateComment(body) {
  const b = (body || "").trim();
  if (!b) throw fail("Komentar ne može da bude prazan.");
  if (b.length > LIMITS.comment) throw fail(`Komentar može imati najviše ${LIMITS.comment} znakova.`);
  return b;
}

function checkInvite(me, game, username) {
  const name = String(username || "").trim().replace(/^@/, "");
  if (!ONLINE_GAMES.includes(game)) throw fail("Ta igra nema online režim.");
  if (!USERNAME_RE.test(name)) throw fail("Upiši tačno korisničko ime (slova, brojevi, tačka i donja crta).");
  if (name.toLowerCase() === me.username.toLowerCase()) throw fail("Ne možeš da pozoveš sebe.");
  return name;
}

function newMatchFields(me, game, guestUid, guestName) {
  const sides = game === "sah" ? ["w", "b"] : ["X", "O"];
  const hostFirst = Math.random() < 0.5;
  return {
    game, host: me.uid, hostName: me.username, guest: guestUid, guestName,
    players: [me.uid, guestUid], status: "invited", moves: [],
    turnUid: hostFirst ? me.uid : guestUid, hostSide: hostFirst ? sides[0] : sides[1], result: "",
  };
}

function checkChatName(me, username) {
  const name = String(username || "").trim().replace(/^@/, "");
  if (!USERNAME_RE.test(name)) throw fail("Upiši tačno korisničko ime (slova, brojevi, tačka i donja crta).");
  if (name.toLowerCase() === me.username.toLowerCase()) throw fail("To si ti.");
  return name;
}

function checkChatText(text) {
  const t = String(text || "").trim();
  if (t.length > 1000) throw fail("Poruka je predugačka (najviše 1000 znakova).");
  return t;
}

// slika u poruci: tekst "data:image/webp|jpeg;base64,..." do 200000 znakova (isto pravilo je u firestore.rules)
// glasovna poruka: { data: "data:audio/mp4|webm|ogg;base64,...", dur: sekunde }, isto ograničenje kao u firestore.rules
function checkChatVoice(v) {
  if (!v) return null;
  if (typeof v.data !== "string" || v.data.length > 700000 || !/^data:audio\/(mp4|webm|ogg);base64,[A-Za-z0-9+/=]+$/.test(v.data) || !Number.isInteger(v.dur) || v.dur < 1 || v.dur > 60)
    throw fail("Glasovna poruka nije ispravna ili je predugačka.");
  return v;
}
function checkChatImg(img) {
  if (!img) return "";
  if (typeof img !== "string" || img.length > 200000 || !/^data:image\/(webp|jpeg);base64,[A-Za-z0-9+/=]+$/.test(img))
    throw fail("Slika nije ispravna ili je prevelika.");
  return img;
}

// citat poruke na koju se odgovara: samo ime i kratak tekst
function checkReply(r) {
  if (!r || typeof r !== "object") return null;
  const name = String(r.name || "").slice(0, 20), text = String(r.text || "").slice(0, 100);
  return name && text ? { name, text } : null;
}

function checkGroupName(name) {
  const n = String(name || "").trim();
  if (n.length < 2 || n.length > 30) throw fail("Naziv grupe ima 2–30 znakova.");
  return n;
}

const dmId = (a, b) => (a < b ? `dm_${a}_${b}` : `dm_${b}_${a}`);

export const FRIENDS_MAX = 100;
export const BLOCKS_MAX = 200;
export const SAVED_MAX = 100; // sačuvanih objava po korisniku
export const MUTED_MAX = 100; // utišanih četova po korisniku
// Reakcije: mapa {uid: emoji} na objavi ili poruci; jedan emoji po korisniku. Ista lista mora da stoji u firestore.rules.
export const REACTIONS = ["👍", "💖", "😂", "😮", "😢", "🔥"];
export const SCORE_GAMES = ["zmijice", "blast", "tetris", "letac"];
const scoreMax = (g) => (g === "zmijice" ? 400 : g === "tetris" ? 999999 : g === "letac" ? 500 : 100000);
// Ključ nedelje (ISO), npr. "zmijice_2026-W50"; nedelja počinje ponedeljkom. Odlučuje uređaj, pa pravila ne mogu da ga provere.
export function weekKey(game, d = new Date()) {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  t.setUTCDate(t.getUTCDate() + 4 - (t.getUTCDay() || 7));
  const y = t.getUTCFullYear();
  const w = Math.ceil(((t - Date.UTC(y, 0, 1)) / 864e5 + 1) / 7);
  return `${game}_${y}-W${String(w).padStart(2, "0")}`;
}
const BLOCKED_MSG = "Ne može: korisnik te je možda blokirao, ili najnovija pravila nisu objavljena u Firebase konzoli.";

function validatePostEdit({ title, body, url }) {
  const t = (title || "").trim();
  if (t.length < 3) throw fail("Naslov mora imati bar 3 znaka.");
  if (t.length > LIMITS.title) throw fail(`Naslov može imati najviše ${LIMITS.title} znakova.`);
  if ((body || "").length > LIMITS.body) throw fail(`Tekst može imati najviše ${LIMITS.body} znakova.`);
  const u = (url || "").trim();
  if (u && !/^https?:\/\/.+/i.test(u)) throw fail("Link mora da počinje sa http:// ili https://");
  if (u.length > LIMITS.url) throw fail("Link je predug.");
  return { title: t, body: (body || "").trim(), url: u };
}

const searchKey = (text) => {
  const q = String(text || "").trim().toLowerCase().replace(/^@/, "");
  return /^[a-z0-9_.]{2,20}$/.test(q) ? q : "";
};

const sortFriends = (list) => [...list].sort((a, b) => a.name.localeCompare(b.name, "sr", { sensitivity: "base" }));

function validateRegistration({ username, email, password }) {
  if (!USERNAME_RE.test(username || ""))
    throw fail("Korisničko ime ima 3–20 znakova: slova bez dijakritika, brojevi, tačka i donja crta.");
  if (!/^\S+@\S+\.\S+$/.test(email || "")) throw fail("Email adresa nije ispravna.");
  if ((password || "").length < 6) throw fail("Lozinka mora imati bar 6 znakova.");
}

/* ------------------------------------------------------------------ */
/* Firebase                                                            */
/* ------------------------------------------------------------------ */

async function createFirebaseBackend(config, pushCfg) {
  const [appMod, authMod, fs] = await Promise.all([
    import(CDN + "firebase-app.js"),
    import(CDN + "firebase-auth.js"),
    import(CDN + "firebase-firestore.js"),
  ]);
  const app = appMod.initializeApp(config);
  const auth = authMod.getAuth(app);
  const db = fs.getFirestore(app);
  const {
    doc, collection, getDoc, getDocs, addDoc, setDoc, deleteDoc, updateDoc, query, orderBy, limit, where,
    onSnapshot, writeBatch, runTransaction, serverTimestamp, increment, Timestamp, documentId, deleteField, getCountFromServer, arrayUnion, arrayRemove,
  } = fs;

  async function reactTo(ref, emoji) {
    const me = needVerified();
    if (emoji && !REACTIONS.includes(emoji)) return;
    try {
      await updateDoc(ref, { [`reactions.${me.uid}`]: emoji || deleteField() });
    } catch (e) {
      throw friendlyError(e);
    }
  }

  const toMs = (v) =>
    v && typeof v.toMillis === "function" ? v.toMillis() : typeof v === "number" ? v : Date.now();
  const mapDoc = (d) => {
    const x = d.data({ serverTimestamps: "estimate" });
    return { ...x, id: d.id, createdAt: toMs(x.createdAt), ...(x.editedAt ? { editedAt: toMs(x.editedAt) } : {}) };
  };

  let profile = null;
  let registering = false;
  let authReady = false;
  const authListeners = new Set();
  const emitAuth = () => authListeners.forEach((fn) => fn(profile));

  async function claimUsername(uid, username) {
    const lower = username.toLowerCase();
    const batch = writeBatch(db);
    batch.set(doc(db, "usernames", lower), { uid, name: username });
    batch.set(doc(db, "users", uid), { username, usernameLower: lower, createdAt: serverTimestamp() });
    await batch.commit();
  }

  // Stariji nalozi nemaju zapamćeno ispravno pisanje imena (velika i mala slova) u "usernames". Dopuni jednom po uređaju.
  async function healUsername(uid, username) {
    const flag = "glas.namefix." + uid;
    try {
      if (localStorage.getItem(flag)) return;
      const ref = doc(db, "usernames", username.toLowerCase());
      const s = await getDoc(ref);
      if (s.exists() && s.data().name !== username) await updateDoc(ref, { name: username });
      localStorage.setItem(flag, "1");
    } catch (_) { /* pokušaće ponovo sledeći put */ }
  }

  async function loadProfile(user) {
    const [u, a] = await Promise.all([
      getDoc(doc(db, "users", user.uid)),
      getDoc(doc(db, "admins", user.uid)).catch(() => null),
    ]);
    const isAdmin = Boolean(a && a.exists());
    if (u.exists()) {
      const username = u.data().username;
      // Moderator upisuje svoje ime u svoj dokument u "admins", da bi svi videli bedž pored njegovog imena.
      if (isAdmin && a.data().username !== username) updateDoc(doc(db, "admins", user.uid), { username }).catch(() => {});
      healUsername(user.uid, username);
      return { uid: user.uid, username, isAdmin, email: user.email || "", emailVerified: Boolean(user.emailVerified) };
    }
    // Nalog postoji, a profil nije napravljen (npr. prekinuta registracija). Napravi ga automatski.
    const base = (user.email || "ucenik").split("@")[0].replace(/[^A-Za-z0-9_.]/g, "").slice(0, 14) || "ucenik";
    for (let i = 0; i < 4; i++) {
      const name = base.length >= 3 ? base + Math.floor(100 + Math.random() * 900) : "ucenik" + Math.floor(1000 + Math.random() * 9000);
      try {
        await claimUsername(user.uid, name);
        return { uid: user.uid, username: name, isAdmin };
      } catch (_) { /* probaj drugo ime */ }
    }
    return { uid: user.uid, username: "nepoznato", isAdmin };
  }

  /* ---------------- Push obaveštenja ---------------- */
  const PUSH_KEY = "glas.pushKey";
  const PUSH_PREFS = { messages: true, games: true, comments: true, qotd: true };
  // @imena iz teksta -> [{uid, type:"mention"}] (nepostojeća imena se preskaču)
  async function mentionTargets(text) {
    const names = mentionsIn(text);
    const snaps = await Promise.all(names.map((n) => getDoc(doc(db, "usernames", n)).catch(() => null)));
    return snaps.filter((s) => s && s.exists() && s.data().uid).map((s) => ({ uid: s.data().uid, type: "mention" }));
  }

  const pushServer = String(pushCfg.server || "").trim().replace(/\/+$/, "");
  const pushConfigured = Boolean(pushServer && (pushCfg.vapidKey || isNative)); // aplikaciji ne treba vapidKey
  let messagingMod = null;

  // Javi push serveru šta se desilo (samo ID-jeve). Greška ovde nikad ne kvari samu radnju.
  function pushNotify(ev) {
    if (!pushServer || !auth.currentUser) return;
    auth.currentUser.getIdToken()
      .then((token) => fetch(pushServer + "/api/notify", {
        method: "POST", keepalive: true,
        headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body: JSON.stringify(ev),
      }))
      .catch((e) => console.warn("Push nije poslat:", e && e.message));
  }

  function pushAvailable() {
    if (!pushConfigured) return "config";
    if (isNative) return "ok";
    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
    const standalone = window.matchMedia && window.matchMedia("(display-mode: standalone)").matches;
    if (ios && !standalone) return "ios";
    if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return "browser";
    return "ok";
  }

  async function sha(text) {
    const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
    return [...new Uint8Array(buf)].slice(0, 12).map((b) => b.toString(16).padStart(2, "0")).join("");
  }

  async function messagingToken() {
    if (!messagingMod) messagingMod = await import(CDN + "firebase-messaging.js");
    if (!(await messagingMod.isSupported())) throw fail("Ovaj pregledač ne podržava obaveštenja.");
    const messaging = messagingMod.getMessaging(app);
    const reg = await navigator.serviceWorker.register("sw.js");
    await navigator.serviceWorker.ready;
    const token = await messagingMod.getToken(messaging, { vapidKey: pushCfg.vapidKey, serviceWorkerRegistration: reg });
    if (!token) throw fail("Pregledač nije dao dozvolu za obaveštenja.");
    return { token, messaging };
  }

  // U Android aplikaciji token daje sam telefon (Firebase u aplikaciji), ne pregledač.
  async function nativeToken(ask) {
    const { Push } = await nativePlugins();
    let perm = await Push.checkPermissions();
    if (perm.receive !== "granted" && ask) perm = await Push.requestPermissions();
    if (perm.receive !== "granted") throw fail("Obaveštenja su isključena. Uključi ih u Podešavanja → Aplikacije → Glas → Obaveštenja.");
    await Push.createChannel({ id: "glas", name: "Glas", importance: 4 }).catch(() => {});
    let finish;
    const result = new Promise((res, rej) => { finish = { res, rej }; });
    const subs = await Promise.all([
      Push.addListener("registration", (t) => finish.res(t.value)),
      Push.addListener("registrationError", (e) => finish.rej(fail("Telefon nije dao token: " + ((e && e.error) || "greška")))),
    ]);
    const timer = setTimeout(() => finish.rej(fail("Telefon nije odgovorio. Proveri internet i probaj ponovo.")), 20000);
    try {
      await Push.register();
      return await result;
    } finally {
      clearTimeout(timer);
      subs.forEach((h) => h.remove());
    }
  }

  async function permission() {
    if (isNative) return (await (await nativePlugins()).Push.checkPermissions().catch(() => ({}))).receive;
    return "Notification" in window ? Notification.permission : "";
  }

  // Sačuva token ovog uređaja (najviše 10 uređaja po nalogu; najstariji se izbacuje).
  async function saveToken(uid, token, prefs) {
    const key = await sha(token);
    const ref = doc(db, "push", uid);
    const snap = await getDoc(ref);
    const tokens = (snap.exists() && snap.data().tokens) || {};
    const patch = { [key]: { t: token, at: Date.now(), ...(isNative ? { a: 1 } : {}) } }; // a: 1 = Android aplikacija
    const others = Object.entries(tokens).filter(([k]) => k !== key).sort((a, b) => (a[1].at || 0) - (b[1].at || 0));
    others.slice(0, Math.max(0, others.length - 9)).forEach(([k]) => { patch[k] = deleteField(); });
    const data = { tokens: patch, updatedAt: serverTimestamp() };
    if (prefs || !snap.exists() || !snap.data().prefs) data.prefs = { ...PUSH_PREFS, ...(snap.exists() ? snap.data().prefs : {}), ...(prefs || {}) };
    await setDoc(ref, data, { merge: true });
    localStorage.setItem(PUSH_KEY, key);
  }

  async function removeThisDevice(uid) {
    const key = localStorage.getItem(PUSH_KEY);
    if (!key) return;
    localStorage.removeItem(PUSH_KEY);
    await setDoc(doc(db, "push", uid), { tokens: { [key]: deleteField() } }, { merge: true }).catch(() => {});
  }

  // Token ume da se promeni; kad se korisnik vrati, tiho ga osveži.
  function refreshPush(uid) {
    if (pushAvailable() !== "ok" || !localStorage.getItem(PUSH_KEY)) return;
    const get = isNative ? nativeToken(false) : Notification.permission === "granted" ? messagingToken().then((r) => r.token) : null;
    if (get) get.then((token) => saveToken(uid, token)).catch((e) => console.warn("Push token:", e && e.message));
  }

  authMod.onAuthStateChanged(auth, async (user) => {
    if (registering) return;
    try {
      profile = user ? await loadProfile(user) : null;
    } catch (e) {
      console.error(e);
      profile = null;
    }
    authReady = true;
    emitAuth();
    if (profile && profile.emailVerified !== false) refreshPush(profile.uid);
  });

  const watch = (q, mapper, cb, errCb) =>
    onSnapshot(q, (snap) => cb(mapper(snap)), (err) => {
      console.error(err);
      if (errCb) errCb(friendlyError(err));
    });

  const need = () => {
    if (!profile) throw fail("Prijavi se da nastaviš.");
    return profile;
  };

  // Dok email nije potvrđen, nalog može samo da čita. Pravila u firestore.rules to proveravaju i na serveru (emailOk).
  const needVerified = () => {
    const me = need();
    if (me.emailVerified === false)
      throw fail("Potvrdi email adresu da bi mogao da pišeš. Poslali smo ti link na mejl (proveri i spam), a dugme „Potvrdio sam“ je u traci na vrhu strane.");
    return me;
  };

  return {
    mode: "firebase",

    onAuth(cb) {
      authListeners.add(cb);
      if (authReady) queueMicrotask(() => cb(profile));
      return () => authListeners.delete(cb);
    },

    async register(data) {
      validateRegistration(data);
      const { username, email, password } = data;
      try {
        const taken = await getDoc(doc(db, "usernames", username.toLowerCase()));
        if (taken.exists()) throw fail("Korisničko ime je zauzeto.");
        registering = true;
        const cred = await authMod.createUserWithEmailAndPassword(auth, email, password);
        try {
          await claimUsername(cred.user.uid, username);
        } catch (e) {
          await cred.user.delete().catch(() => {});
          throw fail("Korisničko ime je zauzeto ili nije dozvoljeno.");
        }
        authMod.sendEmailVerification(cred.user).catch(() => {});
        profile = { uid: cred.user.uid, username, isAdmin: false, email: cred.user.email || email, emailVerified: false };
        authReady = true;
        emitAuth();
      } catch (e) {
        throw friendlyError(e);
      } finally {
        registering = false;
      }
    },

    async login({ email, password }) {
      try {
        await authMod.signInWithEmailAndPassword(auth, email, password);
      } catch (e) {
        throw friendlyError(e);
      }
    },

    async logout() {
      // Na deljenom uređaju sledeći korisnik ne sme da dobija tuđa obaveštenja.
      if (profile) await removeThisDevice(profile.uid);
      await authMod.signOut(auth);
    },

    pushAvailable,

    async pushState() {
      const me = need();
      const perm = await permission();
      const denied = perm === "denied";
      let data = {};
      try {
        const snap = await getDoc(doc(db, "push", me.uid));
        if (snap.exists()) data = snap.data();
      } catch (e) {
        throw friendlyError(e);
      }
      const key = localStorage.getItem(PUSH_KEY);
      const on = Boolean(key && data.tokens && data.tokens[key]) && perm === "granted";
      return { on, denied, prefs: { ...PUSH_PREFS, ...(data.prefs || {}) } };
    },

    async enablePush(prefs) {
      const me = needVerified();
      const why = pushAvailable();
      if (why === "config") throw fail("Push još nije podešen: u firebase-config.js popuni pushConfig (uputstvo u README.md).");
      if (why === "ios") throw fail("Na iPhone-u prvo dodaj Glas na početni ekran (Podeli → Dodaj na početni ekran), pa ga otvori odatle.");
      if (why === "browser") throw fail("Ovaj pregledač ne podržava obaveštenja. Probaj Chrome.");
      if (!isNative && (await Notification.requestPermission()) !== "granted")
        throw fail("Obaveštenja su blokirana. Dozvoli ih u podešavanjima pregledača za ovaj sajt, pa probaj ponovo.");
      try {
        const token = isNative ? await nativeToken(true) : (await messagingToken()).token;
        await saveToken(me.uid, token, prefs);
      } catch (e) {
        console.error(e);
        if (e && e.code === "permission-denied") throw fail("Nije sačuvano. Proveri da li su najnovija pravila objavljena u Firebase konzoli.");
        throw e && e.userFacing ? e : fail("Uključivanje nije uspelo: " + ((e && e.message) || "nepoznata greška"));
      }
    },

    async disablePush() {
      const me = need();
      try {
        if (messagingMod) await messagingMod.deleteToken(messagingMod.getMessaging(app)).catch(() => {});
        if (isNative) await (await nativePlugins()).Push.unregister().catch(() => {});
        await removeThisDevice(me.uid);
      } catch (e) {
        throw friendlyError(e);
      }
    },

    // Probno obaveštenje samom sebi, da se proveri da li je sve podešeno.
    async testPush() {
      need();
      if (!pushServer) throw fail("U firebase-config.js nije upisana adresa push servera.");
      let res;
      try {
        const token = await auth.currentUser.getIdToken();
        res = await fetch(pushServer + "/api/notify", {
          method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
          body: JSON.stringify({ kind: "test" }),
        });
      } catch (e) {
        throw fail("Push server ne odgovara. Proveri pushConfig.server i ALLOWED_ORIGIN na Vercel-u.");
      }
      const out = await res.json().catch(() => ({}));
      if (out.error === "config") throw fail("Na Vercel-u FIREBASE_SERVICE_ACCOUNT nije dobro upisan.");
      if (out.error === "origin") throw fail("ALLOWED_ORIGIN na Vercel-u se ne poklapa sa adresom sajta.");
      if (!res.ok) throw fail("Push server je vratio grešku (" + res.status + ").");
      if (out.dup) return "Probno obaveštenje može jednom u minuti.";
      return out.sent ? "Poslato! Stiže za par sekundi." : "Server radi, ali ne nalazi ovaj uređaj. Isključi pa uključi obaveštenja.";
    },

    async setPushPrefs(prefs) {
      const me = need();
      const clean = {};
      Object.keys(PUSH_PREFS).forEach((k) => { if (typeof prefs[k] === "boolean") clean[k] = prefs[k]; });
      try {
        await setDoc(doc(db, "push", me.uid), { prefs: clean, updatedAt: serverTimestamp() }, { merge: true });
      } catch (e) {
        throw friendlyError(e);
      }
    },

    subscribePosts(cb, errCb) {
      const q = query(collection(db, "posts"), orderBy("createdAt", "desc"), limit(300));
      return watch(q, (s) => s.docs.map(mapDoc), cb, errCb);
    },

    subscribePost(id, cb, errCb) {
      return onSnapshot(
        doc(db, "posts", id),
        (d) => cb(d.exists() ? mapDoc(d) : null),
        (err) => errCb && errCb(friendlyError(err))
      );
    },

    subscribeComments(postId, cb, errCb) {
      const q = query(collection(db, "comments"), where("postId", "==", postId));
      return watch(q, (s) => s.docs.map(mapDoc), cb, errCb);
    },

    subscribeMyVotes(uid, cb) {
      return onSnapshot(
        collection(db, "users", uid, "votes"),
        (snap) => {
          const map = {};
          snap.docs.forEach((d) => (map[d.id] = d.data().value));
          cb(map);
        },
        (err) => console.error(err)
      );
    },

    subscribeReports(cb, errCb) {
      const q = query(collection(db, "reports"), orderBy("createdAt", "desc"), limit(100));
      return watch(q, (s) => s.docs.map(mapDoc), cb, errCb);
    },

    subscribeStaff(cb) {
      return onSnapshot(
        collection(db, "admins"),
        (snap) => cb(snap.docs.map((d) => d.data().username).filter((n) => typeof n === "string")),
        () => {}
      );
    },

    subscribeForums(cb, errCb) {
      return watch(collection(db, "forums"), (s) => s.docs.map(mapDoc), cb, errCb);
    },

    async createForum(input) {
      const me = needVerified();
      const f = validateForum(input, me.isAdmin);
      try {
        await setDoc(doc(db, "forums", f.id), {
          name: f.name,
          desc: f.desc,
          emoji: f.emoji,
          color: f.color,
          adminOnly: f.adminOnly,
          nsfw: f.nsfw,
          createdBy: me.uid,
          createdAt: serverTimestamp(),
        });
        return f.id;
      } catch (e) {
        if (e && e.code === "permission-denied")
          throw fail("Forum nije napravljen. Proveri da li je ime novo i da li su najnovija pravila objavljena u Firebase konzoli.");
        throw friendlyError(e);
      }
    },

    async updateForum(id, input) {
      const me = need();
      const f = forumFields(input);
      checkRename(id, f.name);
      try {
        const ref = doc(db, "forums", id);
        if (isBuiltin(id)) {
          if (!me.isAdmin) throw fail("Ugrađene forume menjaju samo moderatori.");
          const cur = await getDoc(ref);
          if (cur.exists()) await updateDoc(ref, f);
          else await setDoc(ref, { ...f, adminOnly: false, createdBy: me.uid, createdAt: serverTimestamp() });
        } else {
          const patch = { ...f };
          if (me.isAdmin && typeof input.adminOnly === "boolean") patch.adminOnly = input.adminOnly;
          if (me.isAdmin && typeof input.nsfw === "boolean") patch.nsfw = input.nsfw;
          await updateDoc(ref, patch);
        }
      } catch (e) {
        if (e && e.code === "permission-denied")
          throw fail("Izmena nije sačuvana. Proveri da li su najnovija pravila objavljena u Firebase konzoli.");
        throw friendlyError(e);
      }
    },

    subscribeNotifications(uid, cb) {
      const q = query(collection(db, "users", uid, "notifications"), orderBy("createdAt", "desc"), limit(30));
      return watch(q, (s) => s.docs.map(mapDoc), cb, () => {});
    },

    async markNotificationsRead(ids) {
      const me = need();
      if (!ids.length) return;
      try {
        const batch = writeBatch(db);
        ids.slice(0, 30).forEach((id) => batch.update(doc(db, "users", me.uid, "notifications", id), { read: true }));
        await batch.commit();
      } catch (e) {
        console.error(e);
      }
    },

    async deleteNotifications(ids) {
      const me = need();
      if (!ids.length) return;
      try {
        const batch = writeBatch(db);
        ids.slice(0, 400).forEach((id) => batch.delete(doc(db, "users", me.uid, "notifications", id)));
        await batch.commit();
      } catch (e) {
        throw friendlyError(e);
      }
    },

    async clearNotifications() {
      const me = need();
      try {
        const snap = await getDocs(collection(db, "users", me.uid, "notifications"));
        for (let i = 0; i < snap.docs.length; i += 400) {
          const batch = writeBatch(db);
          snap.docs.slice(i, i + 400).forEach((d) => batch.delete(d.ref));
          await batch.commit();
        }
      } catch (e) {
        throw friendlyError(e);
      }
    },

    // Potvrda email adrese. Mejl se šalje pri registraciji; ovde se šalje ponovo i proverava da li je potvrđeno.
    async sendVerification() {
      need();
      if (!auth.currentUser) throw fail("Prijavi se da nastaviš.");
      try {
        await authMod.sendEmailVerification(auth.currentUser);
      } catch (e) {
        throw friendlyError(e);
      }
    },

    async refreshVerification() {
      need();
      const u = auth.currentUser;
      if (!u) return false;
      try {
        await u.reload();
        await u.getIdToken(true);
      } catch (e) {
        throw friendlyError(e);
      }
      if (u.emailVerified && profile && !profile.emailVerified) {
        profile = { ...profile, emailVerified: true };
        emitAuth();
      }
      return u.emailVerified;
    },

    // Tabela rezultata: scores/{igra}/players/{ime malim slovima}. Svako ima jedan najbolji rezultat po igri.
    async loadScores(game) {
      if (!SCORE_GAMES.includes(game)) return [];
      try {
        const s = await getDocs(query(collection(db, "scores", game, "players"), orderBy("score", "desc"), limit(10)));
        return s.docs.map((d) => ({ id: d.id, name: d.data().name || d.id, score: d.data().score }));
      } catch (e) {
        console.error(e);
        return [];
      }
    },

    async submitScore(game, score) {
      const me = need();
      const value = Math.floor(Number(score));
      if (!SCORE_GAMES.includes(game) || !(value >= 1)) return false;
      const ref = doc(db, "scores", game, "players", me.username.toLowerCase());
      try {
        const cur = await getDoc(ref);
        if (cur.exists() && cur.data().score >= value) return false;
        await setDoc(ref, { name: me.username, score: Math.min(value, scoreMax(game)), updatedAt: serverTimestamp() });
        return true;
      } catch (e) {
        console.error(e);
        return false;
      }
    },

    async removeScore(game, id) {
      need();
      try {
        await deleteDoc(doc(db, "scores", game, "players", String(id)));
      } catch (e) {
        throw friendlyError(e);
      }
    },

    // Nedeljna tabela: weekly/{igra}_{godina}-W{nedelja}/players/{ime malim slovima}. Stare nedelje ostaju u bazi (sitno, ne smetaju).
    async loadWeekly(game, ago = 0) { // ago = koliko nedelja unazad (1 = prošla nedelja)
      if (!SCORE_GAMES.includes(game)) return [];
      try {
        const s = await getDocs(query(collection(db, "weekly", weekKey(game, new Date(Date.now() - ago * 6048e5)), "players"), orderBy("score", "desc"), limit(10)));
        return s.docs.map((d) => ({ id: d.id, name: d.data().name || d.id, score: d.data().score }));
      } catch (e) {
        console.error(e);
        return [];
      }
    },

    async submitWeekly(game, score) {
      const me = need();
      const value = Math.floor(Number(score));
      if (!SCORE_GAMES.includes(game) || !(value >= 1)) return false;
      const ref = doc(db, "weekly", weekKey(game), "players", me.username.toLowerCase());
      try {
        const cur = await getDoc(ref);
        if (cur.exists() && cur.data().score >= value) return false;
        await setDoc(ref, { name: me.username, score: Math.min(value, scoreMax(game)), updatedAt: serverTimestamp() });
        return true;
      } catch (e) {
        console.error(e);
        return false;
      }
    },

    async removeWeekly(game, id) {
      need();
      try {
        await deleteDoc(doc(db, "weekly", weekKey(game), "players", String(id)));
      } catch (e) {
        throw friendlyError(e);
      }
    },

    // Pretraga korisnika po početku imena (ID dokumenta u "usernames" je ime malim slovima)
    async searchUsers(text) {
      const q = searchKey(text);
      if (!q) return [];
      try {
        const s = await getDocs(query(collection(db, "usernames"),
          where(documentId(), ">=", q), where(documentId(), "<=", q + "\uf8ff"), limit(12)));
        return s.docs.map((d) => ({ id: d.id, name: d.data().name || d.id }));
      } catch (e) {
        throw friendlyError(e);
      }
    },

    // Blokirani korisnici: users/{uid}/blocks/{ime malim slovima}. Blokirani ne može da ti piše ni da te poziva u igru.
    subscribeBlocks(uid, cb) {
      const q = query(collection(db, "users", uid, "blocks"), orderBy("createdAt", "desc"), limit(BLOCKS_MAX));
      return watch(q, (s) => sortFriends(s.docs.map(mapDoc)), cb, () => {});
    },

    async blockUser(username, current) {
      const me = need();
      const name = checkChatName(me, username);
      if ((current || 0) >= BLOCKS_MAX) throw fail(`Možeš da blokiraš najviše ${BLOCKS_MAX} korisnika.`);
      let snap;
      try {
        snap = await getDoc(doc(db, "usernames", name.toLowerCase()));
      } catch (e) {
        throw friendlyError(e);
      }
      if (!snap.exists()) throw fail(`Korisnik „${name}“ ne postoji.`);
      try {
        const batch = writeBatch(db);
        batch.set(doc(db, "users", me.uid, "blocks", name.toLowerCase()), { name: snap.data().name || name, createdAt: serverTimestamp() });
        batch.delete(doc(db, "users", me.uid, "friends", name.toLowerCase()));
        await batch.commit();
      } catch (e) {
        if (e && e.code === "permission-denied")
          throw fail("Blokiranje nije sačuvano. Proveri da li su najnovija pravila objavljena u Firebase konzoli.");
        throw friendlyError(e);
      }
    },

    async unblockUser(username) {
      const me = need();
      try {
        await deleteDoc(doc(db, "users", me.uid, "blocks", String(username).toLowerCase()));
      } catch (e) {
        throw friendlyError(e);
      }
    },

    // Sačuvane objave: users/{uid}/saved/{id objave}. Lična lista, vidi je i menja samo vlasnik.
    subscribeSaved(uid, cb) {
      const q = query(collection(db, "users", uid, "saved"), orderBy("createdAt", "desc"), limit(SAVED_MAX));
      return watch(q, (s) => s.docs.map((d) => d.id), cb, () => {});
    },

    async savePost(id, on, current) {
      const me = need();
      if (on && (current || 0) >= SAVED_MAX) throw fail(`Možeš da sačuvaš najviše ${SAVED_MAX} objava.`);
      const ref = doc(db, "users", me.uid, "saved", String(id));
      try {
        if (on) await setDoc(ref, { createdAt: serverTimestamp() });
        else await deleteDoc(ref);
      } catch (e) {
        if (e && e.code === "permission-denied")
          throw fail("Čuvanje nije uspelo. Proveri da li su najnovija pravila objavljena u Firebase konzoli.");
        throw friendlyError(e);
      }
    },

    // Utišani četovi: lista id-ova u push/{uid}.muted. Server ne šalje obaveštenja za njih, a Glas ne prikazuje poruku na vrhu.
    subscribeMuted(uid, cb) {
      return onSnapshot(doc(db, "push", uid),
        (d) => cb(d.exists() && Array.isArray(d.data().muted) ? d.data().muted : []),
        () => cb([]));
    },

    async setMuted(chatId, on, current) {
      const me = need();
      const list = (current || []).filter((x) => x !== chatId);
      if (on) list.push(chatId);
      if (list.length > MUTED_MAX) throw fail(`Možeš da utišaš najviše ${MUTED_MAX} četova.`);
      try {
        await setDoc(doc(db, "push", me.uid), { muted: list, updatedAt: serverTimestamp() }, { merge: true });
      } catch (e) {
        if (e && e.code === "permission-denied")
          throw fail("Utišavanje nije sačuvano. Proveri da li su najnovija pravila objavljena u Firebase konzoli.");
        throw friendlyError(e);
      }
    },

    // Izmena objave (naslov, tekst, link). Forum i slika se ne menjaju.
    async updatePost(id, input) {
      need();
      const p = validatePostEdit(input);
      try {
        await updateDoc(doc(db, "posts", id), { ...p, editedAt: serverTimestamp() });
      } catch (e) {
        if (e && e.code === "permission-denied")
          throw fail("Izmena nije sačuvana. Proveri da li su najnovija pravila objavljena u Firebase konzoli.");
        throw friendlyError(e);
      }
    },

    // Prijatelji: users/{uid}/friends/{ime malim slovima}. Lična lista, druga strana ne mora ništa da prihvati.
    subscribeFriends(uid, cb) {
      const q = query(collection(db, "users", uid, "friends"), orderBy("createdAt", "desc"), limit(FRIENDS_MAX));
      return watch(q, (s) => sortFriends(s.docs.map(mapDoc)), cb, () => {});
    },

    async addFriend(username, current) {
      const me = need();
      const name = checkChatName(me, username);
      if ((current || 0) >= FRIENDS_MAX) throw fail(`Možeš da imaš najviše ${FRIENDS_MAX} prijatelja.`);
      let snap;
      try {
        snap = await getDoc(doc(db, "usernames", name.toLowerCase()));
      } catch (e) {
        throw friendlyError(e);
      }
      if (!snap.exists()) throw fail(`Korisnik „${name}“ ne postoji.`);
      try {
        await setDoc(doc(db, "users", me.uid, "friends", name.toLowerCase()), { name, createdAt: serverTimestamp() });
      } catch (e) {
        if (e && e.code === "permission-denied")
          throw fail("Prijatelj nije dodat. Proveri da li su najnovija pravila objavljena u Firebase konzoli.");
        throw friendlyError(e);
      }
    },

    async removeFriend(username) {
      const me = need();
      try {
        await deleteDoc(doc(db, "users", me.uid, "friends", String(username).toLowerCase()));
      } catch (e) {
        throw friendlyError(e);
      }
    },

    // Online igre: kolekcija "matches". Poziv se šalje preko korisničkog imena.
    subscribeMatches(uid, cb) {
      const q = query(collection(db, "matches"), where("players", "array-contains", uid));
      return watch(q, (s) => s.docs.map((d) => { const m = mapDoc(d); m.updatedAt = toMs(m.updatedAt); return m; }), cb, () => {});
    },

    async inviteToGame({ game, username }) {
      const me = needVerified();
      const name = checkInvite(me, game, username);
      let snap;
      try {
        snap = await getDoc(doc(db, "usernames", name.toLowerCase()));
      } catch (e) {
        throw friendlyError(e);
      }
      if (!snap.exists()) throw fail(`Korisnik „${name}“ ne postoji.`);
      try {
        const ref = await addDoc(collection(db, "matches"), {
          ...newMatchFields(me, game, snap.data().uid, name),
          createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
        });
        pushNotify({ kind: "invite", matchId: ref.id });
        return ref.id;
      } catch (e) {
        if (e && e.code === "permission-denied") throw fail(BLOCKED_MSG);
        throw friendlyError(e);
      }
    },

    // accept: true = prihvati, false = odbij (gost); cancel: domaćin povlači poziv
    async answerInvite(id, action) {
      need();
      const status = { accept: "active", decline: "declined", cancel: "cancelled" }[action];
      if (!status) return;
      try {
        await updateDoc(doc(db, "matches", id), { status, updatedAt: serverTimestamp() });
        if (status === "active") pushNotify({ kind: "accept", matchId: id });
      } catch (e) {
        throw friendlyError(e);
      }
    },

    async playMatch(id, { moves, status, result, turnUid }) {
      const me = need();
      try {
        await updateDoc(doc(db, "matches", id), { moves, status, result, turnUid, updatedAt: serverTimestamp() });
        if (status === "active" && turnUid !== me.uid) pushNotify({ kind: "turn", matchId: id });
      } catch (e) {
        throw friendlyError(e);
      }
    },

    async resignMatch(id, result) {
      need();
      try {
        await updateDoc(doc(db, "matches", id), { status: "done", result, updatedAt: serverTimestamp() });
      } catch (e) {
        throw friendlyError(e);
      }
    },

    async removeMatch(id) {
      need();
      try {
        await deleteDoc(doc(db, "matches", id));
      } catch (e) {
        throw friendlyError(e);
      }
    },

    // Četovi: kolekcija "chats" (privatne poruke i grupe) i podkolekcija "messages". Poruke se brišu posle CHAT_DAYS dana.
    subscribeChats(uid, cb) {
      const q = query(collection(db, "chats"), where("members", "array-contains", uid));
      return watch(q, (s) => s.docs.map((d) => { const c = mapDoc(d); c.lastAt = toMs(c.lastAt); return c; }), cb, () => {});
    },

    subscribeMessages(cid, cb, errCb) {
      const q = query(collection(db, "chats", cid, "messages"), orderBy("createdAt", "desc"), limit(100));
      return watch(q, (s) => s.docs.map((d) => { const m = mapDoc(d); m.expiresAt = toMs(m.expiresAt); return m; }).reverse(), cb, errCb);
    },

    async openDm(username) {
      const me = needVerified();
      const name = checkChatName(me, username);
      let snap;
      try {
        snap = await getDoc(doc(db, "usernames", name.toLowerCase()));
      } catch (e) {
        throw friendlyError(e);
      }
      if (!snap.exists()) throw fail(`Korisnik „${name}“ ne postoji.`);
      const other = snap.data().uid;
      const id = dmId(me.uid, other);
      const ref = doc(db, "chats", id);
      try {
        if (!(await getDoc(ref)).exists()) {
          const mineFirst = me.uid < other;
          await setDoc(ref, {
            type: "dm", name: "",
            members: mineFirst ? [me.uid, other] : [other, me.uid],
            memberNames: mineFirst ? [me.username, name] : [name, me.username],
            createdBy: me.uid, createdAt: serverTimestamp(), lastAt: serverTimestamp(), lastBy: "", lastText: "",
          });
        }
      } catch (e) {
        if (e && e.code === "permission-denied") throw fail(BLOCKED_MSG);
        throw friendlyError(e);
      }
      return id;
    },

    async createGroup({ name, usernames }) {
      const me = needVerified();
      const title = checkGroupName(name);
      const names = [...new Set((usernames || []).map((u) => String(u).trim().replace(/^@/, "")).filter(Boolean))];
      names.forEach((n) => checkChatName(me, n));
      if (names.length > 19) throw fail("Grupa može da ima najviše 20 članova.");
      const ref = doc(collection(db, "chats"));
      try {
        await setDoc(ref, {
          type: "group", name: title, members: [me.uid], memberNames: [me.username],
          createdBy: me.uid, createdAt: serverTimestamp(), lastAt: serverTimestamp(), lastBy: "", lastText: "",
        });
      } catch (e) {
        if (e && e.code === "permission-denied") throw fail("Grupa nije napravljena. Proveri da li su najnovija pravila objavljena u Firebase konzoli.");
        throw friendlyError(e);
      }
      const failed = [];
      for (const n of names) {
        try { await this.addGroupMember(ref.id, n); } catch (e) { failed.push(`${n}: ${e.message}`); }
      }
      return { id: ref.id, failed };
    },

    async addGroupMember(cid, username) {
      const me = needVerified();
      const name = checkChatName(me, username);
      let snap;
      try {
        snap = await getDoc(doc(db, "usernames", name.toLowerCase()));
      } catch (e) {
        throw friendlyError(e);
      }
      if (!snap.exists()) throw fail(`Korisnik „${name}“ ne postoji.`);
      const uid = snap.data().uid;
      const ref = doc(db, "chats", cid);
      try {
        await runTransaction(db, async (tx) => {
          const s = await tx.get(ref);
          if (!s.exists() || s.data().type !== "group") throw fail("Grupa ne postoji.");
          const c = s.data();
          if (c.members.includes(uid)) throw fail("Već je u grupi.");
          if (c.members.length >= 20) throw fail("Grupa je puna (najviše 20 članova).");
          tx.update(ref, { members: [...c.members, uid], memberNames: [...c.memberNames, name] });
        });
      } catch (e) {
        if (e && e.code === "permission-denied") throw fail(BLOCKED_MSG);
        throw e && e.code ? friendlyError(e) : e;
      }
    },

    async leaveChat(cid) {
      const me = need();
      const ref = doc(db, "chats", cid);
      try {
        const s = await getDoc(ref);
        if (!s.exists()) return;
        const c = s.data();
        if (c.members.length <= 1) {
          // poslednji član briše poruke, pa i grupu
          const msgs = await getDocs(query(collection(db, "chats", cid, "messages"), limit(400)));
          const batch = writeBatch(db);
          msgs.docs.forEach((d) => batch.delete(d.ref));
          await batch.commit();
          await deleteDoc(ref);
          return;
        }
        const i = c.members.indexOf(me.uid);
        await updateDoc(ref, {
          members: c.members.filter((_, k) => k !== i),
          memberNames: c.memberNames.filter((_, k) => k !== i),
        });
      } catch (e) {
        throw friendlyError(e);
      }
    },

    async sendMessage(cid, text, reply, img, voice) {
      const me = needVerified();
      const t = checkChatText(text);
      const im = checkChatImg(img);
      const vo = checkChatVoice(voice);
      if (!t && !im && !vo) return;
      const replyTo = checkReply(reply);
      try {
        const batch = writeBatch(db);
        const msgRef = doc(collection(db, "chats", cid, "messages"));
        batch.set(msgRef, {
          authorId: me.uid, authorName: me.username, text: t, createdAt: serverTimestamp(),
          expiresAt: Timestamp.fromMillis(Date.now() + CHAT_DAYS * 864e5),
          ...(replyTo ? { replyTo } : {}),
          ...(im ? { img: im } : {}),
          ...(vo ? { voice: vo.data, vdur: vo.dur } : {}),
        });
        batch.update(doc(db, "chats", cid), { lastAt: serverTimestamp(), lastBy: me.username, lastText: t ? t.slice(0, 60) : vo ? "Glasovna poruka" : "📷 Slika" });
        await batch.commit();
        pushNotify({ kind: "message", chatId: cid, msgId: msgRef.id });
      } catch (e) {
        if (e && e.code === "permission-denied") throw fail(BLOCKED_MSG);
        throw friendlyError(e);
      }
    },

    // Pozivi (glas i video). Podaci o pozivu su u "calls", a WebRTC signali u "calls/{id}/signals" (vidi call.js).
    subscribeCalls(uid, cb) {
      const q = query(collection(db, "calls"), where("members", "array-contains", uid));
      return watch(q, (s) => s.docs.map((d) => { const c = mapDoc(d); c.createdAt = toMs(c.createdAt); c.beat = toMs(c.beat); return c; }), cb, () => {});
    },

    async startCall({ chatId, kind, title, members }) {
      const me = needVerified();
      const ref = doc(collection(db, "calls"));
      try {
        await setDoc(ref, {
          chatId, kind, hostId: me.uid, hostName: me.username, title: String(title || "").slice(0, 60),
          members, joined: [me.uid], createdAt: serverTimestamp(), beat: serverTimestamp(),
        });
      } catch (e) {
        if (e && e.code === "permission-denied") throw fail(BLOCKED_MSG);
        throw friendlyError(e);
      }
      pushNotify({ kind: "call", callId: ref.id });
      return ref.id;
    },

    subscribeCall(id, cb) {
      return onSnapshot(doc(db, "calls", id), (s) => {
        if (!s.exists()) return cb(null);
        const c = mapDoc(s); c.createdAt = toMs(c.createdAt); c.beat = toMs(c.beat); cb(c);
      }, () => cb(null));
    },

    async joinCall(id) {
      const me = needVerified();
      try {
        await updateDoc(doc(db, "calls", id), { joined: arrayUnion(me.uid), beat: serverTimestamp() });
      } catch (e) {
        throw friendlyError(e);
      }
    },

    // Poslednji koji izađe briše poziv.
    async leaveCall(id, last) {
      const me = need();
      try {
        if (last) await deleteDoc(doc(db, "calls", id));
        else await updateDoc(doc(db, "calls", id), { joined: arrayRemove(me.uid) });
      } catch (_) { /* poziv je već završen */ }
    },

    beatCall(id) { return updateDoc(doc(db, "calls", id), { beat: serverTimestamp() }).catch(() => {}); },
    removeCall(id) { return deleteDoc(doc(db, "calls", id)).catch(() => {}); },

    async sendSignal(id, to, type, data) {
      const me = need();
      await addDoc(collection(db, "calls", id, "signals"), { from: me.uid, to, type, data, createdAt: serverTimestamp() });
    },

    subscribeSignals(id, uid, cb) {
      const q = query(collection(db, "calls", id, "signals"), where("to", "==", uid));
      return onSnapshot(q, (s) => s.docChanges().forEach((ch) => { if (ch.type === "added") cb({ id: ch.doc.id, ...ch.doc.data() }); }), () => {});
    },

    dropSignal(id, sid) { return deleteDoc(doc(db, "calls", id, "signals", sid)).catch(() => {}); },

    async clearSignals(id, uid) {
      try {
        const s = await getDocs(query(collection(db, "calls", id, "signals"), where("to", "==", uid)));
        await Promise.all(s.docs.map((d) => deleteDoc(d.ref)));
      } catch (_) { /* nema starih signala */ }
    },

    // TURN server (ako je podešen na push serveru) pomaže kad je veza iza strogog rutera ili mobilnog interneta.
    async iceServers() {
      if (!pushServer || !auth.currentUser) return [];
      try {
        const token = await auth.currentUser.getIdToken();
        const r = await fetch(pushServer + "/api/notify", {
          method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
          body: JSON.stringify({ kind: "ice" }),
        });
        const j = await r.json();
        return Array.isArray(j.iceServers) ? j.iceServers : [];
      } catch (_) { return []; }
    },

    // Ne ljuti se čoveče online: kolekcija "ludo". moves je lista poteza (vidi ludo-engine.js), stanje se računa iz nje.
    subscribeMyLudo(uid, cb) {
      const q = query(collection(db, "ludo"), where("players", "array-contains", uid));
      return watch(q, (s) => s.docs.map((d) => { const r = mapDoc(d); r.updatedAt = toMs(r.updatedAt); return r; }), cb, () => {});
    },

    subscribeLudo(id, cb) {
      return onSnapshot(doc(db, "ludo", id), (s) => {
        if (!s.exists()) return cb(null);
        const r = mapDoc(s); r.updatedAt = toMs(r.updatedAt) || Date.now(); cb(r);
      }, () => cb(null));
    },

    async createLudo() {
      const me = needVerified();
      const ref = doc(collection(db, "ludo"));
      try {
        await setDoc(ref, {
          host: me.uid, hostName: me.username, players: [me.uid], names: [me.username], status: "lobby",
          moves: [], turn: 0, winner: -1, createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
        });
      } catch (e) { throw friendlyError(e); }
      return ref.id;
    },

    async joinLudo(id) {
      const me = needVerified();
      try {
        await updateDoc(doc(db, "ludo", id), { players: arrayUnion(me.uid), names: arrayUnion(me.username), updatedAt: serverTimestamp() });
      } catch (e) { throw e && e.code === "permission-denied" ? fail("Ne možeš da uđeš u sobu (puna je ili je igra već počela).") : friendlyError(e); }
    },

    async startLudo(id) {
      need();
      try { await updateDoc(doc(db, "ludo", id), { status: "active", updatedAt: serverTimestamp() }); } catch (e) { throw friendlyError(e); }
    },

    // moves: cela nova lista poteza; st: stanje posle poslednjeg poteza (ko je na redu i da li je neko pobedio)
    async moveLudo(id, moves, st) {
      need();
      try {
        await updateDoc(doc(db, "ludo", id), {
          moves, turn: st.turn, status: st.winner >= 0 ? "done" : "active", winner: st.winner, updatedAt: serverTimestamp(),
        });
      } catch (e) { throw e && e.code === "permission-denied" ? fail("Potez nije prihvaćen. Verovatno nisi na redu.") : friendlyError(e); }
    },

    async deleteLudo(id) {
      need();
      try { await deleteDoc(doc(db, "ludo", id)); } catch (e) { throw friendlyError(e); }
    },

    async deleteMessage(cid, mid) {
      need();
      try {
        await deleteDoc(doc(db, "chats", cid, "messages", mid));
      } catch (e) {
        throw friendlyError(e);
      }
    },

    // Briše istekle poruke (starije od CHAT_DAYS dana). Poziva se kad neko otvori čet.
    async cleanupMessages(cid) {
      if (!profile) return 0;
      try {
        const snap = await getDocs(query(collection(db, "chats", cid, "messages"), where("expiresAt", "<=", Timestamp.now()), limit(100)));
        if (snap.empty) return 0;
        const batch = writeBatch(db);
        snap.docs.forEach((d) => batch.delete(d.ref));
        await batch.commit();
        return snap.size;
      } catch (e) {
        return 0;
      }
    },

    async deleteForum(id) {
      need();
      if (isBuiltin(id)) throw fail("Ugrađeni forumi ne mogu da se obrišu.");
      try {
        await deleteDoc(doc(db, "forums", id));
      } catch (e) {
        throw friendlyError(e);
      }
    },

    async loadPhotos(names) {
      const out = {};
      await Promise.all(
        names.map(async (n) => {
          try {
            const d = await getDoc(doc(db, "profiles", n));
            out[n] = d.exists() && typeof d.data().photo === "string" ? d.data().photo : "";
          } catch (_) {
            out[n] = "";
          }
        })
      );
      return out;
    },

    async setPhoto(dataUrl) {
      const me = need();
      const photo = validatePhoto(dataUrl);
      try {
        await setDoc(doc(db, "profiles", me.username.toLowerCase()), { photo, updatedAt: serverTimestamp() });
      } catch (e) {
        if (e && e.code === "permission-denied")
          throw fail("Slika nije sačuvana. Proveri da li su najnovija pravila objavljena u Firebase konzoli.");
        throw friendlyError(e);
      }
    },

    async removePhoto(name) {
      need();
      try {
        await deleteDoc(doc(db, "profiles", String(name).toLowerCase()));
      } catch (e) {
        throw friendlyError(e);
      }
    },

    async loadBanner(name) {
      try {
        const d = await getDoc(doc(db, "banners", String(name).toLowerCase()));
        return d.exists() && typeof d.data().data === "string" ? d.data().data : "";
      } catch (_) {
        return "";
      }
    },

    async setBanner(dataUrl) {
      const me = need();
      const data = validateBanner(dataUrl);
      try {
        await setDoc(doc(db, "banners", me.username.toLowerCase()), { data, updatedAt: serverTimestamp() });
      } catch (e) {
        if (e && e.code === "permission-denied")
          throw fail("Baner nije sačuvan. Proveri da li su najnovija pravila objavljena u Firebase konzoli.");
        throw friendlyError(e);
      }
    },

    async removeBanner(name) {
      need();
      try {
        await deleteDoc(doc(db, "banners", String(name).toLowerCase()));
      } catch (e) {
        throw friendlyError(e);
      }
    },

    async createPost(input) {
      const me = needVerified();
      const p = validatePost(input, me.isAdmin);
      const image = validateImageData(input.imageData);
      try {
        const postRef = doc(collection(db, "posts"));
        const post = {
          ...p,
          authorId: me.uid,
          authorName: me.username,
          createdAt: serverTimestamp(),
          score: 0,
          commentCount: 0,
        };
        const batch = writeBatch(db);
        const mentions = cleanNotify(await mentionTargets(`${p.title} ${p.body || ""}`), me.uid);
        mentions.forEach((t) => batch.set(doc(collection(db, "users", t.uid, "notifications")), {
          type: "mention", fromName: me.username, postId: postRef.id, postTitle: p.title.slice(0, 120),
          commentId: "", createdAt: serverTimestamp(), read: false,
        }));
        if (image) {
          const imgRef = doc(collection(db, "images"));
          batch.set(imgRef, { data: image, authorId: me.uid, createdAt: serverTimestamp() });
          post.imageId = imgRef.id;
        }
        batch.set(postRef, post);
        await batch.commit();
        if (mentions.length) pushNotify({ kind: "post", postId: postRef.id });
        return postRef.id;
      } catch (e) {
        if (e && e.code === "permission-denied" && image)
          throw fail("Slika nije sačuvana. Proveri da li su najnovija pravila objavljena u Firebase konzoli.");
        throw friendlyError(e);
      }
    },

    async loadImages(ids) {
      const out = {};
      await Promise.all(
        ids.map(async (id) => {
          try {
            const d = await getDoc(doc(db, "images", id));
            out[id] = d.exists() && typeof d.data().data === "string" ? d.data().data : "";
          } catch (_) {
            out[id] = "";
          }
        })
      );
      return out;
    },

    async deletePost(id) {
      need();
      try {
        const snap = await getDoc(doc(db, "posts", id));
        const imageId = snap.exists() ? snap.data().imageId : null;
        const batch = writeBatch(db);
        batch.delete(doc(db, "posts", id));
        if (imageId) batch.delete(doc(db, "images", imageId));
        await batch.commit();
      } catch (e) {
        throw friendlyError(e);
      }
    },

    async createComment({ postId, parentId, body, postTitle, notify }) {
      const me = needVerified();
      const text = validateComment(body);
      try {
        const batch = writeBatch(db);
        const ref = doc(collection(db, "comments"));
        const targets = [...(Array.isArray(notify) ? notify : []), ...(await mentionTargets(text))];
        cleanNotify(targets, me.uid).forEach((t) => {
          batch.set(doc(collection(db, "users", t.uid, "notifications")), {
            type: t.type,
            fromName: me.username,
            postId,
            postTitle: String(postTitle || "").slice(0, 120),
            commentId: ref.id,
            createdAt: serverTimestamp(),
            read: false,
          });
        });
        batch.set(ref, {
          postId,
          parentId: parentId || null,
          body: text,
          authorId: me.uid,
          authorName: me.username,
          createdAt: serverTimestamp(),
          score: 0,
          deleted: false,
        });
        batch.update(doc(db, "posts", postId), { commentCount: increment(1) });
        await batch.commit();
        pushNotify({ kind: "comment", commentId: ref.id });
        return ref.id;
      } catch (e) {
        throw friendlyError(e);
      }
    },

    async deleteComment(id) {
      need();
      try {
        await updateDoc(doc(db, "comments", id), { body: "[obrisano]", deleted: true });
      } catch (e) {
        throw friendlyError(e);
      }
    },

    // Serija: achievements/{ime malim slovima} = {name, streak, best, lastDay}. Upisuje se najviše jednom dnevno.
    async touchStreak() {
      const me = need();
      if (me.emailVerified === false) return null;
      const ref = doc(db, "achievements", me.username.toLowerCase());
      const snap = await getDoc(ref);
      const next = nextStreak(snap.exists() ? snap.data() : null);
      if (next.changed) await setDoc(ref, { name: me.username, streak: next.streak, best: next.best, lastDay: next.lastDay, updatedAt: serverTimestamp() }, { merge: true });
      return next;
    },

    // XP (iz broja objava, komentara i glasova) računa aplikacija vlasnika; drugi ga čitaju da pored imena prikažu bedž nivoa.
    async setXp(xp) {
      const me = need();
      await updateDoc(doc(db, "achievements", me.username.toLowerCase()), { xp: Math.max(0, Math.min(100000, Math.floor(xp))), updatedAt: serverTimestamp() });
    },

    async loadSticker(id) {
      const s = await getDoc(doc(db, "stickers", String(id)));
      return s.exists() ? s.data().data : null;
    },
    async listStickers(uid) {
      const q = uid
        ? query(collection(db, "stickers"), where("authorId", "==", uid), limit(STICKER_LIMIT + 5))
        : query(collection(db, "stickers"), orderBy("createdAt", "desc"), limit(100));
      const s = await getDocs(q);
      const list = s.docs.map((x) => ({ id: x.id, ...x.data() }));
      return uid ? list.sort((a, b) => (b.createdAt && b.createdAt.seconds || 0) - (a.createdAt && a.createdAt.seconds || 0)) : list;
    },
    async addSticker(dataUrl) {
      const me = needVerified();
      const data = checkSticker(dataUrl);
      try {
        const mine = await getDocs(query(collection(db, "stickers"), where("authorId", "==", me.uid), limit(STICKER_LIMIT)));
        if (mine.size >= STICKER_LIMIT) throw fail(`Možeš da imaš najviše ${STICKER_LIMIT} sličica. Obriši neku.`);
        const id = stickerId();
        await setDoc(doc(db, "stickers", id), { data, authorId: me.uid, authorName: me.username, createdAt: serverTimestamp() });
        return id;
      } catch (e) {
        if (e && e.code === "permission-denied") throw fail("Sličica nije dodata. Proveri da li su najnovija pravila objavljena u Firebase konzoli.");
        throw e && e.message && !e.code ? e : friendlyError(e);
      }
    },
    async deleteSticker(id) {
      need();
      try { await deleteDoc(doc(db, "stickers", String(id))); } catch (e) { throw friendlyError(e); }
    },

    async loadLevels(names) {
      const out = {};
      names.forEach((n) => { out[n] = null; });
      const chunks = [];
      for (let i = 0; i < names.length; i += 30) chunks.push(names.slice(i, i + 30)); // "in" prima najviše 30
      await Promise.all(chunks.map(async (c) => {
        try {
          const s = await getDocs(query(collection(db, "achievements"), where(documentId(), "in", c)));
          s.docs.forEach((d) => { if (typeof d.data().xp === "number") out[d.id] = d.data().xp; });
        } catch (_) { /* bez bedža */ }
      }));
      return out;
    },

    async loadAchievements(name) {
      const key = String(name).toLowerCase();
      const [a, ...sc] = await Promise.all([
        getDoc(doc(db, "achievements", key)).catch(() => null),
        ...SCORE_GAMES.map((g) => getDoc(doc(db, "scores", g, "players", key)).catch(() => null)),
      ]);
      const d = a && a.exists() ? a.data() : {};
      const scores = {};
      SCORE_GAMES.forEach((g, i) => { scores[g] = sc[i] && sc[i].exists() ? sc[i].data().score || 0 : 0; });
      return { streak: d.streak || 0, best: d.best || 0, lastDay: d.lastDay || "", scores };
    },

    async userStats(name) {
      const s = await getDoc(doc(db, "usernames", String(name).toLowerCase()));
      if (!s.exists()) return { posts: 0, comments: 0 };
      const uid = s.data().uid;
      const [p, c] = await Promise.all([
        getCountFromServer(query(collection(db, "posts"), where("authorId", "==", uid))),
        getCountFromServer(query(collection(db, "comments"), where("authorId", "==", uid))),
      ]);
      return { posts: p.data().count, comments: c.data().count };
    },

    // Pitanje dana: qotd/{dan}/answers/{uid}, jedan odgovor po korisniku (može da se izmeni).
    async loadQotd(day) {
      const [q, s] = await Promise.all([
        getDoc(doc(db, "qotd", day)).catch(() => null),
        getDocs(query(collection(db, "qotd", day, "answers"), orderBy("createdAt", "desc"), limit(50))),
      ]);
      return { question: q && q.exists() ? q.data().question || "" : "", list: s.docs.map(mapDoc) };
    },

    async setQotdQuestion(day, text) {
      const me = need();
      if (!me.isAdmin) throw fail("Pitanje dana postavljaju samo administratori.");
      const q = validateQuestion(text);
      try {
        await setDoc(doc(db, "qotd", day), { question: q, by: me.username, createdAt: serverTimestamp() });
      } catch (e) {
        throw friendlyError(e);
      }
    },

    async answerQotd(day, text) {
      const me = needVerified();
      const t = String(text || "").trim();
      if (!t) throw fail("Napiši odgovor.");
      if (t.length > 200) throw fail("Odgovor može imati najviše 200 znakova.");
      try {
        await setDoc(doc(db, "qotd", day, "answers", me.uid), { name: me.username, text: t, createdAt: serverTimestamp() });
      } catch (e) {
        throw friendlyError(e);
      }
    },

    async deleteQotd(day, uid) {
      need();
      try {
        await deleteDoc(doc(db, "qotd", day, "answers", uid));
      } catch (e) {
        throw friendlyError(e);
      }
    },

    async vote(kind, id, value) {
      const me = needVerified();
      if (![-1, 0, 1].includes(value) || !["posts", "comments"].includes(kind)) return;
      const targetRef = doc(db, kind, id);
      const voteRef = doc(db, "users", me.uid, "votes", id);
      try {
        await runTransaction(db, async (tx) => {
          const [t, v] = await Promise.all([tx.get(targetRef), tx.get(voteRef)]);
          if (!t.exists()) throw fail("Ova stavka više ne postoji.");
          const old = v.exists() ? v.data().value : 0;
          tx.set(voteRef, { value });
          tx.update(targetRef, { score: (t.data().score || 0) + (value - old) });
        });
      } catch (e) {
        throw friendlyError(e);
      }
    },

    async votePoll(id, index) {
      const me = needVerified();
      try {
        await updateDoc(doc(db, "posts", id), { [`pollVotes.${me.uid}`]: Math.floor(Number(index)) });
      } catch (e) {
        throw friendlyError(e);
      }
    },
    async reactPost(id, emoji) { return reactTo(doc(db, "posts", id), emoji); },
    async reactMessage(cid, mid, emoji) { return reactTo(doc(db, "chats", cid, "messages", mid), emoji); },

    async report({ targetType, targetId, postId, reason, snippet }) {
      const me = need();
      try {
        await addDoc(collection(db, "reports"), {
          targetType,
          targetId,
          postId,
          reason: String(reason || "").slice(0, LIMITS.reason),
          snippet: String(snippet || "").slice(0, 200),
          reporterId: me.uid,
          createdAt: serverTimestamp(),
        });
      } catch (e) {
        throw friendlyError(e);
      }
    },

    async dismissReport(id) {
      need();
      try {
        await deleteDoc(doc(db, "reports", id));
      } catch (e) {
        throw friendlyError(e);
      }
    },
  };
}

/* ------------------------------------------------------------------ */
/* Demo (localStorage)                                                 */
/* ------------------------------------------------------------------ */

function createDemoBackend() {
  const KEY = "glas.demo.v2";
  const listeners = new Set();
  const clone = (x) => JSON.parse(JSON.stringify(x));
  const newId = () => "d" + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-3);

  let data = load();

  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) return JSON.parse(raw);
    } catch (_) { /* ignore */ }
    return buildSeed();
  }
  function save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(data));
    } catch (_) { /* ignore */ }
    emit();
  }

  // Notifikacija "mention" za svako postojeće @ime (osim autora i onih koji su već obavešteni).
  function demoMentions(text, me, postId, postTitle, commentId, skip = []) {
    mentionsIn(text).forEach((n) => {
      const u = Object.values(data.users).find((x) => x.username.toLowerCase() === n);
      if (!u || u.uid === me.uid || skip.includes(u.uid)) return;
      data.notifications = data.notifications || {};
      (data.notifications[u.uid] = data.notifications[u.uid] || []).push({
        id: newId(), type: "mention", fromName: me.username, postId,
        postTitle: String(postTitle || "").slice(0, 120), commentId, createdAt: Date.now(), read: false,
      });
    });
  }
  function emit() {
    listeners.forEach((fn) => fn());
  }
  window.addEventListener("storage", (e) => {
    if (e.key === KEY) {
      data = load();
      emit();
    }
  });

  function sub(compute, cb) {
    const run = () => cb(clone(compute()));
    listeners.add(run);
    setTimeout(run, 0);
    return () => listeners.delete(run);
  }

  const toProfile = (u) =>
    u ? { uid: u.uid, username: u.username, isAdmin: u.username.toLowerCase() === "admin" } : null;
  const me = () => toProfile(data.session ? data.users[data.session] : null);
  function demoReact(target, emoji) {
    const m = need();
    if (emoji && !REACTIONS.includes(emoji)) return;
    const r = (target.reactions = target.reactions || {});
    if (emoji) r[m.uid] = emoji; else delete r[m.uid];
    save();
  }

  const need = () => {
    const m = me();
    if (!m) throw fail("Prijavi se da nastaviš.");
    return m;
  };
  // Da li je korisnik uid blokirao mene
  const blockedMe = (uid, m) => ((data.blocks || {})[uid] || []).some((b) => b.id === m.username.toLowerCase());
  const sortedPosts = () => [...data.posts].sort((a, b) => b.createdAt - a.createdAt).slice(0, 300);

  return {
    mode: "demo",

    onAuth(cb) {
      return sub(() => me(), cb);
    },

    async register(input) {
      validateRegistration(input);
      const { username, email, password } = input;
      const users = Object.values(data.users);
      if (users.some((u) => u.username.toLowerCase() === username.toLowerCase()))
        throw fail("Korisničko ime je zauzeto.");
      if (users.some((u) => u.email.toLowerCase() === email.toLowerCase()))
        throw fail("Ovaj email je već registrovan. Probaj da se prijaviš.");
      const uid = newId();
      data.users[uid] = { uid, username, email, password, createdAt: Date.now() };
      data.session = uid;
      save();
    },

    async login({ email, password }) {
      const u = Object.values(data.users).find(
        (x) => x.email.toLowerCase() === (email || "").toLowerCase() && x.password === password
      );
      if (!u) throw fail("Pogrešan email ili lozinka.");
      data.session = u.uid;
      save();
    },

    async logout() {
      data.session = null;
      save();
    },

    // Push obaveštenja rade samo sa pravim Firebase-om.
    pushAvailable: () => "demo",
    async pushState() { return { on: false, denied: false, prefs: { messages: true, games: true, comments: true, qotd: true } }; },
    async enablePush() { throw fail("Obaveštenja na telefonu rade samo kad je povezan Firebase."); },
    async disablePush() {},
    async testPush() { return ""; },
    async setPushPrefs() {},

    subscribePosts(cb) {
      return sub(sortedPosts, cb);
    },
    subscribePost(id, cb) {
      return sub(() => data.posts.find((p) => p.id === id) || null, cb);
    },
    subscribeComments(postId, cb) {
      return sub(() => data.comments.filter((c) => c.postId === postId), cb);
    },
    subscribeMyVotes(uid, cb) {
      return sub(() => data.votes[uid] || {}, cb);
    },
    subscribeReports(cb) {
      return sub(() => [...data.reports].sort((a, b) => b.createdAt - a.createdAt), cb);
    },
    subscribeStaff(cb) {
      return sub(() => Object.values(data.users).filter((u) => u.username.toLowerCase() === "admin").map((u) => u.username), cb);
    },
    subscribeForums(cb) {
      return sub(() => data.forums || [], cb);
    },

    async createForum(input) {
      const m = need();
      const f = validateForum(input, m.isAdmin);
      data.forums = data.forums || [];
      data.forums.push({ ...f, createdBy: m.uid, createdAt: Date.now() });
      save();
      return f.id;
    },

    async updateForum(id, input) {
      const m = need();
      const f = forumFields(input);
      checkRename(id, f.name);
      data.forums = data.forums || [];
      let x = data.forums.find((z) => z.id === id);
      if (isBuiltin(id)) {
        if (!m.isAdmin) throw fail("Ugrađene forume menjaju samo moderatori.");
        if (!x) { x = { id, adminOnly: false, createdBy: m.uid, createdAt: Date.now() }; data.forums.push(x); }
      } else {
        if (!x) throw fail("Forum ne postoji.");
        if (x.createdBy !== m.uid && !m.isAdmin) throw fail("Nemaš dozvolu za ovu radnju.");
        if (m.isAdmin && typeof input.adminOnly === "boolean") x.adminOnly = input.adminOnly;
        if (m.isAdmin && typeof input.nsfw === "boolean") x.nsfw = input.nsfw;
      }
      Object.assign(x, f);
      save();
    },

    subscribeNotifications(uid, cb) {
      return sub(() => [...((data.notifications || {})[uid] || [])].sort((a, b) => b.createdAt - a.createdAt).slice(0, 30), cb);
    },

    async markNotificationsRead(ids) {
      const m = need();
      ((data.notifications || {})[m.uid] || []).forEach((n) => { if (ids.includes(n.id)) n.read = true; });
      save();
    },

    async deleteNotifications(ids) {
      const m = need();
      data.notifications = data.notifications || {};
      data.notifications[m.uid] = (data.notifications[m.uid] || []).filter((n) => !ids.includes(n.id));
      save();
    },

    async clearNotifications() {
      const m = need();
      data.notifications = data.notifications || {};
      data.notifications[m.uid] = [];
      save();
    },

    // Potvrda emaila nema smisla u demo režimu
    async sendVerification() {},
    async refreshVerification() { return true; },

    // Tabela rezultata (demo): data.scores = { igra: { ime: { id, name, score } } }
    async loadScores(game) {
      if (!SCORE_GAMES.includes(game)) return [];
      return clone(Object.values((data.scores || {})[game] || {}).sort((a, b) => b.score - a.score).slice(0, 10));
    },

    async submitScore(game, score) {
      const m = need();
      const value = Math.floor(Number(score));
      if (!SCORE_GAMES.includes(game) || !(value >= 1)) return false;
      data.scores = data.scores || {};
      const g = (data.scores[game] = data.scores[game] || {});
      const id = m.username.toLowerCase();
      if (g[id] && g[id].score >= value) return false;
      g[id] = { id, name: m.username, score: Math.min(value, scoreMax(game)), updatedAt: Date.now() };
      save();
      return true;
    },

    async removeScore(game, id) {
      need();
      if (data.scores && data.scores[game]) { delete data.scores[game][String(id)]; save(); }
    },

    // Nedeljna tabela (demo): data.weekly = { "igra_godina-Wnn": { ime: { id, name, score } } }
    async loadWeekly(game, ago = 0) {
      if (!SCORE_GAMES.includes(game)) return [];
      return clone(Object.values((data.weekly || {})[weekKey(game, new Date(Date.now() - ago * 6048e5))] || {}).sort((a, b) => b.score - a.score).slice(0, 10));
    },

    async submitWeekly(game, score) {
      const m = need();
      const value = Math.floor(Number(score));
      if (!SCORE_GAMES.includes(game) || !(value >= 1)) return false;
      data.weekly = data.weekly || {};
      const g = (data.weekly[weekKey(game)] = data.weekly[weekKey(game)] || {});
      const id = m.username.toLowerCase();
      if (g[id] && g[id].score >= value) return false;
      g[id] = { id, name: m.username, score: Math.min(value, scoreMax(game)), updatedAt: Date.now() };
      save();
      return true;
    },

    async removeWeekly(game, id) {
      need();
      const g = (data.weekly || {})[weekKey(game)];
      if (g) { delete g[String(id)]; save(); }
    },

    // Serija i dostignuća (demo): data.ach = { ime malim slovima: { streak, best, lastDay } }
    async touchStreak() {
      const m = need();
      data.ach = data.ach || {};
      const key = m.username.toLowerCase();
      const next = nextStreak(data.ach[key] || null);
      if (next.changed) { data.ach[key] = { ...(data.ach[key] || {}), streak: next.streak, best: next.best, lastDay: next.lastDay }; save(); }
      return next;
    },
    async setXp(xp) {
      const m = need();
      data.ach = data.ach || {};
      const key = m.username.toLowerCase();
      if (!data.ach[key]) throw fail("Nema zapisa.");
      data.ach[key].xp = Math.max(0, Math.min(100000, Math.floor(xp)));
      save();
    },
    async loadSticker(id) {
      const s = (data.stickers || []).find((x) => x.id === id);
      return s ? s.data : null;
    },
    async listStickers(uid) {
      const list = [...(data.stickers || [])].sort((a, b) => b.createdAt - a.createdAt);
      return (uid ? list.filter((s) => s.authorId === uid) : list.slice(0, 100)).map((s) => ({ ...s }));
    },
    async addSticker(dataUrl) {
      const m = need();
      const dt = checkSticker(dataUrl);
      data.stickers = data.stickers || [];
      if (data.stickers.filter((s) => s.authorId === m.uid).length >= STICKER_LIMIT) throw fail(`Možeš da imaš najviše ${STICKER_LIMIT} sličica. Obriši neku.`);
      const id = stickerId();
      data.stickers.push({ id, data: dt, authorId: m.uid, authorName: m.username, createdAt: Date.now() });
      save();
      return id;
    },
    async deleteSticker(id) {
      const m = need();
      const s = (data.stickers || []).find((x) => x.id === id);
      if (!s) return;
      if (s.authorId !== m.uid && !m.isAdmin) throw fail("Nemaš dozvolu za ovu radnju.");
      data.stickers = data.stickers.filter((x) => x.id !== id);
      save();
    },
    async loadLevels(names) {
      const out = {};
      names.forEach((n) => { const d = (data.ach || {})[n]; out[n] = d && typeof d.xp === "number" ? d.xp : null; });
      return out;
    },
    async loadAchievements(name) {
      const key = String(name).toLowerCase();
      const d = (data.ach || {})[key] || {};
      const scores = {};
      SCORE_GAMES.forEach((g) => { scores[g] = (((data.scores || {})[g] || {})[key] || {}).score || 0; });
      return { streak: d.streak || 0, best: d.best || 0, lastDay: d.lastDay || "", scores };
    },

    async userStats(name) {
      const n = String(name).toLowerCase();
      return {
        posts: data.posts.filter((p) => p.authorName.toLowerCase() === n).length,
        comments: data.comments.filter((c) => c.authorName.toLowerCase() === n).length,
      };
    },

    async loadQotd(day) {
      const answers = Object.values((data.qotd || {})[day] || {}).sort((a, b) => b.createdAt - a.createdAt);
      return { question: (data.qotdQ || {})[day] || "", list: clone(answers) };
    },

    async setQotdQuestion(day, text) {
      const m = need();
      if (!m.isAdmin) throw fail("Pitanje dana postavljaju samo administratori.");
      data.qotdQ = data.qotdQ || {};
      data.qotdQ[day] = validateQuestion(text);
      save();
    },

    async answerQotd(day, text) {
      const m = need();
      const t = String(text || "").trim();
      if (!t) throw fail("Napiši odgovor.");
      if (t.length > 200) throw fail("Odgovor može imati najviše 200 znakova.");
      data.qotd = data.qotd || {};
      (data.qotd[day] = data.qotd[day] || {})[m.uid] = { id: m.uid, name: m.username, text: t, createdAt: Date.now() };
      save();
    },

    async deleteQotd(day, uid) {
      const m = need();
      if (uid !== m.uid && !m.isAdmin) throw fail("Nemaš dozvolu za ovu radnju.");
      if (data.qotd && data.qotd[day]) delete data.qotd[day][uid];
      save();
    },

    async searchUsers(text) {
      const q = searchKey(text);
      if (!q) return [];
      return Object.values(data.users).filter((u) => u.username.toLowerCase().startsWith(q))
        .slice(0, 12).map((u) => ({ id: u.username.toLowerCase(), name: u.username }));
    },

    // Blokirani (demo): data.blocks = { uid: [{ id, name, createdAt }] }
    subscribeBlocks(uid, cb) {
      return sub(() => sortFriends((data.blocks || {})[uid] || []), cb);
    },

    async blockUser(username, current) {
      const m = need();
      const name = checkChatName(m, username);
      if ((current || 0) >= BLOCKS_MAX) throw fail(`Možeš da blokiraš najviše ${BLOCKS_MAX} korisnika.`);
      const o = Object.values(data.users).find((u) => u.username.toLowerCase() === name.toLowerCase());
      if (!o) throw fail(`Korisnik „${name}“ ne postoji.`);
      data.blocks = data.blocks || {};
      const list = (data.blocks[m.uid] = data.blocks[m.uid] || []);
      const id = o.username.toLowerCase();
      if (!list.some((b) => b.id === id)) list.push({ id, name: o.username, createdAt: Date.now() });
      data.friends = data.friends || {};
      data.friends[m.uid] = (data.friends[m.uid] || []).filter((f) => f.id !== id);
      save();
    },

    async unblockUser(username) {
      const m = need();
      const id = String(username).toLowerCase();
      data.blocks = data.blocks || {};
      data.blocks[m.uid] = (data.blocks[m.uid] || []).filter((b) => b.id !== id);
      save();
    },

    // Sačuvane objave i utišani četovi (demo): data.saved = { uid: [{ id, createdAt }] }, data.muted = { uid: [chatId] }
    subscribeSaved(uid, cb) {
      return sub(() => ((data.saved || {})[uid] || []).slice().sort((a, b) => b.createdAt - a.createdAt).map((x) => x.id), cb);
    },
    async savePost(id, on, current) {
      const m = need();
      if (on && (current || 0) >= SAVED_MAX) throw fail(`Možeš da sačuvaš najviše ${SAVED_MAX} objava.`);
      data.saved = data.saved || {};
      const list = (data.saved[m.uid] || []).filter((x) => x.id !== id);
      if (on) list.push({ id, createdAt: Date.now() });
      data.saved[m.uid] = list;
      save();
    },
    subscribeMuted(uid, cb) {
      return sub(() => (data.muted || {})[uid] || [], cb);
    },
    async setMuted(chatId, on, current) {
      const m = need();
      const list = (current || []).filter((x) => x !== chatId);
      if (on) list.push(chatId);
      if (list.length > MUTED_MAX) throw fail(`Možeš da utišaš najviše ${MUTED_MAX} četova.`);
      data.muted = data.muted || {};
      data.muted[m.uid] = list;
      save();
    },

    async updatePost(id, input) {
      const m = need();
      const p = validatePostEdit(input);
      const post = data.posts.find((x) => x.id === id);
      if (!post) throw fail("Objava ne postoji.");
      if (post.authorId !== m.uid) throw fail("Možeš da menjaš samo svoje objave.");
      Object.assign(post, p, { editedAt: Date.now() });
      save();
    },

    // Prijatelji (demo): data.friends = { uid: [{ id, name, createdAt }] }
    subscribeFriends(uid, cb) {
      return sub(() => sortFriends((data.friends || {})[uid] || []), cb);
    },

    async addFriend(username, current) {
      const m = need();
      const name = checkChatName(m, username);
      if ((current || 0) >= FRIENDS_MAX) throw fail(`Možeš da imaš najviše ${FRIENDS_MAX} prijatelja.`);
      const o = Object.values(data.users).find((u) => u.username.toLowerCase() === name.toLowerCase());
      if (!o) throw fail(`Korisnik „${name}“ ne postoji.`);
      data.friends = data.friends || {};
      const list = (data.friends[m.uid] = data.friends[m.uid] || []);
      const id = o.username.toLowerCase();
      if (!list.some((f) => f.id === id)) {
        list.push({ id, name: o.username, createdAt: Date.now() });
        save();
      }
    },

    async removeFriend(username) {
      const m = need();
      const id = String(username).toLowerCase();
      data.friends = data.friends || {};
      data.friends[m.uid] = (data.friends[m.uid] || []).filter((f) => f.id !== id);
      save();
    },

    // Online igre (demo): partije su u localStorage, pa se igra tako što se prijaviš kao drugi nalog.
    subscribeMatches(uid, cb) {
      return sub(() => (data.matches || []).filter((m) => m.players.includes(uid)), cb);
    },

    async inviteToGame({ game, username }) {
      const m = need();
      const name = checkInvite(m, game, username);
      const g = Object.values(data.users).find((u) => u.username.toLowerCase() === name.toLowerCase());
      if (!g) throw fail(`Korisnik „${name}“ ne postoji.`);
      if (blockedMe(g.uid, m)) throw fail(BLOCKED_MSG);
      data.matches = data.matches || [];
      const id = newId();
      data.matches.push({ id, ...newMatchFields(m, game, g.uid, g.username), createdAt: Date.now(), updatedAt: Date.now() });
      save();
      return id;
    },

    async answerInvite(id, action) {
      need();
      const x = (data.matches || []).find((z) => z.id === id);
      const status = { accept: "active", decline: "declined", cancel: "cancelled" }[action];
      if (!x || !status || x.status !== "invited") return;
      x.status = status;
      x.updatedAt = Date.now();
      save();
    },

    async playMatch(id, { moves, status, result, turnUid }) {
      const m = need();
      const x = (data.matches || []).find((z) => z.id === id);
      if (!x || x.status !== "active" || x.turnUid !== m.uid) throw fail("Nisi na potezu.");
      Object.assign(x, { moves, status, result, turnUid, updatedAt: Date.now() });
      save();
    },

    async resignMatch(id, result) {
      need();
      const x = (data.matches || []).find((z) => z.id === id);
      if (!x || x.status !== "active") return;
      Object.assign(x, { status: "done", result, updatedAt: Date.now() });
      save();
    },

    async removeMatch(id) {
      need();
      data.matches = (data.matches || []).filter((z) => z.id !== id);
      save();
    },

    // Četovi (demo): sve se čuva u localStorage, pa se razgovor probava prijavom kao drugi nalog.
    subscribeChats(uid, cb) {
      return sub(() => (data.chats || []).filter((c) => c.members.includes(uid)), cb);
    },

    subscribeMessages(cid, cb) {
      return sub(() => ((data.chatMsgs || {})[cid] || []).slice(-100), cb);
    },

    async openDm(username) {
      const m = need();
      const name = checkChatName(m, username);
      const o = Object.values(data.users).find((u) => u.username.toLowerCase() === name.toLowerCase());
      if (!o) throw fail(`Korisnik „${name}“ ne postoji.`);
      if (blockedMe(o.uid, m)) throw fail(BLOCKED_MSG);
      const id = dmId(m.uid, o.uid);
      data.chats = data.chats || [];
      if (!data.chats.some((c) => c.id === id)) {
        const mineFirst = m.uid < o.uid;
        data.chats.push({
          id, type: "dm", name: "", members: mineFirst ? [m.uid, o.uid] : [o.uid, m.uid],
          memberNames: mineFirst ? [m.username, o.username] : [o.username, m.username],
          createdBy: m.uid, createdAt: Date.now(), lastAt: Date.now(), lastBy: "", lastText: "",
        });
        save();
      }
      return id;
    },

    async createGroup({ name, usernames }) {
      const m = need();
      const title = checkGroupName(name);
      const names = [...new Set((usernames || []).map((u) => String(u).trim().replace(/^@/, "")).filter(Boolean))];
      names.forEach((n) => checkChatName(m, n));
      if (names.length > 19) throw fail("Grupa može da ima najviše 20 članova.");
      data.chats = data.chats || [];
      const id = newId();
      data.chats.push({
        id, type: "group", name: title, members: [m.uid], memberNames: [m.username],
        createdBy: m.uid, createdAt: Date.now(), lastAt: Date.now(), lastBy: "", lastText: "",
      });
      save();
      const failed = [];
      for (const n of names) {
        try { await this.addGroupMember(id, n); } catch (e) { failed.push(`${n}: ${e.message}`); }
      }
      return { id, failed };
    },

    async addGroupMember(cid, username) {
      const m = need();
      const name = checkChatName(m, username);
      const c = (data.chats || []).find((x) => x.id === cid && x.type === "group");
      if (!c) throw fail("Grupa ne postoji.");
      const o = Object.values(data.users).find((u) => u.username.toLowerCase() === name.toLowerCase());
      if (!o) throw fail(`Korisnik „${name}“ ne postoji.`);
      if (c.members.includes(o.uid)) throw fail("Već je u grupi.");
      if (c.members.length >= 20) throw fail("Grupa je puna (najviše 20 članova).");
      if (blockedMe(o.uid, m)) throw fail(BLOCKED_MSG);
      c.members.push(o.uid);
      c.memberNames.push(name);
      save();
    },

    async leaveChat(cid) {
      const m = need();
      const c = (data.chats || []).find((x) => x.id === cid);
      if (!c) return;
      if (c.members.length <= 1) {
        data.chats = data.chats.filter((x) => x.id !== cid);
        if (data.chatMsgs) delete data.chatMsgs[cid];
      } else {
        const i = c.members.indexOf(m.uid);
        c.members.splice(i, 1);
        c.memberNames.splice(i, 1);
      }
      save();
    },

    async sendMessage(cid, text, reply, img, voice) {
      const m = need();
      const t = checkChatText(text);
      const im = checkChatImg(img);
      const vo = checkChatVoice(voice);
      if (!t && !im && !vo) return;
      const replyTo = checkReply(reply);
      const c = (data.chats || []).find((x) => x.id === cid && x.members.includes(m.uid));
      if (!c) throw fail("Nemaš pristup ovom četu.");
      if (c.type === "dm" && c.members.some((u) => u !== m.uid && blockedMe(u, m))) throw fail(BLOCKED_MSG);
      data.chatMsgs = data.chatMsgs || {};
      (data.chatMsgs[cid] = data.chatMsgs[cid] || []).push({
        id: newId(), authorId: m.uid, authorName: m.username, text: t, createdAt: Date.now(), expiresAt: Date.now() + CHAT_DAYS * 864e5,
        ...(replyTo ? { replyTo } : {}),
        ...(im ? { img: im } : {}),
        ...(vo ? { voice: vo.data, vdur: vo.dur } : {}),
      });
      Object.assign(c, { lastAt: Date.now(), lastBy: m.username, lastText: t ? t.slice(0, 60) : vo ? "Glasovna poruka" : "📷 Slika" });
      save();
    },

    async deleteMessage(cid, mid) {
      need();
      const list = (data.chatMsgs || {})[cid];
      if (list) data.chatMsgs[cid] = list.filter((x) => x.id !== mid);
      save();
    },

    async cleanupMessages(cid) {
      const list = (data.chatMsgs || {})[cid];
      if (!list) return 0;
      const keep = list.filter((x) => x.expiresAt > Date.now());
      const n = list.length - keep.length;
      if (n) { data.chatMsgs[cid] = keep; save(); }
      return n;
    },

    async deleteForum(id) {
      const m = need();
      if (isBuiltin(id)) throw fail("Ugrađeni forumi ne mogu da se obrišu.");
      const f = (data.forums || []).find((x) => x.id === id);
      if (f && f.createdBy !== m.uid && !m.isAdmin) throw fail("Nemaš dozvolu za ovu radnju.");
      data.forums = (data.forums || []).filter((x) => x.id !== id);
      save();
    },

    async loadPhotos(names) {
      const out = {};
      names.forEach((n) => (out[n] = (data.profiles && data.profiles[n]) || ""));
      return out;
    },

    async loadImages(ids) {
      const out = {};
      ids.forEach((id) => (out[id] = (data.images && data.images[id]) || ""));
      return out;
    },

    async setPhoto(dataUrl) {
      const m = need();
      const photo = validatePhoto(dataUrl);
      data.profiles = data.profiles || {};
      data.profiles[m.username.toLowerCase()] = photo;
      save();
    },

    async removePhoto(name) {
      const m = need();
      const key = String(name).toLowerCase();
      if (key !== m.username.toLowerCase() && !m.isAdmin) throw fail("Nemaš dozvolu za ovu radnju.");
      if (data.profiles) delete data.profiles[key];
      save();
    },

    async loadBanner(name) {
      return (data.banners && data.banners[String(name).toLowerCase()]) || "";
    },

    async setBanner(dataUrl) {
      const m = need();
      const b = validateBanner(dataUrl);
      data.banners = data.banners || {};
      data.banners[m.username.toLowerCase()] = b;
      save();
    },

    async removeBanner(name) {
      const m = need();
      const key = String(name).toLowerCase();
      if (key !== m.username.toLowerCase() && !m.isAdmin) throw fail("Nemaš dozvolu za ovu radnju.");
      if (data.banners) delete data.banners[key];
      save();
    },

    async createPost(input) {
      const m = need();
      const p = validatePost(input, m.isAdmin);
      const image = validateImageData(input.imageData);
      const post = {
        id: newId(), ...p, authorId: m.uid, authorName: m.username,
        createdAt: Date.now(), score: 0, commentCount: 0,
      };
      if (image) {
        data.images = data.images || {};
        post.imageId = newId();
        data.images[post.imageId] = image;
      }
      data.posts.push(post);
      demoMentions(`${p.title} ${p.body || ""}`, m, post.id, p.title, "");
      save();
      return post.id;
    },

    async deletePost(id) {
      const m = need();
      const p = data.posts.find((x) => x.id === id);
      if (!p) return;
      if (p.authorId !== m.uid && !m.isAdmin) throw fail("Nemaš dozvolu za ovu radnju.");
      if (p.imageId && data.images) delete data.images[p.imageId];
      data.posts = data.posts.filter((x) => x.id !== id);
      data.comments = data.comments.filter((c) => c.postId !== id);
      save();
    },

    async createComment({ postId, parentId, body, postTitle, notify }) {
      const m = need();
      const text = validateComment(body);
      const post = data.posts.find((p) => p.id === postId);
      if (!post) throw fail("Objava više ne postoji.");
      const c = {
        id: newId(), postId, parentId: parentId || null, body: text,
        authorId: m.uid, authorName: m.username, createdAt: Date.now(), score: 0, deleted: false,
      };
      data.notifications = data.notifications || {};
      cleanNotify(notify, m.uid).forEach((t) => {
        (data.notifications[t.uid] = data.notifications[t.uid] || []).push({
          id: newId(), type: t.type, fromName: m.username, postId,
          postTitle: String(postTitle || "").slice(0, 120), commentId: c.id, createdAt: Date.now(), read: false,
        });
      });
      demoMentions(text, m, postId, postTitle, c.id, cleanNotify(notify, m.uid).map((t) => t.uid));
      data.comments.push(c);
      post.commentCount += 1;
      save();
      return c.id;
    },

    async deleteComment(id) {
      const m = need();
      const c = data.comments.find((x) => x.id === id);
      if (!c) return;
      if (c.authorId !== m.uid && !m.isAdmin) throw fail("Nemaš dozvolu za ovu radnju.");
      c.body = "[obrisano]";
      c.deleted = true;
      save();
    },

    async vote(kind, id, value) {
      const m = need();
      if (![-1, 0, 1].includes(value)) return;
      const list = kind === "posts" ? data.posts : data.comments;
      const target = list.find((x) => x.id === id);
      if (!target) throw fail("Ova stavka više ne postoji.");
      const votes = (data.votes[m.uid] = data.votes[m.uid] || {});
      const old = votes[id] || 0;
      target.score += value - old;
      votes[id] = value;
      save();
    },

    async votePoll(id, index) {
      const m = need();
      const t = data.posts.find((x) => x.id === id);
      const i = Math.floor(Number(index));
      if (!t || !t.poll || !(i >= 0 && i < t.poll.length)) return;
      (t.pollVotes = t.pollVotes || {})[m.uid] = i;
      save();
    },
    async reactPost(id, emoji) {
      const t = data.posts.find((x) => x.id === id);
      if (t) demoReact(t, emoji);
    },
    async reactMessage(cid, mid, emoji) {
      const t = ((data.chatMsgs || {})[cid] || []).find((x) => x.id === mid);
      if (t) demoReact(t, emoji);
    },

    async report({ targetType, targetId, postId, reason, snippet }) {
      const m = need();
      data.reports.push({
        id: newId(), targetType, targetId, postId,
        reason: String(reason || "").slice(0, LIMITS.reason),
        snippet: String(snippet || "").slice(0, 200),
        reporterId: m.uid, createdAt: Date.now(),
      });
      save();
    },

    async dismissReport(id) {
      const m = need();
      if (!m.isAdmin) throw fail("Nemaš dozvolu za ovu radnju.");
      data.reports = data.reports.filter((r) => r.id !== id);
      save();
    },
  };

}
