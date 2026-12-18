// Ne ljuti se čoveče za 2 do 4 igrača: protiv računara ili online (soba kroz link). Pravila su u ludo-engine.js.
import { GOAL, PASS, SKIP, initState, legalMoves, applyMove, replay, botPick, startOf } from "./ludo-engine.js";

const COLORS = ["#e5484d", "#2fb344", "#f5c518", "#3b82f6"];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// ---------- geometrija table 11x11 ----------
const rot = (c, r) => { let [x, y] = c; for (let i = 0; i < r; i++) [x, y] = [10 - y, x]; return [x, y]; };
const TRACK_XY = (() => { // 40 polja staze, redom u smeru kazaljke, počinje levo od gornje ruke
  const a = [];
  for (let x = 0; x <= 4; x++) a.push([x, 4]);
  for (let y = 3; y >= 0; y--) a.push([4, y]);
  a.push([5, 0], [6, 0]);
  for (let y = 1; y <= 4; y++) a.push([6, y]);
  for (let x = 7; x <= 10; x++) a.push([x, 4]);
  a.push([10, 5], [10, 6]);
  for (let x = 9; x >= 6; x--) a.push([x, 6]);
  for (let y = 7; y <= 10; y++) a.push([6, y]);
  a.push([5, 10], [4, 10]);
  for (let y = 9; y >= 6; y--) a.push([4, y]);
  for (let x = 3; x >= 0; x--) a.push([x, 6]);
  a.push([0, 5]);
  return a;
})();
const HOME0 = [[1, 5], [2, 5], [3, 5], [4, 5]];
const BASE0 = [[1, 1], [2, 1], [1, 2], [2, 2]];
const turns = (n, seat) => startOf(n, seat) / 10; // koliko puta je tabla zarotirana za to sedište

function cellOf(n, seat, p, k) {
  const r = turns(n, seat);
  if (p === -1) return rot(BASE0[k], r);
  if (p >= GOAL) return rot(HOME0[p - GOAL], r);
  return TRACK_XY[(startOf(n, seat) + p) % 40];
}

function boardSvg(s, movable, names) {
  const n = s.n;
  let g = "";
  for (let r = 0; r < 4; r++) { // kućice u uglovima
    const rx = r === 0 ? 0 : r === 1 ? 7 : r === 2 ? 7 : 0, ry = r < 2 ? 0 : 7;
    const used = [...Array(n).keys()].some((seat) => turns(n, seat) === r);
    g += `<rect x="${rx + 0.1}" y="${ry + 0.1}" width="3.8" height="3.8" rx="0.6" fill="${COLORS[r]}" opacity="${used ? 0.22 : 0.07}"/>`;
  }
  TRACK_XY.forEach(([x, y], i) => {
    const r = i % 10 === 0 ? i / 10 : -1;
    g += `<rect x="${x + 0.06}" y="${y + 0.06}" width="0.88" height="0.88" rx="0.2" fill="${r >= 0 ? COLORS[r] : "var(--lu-cell, #243044)"}" opacity="${r >= 0 ? 0.85 : 1}"/>`;
  });
  for (let r = 0; r < 4; r++) HOME0.forEach((c) => { const [x, y] = rot(c, r); g += `<rect x="${x + 0.06}" y="${y + 0.06}" width="0.88" height="0.88" rx="0.2" fill="${COLORS[r]}" opacity="0.5"/>`; });
  for (let r = 0; r < 4; r++) BASE0.forEach((c) => { const [x, y] = rot(c, r); g += `<circle cx="${x + 0.5}" cy="${y + 0.5}" r="0.4" fill="none" stroke="${COLORS[r]}" stroke-width="0.07" opacity="0.6"/>`; });
  let pawns = "";
  s.pos.forEach((row, seat) => row.forEach((p, k) => {
    const [x, y] = cellOf(n, seat, p, k);
    const can = movable.seat === seat && movable.list.includes(k);
    const col = COLORS[turns(n, seat)];
    pawns += `<g class="lu-pawn${can ? " can" : ""}" data-k="${k}" style="transform:translate(${x + 0.5}px,${y + 0.5}px)">
      <circle r="0.36" fill="${col}" stroke="#fff" stroke-width="0.08"/><circle r="0.14" fill="#fff" opacity="0.55"/>
      ${can ? `<circle r="0.5" fill="none" stroke="#fff" stroke-width="0.06" class="lu-ring"/>` : ""}
      <title>${esc(names[seat] || "")}</title></g>`;
  }));
  return `<svg class="lu-board" viewBox="0 0 11 11" role="img" aria-label="Tabla za Ne ljuti se čoveče">${g}${pawns}</svg>`;
}

const PIPS = { 1: [[5, 5]], 2: [[3, 3], [7, 7]], 3: [[3, 3], [5, 5], [7, 7]], 4: [[3, 3], [7, 3], [3, 7], [7, 7]], 5: [[3, 3], [7, 3], [5, 5], [3, 7], [7, 7]], 6: [[3, 3], [7, 3], [3, 5], [7, 5], [3, 7], [7, 7]] };
const diceSvg = (v) => `<svg viewBox="0 0 10 10" class="lu-dsvg" aria-hidden="true"><rect x="0.5" y="0.5" width="9" height="9" rx="2" fill="#fff" stroke="#9aa7b8" stroke-width="0.4"/>${(PIPS[v] || []).map(([x, y]) => `<circle cx="${x}" cy="${y}" r="0.85" fill="#1a2230"/>`).join("")}</svg>`;

// ---------- zajednički ekran partije ----------
// api: { state(), names(), isMine(seat), isBot(seat), submit(move) -> Promise, extra() -> html, note() -> text }
function playScreen(box, api, { later, onCleanup }) {
  let dice = 0;
  let rolling = false;
  let busy = false;
  let timers = [];
  const clearT = () => { timers.forEach(clearTimeout); timers = []; };
  const at = (fn, ms) => { const t = setTimeout(fn, ms); timers.push(t); };
  onCleanup(clearT);
  void later;

  const send = async (m) => {
    busy = true; dice = 0; clearT();
    try { await api.submit(m); } catch (e) { api.toast(e.message || "Potez nije poslat."); }
    busy = false; draw();
  };

  function rollNow() {
    if (rolling || busy || dice) return;
    rolling = true;
    let i = 0;
    const spin = setInterval(() => { box.querySelector(".lu-die").innerHTML = diceSvg(1 + Math.floor(Math.random() * 6)); if (++i > 6) { clearInterval(spin); rolling = false; dice = 1 + Math.floor(Math.random() * 6); draw(); } }, 60);
    onCleanup(() => clearInterval(spin));
  }

  function draw() {
    const s = api.state();
    const names = api.names();
    if (!s) return;
    const seat = s.turn;
    const mine = s.winner < 0 && api.isMine(seat);
    const bot = s.winner < 0 && api.isBot(seat);
    const legal = dice && (mine || bot) ? legalMoves(s, seat, dice) : [];
    const movable = { seat: mine ? seat : -1, list: mine && legal.length > 1 ? legal : [] };
    const last = s.last && s.last.dice ? `${esc(names[s.last.seat])} je bacio/la ${s.last.dice}.` : s.last && s.last.skipped ? `${esc(names[s.last.seat])} je preskočen/a.` : "";
    let status;
    if (s.winner >= 0) status = `<strong>Pobedio/la je ${esc(names[s.winner])}!</strong>`;
    else if (mine) status = dice ? (legal.length > 1 ? "Izaberi pešaka koji ide." : legal.length ? "Ide jedini mogući potez…" : "Nema poteza…") : "Tvoj red: baci kocku.";
    else status = `Na redu: <b style="color:${COLORS[turns(s.n, seat)]}">${esc(names[seat])}</b>`;
    box.innerHTML = `<div class="lu">
      <p class="g-status" aria-live="polite">${status}</p>
      <p class="g-note lu-last">${last}${api.note ? " " + api.note() : ""}</p>
      ${boardSvg(s, movable, names)}
      <div class="lu-ctl"><div class="lu-die">${diceSvg(dice || (s.last && s.last.dice) || 6)}</div>
        <button type="button" class="btn btn-primary lu-roll" ${mine && !dice && !rolling && !busy && s.winner < 0 ? "" : "disabled"}>Baci kocku</button></div>
      <ul class="lu-players">${names.map((nm, i) => `<li${i === seat && s.winner < 0 ? ' class="on"' : ""}><i style="background:${COLORS[turns(s.n, i)]}"></i>${esc(nm)}<span>${s.pos[i].filter((p) => p >= GOAL).length}/4 u cilju</span></li>`).join("")}</ul>
      ${api.extra ? api.extra() : ""}</div>`;
    if (s.winner >= 0 || busy) return;
    clearT();
    if (mine) {
      if (dice) {
        if (!legal.length) at(() => send(dice * 10 + PASS), 1000);
        else if (legal.length === 1) at(() => send(dice * 10 + legal[0]), 700);
      }
    } else if (bot) {
      if (!dice) at(() => { dice = 1 + Math.floor(Math.random() * 6); draw(); }, 800);
      else at(() => { const k = botPick(s, seat, dice); send(k < 0 ? dice * 10 + PASS : dice * 10 + k); }, 800);
    }
  }

  box.addEventListener("click", (e) => {
    if (e.target.closest(".lu-roll")) return rollNow();
    const pw = e.target.closest(".lu-pawn.can");
    if (pw && dice && !busy) send(dice * 10 + Number(pw.dataset.k));
    const x = e.target.closest("[data-lu]");
    if (x && api.onAct) api.onAct(x.dataset.lu, x);
  });
  return { draw, reset: () => { dice = 0; busy = false; clearT(); } };
}

// ---------- protiv računara ----------
function mountLocal(box, bots, helpers, ctx) {
  const n = bots + 1;
  let s = initState(n);
  const names = ["Ti", "Računar 1", "Računar 2", "Računar 3"].slice(0, n);
  const ui = playScreen(box, {
    state: () => s, names: () => names, isMine: (seat) => seat === 0, isBot: (seat) => seat > 0, toast: ctx.toast,
    submit: async (m) => { s = applyMove(s, m); },
    extra: () => `<div class="lu-end"><button type="button" class="btn btn-small" data-lu="again">Nova partija</button> <a class="btn btn-small" href="#/igre">Sve igre</a></div>`,
    onAct: (a) => { if (a === "again") { s = initState(n); ui.reset(); ui.draw(); } },
  }, helpers);
  ui.draw();
}

// ---------- online soba ----------
function mountRoom(box, ctx, id, helpers) {
  const user = ctx.user();
  let room;
  let ui = null;
  const unsub = ctx.backend.subscribeLudo(id, (r) => { room = r; sync(); });
  helpers.onCleanup(unsub);
  const names = () => (room ? room.names : []);
  const run = async (fn) => { try { await fn(); } catch (e) { ctx.toast(e.message || "Nešto nije uspelo."); } };
  const stale = () => room && room.status === "active" && Date.now() - room.updatedAt > 95000;

  function chatLabel(c) {
    if (c.type === "group") return c.name;
    return (c.memberNames.find((x) => x.toLowerCase() !== user.username.toLowerCase()) || "?");
  }
  const url = () => `${location.origin}${location.pathname}#/igre/ludo/${id}`;

  function sync() {
    if (room === undefined) return;
    if (room === null) { ui = null; box.innerHTML = `<p class="g-sub">Soba ne postoji ili je obrisana.</p><a class="btn" href="#/igre/ludo">Nazad</a>`; return; }
    const isPlayer = room.players.includes(user.uid);
    if (room.status === "lobby") {
      ui = null;
      const chats = (ctx.chats ? ctx.chats() : []).slice(0, 12);
      box.innerHTML = `<div class="lu">
        <p class="g-status">Soba čeka igrače (${room.players.length}/4)</p>
        <ul class="lu-players">${room.names.map((nm, i) => `<li><i style="background:${COLORS[i]}"></i>${esc(nm)}${i === 0 ? "<span>domaćin</span>" : ""}</li>`).join("")}</ul>
        ${!isPlayer ? (room.players.length < 4 ? `<button type="button" class="btn btn-primary" data-lu="join">Uđi u sobu</button>` : `<p class="g-note">Soba je puna.</p>`) : ""}
        ${isPlayer && room.host === user.uid ? `<button type="button" class="btn btn-primary" data-lu="start" ${room.players.length < 2 ? "disabled" : ""}>Pokreni igru</button>
          <p class="g-note">${room.players.length < 2 ? "Čeka se bar još jedan igrač." : "Možeš da počneš čim je dovoljno ljudi."}</p>` : isPlayer ? `<p class="g-note">Čeka se da domaćin pokrene igru.</p>` : ""}
        ${isPlayer ? `<h3>Pozovi igrače</h3><div class="g-match-btns"><button type="button" class="btn btn-small" data-lu="copy">Kopiraj link</button></div>
          ${chats.length ? `<p class="g-note">Ili pošalji link u čet:</p><div class="f-chips">${chats.map((c) => `<button type="button" class="f-chip" data-lu="chat" data-id="${esc(c.id)}">${esc(chatLabel(c))}</button>`).join("")}</div>` : ""}` : ""}
        ${isPlayer && room.host === user.uid ? `<p><button type="button" class="g-link" data-lu="del">Obriši sobu</button></p>` : ""}</div>`;
      return;
    }
    if (!ui) {
      ui = playScreen(box, {
        state: () => (room ? replay(room.players.length, room.moves) : null),
        names, toast: ctx.toast,
        isMine: (seat) => room.players[seat] === user.uid,
        isBot: () => false,
        submit: (m) => {
          const cur = replay(room.players.length, room.moves);
          return ctx.backend.moveLudo(id, [...room.moves, m], applyMove(cur, m));
        },
        extra: () => `${stale() && isPlayer && room.players[replay(room.players.length, room.moves).turn] !== user.uid
            ? `<button type="button" class="btn btn-small" data-lu="skip">Preskoči igrača (nije se javio)</button>` : ""}
          ${isPlayer && (room.status === "done" || room.host === user.uid) ? `<p><button type="button" class="g-link" data-lu="del">Obriši sobu</button></p>` : ""}
          <p class="g-note">Soba: <button type="button" class="g-link" data-lu="copy">kopiraj link</button></p>`,
        onAct: (a, el) => act(a, el),
      }, helpers);
    }
    ui.draw();
  }

  function act(a, el) {
    if (a === "join") run(() => ctx.backend.joinLudo(id));
    else if (a === "start") run(() => ctx.backend.startLudo(id));
    else if (a === "copy") run(async () => { await navigator.clipboard.writeText(url()); ctx.toast("Link je kopiran."); });
    else if (a === "chat") run(async () => { await ctx.backend.sendMessage(el.dataset.id, `Ne ljuti se čoveče, uđi u sobu: ${url()}`); ctx.toast("Poslato u čet."); });
    else if (a === "del") run(async () => { await ctx.backend.deleteLudo(id); location.hash = "#/igre/ludo"; });
    else if (a === "skip") run(() => {
      const cur = replay(room.players.length, room.moves);
      return ctx.backend.moveLudo(id, [...room.moves, SKIP], applyMove(cur, SKIP));
    });
  }
  box.addEventListener("click", (e) => {
    const x = e.target.closest("[data-lu]");
    if (x && !box.querySelector(".lu-board")) act(x.dataset.lu, x);
  });
  const t = setInterval(() => { if (stale() && ui) ui.draw(); }, 15000); // dugme za preskakanje pojavi se samo od sebe
  helpers.onCleanup(() => clearInterval(t));
}

// ---------- ulaz: izbor načina igre i moje sobe ----------
export function mountLudo(box, ctx, id, helpers) {
  const user = ctx.user && ctx.user();
  const online = Boolean(ctx.backend && ctx.backend.createLudo);
  if (id) {
    if (!online || !user) {
      box.innerHTML = `<p class="g-sub">Za online sobu moraš da budeš prijavljen.</p><button type="button" class="btn btn-primary" data-lu="login">Prijavi se</button>`;
      box.addEventListener("click", (e) => { if (e.target.closest('[data-lu="login"]')) ctx.login(); });
      return;
    }
    return mountRoom(box, ctx, id, helpers);
  }
  const run = async (fn) => { try { await fn(); } catch (e) { ctx.toast(e.message || "Nešto nije uspelo."); } };
  box.innerHTML = `<div class="lu">
    <p class="g-sub">Do četiri igrača. Šestica izvodi pešaka iz kućice, a ko stane na tuđe polje, šalje ga kući. Prvi koji dovede sva četiri pešaka u cilj pobeđuje.</p>
    <h2>Protiv računara</h2>
    <div class="g-match-btns">${[1, 2, 3].map((b) => `<button type="button" class="btn" data-lu="bots" data-n="${b}">${b === 1 ? "1 računar" : b + " računara"}</button>`).join("")}</div>
    ${online ? `<h2>Online sa prijateljima</h2>
      ${user ? `<button type="button" class="btn btn-primary" data-lu="new">Napravi sobu</button><div class="lu-rooms"></div>`
        : `<p class="g-note">Za online igru moraš da budeš prijavljen.</p><button type="button" class="btn btn-primary" data-lu="login">Prijavi se</button>`}` : ""}</div>`;
  const rooms = box.querySelector(".lu-rooms");
  if (rooms) {
    const off = ctx.backend.subscribeMyLudo(user.uid, (list) => {
      const label = { lobby: "čeka igrače", active: "u toku", done: "završena" };
      rooms.innerHTML = list.length ? `<h3>Tvoje sobe</h3><ul>${list.sort((a, b) => b.updatedAt - a.updatedAt).map((r) =>
        `<li class="g-match"><div><strong>${esc(r.names.join(", "))}</strong> <span class="g-note">${label[r.status] || ""}</span></div><div class="g-match-btns"><a class="btn btn-small" href="#/igre/ludo/${r.id}">Otvori</a></div></li>`).join("")}</ul>` : "";
    });
    helpers.onCleanup(off);
  }
  box.addEventListener("click", (e) => {
    const t = e.target.closest("[data-lu]");
    if (!t) return;
    if (t.dataset.lu === "login") ctx.login();
    else if (t.dataset.lu === "bots") mountLocal(box, Number(t.dataset.n), helpers, ctx);
    else if (t.dataset.lu === "new") { t.disabled = true; run(async () => { location.hash = `#/igre/ludo/${await ctx.backend.createLudo()}`; }).finally(() => { t.disabled = false; }); }
  });
}
