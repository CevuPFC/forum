// Četovi: privatne poruke i grupe. Poruke se brišu posle 7 dana.
// Ovaj modul crta spisak četova (#/cet) i jedan čet (#/cet/<id>). Podatke daje db.js preko ctx.backend.

import { reactionsHtml } from "./reactions.js";
import { shrinkImage } from "./img.js";
import { pickSticker, stkHtml, stkLabel, STK_ONLY } from "./stickers.js";
import { phoneIcon, camIcon } from "./call.js";
import { micIcon, voiceHtml, voicePlayer, startRecording, fmtTime, VOICE_MAX_CHARS } from "./voice.js";
const SEEN_KEY = "glas.chat.seen.v1";
const HIDDEN_KEY = "glas.chat.hidden.v1";
export const CHAT_DAYS = 7;

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function read(key) {
  try { return JSON.parse(localStorage.getItem(key)) || {}; } catch { return {}; }
}
function write(key, v) {
  try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* privatni režim */ }
}

export function markChatSeen(uid, cid, ms) {
  const all = read(SEEN_KEY);
  const mine = (all[uid] = all[uid] || {});
  if ((mine[cid] || 0) >= ms) return;
  mine[cid] = ms;
  write(SEEN_KEY, all);
}

function hideChat(uid, cid) {
  const all = read(HIDDEN_KEY);
  (all[uid] = all[uid] || {})[cid] = Date.now();
  write(HIDDEN_KEY, all);
}

// Čet je sakriven dok neko ne pošalje novu poruku. Prazan privatni čet vidi samo onaj ko ga je otvorio.
export function visibleChats(chats, uid, blocks = []) {
  const hidden = read(HIDDEN_KEY)[uid] || {};
  const blocked = new Set(blocks.map((b) => b.id));
  return chats
    .filter((c) => !(hidden[c.id] && c.lastAt <= hidden[c.id]))
    .filter((c) => c.type === "group" || !blocked.has(String(dmOther(c, uid)).toLowerCase()))
    .filter((c) => c.type === "group" || c.lastBy || c.createdBy === uid)
    .sort((a, b) => b.lastAt - a.lastAt);
}

export function chatUnread(chats, user, blocks = []) {
  if (!user) return 0;
  const seen = read(SEEN_KEY)[user.uid] || {};
  return visibleChats(chats, user.uid, blocks).filter((c) => c.lastBy && c.lastBy !== user.username && c.lastAt > (seen[c.id] || 0)).length;
}

const dmOther = (c, uid) => c.memberNames[c.members.indexOf(uid) === 0 ? 1 : 0] || "";
export const chatTitle = (c, uid) => (c.type === "group" ? c.name : c.memberNames[c.members.indexOf(uid) === 0 ? 1 : 0] || "Čet");

const blocksOf = (ctx) => (ctx.blocks ? ctx.blocks() : []);
const isBlockedName = (ctx, name) => {
  const n = String(name || "").trim().replace(/^@/, "").toLowerCase();
  return blocksOf(ctx).some((b) => b.id === n);
};

// Dugmići sa imenima prijatelja (preskače imena iz skip). Klik obrađuje roditelj preko [data-friend].
const friendChips = (friends, skip = [], picked = []) => {
  const items = (friends || []).filter((f) => !skip.includes(f.id));
  return items.length
    ? `<div class="f-chips" role="group" aria-label="Prijatelji">${items.map((f) =>
      `<button type="button" class="f-chip${picked.includes(f.id) ? " on" : ""}" data-friend="${esc(f.name)}">${esc(f.name)}</button>`).join("")}</div>`
    : "";
};

let cleanups = [];
export function unmountChat() {
  for (const f of cleanups.splice(0)) { try { f(); } catch { /* ignoriši */ } }
}
const onCleanup = (f) => cleanups.push(f);

const timeOf = (ms) => new Date(ms).toLocaleTimeString("sr-Latn-RS", { hour: "2-digit", minute: "2-digit" });
function dayLabel(ms) {
  const d = new Date(ms), t = new Date();
  const sod = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((sod(t) - sod(d)) / 864e5);
  if (diff === 0) return "Danas";
  if (diff === 1) return "Juče";
  return d.toLocaleDateString("sr-Latn-RS", { day: "numeric", month: "long" });
}

export function mountChat(root, ctx, chatId) {
  unmountChat();
  const user = ctx.user();
  root.innerHTML = `<div class="g-wrap c-wrap"></div>`;
  const box = root.firstChild;
  if (!user) {
    box.innerHTML = `<h1 class="g-title">Četovi</h1>
      <p class="g-sub">Za privatne poruke i grupe moraš da budeš prijavljen.</p>
      <button type="button" class="btn btn-primary" data-act="login">Prijavi se</button>`;
    box.addEventListener("click", (e) => { if (e.target.closest('[data-act="login"]')) ctx.login(); });
    return;
  }
  if (chatId) conversation(box, ctx, user, chatId); else list(box, ctx, user);
}

/* -------------------------------- spisak -------------------------------- */

function list(box, ctx, user) {
  box.innerHTML = `
    <h1 class="g-title"><span aria-hidden="true">💬</span> Četovi</h1>
    <p class="g-sub">Privatne poruke i grupe. Poruke se brišu posle ${CHAT_DAYS} dana. <a href="#/ljudi">Nađi korisnike</a></p>
    <form class="g-invite" data-cform="dm" autocomplete="off">
      <input name="username" type="text" placeholder="Korisničko ime" maxlength="20" required aria-label="Korisničko ime" autocapitalize="off" spellcheck="false">
      <button type="submit" class="btn btn-primary">Pošalji poruku</button>
    </form>
    <div class="f-slot" data-slot="dm"></div>
    <details class="c-newgroup">
      <summary>+ Nova grupa</summary>
      <form class="c-groupform" data-cform="group" autocomplete="off">
        <input name="name" type="text" placeholder="Naziv grupe" minlength="2" maxlength="30" required aria-label="Naziv grupe">
        <input name="usernames" type="text" placeholder="Članovi (korisnička imena razdvojena zarezom)" aria-label="Članovi grupe" autocapitalize="off" spellcheck="false">
        <div class="f-slot" data-slot="group"></div>
        <button type="submit" class="btn btn-primary">Napravi grupu</button>
      </form>
    </details>
    <ul class="c-list" aria-label="Tvoji četovi"></ul>
    <div class="c-blocked-slot"></div>`;
  const ul = box.querySelector(".c-list");

  function draw() {
    const seen = read(SEEN_KEY)[user.uid] || {};
    const chats = visibleChats(ctx.chats(), user.uid, blocksOf(ctx));
    ctx.loadPhotos(chats.filter((c) => c.type !== "group").map((c) => chatTitle(c, user.uid)), draw);
    ul.innerHTML = chats.length
      ? chats.map((c) => {
        const unread = c.lastBy && c.lastBy !== user.username && c.lastAt > (seen[c.id] || 0);
        const title = chatTitle(c, user.uid);
        const preview = c.lastBy ? `${c.type === "group" || c.lastBy === user.username ? esc(c.lastBy) + ": " : ""}${esc(stkLabel(c.lastText))}` : "Još nema poruka";
        return `<li><a class="c-row${unread ? " unread" : ""}" href="#/cet/${esc(c.id)}">
          <span class="c-ava" aria-hidden="true">${c.type === "group" ? "👥" : ctx.photo(title) ? `<img src="${esc(ctx.photo(title))}" alt="">` : esc(title.slice(0, 1).toUpperCase())}</span>
          <span class="c-row-main"><strong>${esc(title)}</strong><span class="c-prev">${preview}</span></span>
          <span class="c-row-end">${(ctx.muted ? ctx.muted() : []).includes(c.id) ? `<i class="c-mute" aria-label="utišano">🔕</i>` : ""}${c.lastBy ? `<time>${timeOf(c.lastAt)}</time>` : ""}${unread ? `<i class="c-dot" aria-label="nepročitano"></i>` : ""}</span>
        </a></li>`;
      }).join("")
      : `<li class="c-empty">Još nemaš četova. Upiši korisničko ime i pošalji prvu poruku.</li>`;
  }

  const run = async (fn) => {
    try { await fn(); } catch (e) { ctx.toast(e.message || "Nešto nije uspelo."); }
  };

  // Prijatelji: u formi za poruku klik odmah otvara čet, u formi za grupu dodaje ili skida ime iz polja.
  const namesIn = () => box.querySelector('input[name="usernames"]').value.split(/[\s,;]+/).filter(Boolean);
  function drawFriends() {
    const friends = ctx.friends ? ctx.friends() : [];
    const dm = box.querySelector('[data-slot="dm"]');
    const grp = box.querySelector('[data-slot="group"]');
    const hint = friends.length ? `<p class="g-note f-hint">Tvoji prijatelji</p>` : "";
    dm.innerHTML = hint + friendChips(friends);
    grp.innerHTML = friendChips(friends, [], namesIn().map((n) => n.toLowerCase()));
    const blocks = blocksOf(ctx);
    box.querySelector(".c-blocked-slot").innerHTML = blocks.length
      ? `<details class="c-blocked"><summary>Blokirani korisnici (${blocks.length})</summary>
          <ul>${blocks.map((b) => `<li><span>${esc(b.name)}</span><button type="button" class="btn btn-small" data-unblock="${esc(b.name)}">Odblokiraj</button></li>`).join("")}</ul></details>`
      : "";
  }
  box.addEventListener("click", (e) => {
    const ub = e.target.closest("[data-unblock]");
    if (ub) { ub.disabled = true; run(() => ctx.backend.unblockUser(ub.dataset.unblock)); return; }
    const b = e.target.closest("[data-friend]");
    if (!b) return;
    const name = b.dataset.friend;
    if (b.closest('[data-slot="dm"]')) {
      run(async () => { location.hash = `#/cet/${await ctx.backend.openDm(name)}`; });
    } else {
      const input = box.querySelector('input[name="usernames"]');
      const cur = namesIn();
      const i = cur.findIndex((n) => n.toLowerCase() === name.toLowerCase());
      if (i >= 0) cur.splice(i, 1); else cur.push(name);
      input.value = cur.join(", ");
      drawFriends();
    }
  });
  box.querySelector('input[name="usernames"]').addEventListener("input", drawFriends);
  if (ctx.onFriends) onCleanup(ctx.onFriends(drawFriends));
  drawFriends();

  box.addEventListener("submit", (e) => {
    e.preventDefault();
    const f = e.target;
    const btn = f.querySelector('button[type="submit"]');
    btn.disabled = true;
    run(async () => {
      if (f.dataset.cform === "dm") {
        if (isBlockedName(ctx, f.username.value)) throw new Error("Blokirao si tog korisnika. Odblokiraj ga u listi blokiranih ispod.");
        const id = await ctx.backend.openDm(f.username.value);
        location.hash = `#/cet/${id}`;
      } else {
        const names = f.usernames.value.split(/[\s,;]+/).filter(Boolean);
        const r = await ctx.backend.createGroup({ name: f.name.value, usernames: names });
        if (r.failed.length) ctx.toast(`Grupa je napravljena, ali nisu dodati: ${r.failed.join("; ")}`);
        location.hash = `#/cet/${r.id}`;
      }
    }).finally(() => { btn.disabled = false; });
  });
  onCleanup(ctx.onChats(draw));
  draw();
}

/* -------------------------------- jedan čet ------------------------------- */

function conversation(box, ctx, user, cid) {
  let chat = null;
  let msgs = [];
  let pendingVoice = null;
  let rec = null;
  let recTimer = 0;
  const player = voicePlayer(box, (id) => (id === "pending" ? pendingVoice && pendingVoice.data : (msgs.find((m) => m.id === id) || {}).voice));
  let unsub = null;
  let waited = false;
  let pendingReport = "";
  let confirmLeave = false;
  let confirmBlock = false;
  let addOpen = false;
  let menuOpen = false;
  let selId = "";
  let reactOpen = ""; // poruka čiji je izbor reakcija otvoren
  let replyTo = null; // { id, name, text } poruka na koju trenutno odgovaraš
  let headSig = "";
  let lvlAsked = false;

  box.innerHTML = `
    <div class="c-top"><a class="g-back" href="#/cet" aria-label="Nazad na četove">←<span class="c-back-t"> Četovi</span></a>
    <div class="c-head"></div></div>
    <div class="c-body"><p class="g-note">Učitavam…</p></div>`;
  // Na telefonu je čet preko celog ekrana (bez donje trake), i prati visinu ekrana kad se otvori tastatura.
  box.classList.add("c-conv");
  document.body.classList.add("in-chat");
  const vv = window.visualViewport;
  const fit = () => {
    const el = box.querySelector(".c-msgs");
    const atEnd = el && el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    const vt = vv ? vv.offsetTop : 0;
    if (vv) box.style.setProperty("--vvh", vv.height + "px");
    box.style.setProperty("--vvt", vt + "px");
    // Ako je neki roditelj (npr. #main sa transform-om) pomerio čet koji je "fixed", vrati ga na vrh ekrana.
    // Samo kad tastatura nije otvorena: na iPhone-u se uz tastaturu pomera i vidljivi deo ekrana, pa tada ne dirati.
    if (vt < 1 && getComputedStyle(box).position === "fixed") {
      const d = box.getBoundingClientRect().top;
      if (Math.abs(d) > 1) box.style.setProperty("--vvt", -d + "px");
    }
    if (atEnd && el) el.scrollTop = el.scrollHeight;
  };
  if (vv) { vv.addEventListener("resize", fit); vv.addEventListener("scroll", fit); }
  addEventListener("resize", fit);
  fit();
  const fitTimers = [60, 250, 700, 1800].map((t) => setTimeout(fit, t)); // posle prelaza i animacija
  onCleanup(() => {
    if (rec) rec.cancel();
    clearInterval(recTimer);
    player.stop();
    document.body.classList.remove("in-chat");
    fitTimers.forEach(clearTimeout);
    removeEventListener("resize", fit);
    if (vv) { vv.removeEventListener("resize", fit); vv.removeEventListener("scroll", fit); }
  });
  const head = box.querySelector(".c-head");
  const body = box.querySelector(".c-body");

  if (ctx.calls) onCleanup(ctx.calls.on(() => { if (chat) renderHead(); }));
  const timer = setTimeout(() => { waited = true; sync(); }, 2500);
  onCleanup(() => { clearTimeout(timer); if (unsub) unsub(); });

  const run = async (fn) => {
    try { await fn(); } catch (e) { ctx.toast(e.message || "Nešto nije uspelo."); }
  };

  function markSeen() {
    if (!chat) return;
    markChatSeen(user.uid, cid, Math.max(Date.now(), chat.lastAt));
    if (ctx.refresh) ctx.refresh();
  }

  const muted = () => (ctx.muted ? ctx.muted() : []).includes(cid);

  // dugmad za poziv; kad poziv u ovom četu već traje, umesto njih "Pridruži se"
  function callBtns() {
    const k = ctx.calls;
    if (!k || !chat) return "";
    const live = k.ongoing(cid);
    if (live) return `<button type="button" class="c-join" data-act="call-join">${live.kind === "video" ? camIcon : phoneIcon}<span>Pridruži se</span></button>`;
    if (k.active()) return "";
    return `<button type="button" class="c-call" data-act="call-a" aria-label="Pozovi glasom">${phoneIcon}</button><button type="button" class="c-call" data-act="call-v" aria-label="Video poziv">${camIcon}</button>`;
  }

  function renderHead() {
    if (!chat) { head.innerHTML = ""; return; }
    const title = chatTitle(chat, user.uid);
    const isGroup = chat.type === "group";
    if (isGroup && !lvlAsked && ctx.loadLevels) { lvlAsked = true; ctx.loadLevels(chat.memberNames, renderMsgs); }
    head.innerHTML = `
      <div class="c-head-main">
        <h1 class="g-title">${isGroup ? "👥 " : ""}${esc(title)}</h1>
        ${isGroup ? `<p class="g-note">${chat.memberNames.map(esc).join(", ")}</p>` : ""}
      </div>
      ${callBtns()}
      <button type="button" class="c-more" data-act="menu" aria-label="Opcije" aria-expanded="${menuOpen || confirmLeave || confirmBlock || addOpen}">⋯</button>
      <div class="c-actions${menuOpen || confirmLeave || confirmBlock || addOpen ? " open" : ""}">
        <button type="button" class="btn btn-small ghost" data-act="mute" aria-pressed="${muted()}">${muted() ? "🔔 Uključi obaveštenja" : "🔕 Utišaj"}</button>
        ${isGroup ? `<button type="button" class="btn btn-small ghost" data-act="add">Dodaj člana</button>
          ${confirmLeave
            ? `<button type="button" class="btn btn-small btn-danger" data-act="leave-yes">Da, napusti</button><button type="button" class="btn btn-small ghost" data-act="leave-no">Ne</button>`
            : `<button type="button" class="btn btn-small ghost" data-act="leave">Napusti grupu</button>`}`
          : `<button type="button" class="btn btn-small ghost" data-act="hide">Sakrij čet</button>
          ${confirmBlock
            ? `<button type="button" class="btn btn-small btn-danger" data-act="block-yes">Da, blokiraj</button><button type="button" class="btn btn-small ghost" data-act="block-no">Ne</button>`
            : `<button type="button" class="btn btn-small ghost" data-act="block">Blokiraj</button>`}`}
      </div>
      ${addOpen ? `<form class="g-invite c-add" data-cform="add" autocomplete="off">
        <input name="username" type="text" placeholder="Korisničko ime" maxlength="20" required aria-label="Korisničko ime novog člana" autocapitalize="off" spellcheck="false">
        <button type="submit" class="btn btn-primary">Dodaj</button></form>
        ${friendChips(ctx.friends ? ctx.friends() : [], chat.memberNames.map((n) => n.toLowerCase()))}` : ""}`;
  }

  function msgHtml() {
    const blocked = new Set(blocksOf(ctx).map((b) => b.id));
    const live = msgs.filter((m) => m.expiresAt > Date.now() && !blocked.has(String(m.authorName).toLowerCase()));
    if (!live.length) return `<p class="c-empty">Još nema poruka. Napiši prvu. Poruke se brišu posle ${CHAT_DAYS} dana.</p>`;
    let out = "";
    let lastDay = "";
    let lastAuthor = "";
    for (const m of live) {
      const day = dayLabel(m.createdAt);
      if (day !== lastDay) { out += `<div class="c-day"><span>${day}</span></div>`; lastDay = day; lastAuthor = ""; }
      const mine = m.authorId === user.uid;
      const showName = chat.type === "group" && !mine && lastAuthor !== m.authorId;
      lastAuthor = m.authorId;
      out += `<div class="c-msg ${mine ? "mine" : "theirs"}${selId === m.id || pendingReport === m.id ? " sel" : ""}" data-id="${esc(m.id)}">
        ${showName ? `<span class="c-author">${esc(m.authorName)}${ctx.mark ? ctx.mark(m.authorName) : ""}</span>` : ""}
        ${m.replyTo ? `<div class="c-replied">↪ Odgovor na ${esc(m.replyTo.name)}</div><div class="c-quote" data-quote="${esc(m.replyTo.id || "")}">${esc(m.replyTo.text)}</div>` : ""}
        ${m.img ? `<button type="button" class="c-img-btn" data-act="img-open" aria-label="Otvori sliku"><img class="c-img" src="${esc(m.img)}" alt="Slika" loading="lazy"></button>` : ""}
        ${m.voice ? voiceHtml(m.id, m.vdur) : ""}
        ${m.text ? (STK_ONLY.test(m.text) ? `<div class="c-sticker">${stkHtml(m.text.match(STK_ONLY)[1])}</div>` : `<div class="c-bubble">${ctx.format(m.text)}</div>`) : ""}
        ${reactionsHtml(m.reactions, user.uid, m.id, reactOpen === m.id, "data-act", false)}
        <div class="c-meta"><time>${timeOf(m.createdAt)}</time><button type="button" class="c-link" data-act="react-open" data-id="${esc(m.id)}">☺</button><button type="button" class="c-link" data-act="reply" data-id="${esc(m.id)}">Odgovori</button>${mine
          ? `<button type="button" class="c-link" data-act="del" data-id="${esc(m.id)}">Obriši</button>`
          : pendingReport === m.id
            ? `<button type="button" class="c-link danger" data-act="report-yes" data-id="${esc(m.id)}">Potvrdi prijavu</button><button type="button" class="c-link" data-act="report-no">Ne</button>`
            : `<button type="button" class="c-link" data-act="report" data-id="${esc(m.id)}">Prijavi</button>`}</div>
      </div>`;
    }
    return out;
  }

  // slika koja čeka slanje (već smanjena, vidi img.js)
  let pendingImg = "";
  function renderImgBar() {
    const bar = body.querySelector(".c-imgbar");
    if (!bar) return;
    bar.hidden = !pendingImg;
    bar.innerHTML = pendingImg ? `<img src="${esc(pendingImg)}" alt="Slika za slanje"><button type="button" data-act="img-x" aria-label="Ukloni sliku">✕</button>` : "";
    syncSend();
  }

  // Glasovna poruka (voice.js): snimak koji čeka slanje i plejer. Dugme za slanje se pojavi tek kad ima šta da se pošalje, a do tada je tu dugme za snimanje.
  function syncSend() {
    const f = body.querySelector("form.c-send");
    if (f) f.classList.toggle("has-content", !!(f.text.value.trim() || pendingImg || pendingVoice));
  }
  function renderVoiceBar() {
    const bar = body.querySelector(".c-voicebar");
    if (!bar) return;
    bar.hidden = !pendingVoice;
    bar.innerHTML = pendingVoice ? `${voiceHtml("pending", pendingVoice.dur)}<button type="button" data-act="voice-x" aria-label="Ukloni snimak">✕</button>` : "";
    syncSend();
  }
  function setRecUi(on) {
    const f = body.querySelector("form.c-send");
    if (!f) return;
    f.classList.toggle("recording", on);
    f.querySelector(".c-rec").hidden = !on;
  }
  async function startRec() {
    if (rec) return;
    player.stop();
    let userCancel = false;
    try {
      const levels = Array(18).fill(0);
      let last = 0;
      const r = await startRecording((l) => {
        const n = performance.now();
        if (n - last < 70) return;
        last = n;
        levels.push(l); levels.shift();
        body.querySelectorAll(".c-rec-bars i").forEach((b, i) => { b.style.height = 10 + levels[i] * 90 + "%"; });
      });
      rec = r;
      const orig = r.cancel;
      r.cancel = () => { userCancel = true; orig(); };
      const t0 = Date.now();
      setRecUi(true);
      const tt = body.querySelector(".c-rec-time");
      tt.textContent = "0:00";
      recTimer = setInterval(() => { tt.textContent = fmtTime((Date.now() - t0) / 1000); }, 250);
      r.done.then((res) => {
        clearInterval(recTimer);
        rec = null;
        setRecUi(false);
        if (res && res.data.length > VOICE_MAX_CHARS) ctx.toast("Snimak je predugačak.");
        else if (res) { pendingVoice = res; renderVoiceBar(); if (res.auto) ctx.toast("Snimak je stigao do najduže dozvoljene dužine."); }
        else if (!userCancel) ctx.toast("Snimak je prekratak.");
      });
    } catch (e) { ctx.toast(e.message || "Snimanje nije uspelo."); }
  }

  function setReply(m) {
    replyTo = m ? { id: m.id || "", name: m.authorName || m.name, text: stkLabel(String(m.text || (m.img ? "📷 Slika" : m.voice ? "Glasovna poruka" : ""))).replace(/\s+/g, " ").slice(0, 100) } : null;
    selId = "";
    const bar = body.querySelector(".c-replybar");
    if (!bar) return;
    bar.hidden = !replyTo;
    bar.innerHTML = replyTo ? `<span>Odgovaraš na <b>${esc(replyTo.name)}</b>: ${esc(replyTo.text)}</span><button type="button" data-act="reply-x" aria-label="Otkaži odgovor">✕</button>` : "";
    renderMsgs();
    if (replyTo) body.querySelector("textarea").focus();
  }

  // prevlačenje poruke udesno = odgovor (kao u drugim aplikacijama za poruke)
  let sw = null;
  box.addEventListener("touchstart", (e) => {
    const m = e.target.closest(".c-msg");
    sw = m && e.touches.length === 1 ? { id: m.dataset.id, x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
  }, { passive: true });
  box.addEventListener("touchend", (e) => {
    if (!sw) return;
    const t = e.changedTouches[0], dx = t.clientX - sw.x, dy = Math.abs(t.clientY - sw.y);
    const m = msgs.find((x) => x.id === sw.id);
    sw = null;
    if (dx > 60 && dy < 30 && m) setReply(m);
  }, { passive: true });

  function renderMsgs() {
    const el = body.querySelector(".c-msgs");
    if (!el) return;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    const lastMine = msgs.length && msgs[msgs.length - 1].authorId === user.uid;
    el.innerHTML = msgHtml();
    if (nearBottom || lastMine || !el.dataset.scrolled) { el.scrollTop = el.scrollHeight; el.dataset.scrolled = "1"; }
    player.repaint();
  }

  function buildBody() {
    body.innerHTML = `
      <div class="c-msgs" role="log" aria-live="polite" aria-label="Poruke"></div>
      <div class="c-replybar" hidden></div>
      <div class="c-imgbar" hidden></div>
      <div class="c-voicebar" hidden></div>
      <form class="c-send" data-cform="send" autocomplete="off">
        <button type="button" class="c-attach" data-act="pick-img" aria-label="Dodaj sliku"><svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4.5" width="18" height="15" rx="3"/><circle cx="8.5" cy="9.5" r="1.6"/><path d="M4 17.5l4.6-4.6a1.5 1.5 0 0 1 2.1 0l2.3 2.3 2.2-2.2a1.5 1.5 0 0 1 2.1 0L21 16"/></svg></button>
        <button type="button" class="c-attach c-cam" data-act="pick-cam" aria-label="Slikaj"><svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h1.2a1 1 0 0 0 .8-.4l.9-1.2a1 1 0 0 1 .8-.4h3.6a1 1 0 0 1 .8.4l.9 1.2a1 1 0 0 0 .8.4h1.2A2.5 2.5 0 0 1 20 8.5v8a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 16.5z"/><circle cx="12" cy="12.5" r="3.4"/></svg></button>
        <button type="button" class="c-attach" data-act="pick-stk" aria-label="Sličice"><svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 12.5V7a3 3 0 0 0-3-3H7a3 3 0 0 0-3 3v10a3 3 0 0 0 3 3h5.5z"/><path d="M20 12.5c-4 0-7.5 3.5-7.5 7.5"/><circle cx="9" cy="10" r="1" fill="currentColor"/><circle cx="14.5" cy="10" r="1" fill="currentColor"/></svg></button>
        <input type="file" name="file" accept="image/*" hidden>
        <input type="file" name="shot" accept="image/*" capture="environment" hidden>
        <textarea name="text" rows="1" maxlength="1000" placeholder="Napiši poruku…" aria-label="Poruka"></textarea>
        <button type="button" class="c-mic" data-act="rec" aria-label="Snimi glasovnu poruku">${micIcon}</button>
        <div class="c-rec" hidden>
          <button type="button" class="c-rec-x" data-act="rec-x" aria-label="Otkaži snimanje"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
          <span class="c-rec-dot" aria-hidden="true"></span><span class="c-rec-time" aria-live="off">0:00</span>
          <span class="c-rec-bars" aria-hidden="true">${"<i></i>".repeat(18)}</span>
          <button type="button" class="c-rec-stop" data-act="rec-stop" aria-label="Završi snimanje"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2.5" fill="currentColor"/></svg></button>
        </div>
        <button type="submit" class="btn btn-primary" aria-label="Pošalji"><span class="c-send-t">Pošalji</span>
          <svg class="c-send-i" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M3 20.5v-6.7l9-1.8-9-1.8V3.5L21.5 12z" fill="currentColor"/></svg></button>
      </form>
      <p class="g-note">Poruke se brišu posle ${CHAT_DAYS} dana.</p>`;
    const ta = body.querySelector("textarea");
    ta.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); body.querySelector("form").requestSubmit(); }
    });
    ta.addEventListener("input", () => { ta.style.height = "auto"; ta.style.height = Math.min(ta.scrollHeight, 120) + "px"; ta.style.overflowY = ta.scrollHeight > 120 ? "auto" : "hidden"; syncSend(); });
    if (!window.MediaRecorder || !navigator.mediaDevices) body.querySelector(".c-mic").hidden = true;
    syncSend();
    if (!matchMedia("(pointer: coarse)").matches) ta.focus(); // na telefonu tastatura ne iskače sama
  }

  function sync() {
    chat = ctx.chats().find((c) => c.id === cid) || null;
    if (!chat) {
      if (unsub) { unsub(); unsub = null; }
      head.innerHTML = "";
      body.innerHTML = waited
        ? `<p class="g-status">Čet ne postoji ili više nisi u njemu.</p><a class="btn" href="#/cet">Nazad na četove</a>`
        : `<p class="g-note">Učitavam…</p>`;
      return;
    }
    const sig = JSON.stringify([chat.name, chat.memberNames]);
    if (sig !== headSig) { headSig = sig; renderHead(); }
    if (!body.querySelector(".c-msgs")) buildBody();
    if (!unsub) {
      let first = true;
      unsub = ctx.backend.subscribeMessages(cid, (list) => {
        msgs = list;
        renderMsgs();
        markSeen();
        if (first) { first = false; ctx.backend.cleanupMessages(cid); }
      }, () => {
        const el = body.querySelector(".c-msgs");
        if (el) el.innerHTML = `<p class="c-empty">Poruke se ne učitavaju. Proveri da li su najnovija pravila objavljena u Firebase konzoli.</p>`;
      });
    }
    markSeen();
  }

  box.addEventListener("submit", (e) => {
    e.preventDefault();
    const f = e.target;
    if (f.dataset.cform === "send") {
      const text = f.text.value;
      const img = pendingImg;
      const voice = pendingVoice;
      if (!text.trim() && !img && !voice) return;
      f.text.value = "";
      f.text.style.height = "auto";
      pendingImg = "";
      pendingVoice = null;
      player.stop();
      renderImgBar();
      renderVoiceBar();
      run(async () => {
        const r = replyTo && { name: replyTo.name, text: replyTo.text };
        setReply(null);
        try { await ctx.backend.sendMessage(cid, text, r, img, voice); } catch (err) { f.text.value = text; pendingImg = img; pendingVoice = voice; renderImgBar(); renderVoiceBar(); if (r) setReply({ ...r, id: "" }); throw err; }
      });
    } else if (f.dataset.cform === "add") {
      run(async () => {
        await ctx.backend.addGroupMember(cid, f.username.value);
        addOpen = false;
        ctx.toast("Član je dodat.");
      });
    }
  });

  box.addEventListener("change", (e) => {
    const input = e.target;
    if (!input || input.type !== "file" || !input.files || !input.files[0]) return;
    const file = input.files[0];
    input.value = "";
    run(async () => { pendingImg = await shrinkImage(file); renderImgBar(); });
  });

  box.addEventListener("click", (e) => {
    const fr = e.target.closest("[data-friend]");
    if (fr) {
      // klik na prijatelja u formi "Dodaj člana" upisuje ime u polje
      const i = head.querySelector('input[name="username"]');
      if (i) { i.value = fr.dataset.friend; i.focus(); }
      return;
    }
    const t = e.target.closest("button[data-act]");
    if (!t) {
      // dodir na poruku otkriva „Prijavi“ / „Obriši“ (na telefonu su sakriveni da čet bude čist)
      const m = e.target.closest(".c-msg");
      if (m && !e.target.closest("a")) { selId = selId === m.dataset.id ? "" : m.dataset.id; renderMsgs(); }
      return;
    }
    const act = t.dataset.act;
    if (act === "menu") { menuOpen = !menuOpen; renderHead(); }
    else if (act === "call-a" || act === "call-v") run(() => ctx.calls.start(chat, act === "call-v" ? "video" : "audio"));
    else if (act === "call-join") run(() => ctx.calls.join(ctx.calls.ongoing(cid)));
    else if (act === "mute") run(() => ctx.setMuted(cid, !muted()));
    else if (act === "pick-cam") { const i = body.querySelector("input[name=shot]"); if (i) i.click(); }
    else if (act === "pick-stk") {
      pickSticker(user, ctx.toast).then((sid) => {
        if (!sid) return;
        run(async () => {
          const r = replyTo && { name: replyTo.name, text: replyTo.text };
          setReply(null);
          try { await ctx.backend.sendMessage(cid, `[st:${sid}]`, r, ""); } catch (err) { if (r) setReply({ ...r, id: "" }); throw err; }
        });
      });
    }
    else if (act === "pick-img") { const i = body.querySelector("input[type=file]"); if (i) i.click(); }
    else if (act === "img-x") { pendingImg = ""; renderImgBar(); }
    else if (act === "rec") startRec();
    else if (act === "rec-x") { if (rec) rec.cancel(); }
    else if (act === "rec-stop") { if (rec) rec.stop(); }
    else if (act === "voice-x") { player.stop(); pendingVoice = null; renderVoiceBar(); }
    else if (act === "v-play") { const v = t.closest(".c-voice"); if (v) player.toggle(v.dataset.vid); }
    else if (act === "v-seek") {
      const v = t.closest(".c-voice");
      const r = t.getBoundingClientRect();
      if (v && r.width) player.seek(v.dataset.vid, Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)));
    }
    else if (act === "img-open") {
      const o = document.createElement("div");
      o.className = "c-lightbox";
      o.innerHTML = `<img src="${esc(t.querySelector("img").getAttribute("src"))}" alt="Slika">`;
      o.addEventListener("click", () => o.remove());
      addEventListener("hashchange", () => o.remove(), { once: true });
      document.body.appendChild(o);
    }
    else if (act === "add") { addOpen = !addOpen; renderHead(); const i = head.querySelector("input"); if (i) i.focus(); }
    else if (act === "leave") { confirmLeave = true; renderHead(); }
    else if (act === "leave-no") { confirmLeave = false; renderHead(); }
    else if (act === "leave-yes") run(async () => { await ctx.backend.leaveChat(cid); location.hash = "#/cet"; });
    else if (act === "block") { confirmBlock = true; renderHead(); }
    else if (act === "block-no") { confirmBlock = false; renderHead(); }
    else if (act === "block-yes") run(async () => {
      await ctx.backend.blockUser(dmOther(chat, user.uid), blocksOf(ctx).length);
      ctx.toast("Korisnik je blokiran.");
      location.hash = "#/cet";
    });
    else if (act === "hide") { hideChat(user.uid, cid); if (ctx.refresh) ctx.refresh(); location.hash = "#/cet"; }
    else if (act === "del") run(() => ctx.backend.deleteMessage(cid, t.dataset.id));
    else if (act === "react-open") { reactOpen = reactOpen === t.dataset.id ? "" : t.dataset.id; renderMsgs(); }
    else if (act === "react") {
      const m = msgs.find((x) => x.id === t.dataset.id);
      const v = t.dataset.value;
      reactOpen = "";
      renderMsgs();
      if (m) run(() => ctx.backend.reactMessage(cid, m.id, m.reactions && m.reactions[user.uid] === v ? "" : v));
    }
    else if (act === "reply") { const m = msgs.find((x) => x.id === t.dataset.id); if (m) setReply(m); }
    else if (act === "reply-x") setReply(null);
    else if (act === "report") { pendingReport = t.dataset.id; renderMsgs(); }
    else if (act === "report-no") { pendingReport = ""; renderMsgs(); }
    else if (act === "report-yes") {
      const m = msgs.find((x) => x.id === t.dataset.id);
      pendingReport = "";
      renderMsgs();
      if (!m) return;
      run(async () => {
        await ctx.backend.report({
          targetType: "message", targetId: m.id, postId: cid, reason: "Neprimerena poruka u četu",
          snippet: `${m.authorName}: ${m.text || (m.voice ? "Glasovna poruka" : "📷 Slika")}`.slice(0, 200),
        });
        ctx.toast("Prijavljeno. Moderator će pregledati.");
      });
    }
  });

  onCleanup(ctx.onChats(sync));
  if (ctx.onFriends) onCleanup(ctx.onFriends(() => { renderMsgs(); if (addOpen) renderHead(); }));
  sync();
}
