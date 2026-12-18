// Mini igre za Glas: šah (protiv računara), zmijice, Block Blast, tetris i iks-oks.
// Igre protiv računara rade u pregledaču. Rekordi se čuvaju na ovom uređaju (localStorage), a za zmijice, Block Blast i tetris najbolji rezultati idu i u zajedničku tabelu.
import { mountLudo } from "./ludo.js";
import { Position, toSan, chooseMove, gameStatus, colorOf, sqName } from "./chess-engine.js";

export const GAME_LIST = [
  { id: "sah", name: "Šah", emoji: "♟️", desc: "Igraj protiv računara. Tri nivoa težine." },
  { id: "zmijice", name: "Zmijice", emoji: "🐍", desc: "Jedi jabuke i ne udari u sebe." },
  { id: "blast", name: "Block Blast", emoji: "🧱", desc: "Slaži blokove i briši pune redove." },
  { id: "tetris", name: "Tetris", emoji: "🧩", desc: "Slaži padajuće figure i briši redove." },
  { id: "letac", name: "Letač", emoji: "🐦", desc: "Dodiruj da zamahneš i prođi kroz procepe." },
  { id: "iksoks", name: "Iks-oks", emoji: "⭕", desc: "Protiv računara ili udvoje." },
  { id: "ludo", name: "Ne ljuti se čoveče", emoji: "🎲", desc: "Do četiri igrača, online ili protiv računara." },
];

export const gameName = (id) => (id === "m" ? "Online partija" : (GAME_LIST.find((g) => g.id === id) || {}).name || "");
const ONLINE = ["sah", "iksoks"];

/* ------------------------------ zajedničko ------------------------------ */

const KEY = "glas.games.v1";
function load() {
  try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; }
}
function save(o) {
  try { localStorage.setItem(KEY, JSON.stringify(o)); } catch { /* privatni režim */ }
}
function update(fn) {
  const o = load();
  fn(o);
  save(o);
  return o;
}

let cleanups = [];
export function unmountGames() {
  for (const f of cleanups.splice(0)) { try { f(); } catch { /* ignoriši */ } }
}
const onCleanup = (f) => cleanups.push(f);
function later(fn, ms) {
  const t = setTimeout(fn, ms);
  onCleanup(() => clearTimeout(t));
  return t;
}
const rand = (n) => Math.floor(Math.random() * n);
const pick = (a) => a[rand(a.length)];
const typing = (t) => t && t.closest && t.closest("input,textarea,select,[contenteditable]");

export function mountGames(root, game, ctx = {}) {
  unmountGames();
  root.dataset.game = game || "";
  if (game === "m") {
    root.innerHTML = `<div class="g-wrap">
      <a class="g-back" href="#/igre">← Sve igre</a>
      <h1 class="g-title"><span aria-hidden="true">🌐</span> Online partija</h1>
      <div class="g-box"></div></div>`;
    mountOnline(root.querySelector(".g-box"), ctx, ctx.matchId);
    return;
  }
  const g = GAME_LIST.find((x) => x.id === game);
  if (!g) { hub(root, ctx); return; }
  root.innerHTML = `<div class="g-wrap">
    <a class="g-back" href="#/igre">← Sve igre</a>
    <h1 class="g-title"><span aria-hidden="true">${g.emoji}</span> ${g.name}</h1>
    <div class="g-box"></div></div>`;
  const box = root.querySelector(".g-box");
  if (BOARD_GAMES.includes(game)) { // akcione igre: bez slučajnog skrolovanja i povlačenja za osvežavanje
    document.documentElement.classList.add("in-game");
    onCleanup(() => document.documentElement.classList.remove("in-game"));
  }
  if (game === "ludo") { mountLudo(box, ctx, ctx.matchId || "", { onCleanup, later }); return; }
  const board = BOARD_GAMES.includes(game) ? mountBoard(root.querySelector(".g-wrap"), ctx, game) : null;
  ({ sah: mountChess, zmijice: mountSnake, blast: mountBlast, tetris: mountTetris, letac: mountFlap, iksoks: mountTtt })[game](box, board);
}

/* --------------------------- tabela rezultata --------------------------- */

const BOARD_GAMES = ["zmijice", "blast", "tetris", "letac"];
const LOCAL_BEST = { zmijice: "snake", blast: "blast", tetris: "tetris", letac: "flap" };

// Prikazuje deset najboljih rezultata za igru. Vraća { submit(rezultat) } za slanje novog rekorda.
function mountBoard(wrap, ctx, game) {
  const sec = document.createElement("section");
  sec.className = "g-top";
  sec.setAttribute("aria-label", "Najbolji rezultati");
  sec.innerHTML = `<h2>Najbolji rezultati</h2>
    <div class="g-top-tabs" role="group" aria-label="Period">
      <button type="button" class="btn btn-small" data-tab="week" aria-pressed="true">Ova nedelja</button>
      <button type="button" class="btn btn-small ghost" data-tab="all" aria-pressed="false">Svih vremena</button>
    </div>
    <ol class="g-top-list"><li class="g-note">Učitavam…</li></ol>
    <p class="g-note g-top-note"></p>`;
  wrap.appendChild(sec);
  const list = sec.querySelector(".g-top-list");
  const note = sec.querySelector(".g-top-note");
  const user = ctx && ctx.user ? ctx.user() : null;
  const backend = ctx && ctx.backend;
  let rows = [];
  let tab = "week"; // "week" = tekuća nedelja, "all" = svih vremena
  let alive = true;
  onCleanup(() => { alive = false; });

  function draw() {
    list.innerHTML = rows.length
      ? rows.map((r, i) => `<li class="${user && user.username.toLowerCase() === r.id ? "me" : ""}">
          <span class="g-top-rank">${i + 1}</span>
          <a class="g-top-name" href="#/u/${encodeURIComponent(r.name)}">${escHtml(r.name)}</a>
          <b>${r.score}</b>
          ${user && user.isAdmin ? `<button type="button" class="btn btn-small ghost" data-rm="${escHtml(r.id)}" aria-label="Ukloni rezultat korisnika ${escHtml(r.name)}">Ukloni</button>` : ""}
        </li>`).join("")
        : `<li class="g-note">${tab === "week" ? "Još niko nije igrao ove nedelje. Budi prvi!" : "Još nema rezultata. Budi prvi!"}</li>`;
    note.textContent = backend ? (user ? (tab === "week" ? "Nova tabela počinje svakog ponedeljka." : "") : "Prijavi se da upišeš svoj rezultat u tabelu.") : "";
  }

  async function refresh() {
    if (!backend) { rows = []; draw(); return; }
    try { rows = await (tab === "week" ? backend.loadWeekly(game) : backend.loadScores(game)); } catch { rows = []; }
    if (alive) draw();
  }

  // seed = rekord od ranije sa ovog uređaja: ide samo u tabelu svih vremena, ne u tekuću nedelju.
  async function submit(score, seed) {
    if (!backend || !user) return;
    try {
      const all = await backend.submitScore(game, score);
      const week = seed ? false : await backend.submitWeekly(game, score);
      if (all || week) refresh();
    } catch { /* tabela nije obavezna */ }
  }

  sec.addEventListener("click", (e) => {
    const t = e.target.closest("[data-tab]");
    if (t) {
      tab = t.dataset.tab;
      sec.querySelectorAll("[data-tab]").forEach((x) => {
        const on = x === t;
        x.setAttribute("aria-pressed", on);
        x.classList.toggle("ghost", !on);
      });
      refresh();
      return;
    }
    const b = e.target.closest("[data-rm]");
    if (!b || !backend) return;
    b.disabled = true;
    (tab === "week" ? backend.removeWeekly : backend.removeScore).call(backend, game, b.dataset.rm).then(refresh).catch((err) => ctx.toast && ctx.toast(err.message || "Nije uspelo."));
  });

  refresh();
  // Rekord koji već postoji na ovom uređaju upiši u tabelu (ako je bolji od onog u tabeli).
  const local = load()[LOCAL_BEST[game]] || 0;
  if (user && local > 0) submit(local, true);
  return { submit };
}

// Pobednici prošle nedelje: prvo mesto u nedeljnoj tabeli svake igre. Učitava se jednom po sesiji.
let winnersCache = null;
export function loadWinners(backend) {
  if (!backend || !backend.loadWeekly) return Promise.resolve([]);
  if (!winnersCache) {
    winnersCache = Promise.all(BOARD_GAMES.map(async (g) => {
      const top = (await backend.loadWeekly(g, 1))[0];
      return top ? { game: g, name: top.name, score: top.score } : null;
    })).then((a) => a.filter(Boolean), () => { winnersCache = null; return []; });
  }
  return winnersCache;
}

function hub(root, ctx) {
  const st = load();
  const info = {
    sah: st.chess ? `Pobede: ${st.chess.w || 0}` : "",
    zmijice: st.snake ? `Rekord: ${st.snake}` : "",
    blast: st.blast ? `Rekord: ${st.blast}` : "",
    tetris: st.tetris ? `Rekord: ${st.tetris}` : "",
    letac: st.flap ? `Rekord: ${st.flap}` : "",
    iksoks: st.ttt ? `Pobede: ${st.ttt.w || 0}` : "",
  };
  root.innerHTML = `<div class="g-wrap">
    <h1 class="g-title">Igre</h1>
    <p class="g-sub">Mala pauza od foruma. Igre protiv računara rade na tvom uređaju, a najbolji rezultati u Zmijicama, Block Blastu, Tetrisu i Letaču idu u zajedničku tabelu.</p>
    <div class="g-hub">${GAME_LIST.map((g) => `
      <a class="g-card" href="#/igre/${g.id}">
        <span class="g-card-emoji" aria-hidden="true">${g.emoji}</span>
        <strong>${g.name}</strong>
        <span class="g-card-desc">${g.desc}</span>
        ${info[g.id] ? `<em>${info[g.id]}</em>` : ""}
      </a>`).join("")}</div>
    <section class="g-win" hidden></section>
    <section class="g-online" aria-labelledby="g-online-h"></section></div>`;
  if (ctx && ctx.backend) hubOnline(root.querySelector(".g-online"), ctx);
  const win = root.querySelector(".g-win");
  loadWinners(ctx && ctx.backend).then((w) => {
    if (!w.length || !win.isConnected) return;
    win.hidden = false;
    win.innerHTML = `<h2>🏆 Pobednici prošle nedelje</h2><ul>${w.map((x) => `<li><span>${gameLabel(x.game)}</span> <a href="#/u/${encodeURIComponent(x.name)}">${escHtml(x.name)}</a> <b>${x.score}</b></li>`).join("")}</ul>`;
  });
}

/* ------------------------- online partije: pozivi ------------------------- */

const gameLabel = (id) => (GAME_LIST.find((g) => g.id === id) || {}).name || id;
const oppName = (m, uid) => (m.host === uid ? m.guestName : m.hostName);
const sideLabel = (side) => ({ w: "beli", b: "crni", X: "X", O: "O" })[side] || side;
const mySide = (m, uid) => (m.host === uid ? m.hostSide : { w: "b", b: "w", X: "O", O: "X" }[m.hostSide]);
const escHtml = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function hubOnline(sec, ctx) {
  const user = ctx.user();
  if (!user) {
    sec.innerHTML = `<h2 id="g-online-h">Igraj sa drugim korisnikom</h2>
      <p class="g-sub">Pozovi nekog po korisničkom imenu na šah ili iks-oks. Za to moraš da si prijavljen.</p>
      <button type="button" class="btn btn-primary" data-act="login">Prijavi se</button>`;
    sec.addEventListener("click", (e) => { if (e.target.closest('[data-act="login"]')) ctx.login(); });
    return;
  }
  sec.innerHTML = `<h2 id="g-online-h">Igraj sa drugim korisnikom</h2>
    <p class="g-sub">Upiši korisničko ime prijatelja i izaberi igru. Dobiće poziv čim otvori Glas.</p>
    <form class="g-invite" autocomplete="off">
      <select name="game" aria-label="Igra">${ONLINE.map((g) => `<option value="${g}">${gameLabel(g)}</option>`).join("")}</select>
      <input name="username" type="text" placeholder="Korisničko ime" maxlength="20" required aria-label="Korisničko ime protivnika" autocapitalize="off" spellcheck="false">
      <button type="submit" class="btn btn-primary">Pozovi</button>
    </form>
    <div class="f-slot"></div>
    <div class="g-matches"></div>`;
  const list = sec.querySelector(".g-matches");

  // Prijatelji: klik na ime odmah šalje poziv za izabranu igru.
  const slot = sec.querySelector(".f-slot");
  function drawFriends() {
    const friends = ctx.friends ? ctx.friends() : [];
    slot.innerHTML = friends.length
      ? `<p class="g-note f-hint">Tvoji prijatelji (klikni na ime da ga pozoveš)</p>
         <div class="f-chips" role="group" aria-label="Prijatelji">${friends.map((f) =>
           `<button type="button" class="f-chip" data-friend="${escHtml(f.name)}">${escHtml(f.name)}</button>`).join("")}</div>`
      : "";
  }
  slot.addEventListener("click", (e) => {
    const b = e.target.closest("[data-friend]");
    if (!b || b.disabled) return;
    b.disabled = true;
    run(async () => {
      const id = await ctx.backend.inviteToGame({ game: sec.querySelector('select[name="game"]').value, username: b.dataset.friend });
      ctx.toast("Poziv je poslat.");
      location.hash = `#/igre/m/${id}`;
    }).finally(() => { b.disabled = false; });
  });
  if (ctx.onFriends) onCleanup(ctx.onFriends(drawFriends));
  drawFriends();

  function draw() {
    const me = user.uid;
    const all = ctx.matches();
    const invitesIn = all.filter((m) => m.status === "invited" && m.guest === me);
    const invitesOut = all.filter((m) => m.status === "invited" && m.host === me);
    const active = all.filter((m) => m.status === "active")
      .sort((a, b) => (b.turnUid === me) - (a.turnUid === me) || b.updatedAt - a.updatedAt);
    const ended = all.filter((m) => !["invited", "active"].includes(m.status)).sort((a, b) => b.updatedAt - a.updatedAt);
    const row = (m, text, buttons) => `<li class="g-match"><div><strong>${text}</strong></div><div class="g-match-btns">${buttons}</div></li>`;
    const open = (m, label = "Otvori") => `<a class="btn btn-small" href="#/igre/m/${m.id}">${label}</a>`;
    const btn = (act, m, label, cls = "") => `<button type="button" class="btn btn-small ${cls}" data-act="${act}" data-id="${m.id}">${label}</button>`;
    let h = "";
    if (invitesIn.length) {
      h += `<h3>Pozivi za tebe</h3><ul>${invitesIn.map((m) => row(m, `${escHtml(m.hostName)} te poziva: ${gameLabel(m.game)}`,
        btn("accept", m, "Prihvati", "btn-primary") + btn("decline", m, "Odbij"))).join("")}</ul>`;
    }
    if (active.length) {
      h += `<h3>Partije u toku</h3><ul>${active.map((m) => {
        const mine = m.turnUid === me;
        return row(m, `${gameLabel(m.game)} protiv ${escHtml(oppName(m, me))} <span class="g-turn${mine ? " me" : ""}">${mine ? "tvoj potez" : "čeka se protivnik"}</span>`, open(m, mine ? "Igraj" : "Otvori"));
      }).join("")}</ul>`;
    }
    if (invitesOut.length) {
      h += `<h3>Poslati pozivi</h3><ul>${invitesOut.map((m) => row(m, `${gameLabel(m.game)}: čeka se ${escHtml(m.guestName)}`,
        open(m) + btn("cancel", m, "Povuci"))).join("")}</ul>`;
    }
    if (ended.length) {
      const label = (m) => {
        if (m.status === "declined") return `${escHtml(oppName(m, me))} je odbio poziv`;
        if (m.status === "cancelled") return `Poziv povučen`;
        return `${gameLabel(m.game)} protiv ${escHtml(oppName(m, me))}, završeno`;
      };
      h += `<h3>Završeno <button type="button" class="g-link" data-act="clear">ukloni sve</button></h3><ul>${ended.slice(0, 8).map((m) => row(m, label(m),
        (m.status === "done" ? open(m) : "") + btn("remove", m, "Ukloni"))).join("")}</ul>`;
    }
    list.innerHTML = h || `<p class="g-note">Još nema poziva ni partija.</p>`;
  }

  const run = async (fn) => {
    try { await fn(); } catch (e) { ctx.toast(e.message || "Nešto nije uspelo."); }
  };
  sec.addEventListener("click", (e) => {
    const t = e.target.closest("button[data-act]");
    if (!t) return;
    const id = t.dataset.id;
    if (t.dataset.act === "accept") run(async () => { await ctx.backend.answerInvite(id, "accept"); location.hash = `#/igre/m/${id}`; });
    else if (t.dataset.act === "decline") run(() => ctx.backend.answerInvite(id, "decline"));
    else if (t.dataset.act === "cancel") run(() => ctx.backend.answerInvite(id, "cancel"));
    else if (t.dataset.act === "remove") run(() => ctx.backend.removeMatch(id));
    else if (t.dataset.act === "clear") {
      ctx.matches().filter((m) => !["invited", "active"].includes(m.status)).forEach((m) => run(() => ctx.backend.removeMatch(m.id)));
    }
  });
  sec.querySelector("form").addEventListener("submit", (e) => {
    e.preventDefault();
    const f = e.target;
    const btnEl = f.querySelector("button");
    btnEl.disabled = true;
    run(async () => {
      const id = await ctx.backend.inviteToGame({ game: f.game.value, username: f.username.value });
      ctx.toast("Poziv je poslat.");
      location.hash = `#/igre/m/${id}`;
    }).finally(() => { btnEl.disabled = false; });
  });
  onCleanup(ctx.onMatches(draw));
  draw();
}

/* ------------------------- online partija: ekran ------------------------- */

function mountOnline(box, ctx, id) {
  const user = ctx.user && ctx.user();
  if (!user) {
    box.innerHTML = `<p class="g-sub">Za online partiju moraš da budeš prijavljen.</p><button type="button" class="btn btn-primary" data-oa="login">Prijavi se</button>`;
    box.addEventListener("click", (e) => { if (e.target.closest('[data-oa="login"]')) ctx.login(); });
    return;
  }
  let ctrl = null;
  let waited = false;
  const timer = later(() => { waited = true; sync(); }, 2500);
  void timer;

  const run = async (fn) => {
    try { await fn(); } catch (e) { ctx.toast(e.message || "Nešto nije uspelo."); }
  };

  function status(m) {
    const me = user.uid;
    const opp = escHtml(oppName(m, me));
    const game = gameLabel(m.game);
    if (m.status === "invited" && m.host === me) {
      return `<p class="g-status">${game}: čeka se da ${opp} prihvati poziv.</p>
        <p class="g-note">Poziv mu stiže čim otvori Glas. Ovde se partija sama otvara kad prihvati.</p>
        <div class="g-row"><button type="button" class="btn" data-oa="cancel">Povuci poziv</button></div>`;
    }
    if (m.status === "invited") {
      return `<p class="g-status">${opp} te poziva na ${game.toLowerCase()}.</p>
        <p class="g-note">Igraš kao ${sideLabel(mySide(m, me))}.</p>
        <div class="g-row"><button type="button" class="btn btn-primary" data-oa="accept">Prihvati</button><button type="button" class="btn" data-oa="decline">Odbij</button></div>`;
    }
    const msg = m.status === "declined" ? `${opp} je odbio poziv.` : "Poziv je povučen.";
    return `<p class="g-status">${msg}</p><div class="g-row"><button type="button" class="btn" data-oa="remove">Ukloni</button></div>`;
  }

  function sync() {
    const m = ctx.matches().find((x) => x.id === id);
    if (!m) {
      ctrl = null;
      box.innerHTML = waited ? `<p class="g-status">Partija ne postoji ili je uklonjena.</p><a class="btn" href="#/igre">Nazad na igre</a>` : `<p class="g-note">Učitavam…</p>`;
      return;
    }
    if (m.status === "active" || m.status === "done") {
      if (!ctrl) {
        box.innerHTML = `<div class="g-ol-game"></div>`;
        ctrl = (m.game === "sah" ? mountChess : mountTttOnline)(box.firstChild, { ctx, user, match: m });
      }
      ctrl.update(m);
    } else {
      ctrl = null;
      box.innerHTML = status(m);
    }
  }

  box.addEventListener("click", (e) => {
    const t = e.target.closest("[data-oa]");
    if (!t) return;
    const a = t.dataset.oa;
    if (a === "accept") run(() => ctx.backend.answerInvite(id, "accept"));
    else if (a === "decline") run(async () => { await ctx.backend.answerInvite(id, "decline"); location.hash = "#/igre"; });
    else if (a === "cancel") run(async () => { await ctx.backend.answerInvite(id, "cancel"); location.hash = "#/igre"; });
    else if (a === "remove") run(async () => { await ctx.backend.removeMatch(id); location.hash = "#/igre"; });
  });
  onCleanup(ctx.onMatches(sync));
  sync();
}

// Zajednički ishod online partije: pobednik se računa iz poteza, a predaja iz polja result.
function onlineOutcome(m, uid, byRules) {
  // byRules: null | "me" | "opp" | "draw"
  if (byRules) return { over: true, win: byRules, resigned: false };
  if (m.status === "done") {
    if (m.result === "draw") return { over: true, win: "draw", resigned: false };
    const hostWon = m.result === "host";
    const iWon = (m.host === uid) === hostWon;
    return { over: true, win: iWon ? "me" : "opp", resigned: true };
  }
  return { over: false, win: "", resigned: false };
}

// Dugmad ispod online table (zajednička za šah i iks-oks)
function onlineButtons(over, askResign, extra = "") {
  if (!over) {
    return `<div class="g-row">${askResign
      ? `<span class="g-note">Sigurno predaješ?</span><button type="button" class="btn btn-danger" data-act="resign-yes">Da, predaj</button><button type="button" class="btn ghost" data-act="resign-no">Ne</button>`
      : `<button type="button" class="btn ghost" data-act="resign">Predaj partiju</button>`}${extra}</div>`;
  }
  return `<div class="g-row"><button type="button" class="btn btn-primary" data-act="rematch">Revanš</button>
    <button type="button" class="btn ghost" data-act="remove">Ukloni partiju</button>${extra}</div>`;
}

// Zajednička logika dugmadi u online partiji. Vraća true ako je klik obrađen.
function onlineClick(t, ctx, getMatch, user, setAsk) {
  const m = getMatch();
  const act = t.dataset.act;
  const run = async (fn) => { try { await fn(); } catch (e) { ctx.toast(e.message || "Nešto nije uspelo."); } };
  if (act === "resign") { setAsk(true); return true; }
  if (act === "resign-no") { setAsk(false); return true; }
  if (act === "resign-yes") {
    setAsk(false);
    run(() => ctx.backend.resignMatch(m.id, m.host === user.uid ? "guest" : "host"));
    return true;
  }
  if (act === "remove") { run(async () => { await ctx.backend.removeMatch(m.id); location.hash = "#/igre"; }); return true; }
  if (act === "rematch") {
    run(async () => {
      const id = await ctx.backend.inviteToGame({ game: m.game, username: oppName(m, user.uid) });
      ctx.toast("Revanš je poslat.");
      location.hash = `#/igre/m/${id}`;
    });
    return true;
  }
  return false;
}

/* -------------------------------- iks-oks -------------------------------- */

const LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];

function tttWinner(b) {
  for (const l of LINES) if (b[l[0]] && b[l[0]] === b[l[1]] && b[l[0]] === b[l[2]]) return { p: b[l[0]], line: l };
  return null;
}
function tttScore(b, turn, me, depth) {
  const w = tttWinner(b);
  if (w) return w.p === me ? 10 - depth : depth - 10;
  if (b.every(Boolean)) return 0;
  let best = turn === me ? -Infinity : Infinity;
  for (let i = 0; i < 9; i++) {
    if (b[i]) continue;
    b[i] = turn;
    const s = tttScore(b, turn === "X" ? "O" : "X", me, depth + 1);
    b[i] = "";
    best = turn === me ? Math.max(best, s) : Math.min(best, s);
  }
  return best;
}
function tttBest(b, me) {
  const opp = me === "X" ? "O" : "X";
  let top = -Infinity;
  let moves = [];
  for (let i = 0; i < 9; i++) {
    if (b[i]) continue;
    b[i] = me;
    const s = tttScore(b, opp, me, 1);
    b[i] = "";
    if (s > top) { top = s; moves = [i]; } else if (s === top) moves.push(i);
  }
  return pick(moves);
}

function mountTtt(box) {
  let mode = "cpu"; // cpu | duo
  let level = "tesko"; // lako | tesko
  let cpuFirst = false;
  let board, turn, over, thinking;

  const me = () => (cpuFirst ? "O" : "X");
  const cpu = () => (cpuFirst ? "X" : "O");

  function reset() {
    board = Array(9).fill("");
    turn = "X";
    over = false;
    thinking = false;
    render();
    if (mode === "cpu" && turn === cpu()) cpuMove();
  }

  function finish() {
    const w = tttWinner(board);
    if (!w && !board.every(Boolean)) return false;
    over = true;
    if (mode === "cpu") {
      update((o) => {
        o.ttt = o.ttt || { w: 0, l: 0, d: 0 };
        if (!w) o.ttt.d++;
        else if (w.p === me()) o.ttt.w++;
        else o.ttt.l++;
      });
    }
    return true;
  }

  function cpuMove() {
    thinking = true;
    render();
    later(() => {
      const free = board.map((v, i) => (v ? -1 : i)).filter((i) => i >= 0);
      const i = level === "lako" && Math.random() < 0.6 ? pick(free) : tttBest(board, cpu());
      thinking = false;
      play(i);
    }, 380);
  }

  function play(i) {
    if (over || board[i]) return;
    board[i] = turn;
    if (!finish()) {
      turn = turn === "X" ? "O" : "X";
      if (mode === "cpu" && turn === cpu()) { render(); cpuMove(); return; }
    }
    render();
  }

  function status() {
    const w = tttWinner(board);
    if (over) {
      if (!w) return "Nerešeno.";
      if (mode === "duo") return `Pobedio je ${w.p}!`;
      return w.p === me() ? "Pobedio si! 🎉" : "Računar je pobedio.";
    }
    if (mode === "duo") return `Na potezu: ${turn}`;
    return thinking ? "Računar razmišlja…" : `Tvoj potez (${me()})`;
  }

  const seg = (name, val, label, cur) =>
    `<button type="button" class="g-seg${cur === val ? " on" : ""}" data-set="${name}" data-val="${val}">${label}</button>`;

  function render() {
    const w = tttWinner(board);
    const st = load().ttt || { w: 0, l: 0, d: 0 };
    box.innerHTML = `
      <div class="g-opts">
        <div class="g-seggroup">${seg("mode", "cpu", "Protiv računara", mode)}${seg("mode", "duo", "Dva igrača", mode)}</div>
        ${mode === "cpu" ? `<div class="g-seggroup">${seg("level", "lako", "Lako", level)}${seg("level", "tesko", "Neporazivo", level)}</div>
        <div class="g-seggroup">${seg("first", "me", "Ja prvi (X)", cpuFirst ? "cpu" : "me")}${seg("first", "cpu", "Računar prvi", cpuFirst ? "cpu" : "me")}</div>` : ""}
      </div>
      <p class="g-status" role="status">${status()}</p>
      <div class="g-ttt">${board.map((v, i) => `<button type="button" class="g-ttt-cell${v ? " " + v : ""}${w && w.line.includes(i) ? " win" : ""}"
        data-i="${i}" aria-label="Polje ${i + 1}${v ? ": " + v : ""}" ${v || over || thinking ? "disabled" : ""}>${v}</button>`).join("")}</div>
      <div class="g-row">
        <button type="button" class="btn" data-act="new">Nova igra</button>
        ${mode === "cpu" ? `<span class="g-note">Pobede ${st.w} · Nerešeno ${st.d} · Porazi ${st.l}</span>` : ""}
      </div>`;
  }

  box.addEventListener("click", (e) => {
    const t = e.target.closest("button");
    if (!t) return;
    if (t.dataset.i !== undefined) { if (!thinking) play(Number(t.dataset.i)); return; }
    if (t.dataset.act === "new") { reset(); return; }
    if (t.dataset.set === "mode") mode = t.dataset.val;
    else if (t.dataset.set === "level") level = t.dataset.val;
    else if (t.dataset.set === "first") cpuFirst = t.dataset.val === "cpu";
    reset();
  });
  reset();
}

function mountTttOnline(box, { ctx, user }) {
  let m = null;
  let askResign = false;
  let busy = false;

  const derive = () => {
    const board = Array(9).fill("");
    let bad = false;
    m.moves.forEach((c, i) => {
      const k = Number(c);
      if (!Number.isInteger(k) || k < 0 || k > 8 || board[k]) bad = true;
      else board[k] = i % 2 === 0 ? "X" : "O";
    });
    return { board, bad };
  };

  function render() {
    const { board, bad } = derive();
    const w = tttWinner(board);
    const me = mySide(m, user.uid);
    let rules = null;
    if (w) rules = w.p === me ? "me" : "opp";
    else if (board.every(Boolean)) rules = "draw";
    const end = onlineOutcome(m, user.uid, rules);
    const opp = escHtml(oppName(m, user.uid));
    let text;
    if (bad) text = "Protivnik je poslao nevažeći potez. Partija je prekinuta.";
    else if (end.over) {
      text = end.win === "draw" ? "Nerešeno." : end.win === "me"
        ? (end.resigned ? `${opp} je predao. Pobedio si! 🎉` : "Pobedio si! 🎉")
        : (end.resigned ? "Predao si partiju." : `Pobedio je ${opp}.`);
    } else text = m.turnUid === user.uid ? `Tvoj potez (${me})` : `Čeka se potez: ${opp} (${me === "X" ? "O" : "X"})`;
    const canPlay = !bad && !end.over && m.turnUid === user.uid && !busy;
    box.innerHTML = `
      <p class="g-note">Ti igraš ${me} protiv <b>${opp}</b>.</p>
      <p class="g-status" role="status">${text}</p>
      <div class="g-ttt">${board.map((v, i) => `<button type="button" class="g-ttt-cell${v ? " " + v : ""}${w && w.line.includes(i) ? " win" : ""}"
        data-i="${i}" aria-label="Polje ${i + 1}${v ? ": " + v : ""}" ${v || !canPlay ? "disabled" : ""}>${v}</button>`).join("")}</div>
      ${onlineButtons(end.over || bad, askResign)}`;
  }

  async function play(i) {
    const { board } = derive();
    board[i] = mySide(m, user.uid);
    const w = tttWinner(board);
    const full = board.every(Boolean);
    const over = Boolean(w) || full;
    busy = true;
    try {
      await ctx.backend.playMatch(m.id, {
        moves: [...m.moves, String(i)],
        status: over ? "done" : "active",
        result: !over ? "" : w ? (m.host === user.uid ? "host" : "guest") : "draw",
        turnUid: m.host === user.uid ? m.guest : m.host,
      });
    } catch (e) {
      ctx.toast(e.message || "Potez nije sačuvan.");
    }
    busy = false;
    render();
  }

  box.addEventListener("click", (e) => {
    const t = e.target.closest("button");
    if (!t) return;
    if (t.dataset.i !== undefined) { if (!busy) play(Number(t.dataset.i)); return; }
    if (t.dataset.act) onlineClick(t, ctx, () => m, user, (v) => { askResign = v; render(); });
  });
  return { update(next) { m = next; render(); } };
}

/* -------------------------------- zmijice -------------------------------- */

function mountSnake(box, board) {
  const N = 20;
  const CELL = 20;
  let best = load().snake || 0;
  box.innerHTML = `
    <div class="g-stats">
      <div>Jabuke <b data-r="score">0</b></div>
      <div>Rekord <b data-r="best">${best}</b></div>
      <button type="button" class="btn ghost" data-act="pause">Pauza</button>
    </div>
    <div class="g-canvas-wrap">
      <canvas width="${N * CELL}" height="${N * CELL}" aria-label="Tabla za zmijice"></canvas>
      <div class="g-overlay"></div>
    </div>
    <div class="g-dpad g-snake-pad" aria-label="Strelice">
      <button type="button" data-dir="0,-1" aria-label="Gore">▲</button>
      <button type="button" data-dir="-1,0" aria-label="Levo">◀</button>
      <button type="button" data-dir="0,1" aria-label="Dole">▼</button>
      <button type="button" data-dir="1,0" aria-label="Desno">▶</button>
    </div>
    <p class="g-hint">Strelice ili W A S D, razmak je pauza. Na telefonu prevuci prstom preko table.</p>`;
  const wrap = box.querySelector(".g-canvas-wrap");
  const cv = box.querySelector("canvas");
  const ctx = cv.getContext("2d");
  const overlay = box.querySelector(".g-overlay");
  const out = (k) => box.querySelector(`[data-r="${k}"]`);

  let snake, dir, queue, food, score, state, timer, lastStep = 0;
  let colors;

  function readColors() {
    const cs = getComputedStyle(document.documentElement);
    const v = (n, d) => cs.getPropertyValue(n).trim() || d;
    colors = { up: v("--up", "#2ef2a0"), pink: v("--pink", "#ff4fa3") };
  }

  function placeFood() {
    const free = [];
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (!snake.some((s) => s.x === x && s.y === y)) free.push({ x, y });
    food = free.length ? pick(free) : null;
  }

  function reset() {
    clearTimeout(timer);
    snake = [{ x: 10, y: 10 }, { x: 9, y: 10 }, { x: 8, y: 10 }];
    dir = { x: 1, y: 0 };
    queue = [];
    score = 0;
    state = "ready";
    readColors();
    placeFood();
    out("score").textContent = "0";
    draw();
    showOverlay();
  }

  const speed = () => Math.max(55, 150 - Math.floor(score / 3) * 7);

  function showOverlay() {
    if (state === "run") { overlay.hidden = true; return; }
    overlay.hidden = false;
    const won = state === "over" && !food;
    const txt = {
      ready: ["Spreman?", "Kreni"],
      pause: ["Pauza", "Nastavi"],
      over: [won ? `Pobeda! ${score} jabuka` : `Kraj igre. ${score} ${score === 1 ? "jabuka" : "jabuka"}`, "Igraj ponovo"],
    }[state];
    overlay.innerHTML = `<p>${txt[0]}</p><button type="button" class="btn" data-act="go">${txt[1]}</button>`;
    box.querySelector('[data-act="pause"]').textContent = "Pauza";
  }

  function start() {
    if (state === "over") reset();
    if (state === "run") return;
    state = "run";
    showOverlay();
    timer = setTimeout(step, speed());
  }

  function pause() {
    if (state !== "run") return;
    state = "pause";
    clearTimeout(timer);
    showOverlay();
  }

  function end() {
    state = "over";
    if (score > best) {
      best = score;
      update((o) => { o.snake = best; });
      out("best").textContent = String(best);
    }
    if (board) board.submit(score);
    draw();
    showOverlay();
  }

  function step() {
    if (state !== "run") return;
    lastStep = performance.now();
    const d = queue.shift() || dir;
    dir = d;
    const head = { x: snake[0].x + d.x, y: snake[0].y + d.y };
    const eat = food && head.x === food.x && head.y === food.y;
    const body = eat ? snake : snake.slice(0, -1);
    if (head.x < 0 || head.y < 0 || head.x >= N || head.y >= N || body.some((s) => s.x === head.x && s.y === head.y)) {
      end();
      return;
    }
    snake.unshift(head);
    if (eat) {
      score++;
      out("score").textContent = String(score);
      placeFood();
      if (!food) { draw(); end(); return; }
    } else snake.pop();
    draw();
    timer = setTimeout(step, speed());
  }

  function turn(x, y) {
    const last = queue.length ? queue[queue.length - 1] : dir;
    if ((x === -last.x && y === -last.y) || (x === last.x && y === last.y)) return;
    if (queue.length < 2) queue.push({ x, y });
    // skret ne čeka kraj tika: ako je prošlo bar 12% tika, odmah napravi korak
    if (state === "run" && queue.length === 1 && performance.now() - lastStep > speed() * 0.12) { clearTimeout(timer); step(); return; }
    if (state === "ready" || state === "pause") start();
  }

  function draw() {
    ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.fillStyle = "rgba(140,140,180,.10)";
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if ((x + y) % 2) ctx.fillRect(x * CELL, y * CELL, CELL, CELL);
    if (food) {
      ctx.fillStyle = colors.pink;
      ctx.beginPath();
      ctx.arc(food.x * CELL + CELL / 2, food.y * CELL + CELL / 2, CELL * 0.36, 0, Math.PI * 2);
      ctx.fill();
      if (window.GLAS_XMAS) { ctx.fillStyle = "#ff4d5a"; ctx.beginPath(); ctx.arc(food.x * CELL + CELL / 2, food.y * CELL + CELL / 2, CELL * 0.36, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = "#ffd34d"; ctx.fillRect(food.x * CELL + CELL / 2 - 2, food.y * CELL + 1, 4, 3); } // novogodišnja kugla
    }
    snake.forEach((s, i) => {
      ctx.globalAlpha = i === 0 ? 1 : Math.max(0.55, 0.95 - i * 0.012);
      ctx.fillStyle = colors.up;
      const r = i === 0 ? 7 : 5;
      const x = s.x * CELL + 1, y = s.y * CELL + 1, w = CELL - 2;
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(x, y, w, w, r); else ctx.rect(x, y, w, w);
      ctx.fill();
    });
    ctx.globalAlpha = 1;
    const h = snake[0];
    ctx.fillStyle = "#0d0b1a";
    const ex = dir.x === 0 ? [-4, 4] : [dir.x * 3, dir.x * 3];
    const ey = dir.y === 0 ? [-4, 4] : [dir.y * 3, dir.y * 3];
    for (let k = 0; k < 2; k++) {
      ctx.beginPath();
      ctx.arc(h.x * CELL + CELL / 2 + ex[k], h.y * CELL + CELL / 2 + ey[k], 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
    if (window.GLAS_XMAS) { // novogodišnja kapa na glavi
      const hx = h.x * CELL, hy = h.y * CELL;
      ctx.fillStyle = "#e5333f";
      ctx.beginPath();
      ctx.moveTo(hx + 2, hy + 6); ctx.lineTo(hx + CELL - 2, hy + 6); ctx.lineTo(hx + CELL - 3, hy - 5); ctx.closePath();
      ctx.fill();
      ctx.fillStyle = "#fff";
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(hx + 1, hy + 4, CELL - 2, 4, 2); else ctx.rect(hx + 1, hy + 4, CELL - 2, 4);
      ctx.fill();
      ctx.beginPath(); ctx.arc(hx + CELL - 3, hy - 5, 2.6, 0, Math.PI * 2); ctx.fill();
    }
  }

  const keys = {
    ArrowUp: [0, -1], w: [0, -1], W: [0, -1], ArrowDown: [0, 1], s: [0, 1], S: [0, 1],
    ArrowLeft: [-1, 0], a: [-1, 0], A: [-1, 0], ArrowRight: [1, 0], d: [1, 0], D: [1, 0],
  };
  const onKey = (e) => {
    if (typing(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
    if (keys[e.key]) { e.preventDefault(); turn(...keys[e.key]); return; }
    if (e.key === " " && !(e.target.closest && e.target.closest("button"))) {
      e.preventDefault();
      if (state === "run") pause(); else start();
    }
  };
  window.addEventListener("keydown", onKey);
  const onVis = () => { if (document.hidden) pause(); };
  document.addEventListener("visibilitychange", onVis);
  onCleanup(() => {
    window.removeEventListener("keydown", onKey);
    document.removeEventListener("visibilitychange", onVis);
    clearTimeout(timer);
  });

  // prevlačenje prstom
  let sx = 0, sy = 0, pid = null;
  wrap.addEventListener("pointerdown", (e) => {
    if (e.target.closest("button")) return;
    pid = e.pointerId; sx = e.clientX; sy = e.clientY;
  });
  wrap.addEventListener("pointermove", (e) => {
    if (pid !== e.pointerId) return;
    const dx = e.clientX - sx, dy = e.clientY - sy;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < 14) return;
    if (Math.abs(dx) > Math.abs(dy)) turn(dx > 0 ? 1 : -1, 0); else turn(0, dy > 0 ? 1 : -1);
    sx = e.clientX; sy = e.clientY;
  });
  const endSwipe = () => { pid = null; };
  wrap.addEventListener("pointerup", endSwipe);
  wrap.addEventListener("pointercancel", endSwipe);

  const dirBtn = (t) => { const [x, y] = t.dataset.dir.split(",").map(Number); turn(x, y); };
  // strelice reaguju na dodir, ne na podizanje prsta (click kasni)
  box.addEventListener("pointerdown", (e) => {
    const t = e.target.closest("button[data-dir]");
    if (t) { e.preventDefault(); dirBtn(t); }
  });
  box.addEventListener("click", (e) => {
    const t = e.target.closest("button");
    if (!t) return;
    if (t.dataset.dir) { if (e.detail === 0) dirBtn(t); return; } // detail 0 = tastatura
    if (t.dataset.act === "go") start();
    else if (t.dataset.act === "pause") { if (state === "run") pause(); else if (state === "pause") start(); }
  });
  reset();
}

/* --------------------------------- Letač --------------------------------- */
// Ptica pada, dodir je zamah. Prolaziš kroz procepe između stubova, svaki prođeni stub je jedan poen.

function mountFlap(box, board) {
  const W = 300, H = 400;
  const BX = 80, R = 11;            // položaj i poluprečnik ptice
  const GRAV = 1500, FLAP = -430;   // px/s², px/s
  const PW = 52, SPACING = 190, FLOOR = H - 14;
  let best = load().flap || 0;
  box.innerHTML = `
    <div class="g-stats">
      <div>Prepreke <b data-r="score">0</b></div>
      <div>Rekord <b data-r="best">${best}</b></div>
      <button type="button" class="btn ghost" data-act="pause">Pauza</button>
    </div>
    <div class="g-canvas-wrap g-fl">
      <canvas width="${W}" height="${H}" aria-label="Tabla za Letača"></canvas>
      <div class="g-overlay"></div>
    </div>
    <p class="g-hint">Dodirni ekran, klikni ili pritisni razmak za zamah. Prođi kroz procepe između stubova.</p>`;
  const wrap = box.querySelector(".g-canvas-wrap");
  const cv = box.querySelector("canvas");
  const ctx = cv.getContext("2d");
  const overlay = box.querySelector(".g-overlay");
  const out = (k) => box.querySelector(`[data-r="${k}"]`);

  let y, vy, pipes, score, state, raf = 0, last = 0, t = 0, deadAt = 0, colors;
  const stars = Array.from({ length: 36 }, () => ({ x: Math.random() * W, y: Math.random() * (H - 40), s: 0.6 + Math.random() * 1.4 }));

  function readColors() {
    const cs = getComputedStyle(document.documentElement);
    const v = (n, d) => cs.getPropertyValue(n).trim() || d;
    colors = { up: v("--up", "#2ef2a0"), pink: v("--pink", "#ff4fa3") };
  }
  const speed = () => 120 + Math.min(score, 40) * 2.2; // postepeno brže

  function reset() {
    cancelAnimationFrame(raf);
    y = H / 2; vy = 0; pipes = []; score = 0; t = 0; state = "ready";
    readColors();
    out("score").textContent = "0";
    draw();
    showOverlay();
  }

  function showOverlay() {
    if (state === "run") { overlay.hidden = true; return; }
    overlay.hidden = false;
    const txt = {
      ready: ["Spreman?", "Kreni"],
      pause: ["Pauza", "Nastavi"],
      over: ["Kraj igre.", "Igraj ponovo"],
    }[state];
    overlay.innerHTML = `<p>${txt[0]}</p>${state === "over" ? `<p class="g-bigscore">${score}</p>` : ""}<button type="button" class="btn" data-act="go">${txt[1]}</button>`;
  }

  function start() {
    if (state === "over") { if (performance.now() - deadAt < 400) return; reset(); }
    if (state === "run") return;
    state = "run";
    showOverlay();
    last = performance.now();
    raf = requestAnimationFrame(frame);
  }
  function pause() {
    if (state !== "run") return;
    state = "pause";
    cancelAnimationFrame(raf);
    showOverlay();
  }
  function die() {
    state = "over";
    deadAt = performance.now();
    cancelAnimationFrame(raf);
    if (score > best) {
      best = score;
      update((o) => { o.flap = best; });
      out("best").textContent = String(best);
    }
    if (board) board.submit(score);
    draw();
    showOverlay();
  }
  function flap() {
    if (state === "run") vy = FLAP;
    else if (state === "ready" || state === "pause") { start(); vy = FLAP; }
    else if (state === "over") start();
  }

  function frame(now) {
    if (state !== "run") return;
    const dt = Math.min(0.033, (now - last) / 1000);
    last = now; t += dt;
    vy += GRAV * dt; y += vy * dt;
    if (y < R) { y = R; vy = Math.max(vy, 0); }
    const sp = speed();
    pipes.forEach((p) => { p.x -= sp * dt; });
    if (!pipes.length || pipes[pipes.length - 1].x < W - SPACING) {
      const gap = Math.max(98, 124 - Math.floor(score / 6) * 2);
      pipes.push({ x: W + 10, gap, top: 50 + Math.random() * (FLOOR - gap - 100), passed: false });
    }
    if (pipes[0].x + PW < -2) pipes.shift();
    let hit = y + R >= FLOOR;
    for (const p of pipes) {
      if (!p.passed && p.x + PW < BX - R) { p.passed = true; score++; out("score").textContent = String(score); }
      if (BX + R * 0.85 > p.x && BX - R * 0.85 < p.x + PW && (y - R * 0.85 < p.top || y + R * 0.85 > p.top + p.gap)) hit = true;
    }
    draw();
    if (hit) { die(); return; }
    raf = requestAnimationFrame(frame);
  }

  function rr(x, yy, w, h, r) {
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, yy, w, h, r); else ctx.rect(x, yy, w, h);
    ctx.fill();
  }
  function draw() {
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = "rgba(255,255,255,.55)";
    stars.forEach((s, i) => { const x = ((s.x - t * (6 + s.s * 6) + W * 4) % W); ctx.fillRect(x, s.y, s.s, s.s); void i; });
    pipes.forEach((p) => {
      ctx.fillStyle = colors.up;
      rr(p.x, -10, PW, p.top + 10, 6);
      rr(p.x, p.top + p.gap, PW, H - p.top - p.gap, 6);
      for (const cy of [p.top - 16, p.top + p.gap]) {
        ctx.fillStyle = colors.up; rr(p.x - 4, cy, PW + 8, 16, 5);
        ctx.fillStyle = "rgba(255,255,255,.28)"; rr(p.x - 4, cy, PW + 8, 16, 5);
      }
    });
    ctx.fillStyle = "rgba(140,140,180,.22)";
    ctx.fillRect(0, FLOOR, W, H - FLOOR);
    // ptica
    ctx.save();
    ctx.translate(BX, y);
    ctx.rotate(Math.max(-0.5, Math.min(1, vy / 600)));
    ctx.fillStyle = "#5cb8ff";
    ctx.beginPath(); ctx.arc(0, 0, R, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#fff";
    ctx.beginPath(); ctx.arc(-1, 3, R * 0.6, 0, Math.PI); ctx.fill();
    ctx.fillStyle = "#2b7fd0";
    ctx.beginPath(); ctx.ellipse(-4, 1 + Math.sin(t * 22) * 2.5, 6, 3.5, -0.4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#ff9f43";
    ctx.beginPath(); ctx.moveTo(R - 1, -1); ctx.lineTo(R + 7, 2); ctx.lineTo(R - 1, 5); ctx.closePath(); ctx.fill();
    ctx.fillStyle = "#fff";
    ctx.beginPath(); ctx.arc(4, -4, 3.2, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#0d0b1a";
    ctx.beginPath(); ctx.arc(5, -4, 1.6, 0, Math.PI * 2); ctx.fill();
    if (window.GLAS_XMAS) { // novogodišnja kapa
      ctx.fillStyle = "#e5333f";
      ctx.beginPath(); ctx.moveTo(-8, -R + 3); ctx.lineTo(7, -R + 1); ctx.lineTo(-2, -R - 11); ctx.closePath(); ctx.fill();
      ctx.fillStyle = "#fff";
      ctx.fillRect(-9, -R + 1, 17, 4);
      ctx.beginPath(); ctx.arc(-2, -R - 11, 2.6, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  const onKey = (e) => {
    if (typing(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
    if ([" ", "ArrowUp", "w", "W"].includes(e.key) && !(e.target.closest && e.target.closest("button"))) { e.preventDefault(); flap(); }
    else if (e.key === "p" || e.key === "P") { if (state === "run") pause(); else if (state === "pause") start(); }
  };
  window.addEventListener("keydown", onKey);
  const onVis = () => { if (document.hidden) pause(); };
  document.addEventListener("visibilitychange", onVis);
  onCleanup(() => {
    window.removeEventListener("keydown", onKey);
    document.removeEventListener("visibilitychange", onVis);
    cancelAnimationFrame(raf);
  });

  // zamah na dodir (ne na podizanje prsta, da ne kasni)
  wrap.addEventListener("pointerdown", (e) => {
    if (e.target.closest("button")) return;
    e.preventDefault();
    flap();
  });
  box.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.act === "go") { if (state === "over") reset(); start(); if (state === "run") vy = FLAP; }
    else if (b.dataset.act === "pause") { if (state === "run") pause(); else if (state === "pause") start(); }
  });
  reset();
}

/* --------------------------------- Tetris -------------------------------- */

const TETRIS = { I: [[1, 1, 1, 1]], O: [[1, 1], [1, 1]], T: [[0, 1, 0], [1, 1, 1]], S: [[0, 1, 1], [1, 1, 0]], Z: [[1, 1, 0], [0, 1, 1]], J: [[1, 0, 0], [1, 1, 1]], L: [[0, 0, 1], [1, 1, 1]] };
const TETRIS_NAMES = Object.keys(TETRIS);
const TETRIS_COLORS = ["", "#2fb4ff", "#ffb020", "#c06cff", "#2ef2a0", "#ff5c5c", "#6d4aff", "#ff8a3d"]; // po redu I O T S Z J L
const tetrisRotate = (m) => m[0].map((_, i) => m.map((r) => r[i]).reverse()); // za 90° udesno

function mountTetris(box, board) {
  const W = 10, H = 20, CELL = 24;
  let best = load().tetris || 0;
  box.innerHTML = `
    <div class="g-stats g-tt-stats">
      <div>Rezultat <b data-r="score">0</b></div>
      <div>Rekord <b data-r="best">${best}</b></div>
      <div>Nivo <b data-r="level">1</b></div>
      <canvas class="g-tt-next" width="64" height="64" aria-label="Sledeća figura"></canvas>
      <button type="button" class="btn ghost" data-act="pause">Pauza</button>
    </div>
    <div class="g-canvas-wrap g-tt">
      <canvas width="${W * CELL}" height="${H * CELL}" aria-label="Tabla za tetris"></canvas>
      <div class="g-overlay"></div>
    </div>
    <div class="g-dpad g-tt-pad" aria-label="Kontrole">
      <button type="button" data-k="left" aria-label="Levo">◀</button>
      <button type="button" data-k="rot" aria-label="Okreni">⟳</button>
      <button type="button" data-k="right" aria-label="Desno">▶</button>
      <button type="button" data-k="down" aria-label="Dole">▼</button>
      <button type="button" data-k="drop" aria-label="Spusti odmah">⤓</button>
    </div>
    <p class="g-hint">Strelice levo i desno, gore ili W okreće, dole ubrzava, razmak spušta odmah, P je pauza. Na telefonu koristi dugmad ispod table.</p>`;
  const cv = box.querySelector(".g-tt canvas");
  const ctx = cv.getContext("2d");
  const nx = box.querySelector(".g-tt-next");
  const nctx = nx.getContext("2d");
  const overlay = box.querySelector(".g-overlay");
  const out = (k) => box.querySelector(`[data-r="${k}"]`);

  let grid, cur, bag, next, score, lines, level, state, timer, ink;

  const fits = (m, x, y) => m.every((row, i) => row.every((v, j) => {
    if (!v) return true;
    const gx = x + j, gy = y + i;
    return gx >= 0 && gx < W && gy < H && (gy < 0 || !grid[gy][gx]);
  }));
  const draw7 = () => { // "torba" od 7 figura: svaka dolazi jednom pre ponavljanja
    if (!bag.length) bag = TETRIS_NAMES.map((_, i) => i).sort(() => Math.random() - 0.5);
    return bag.pop();
  };
  const spawn = () => {
    const i = next;
    next = draw7();
    const m = TETRIS[TETRIS_NAMES[i]];
    cur = { m, c: i + 1, x: Math.floor((W - m[0].length) / 2), y: 0 };
    return fits(cur.m, cur.x, cur.y);
  };
  const speed = () => Math.max(70, 800 - (level - 1) * 65);

  function reset() {
    clearTimeout(timer);
    grid = Array.from({ length: H }, () => Array(W).fill(0));
    bag = []; score = 0; lines = 0; level = 1; state = "ready";
    next = draw7();
    spawn();
    ink = getComputedStyle(document.documentElement).getPropertyValue("--ink").trim() || "#fff";
    out("score").textContent = "0"; out("level").textContent = "1";
    draw();
    showOverlay();
  }

  function showOverlay() {
    if (state === "run") { overlay.hidden = true; return; }
    overlay.hidden = false;
    const txt = { ready: ["Spreman?", "Kreni"], pause: ["Pauza", "Nastavi"], over: [`Kraj igre. Rezultat: ${score}`, "Igraj ponovo"] }[state];
    overlay.innerHTML = `<p>${txt[0]}</p><button type="button" class="btn" data-act="go">${txt[1]}</button>`;
    box.querySelector('[data-act="pause"]').textContent = "Pauza";
  }

  function start() {
    if (state === "over") reset();
    if (state === "run") return;
    state = "run";
    showOverlay();
    timer = setTimeout(tick, speed());
  }
  function pause() {
    if (state !== "run") return;
    state = "pause";
    clearTimeout(timer);
    showOverlay();
  }

  function move(dx, dy) {
    if (state !== "run" || !fits(cur.m, cur.x + dx, cur.y + dy)) return false;
    cur.x += dx; cur.y += dy;
    draw();
    return true;
  }
  function rotate() {
    if (state !== "run") return;
    const m = tetrisRotate(cur.m);
    for (const k of [0, -1, 1, -2, 2]) { // jednostavno guranje od zida
      if (fits(m, cur.x + k, cur.y)) { cur.m = m; cur.x += k; draw(); return; }
    }
  }
  function soft() { if (move(0, 1)) { score += 1; out("score").textContent = String(score); } }
  function hard() {
    if (state !== "run") return;
    let d = 0;
    while (fits(cur.m, cur.x, cur.y + 1)) { cur.y++; d++; }
    score += 2 * d;
    lock();
  }

  function lock() {
    clearTimeout(timer);
    cur.m.forEach((row, i) => row.forEach((v, j) => { if (v && cur.y + i >= 0) grid[cur.y + i][cur.x + j] = cur.c; }));
    const keep = grid.filter((row) => row.some((v) => !v));
    const n = H - keep.length;
    if (n) {
      grid = [...Array.from({ length: n }, () => Array(W).fill(0)), ...keep];
      score += [0, 100, 300, 500, 800][n] * level;
      lines += n;
      level = 1 + Math.floor(lines / 10);
      out("level").textContent = String(level);
    }
    out("score").textContent = String(score);
    if (!spawn()) { end(); return; }
    draw();
    timer = setTimeout(tick, speed());
  }
  function tick() {
    if (state !== "run") return;
    if (!move(0, 1)) { lock(); return; }
    timer = setTimeout(tick, speed());
  }

  function end() {
    state = "over";
    if (score > best) {
      best = score;
      update((o) => { o.tetris = best; });
      out("best").textContent = String(best);
    }
    if (board && score > 0) board.submit(score);
    draw();
    showOverlay();
  }

  function cell(c, x, y, size, g) {
    g.fillStyle = TETRIS_COLORS[c];
    g.beginPath();
    if (g.roundRect) g.roundRect(x * size + 1, y * size + 1, size - 2, size - 2, 4); else g.rect(x * size + 1, y * size + 1, size - 2, size - 2);
    g.fill();
  }
  function draw() {
    ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.globalAlpha = 0.07;
    ctx.fillStyle = ink;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) ctx.fillRect(x * CELL + 1, y * CELL + 1, CELL - 2, CELL - 2);
    ctx.globalAlpha = 1;
    grid.forEach((row, y) => row.forEach((c, x) => { if (c) cell(c, x, y, CELL, ctx); }));
    if (state === "run" || state === "pause") {
      let gy = cur.y;
      while (fits(cur.m, cur.x, gy + 1)) gy++;
      ctx.globalAlpha = 0.28;
      cur.m.forEach((row, i) => row.forEach((v, j) => { if (v) cell(cur.c, cur.x + j, gy + i, CELL, ctx); }));
      ctx.globalAlpha = 1;
      cur.m.forEach((row, i) => row.forEach((v, j) => { if (v) cell(cur.c, cur.x + j, cur.y + i, CELL, ctx); }));
    }
    nctx.clearRect(0, 0, 64, 64);
    const nm = TETRIS[TETRIS_NAMES[next]];
    const ox = (4 - nm[0].length) / 2, oy = (4 - nm.length) / 2;
    nm.forEach((row, i) => row.forEach((v, j) => { if (v) cell(next + 1, ox + j, oy + i, 16, nctx); }));
  }

  const keys = { ArrowLeft: "left", a: "left", A: "left", ArrowRight: "right", d: "right", D: "right", ArrowUp: "rot", w: "rot", W: "rot", ArrowDown: "down", s: "down", S: "down" };
  const act = (k) => {
    if (state === "ready" || state === "pause") { if (k) start(); return; }
    if (k === "left") move(-1, 0); else if (k === "right") move(1, 0);
    else if (k === "down") soft(); else if (k === "rot") rotate(); else if (k === "drop") hard();
  };
  const onKey = (e) => {
    if (typing(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = keys[e.key];
    if (k) { e.preventDefault(); act(k); return; }
    if ((e.key === " " || e.key === "p" || e.key === "P") && !(e.target.closest && e.target.closest("button"))) {
      e.preventDefault();
      if (state === "run") { if (e.key === " ") hard(); else pause(); } else start();
    }
  };
  window.addEventListener("keydown", onKey);
  const onVis = () => { if (document.hidden) pause(); };
  document.addEventListener("visibilitychange", onVis);

  // dugmad reaguju na dodir; levo, desno i dole se ponavljaju dok držiš
  let hold = null;
  const stopHold = () => { if (hold) { clearTimeout(hold.t); clearInterval(hold.i); hold = null; } };
  onCleanup(() => {
    window.removeEventListener("keydown", onKey);
    document.removeEventListener("visibilitychange", onVis);
    clearTimeout(timer);
    stopHold();
  });
  box.addEventListener("pointerdown", (e) => {
    const t = e.target.closest("button[data-k]");
    if (!t) return;
    e.preventDefault();
    const k = t.dataset.k;
    act(k);
    stopHold();
    if (k === "left" || k === "right" || k === "down") {
      hold = { t: setTimeout(() => { hold.i = setInterval(() => act(k), k === "down" ? 45 : 60); }, 170) };
    }
  });
  for (const ev of ["pointerup", "pointercancel", "pointerleave"]) box.addEventListener(ev, stopHold);
  box.addEventListener("click", (e) => {
    const t = e.target.closest("button");
    if (!t) return;
    if (t.dataset.k) { if (e.detail === 0) act(t.dataset.k); return; } // detail 0 = tastatura
    if (t.dataset.act === "go") start();
    else if (t.dataset.act === "pause") { if (state === "run") pause(); else if (state === "pause") start(); }
  });
  reset();
}

/* ------------------------------- Block Blast ------------------------------ */

const SHAPES = [
  [[1]],
  [[1, 1]], [[1], [1]], [[1, 1, 1]], [[1], [1], [1]],
  [[1, 1, 1, 1]], [[1], [1], [1], [1]], [[1, 1, 1, 1, 1]], [[1], [1], [1], [1], [1]],
  [[1, 1], [1, 1]], [[1, 1, 1], [1, 1, 1], [1, 1, 1]], [[1, 1], [1, 1], [1, 1]], [[1, 1, 1], [1, 1, 1]],
  [[1, 0], [1, 1]], [[0, 1], [1, 1]], [[1, 1], [1, 0]], [[1, 1], [0, 1]],
  [[1, 0, 0], [1, 0, 0], [1, 1, 1]], [[0, 0, 1], [0, 0, 1], [1, 1, 1]], [[1, 1, 1], [1, 0, 0], [1, 0, 0]], [[1, 1, 1], [0, 0, 1], [0, 0, 1]],
  [[1, 0], [1, 0], [1, 1]], [[0, 1], [0, 1], [1, 1]], [[1, 1], [1, 0], [1, 0]], [[1, 1], [0, 1], [0, 1]],
  [[1, 1, 1], [1, 0, 0]], [[1, 1, 1], [0, 0, 1]], [[1, 0, 0], [1, 1, 1]], [[0, 0, 1], [1, 1, 1]],
  [[1, 1, 1], [0, 1, 0]], [[0, 1, 0], [1, 1, 1]], [[1, 0], [1, 1], [1, 0]], [[0, 1], [1, 1], [0, 1]],
  [[0, 1, 1], [1, 1, 0]], [[1, 1, 0], [0, 1, 1]], [[1, 0], [1, 1], [0, 1]], [[0, 1], [1, 1], [1, 0]],
];

function mountBlast(box, board) {
  const SIZE = 8;
  let best = load().blast || 0;
  let grid, pieces, score, combo, over, sel;

  box.innerHTML = `
    <div class="g-stats">
      <div>Rezultat <b data-r="score">0</b></div>
      <div>Rekord <b data-r="best">${best}</b></div>
      <button type="button" class="btn ghost" data-act="new">Nova igra</button>
    </div>
    <div class="g-bb-wrap">
      <div class="g-bb-board" aria-label="Tabla 8 sa 8"></div>
      <div class="g-overlay" hidden></div>
    </div>
    <div class="g-bb-tray" aria-label="Blokovi"></div>
    <p class="g-hint">Prevuci blok na tablu. Ili dodirni blok, pa dodirni polje na tabli. Pun red ili kolona se briše.</p>`;
  const boardEl = box.querySelector(".g-bb-board");
  const trayEl = box.querySelector(".g-bb-tray");
  const overlay = box.querySelector(".g-overlay");
  const out = (k) => box.querySelector(`[data-r="${k}"]`);

  const fitsAt = (shape, r, c) => {
    for (let i = 0; i < shape.length; i++) {
      for (let j = 0; j < shape[i].length; j++) {
        if (!shape[i][j]) continue;
        const rr = r + i, cc = c + j;
        if (rr < 0 || cc < 0 || rr >= SIZE || cc >= SIZE || grid[rr][cc]) return false;
      }
    }
    return true;
  };
  const fitsAnywhere = (shape) => {
    for (let r = 0; r < SIZE; r++) for (let c = 0; c < SIZE; c++) if (fitsAt(shape, r, c)) return true;
    return false;
  };

  function newPieces() {
    let set;
    for (let tries = 0; tries < 30; tries++) {
      set = [0, 1, 2].map(() => ({ shape: pick(SHAPES), color: 1 + rand(6) }));
      if (set.some((p) => fitsAnywhere(p.shape))) break;
    }
    return set;
  }

  function reset() {
    grid = Array.from({ length: SIZE }, () => Array(SIZE).fill(0));
    score = 0; combo = 0; over = false; sel = null;
    pieces = newPieces();
    overlay.hidden = true;
    out("score").textContent = "0";
    drawBoard();
    drawTray();
  }

  function drawBoard() {
    let h = "";
    for (let r = 0; r < SIZE; r++) for (let c = 0; c < SIZE; c++) h += `<div class="g-bb-cell${grid[r][c] ? " c" + grid[r][c] : ""}" data-r="${r}" data-c="${c}"></div>`;
    boardEl.innerHTML = h;
  }

  const pieceCells = (p) => p.shape.map((row) => row.map((v) => `<i class="${v ? "c" + p.color : "e"}"></i>`).join("")).join("");
  function drawTray() {
    trayEl.innerHTML = pieces.map((p, i) => {
      if (!p) return `<div class="g-bb-slot"></div>`;
      const dead = !fitsAnywhere(p.shape);
      return `<div class="g-bb-slot"><div class="g-bb-piece${sel === i ? " sel" : ""}${dead ? " dead" : ""}" data-p="${i}"
        style="grid-template-columns:repeat(${p.shape[0].length},var(--tc))">${pieceCells(p)}</div></div>`;
    }).join("");
  }

  function place(i, r, c) {
    const p = pieces[i];
    let cells = 0;
    p.shape.forEach((row, a) => row.forEach((v, b) => { if (v) { grid[r + a][c + b] = p.color; cells++; } }));
    score += cells;
    const rows = [], cols = [];
    for (let k = 0; k < SIZE; k++) {
      if (grid[k].every(Boolean)) rows.push(k);
      if (grid.every((row) => row[k])) cols.push(k);
    }
    const lines = rows.length + cols.length;
    if (lines) {
      for (const k of rows) for (let x = 0; x < SIZE; x++) grid[k][x] = 0;
      for (const k of cols) for (let y = 0; y < SIZE; y++) grid[y][k] = 0;
      combo++;
      score += 10 * lines * lines + 10 * (combo - 1);
    } else combo = 0;
    pieces[i] = null;
    sel = null;
    if (pieces.every((x) => !x)) pieces = newPieces();
    out("score").textContent = String(score);
    drawBoard();
    drawTray();
    if (pieces.every((x) => !x || !fitsAnywhere(x.shape))) gameOver();
  }

  function gameOver() {
    over = true;
    if (score > best) {
      best = score;
      update((o) => { o.blast = best; });
      out("best").textContent = String(best);
    }
    if (board) board.submit(score);
    overlay.hidden = false;
    overlay.innerHTML = `<p>Nema više mesta.<br>Rezultat: ${score}</p><button type="button" class="btn" data-act="new">Igraj ponovo</button>`;
  }

  // tap: izaberi blok pa polje
  boardEl.addEventListener("click", (e) => {
    const cell = e.target.closest(".g-bb-cell");
    if (!cell || over || sel === null || !pieces[sel]) return;
    const p = pieces[sel];
    const r = Number(cell.dataset.r) - Math.floor((p.shape.length - 1) / 2);
    const c = Number(cell.dataset.c) - Math.floor((p.shape[0].length - 1) / 2);
    if (fitsAt(p.shape, r, c)) place(sel, r, c);
  });
  box.addEventListener("click", (e) => {
    if (e.target.closest('[data-act="new"]')) reset();
  });

  // prevlačenje
  let ghost = null;
  let drag = null;
  let hints = [];
  const clearHints = () => { hints.forEach((el) => el.classList.remove("hint")); hints = []; };
  function stopDrag() {
    if (ghost) ghost.remove();
    ghost = null;
    clearHints();
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
    window.removeEventListener("pointercancel", onUp);
    if (drag && drag.el) drag.el.classList.remove("drag");
    drag = null;
  }
  onCleanup(stopDrag);

  function target(e) {
    const p = pieces[drag.i];
    const rect = boardEl.getBoundingClientRect();
    const cs = rect.width / SIZE;
    const w = p.shape[0].length * cs, h = p.shape.length * cs;
    const gx = e.clientX - w / 2;
    const gy = e.clientY - h / 2 - drag.lift * cs;
    ghost.style.transform = `translate(${gx}px,${gy}px)`;
    const r = Math.round((gy - rect.top) / cs);
    const c = Math.round((gx - rect.left) / cs);
    return fitsAt(p.shape, r, c) ? { r, c } : null;
  }
  function onMove(e) {
    if (!drag || e.pointerId !== drag.id) return;
    if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 7) {
      drag.moved = true;
      ghost.hidden = false;
      drag.el.classList.add("drag");
      sel = null;
    }
    if (!drag.moved) return;
    e.preventDefault();
    const t = target(e);
    clearHints();
    if (t) {
      const p = pieces[drag.i];
      p.shape.forEach((row, a) => row.forEach((v, b) => {
        if (v) { const el = boardEl.children[(t.r + a) * SIZE + t.c + b]; if (el) { el.classList.add("hint"); hints.push(el); } }
      }));
    }
  }
  function onUp(e) {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag;
    let t = null;
    if (d.moved && e.type === "pointerup") t = target(e);
    stopDrag();
    if (!d.moved) { if (e.type === "pointerup") { sel = sel === d.i ? null : d.i; drawTray(); } return; }
    if (t) place(d.i, t.r, t.c); else drawTray();
  }
  trayEl.addEventListener("pointerdown", (e) => {
    const el = e.target.closest(".g-bb-piece");
    if (!el || over || drag) return;
    const i = Number(el.dataset.p);
    const p = pieces[i];
    if (!p) return;
    e.preventDefault();
    const cs = boardEl.getBoundingClientRect().width / SIZE;
    ghost = document.createElement("div");
    ghost.className = "g-bb-ghost";
    ghost.hidden = true;
    ghost.style.gridTemplateColumns = `repeat(${p.shape[0].length},${cs}px)`;
    ghost.style.setProperty("--cs", `${cs}px`);
    ghost.innerHTML = pieceCells(p);
    document.body.appendChild(ghost);
    drag = { i, el, id: e.pointerId, x: e.clientX, y: e.clientY, moved: false, lift: e.pointerType === "mouse" ? 0 : 1.6 };
    window.addEventListener("pointermove", onMove, { passive: false });
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  });
  reset();
}

/* ---------------------------------- šah ---------------------------------- */

const GLYPH = { k: "♚", q: "♛", r: "♜", b: "♝", n: "♞", p: "♟" };
const NAMES = { k: "kralj", q: "kraljica", r: "top", b: "lovac", n: "skakač", p: "pešak" };
const glyph = (p) => GLYPH[p.toLowerCase()] + "︎";
const LEVEL_NAMES = { lako: "Lako", srednje: "Srednje", tesko: "Teško" };

const toUci = (m) => sqName(m.from) + sqName(m.to) + m.promo;
function fromUci(legal, u) {
  if (typeof u !== "string" || !/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(u)) return null;
  const sq = (s) => "abcdefgh".indexOf(s[0]) + (8 - Number(s[1])) * 8;
  const from = sq(u.slice(0, 2)), to = sq(u.slice(2, 4)), promo = u[4] || "";
  return legal.find((m) => m.from === from && m.to === to && m.promo === promo) || null;
}

// Mod "online": box je kontejner partije, a funkcija vraća { update(match) }.
function mountChess(box, online = null) {
  const OL = Boolean(online);
  const cfg = { color: "w", level: "srednje" };
  let me, flipped, positions, moves, selected, legal, busy, result, promoFor;
  let match = null;
  let corrupt = false;
  let askResign = false;
  let flipInit = false;

  const cur = () => positions[positions.length - 1];
  const myUid = () => (OL ? online.user.uid : "");
  const oppDisplay = () => (OL ? escHtml(oppName(match, myUid())) : "računar");

  function newGame() {
    me = cfg.color;
    flipped = me === "b";
    positions = [new Position()];
    moves = [];
    selected = -1;
    busy = false;
    result = "";
    promoFor = null;
    legal = positions[0].legalMoves();
    render();
    if (me === "b") aiMove();
  }

  // Ishod po pravilima igre za trenutnu poziciju: "" | { status, win: "me"|"opp"|"draw" }
  function rulesEnd() {
    const p = cur();
    let status = gameStatus(p, legal);
    if (!status) {
      const k = p.key();
      if (positions.filter((x) => x.key() === k).length >= 3) status = "ponavljanje";
    }
    if (!status) return null;
    return { status, win: status === "mat" ? (p.turn === me ? "opp" : "me") : "draw" };
  }

  function endText(end, resigned) {
    if (end.status === "mat") return end.win === "me" ? "Šah-mat! Pobedio si! 🎉" : OL ? `Šah-mat. Pobedio je ${oppDisplay()}.` : "Šah-mat. Računar je pobedio.";
    if (end.status === "pat") return "Pat. Nerešeno.";
    if (end.status === "50") return "Nerešeno (pravilo 50 poteza).";
    if (end.status === "materijal") return "Nerešeno (nedovoljno figura za mat).";
    if (end.status === "ponavljanje") return "Nerešeno (trostruko ponavljanje).";
    if (end.status === "predaja") {
      if (end.win === "draw") return "Nerešeno.";
      return end.win === "me" ? `${oppDisplay()} je predao. Pobedio si! 🎉` : "Predao si partiju.";
    }
    void resigned;
    return "";
  }

  // Online: stanje se uvek gradi iz liste poteza u partiji
  function rebuild() {
    positions = [new Position()];
    moves = [];
    corrupt = false;
    legal = positions[0].legalMoves();
    for (const u of match.moves) {
      const mv = fromUci(legal, u);
      if (!mv) { corrupt = true; break; }
      const san = toSan(cur(), mv, legal);
      const np = cur().clone();
      np.make(mv);
      positions.push(np);
      moves.push({ m: mv, san });
      legal = np.legalMoves();
    }
    me = mySide(match, myUid());
    if (!flipInit) { flipped = me === "b"; flipInit = true; }
    result = "";
    if (corrupt) { result = "Protivnik je poslao nevažeći potez. Partija je prekinuta."; return; }
    let end = rulesEnd();
    if (!end && match.status === "done") {
      const o = onlineOutcome(match, myUid(), null);
      end = { status: "predaja", win: o.win };
    }
    if (end) result = endText(end);
  }

  function statusText() {
    if (result) return result;
    if (busy && !OL) return "Računar razmišlja…";
    const p = cur();
    const check = p.inCheck() ? "Šah! " : "";
    if (OL) return check + (p.turn === me ? "Tvoj potez." : `Čeka se potez: ${oppDisplay()}.`);
    return check + (p.turn === me ? "Tvoj potez." : "Potez računara.");
  }

  function render() {
    const p = cur();
    const last = moves.length ? moves[moves.length - 1].m : null;
    const kingSq = p.inCheck() ? p.findKing(p.turn) : -1;
    const targets = selected >= 0 ? legal.filter((m) => m.from === selected) : [];
    const tset = new Map(targets.map((m) => [m.to, m]));
    let sqs = "";
    for (let d = 0; d < 64; d++) {
      const sq = flipped ? 63 - d : d;
      const piece = p.board[sq];
      const dark = ((sq >> 3) + (sq & 7)) % 2 === 1;
      const cls = ["g-sq", dark ? "dk" : "lt"];
      if (sq === selected) cls.push("sel");
      if (last && (sq === last.from || sq === last.to)) cls.push("last");
      if (sq === kingSq) cls.push("chk");
      if (tset.has(sq)) cls.push(piece || tset.get(sq).flag === "ep" ? "cap" : "tgt");
      const label = `${sqName(sq)}${piece ? ", " + (colorOf(piece) === "w" ? "beli " : "crni ") + NAMES[piece.toLowerCase()] : ""}`;
      sqs += `<button type="button" class="${cls.join(" ")}" data-sq="${sq}" aria-label="${label}">`
        + (piece ? `<span class="g-pc ${colorOf(piece)} t-${piece.toLowerCase()}">${glyph(piece)}</span>` : "")
        + (d % 8 === 0 ? `<span class="g-rank">${8 - (sq >> 3)}</span>` : "")
        + (d >= 56 ? `<span class="g-file">${"abcdefgh"[sq & 7]}</span>` : "")
        + `</button>`;
    }
    const promo = promoFor
      ? `<div class="g-promo"><p>Biraj figuru</p><div>${["q", "r", "b", "n"].map((t) =>
        `<button type="button" data-promo="${t}" aria-label="${NAMES[t]}"><span class="g-pc ${me}">${GLYPH[t]}︎</span></button>`).join("")}</div></div>`
      : "";
    let list = "";
    for (let i = 0; i < moves.length; i += 2) {
      list += `<li><span class="n">${i / 2 + 1}.</span> <span>${moves[i].san}</span> <span>${moves[i + 1] ? moves[i + 1].san : ""}</span></li>`;
    }
    const seg = (name, val, label, curVal) =>
      `<button type="button" class="g-seg${curVal === val ? " on" : ""}" data-set="${name}" data-val="${val}">${label}</button>`;
    let top = "", bottom = "", note = "";
    if (OL) {
      top = `<p class="g-note">Ti igraš ${me === "w" ? "belim" : "crnim"} figurama protiv <b>${oppDisplay()}</b>.</p>`;
      bottom = onlineButtons(Boolean(result), askResign, `<button type="button" class="btn ghost" data-act="flip">Okreni tablu</button>`);
    } else {
      const st = load().chess || { w: 0, l: 0, d: 0 };
      top = `<div class="g-opts">
        <div class="g-seggroup" aria-label="Težina">${Object.keys(LEVEL_NAMES).map((k) => seg("level", k, LEVEL_NAMES[k], cfg.level)).join("")}</div>
        <div class="g-seggroup" aria-label="Boja za novu igru">${seg("color", "w", "Beli", cfg.color)}${seg("color", "b", "Crni", cfg.color)}</div>
      </div>`;
      note = `<p class="g-note">Pobede ${st.w} · Nerešeno ${st.d} · Porazi ${st.l}</p>`;
      bottom = `<div class="g-row">
        <button type="button" class="btn" data-act="new">Nova igra</button>
        <button type="button" class="btn ghost" data-act="undo" ${moves.length && !busy ? "" : "disabled"}>Vrati potez</button>
        <button type="button" class="btn ghost" data-act="flip">Okreni tablu</button>
      </div>`;
    }
    box.innerHTML = `
      ${top}
      <p class="g-status" role="status">${statusText()}</p>
      <div class="g-chess">
        <div class="g-board-wrap">
          <div class="g-board" role="group" aria-label="Šahovska tabla">${sqs}</div>
          ${promo}
        </div>
        <div class="g-side">
          <ol class="g-moves" aria-label="Odigrani potezi">${list || '<li class="empty">Još nema poteza.</li>'}</ol>
          ${note}
        </div>
      </div>
      ${bottom}`;
    const ml = box.querySelector(".g-moves");
    if (ml) ml.scrollTop = ml.scrollHeight;
  }

  // Lokalna partija: kraj i statistika
  function finishCheck() {
    legal = cur().legalMoves();
    const end = rulesEnd();
    if (!end) return false;
    result = endText(end);
    update((o) => {
      o.chess = o.chess || { w: 0, l: 0, d: 0 };
      if (end.win === "me") o.chess.w++;
      else if (end.win === "opp") o.chess.l++;
      else o.chess.d++;
    });
    return true;
  }

  async function playOnline(m) {
    const p = cur();
    const np = p.clone();
    np.make(m);
    const lg = np.legalMoves();
    let status = gameStatus(np, lg);
    if (!status) {
      const k = np.key();
      if (positions.filter((x) => x.key() === k).length + 1 >= 3) status = "ponavljanje";
    }
    const iAmHost = match.host === myUid();
    busy = true;
    selected = -1;
    promoFor = null;
    try {
      await online.ctx.backend.playMatch(match.id, {
        moves: [...match.moves, toUci(m)],
        status: status ? "done" : "active",
        result: !status ? "" : status === "mat" ? (iAmHost ? "host" : "guest") : "draw",
        turnUid: iAmHost ? match.guest : match.host,
      });
    } catch (e) {
      online.ctx.toast(e.message || "Potez nije sačuvan.");
    }
    busy = false;
    if (match) { rebuild(); render(); }
  }

  function play(m) {
    if (OL) { playOnline(m); return; }
    const p = cur();
    const san = toSan(p, m, legal);
    const np = p.clone();
    np.make(m);
    positions.push(np);
    moves.push({ m, san });
    selected = -1;
    promoFor = null;
    const over = finishCheck();
    render();
    if (!over && np.turn !== me) aiMove();
  }

  function aiMove() {
    busy = true;
    render();
    later(() => {
      const m = chooseMove(cur(), cfg.level);
      busy = false;
      if (m) { legal = cur().legalMoves(); play(m); } else render();
    }, 90);
  }

  function undo() {
    if (busy || !moves.length) return;
    do { positions.pop(); moves.pop(); } while (moves.length && cur().turn !== me);
    result = "";
    selected = -1;
    promoFor = null;
    legal = cur().legalMoves();
    render();
    if (cur().turn !== me) aiMove();
  }

  function clickSquare(sq) {
    if (busy || result || promoFor || cur().turn !== me) return;
    if (OL && (match.status !== "active" || match.turnUid !== myUid())) return;
    const p = cur();
    if (selected >= 0) {
      const options = legal.filter((m) => m.from === selected && m.to === sq);
      if (options.length) {
        if (options.length > 1) { promoFor = options; render(); return; }
        play(options[0]);
        return;
      }
    }
    if (p.board[sq] && colorOf(p.board[sq]) === me) selected = selected === sq ? -1 : sq;
    else selected = -1;
    render();
  }

  box.addEventListener("click", (e) => {
    const t = e.target.closest("button");
    if (!t || !box.contains(t)) return;
    if (t.dataset.sq !== undefined) { clickSquare(Number(t.dataset.sq)); return; }
    if (t.dataset.promo) {
      const m = promoFor && promoFor.find((x) => x.promo === t.dataset.promo);
      if (m) play(m);
      return;
    }
    if (t.dataset.act === "flip") { flipped = !flipped; render(); return; }
    if (OL) {
      if (t.dataset.act) onlineClick(t, online.ctx, () => match, online.user, (v) => { askResign = v; render(); });
      return;
    }
    if (t.dataset.set === "level") { cfg.level = t.dataset.val; render(); return; }
    if (t.dataset.set === "color") { cfg.color = t.dataset.val; render(); return; }
    if (t.dataset.act === "new") newGame();
    else if (t.dataset.act === "undo") undo();
  });

  if (OL) {
    onCleanup(() => { match = null; });
    return {
      update(next) {
        const grew = !match || next.moves.length !== match.moves.length;
        match = next;
        if (grew) { selected = -1; promoFor = null; }
        rebuild();
        render();
      },
    };
  }
  newGame();
  return null;
}
