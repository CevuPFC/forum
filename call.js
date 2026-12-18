// Pozivi (glas i video) preko WebRTC. Svako je povezan sa svakim, pa u pozivu može najviše 4 osobe.
// Signali (ponuda, odgovor, ICE) putuju kroz Firestore (db.js: calls/{id}/signals). Ovaj modul crta ekran poziva i zvonjenje.
import { fmtTime } from "./voice.js";

const MAX = 4;
const RING_MS = 45000; // toliko zvoni; i toliko čeka pozivalac da se iko javi
const LIVE_MS = 60000; // poziv bez otkucaja (beat) duže od ovoga smatramo mrtvim
const STUN = [{ urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] }];

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const ico = (d, extra = "") => `<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" ${extra}>${d}</svg>`;

// svoje ikonice (bez emodžija)
export const phoneIcon = ico('<path d="M5 4h3.5l1.8 4.6-2.2 1.4a11 11 0 0 0 5.9 5.9l1.4-2.2L20 15.5V19a2 2 0 0 1-2 2A15 15 0 0 1 3 6a2 2 0 0 1 2-2z" fill="currentColor" stroke="none"/><path d="M15 4.5a5.5 5.5 0 0 1 4.5 4.5M15 8a2.5 2.5 0 0 1 1.5 1.5"/>');
export const camIcon = ico('<rect x="2.5" y="6" width="13" height="12" rx="3" fill="currentColor" stroke="none"/><path d="M15.5 10.5 21 7.5v9l-5.500-3z" fill="currentColor" stroke="none"/>');
const micOn = ico('<rect x="9" y="3" width="6" height="11" rx="3" fill="currentColor" stroke="none"/><path d="M6 11.5a6 6 0 0 0 12 0M12 18v3"/>');
const micOff = ico('<rect x="9" y="3" width="6" height="11" rx="3" fill="currentColor" stroke="none"/><path d="M6 11.5a6 6 0 0 0 12 0M12 18v3M4 4l16 16"/>');
const camOff = ico('<rect x="2.5" y="6" width="13" height="12" rx="3" fill="currentColor" stroke="none"/><path d="M15.5 10.5 21 7.5v9l-5.500-3zM4 4l16 16"/>');
const hangIcon = ico('<path d="M3 13.5c5-4.500 13-4.500 18 0l-2 3-3.500-1.500v-2.200a11 11 0 0 0-7 0v2.200L5 16.500z" fill="currentColor" stroke="none"/>');

export const callsSupported = () => Boolean(window.RTCPeerConnection && navigator.mediaDevices && navigator.mediaDevices.getUserMedia);

export function initCalls({ backend, user, chats, toast }) {
  const listeners = new Set();
  let list = []; // pozivi u kojima sam pozvan (iz baze)
  let cur = null; // poziv u kome sam
  let ring = null; // { call, el, timer }
  const declined = new Set();
  const emit = () => listeners.forEach((f) => f());

  const me = () => user();
  const chatOf = (id) => (chats() || []).find((c) => c.id === id);
  function nameOf(call, uid) {
    if (uid === me().uid) return me().username;
    const c = chatOf(call.chatId);
    const i = c ? c.members.indexOf(uid) : -1;
    return (i >= 0 && c.memberNames[i]) || call.hostName || "?";
  }
  const isGroup = (call) => (call.members || []).length > 2;
  function titleOf(call) {
    if (isGroup(call)) return call.title || "Grupni poziv";
    return nameOf(call, (call.members || []).find((u) => u !== me().uid));
  }
  const alive = (c) => c.joined && c.joined.length && Date.now() - (c.beat || c.createdAt || Date.now()) < LIVE_MS;

  // ---------- zvonjenje ----------
  let ac = null, ringT = 0;
  function ringtone(on) {
    clearInterval(ringT);
    if (!on) return;
    const beep = () => {
      try {
        ac = ac || new AudioContext();
        const o = ac.createOscillator(), g = ac.createGain();
        o.frequency.value = 440; g.gain.value = 0.06;
        o.connect(g); g.connect(ac.destination); o.start(); o.stop(ac.currentTime + 0.35);
      } catch (_) { /* pregledač ne dozvoljava zvuk bez dodira */ }
      try { navigator.vibrate && navigator.vibrate([300, 150, 300]); } catch (_) { /* nema vibracije */ }
    };
    beep();
    ringT = setInterval(beep, 2000);
  }

  function hideRing() {
    if (!ring) return;
    clearTimeout(ring.timer);
    ring.el.remove();
    ring = null;
    ringtone(false);
  }

  function showRing(call) {
    const el = document.createElement("div");
    el.className = "call call-ring";
    el.setAttribute("role", "alertdialog");
    el.innerHTML = `<div class="call-center"><div class="call-av big">${esc(titleOf(call).slice(0, 1).toUpperCase())}</div>
      <h2>${esc(titleOf(call))}</h2>
      <p>${call.kind === "video" ? "Video poziv" : "Poziv"}${isGroup(call) ? ` od ${esc(call.hostName)}` : ""}…</p></div>
      <div class="call-bar"><button type="button" class="call-b end" data-c="decline" aria-label="Odbij">${hangIcon}</button>
      <button type="button" class="call-b ok" data-c="accept" aria-label="Javi se">${call.kind === "video" ? camIcon : phoneIcon}</button></div>`;
    el.addEventListener("click", (e) => {
      const b = e.target.closest("button[data-c]");
      if (!b) return;
      declined.add(call.id);
      hideRing();
      if (b.dataset.c === "accept") join(call);
    });
    document.body.appendChild(el);
    ring = { call, el, timer: setTimeout(() => { declined.add(call.id); hideRing(); }, RING_MS) };
    ringtone(true);
  }

  // ---------- pozivi iz baze ----------
  function onCalls(next) {
    list = next;
    const old = Date.now() - 10 * 60000;
    list.forEach((c) => { if (c.beat && c.beat < old && c.createdAt && c.createdAt < old) backend.removeCall(c.id); }); // ostaci prekinutih poziva
    const uid = me().uid;
    const incoming = cur ? null : list.find((c) => alive(c) && !c.joined.includes(uid) && !declined.has(c.id) && Date.now() - (c.createdAt || Date.now()) < RING_MS);
    if (ring && (!incoming || incoming.id !== ring.call.id)) hideRing();
    if (incoming && !ring) showRing(incoming);
    emit();
  }

  // poziv koji traje u čet-u (za dugme "Pridruži se")
  const ongoing = (chatId) => (cur ? null : list.find((c) => c.chatId === chatId && alive(c) && !c.joined.includes(me().uid)) || null);

  // ---------- mediji ----------
  async function getMedia(kind) {
    const audio = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
    try {
      return await navigator.mediaDevices.getUserMedia({ audio, video: kind === "video" ? { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 24 } } : false });
    } catch (e) {
      if (kind === "video" && e && e.name !== "NotAllowedError") {
        try { const s = await navigator.mediaDevices.getUserMedia({ audio }); toast("Kamera nije dostupna, ulaziš samo sa zvukom."); return s; } catch (e2) { e = e2; }
      }
      toast(e && e.name === "NotAllowedError" ? "Dozvoli mikrofon (i kameru) da bi zvao." : "Mikrofon ili kamera nisu dostupni.");
      return null;
    }
  }

  // ---------- veza sa jednim učesnikom ----------
  function ensurePeer(uid, initiator) {
    const pc = new RTCPeerConnection({ iceServers: cur.ice });
    const peer = { uid, pc, stream: new MediaStream(), queue: cur.early.get(uid) || [], haveRemote: false };
    cur.early.delete(uid);
    cur.peers.set(uid, peer);
    cur.local.getTracks().forEach((t) => pc.addTrack(t, cur.local));
    if (cur.kind === "video" && !cur.local.getVideoTracks().length) pc.addTransceiver("video", { direction: "recvonly" });
    pc.ontrack = (e) => { peer.stream = e.streams[0] || peer.stream; paintTile(peer); };
    pc.onicecandidate = (e) => { if (e.candidate) send(uid, "ice", JSON.stringify(e.candidate)); };
    pc.onconnectionstatechange = () => {
      const s = pc.connectionState;
      if (s === "connected") capBitrate(pc);
      if (s === "failed") toast(`Veza sa ${nameOf(cur.call, uid)} je prekinuta.`);
      paintTile(peer);
    };
    addTile(peer);
    if (initiator) {
      pc.createOffer().then((o) => pc.setLocalDescription(o)).then(() => send(uid, "offer", JSON.stringify(pc.localDescription))).catch(() => {});
    }
    return peer;
  }

  // sa više učesnika svako šalje video svima, pa ga ograničimo da telefon i mreža izdrže
  function capBitrate(pc) {
    pc.getSenders().filter((s) => s.track && s.track.kind === "video").forEach(async (s) => {
      try {
        const p = s.getParameters();
        if (!p.encodings || !p.encodings.length) p.encodings = [{}];
        p.encodings[0].maxBitrate = 500000;
        await s.setParameters(p);
      } catch (_) { /* nije podržano */ }
    });
  }

  function closePeer(uid) {
    const p = cur.peers.get(uid);
    if (!p) return;
    p.pc.ontrack = p.pc.onicecandidate = p.pc.onconnectionstatechange = null;
    p.pc.close();
    cur.peers.delete(uid);
    const t = cur.ui.querySelector(`.call-tile[data-u="${uid}"]`);
    if (t) t.remove();
    layout();
  }

  const send = (to, type, data) => cur && backend.sendSignal(cur.id, to, type, data).catch(() => {});

  async function onSignal(sig) {
    if (!cur) return;
    backend.dropSignal(cur.id, sig.id);
    const from = sig.from;
    let data;
    try { data = JSON.parse(sig.data); } catch (_) { return; }
    let peer = cur.peers.get(from);
    try {
      if (sig.type === "offer") {
        if (peer && peer.haveRemote) { closePeer(from); peer = null; } // isti čovek se vratio u poziv
        peer = peer || ensurePeer(from, false);
        await peer.pc.setRemoteDescription(data);
        peer.haveRemote = true;
        peer.queue.splice(0).forEach((c) => peer.pc.addIceCandidate(c).catch(() => {}));
        const a = await peer.pc.createAnswer();
        await peer.pc.setLocalDescription(a);
        send(from, "answer", JSON.stringify(peer.pc.localDescription));
      } else if (sig.type === "answer" && peer && !peer.haveRemote) {
        await peer.pc.setRemoteDescription(data);
        peer.haveRemote = true;
        peer.queue.splice(0).forEach((c) => peer.pc.addIceCandidate(c).catch(() => {}));
      } else if (sig.type === "ice") {
        if (!peer) cur.early.set(from, [...(cur.early.get(from) || []), data]);
        else if (peer.haveRemote) peer.pc.addIceCandidate(data).catch(() => {});
        else peer.queue.push(data);
      }
    } catch (e) { console.warn("Signal nije obrađen:", e && e.message); }
  }

  // ---------- ekran poziva ----------
  function buildUi() {
    const el = document.createElement("div");
    el.className = "call call-live";
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-label", "Poziv");
    el.innerHTML = `<div class="call-top"><span class="call-title">${esc(titleOf(cur.call))}</span><span class="call-time" aria-live="off">0:00</span></div>
      <div class="call-grid"></div>
      <div class="call-bar">
        <button type="button" class="call-b" data-c="mute" aria-pressed="false" aria-label="Utišaj mikrofon">${micOn}</button>
        ${cur.kind === "video" && cur.local.getVideoTracks().length ? `<button type="button" class="call-b" data-c="cam" aria-pressed="false" aria-label="Isključi kameru">${camIcon}</button>` : ""}
        <button type="button" class="call-b end" data-c="end" aria-label="Prekini poziv">${hangIcon}</button>
      </div>`;
    el.addEventListener("click", (e) => {
      const b = e.target.closest("button[data-c]");
      if (!b || !cur) return;
      if (b.dataset.c === "end") return end();
      if (b.dataset.c === "mute") {
        cur.muted = !cur.muted;
        cur.local.getAudioTracks().forEach((t) => { t.enabled = !cur.muted; });
        b.innerHTML = cur.muted ? micOff : micOn;
        b.setAttribute("aria-pressed", String(cur.muted));
      } else if (b.dataset.c === "cam") {
        cur.camOff = !cur.camOff;
        cur.local.getVideoTracks().forEach((t) => { t.enabled = !cur.camOff; });
        b.innerHTML = cur.camOff ? camOff : camIcon;
        b.setAttribute("aria-pressed", String(cur.camOff));
        cur.ui.querySelector(".call-tile.me").classList.toggle("novid", cur.camOff);
      }
    });
    document.body.appendChild(el);
    document.body.classList.add("in-call");
    cur.ui = el;
    // svoja pločica
    const mine = tile(me().uid, me().username, true);
    const v = mine.querySelector("video");
    v.srcObject = cur.local;
    v.muted = true;
    mine.classList.toggle("novid", !cur.local.getVideoTracks().length);
    el.querySelector(".call-grid").appendChild(mine);
    layout();
  }

  function tile(uid, name, mineTile) {
    const t = document.createElement("div");
    t.className = "call-tile" + (mineTile ? " me" : "");
    t.dataset.u = uid;
    t.innerHTML = `<video autoplay playsinline></video><div class="call-av">${esc(String(name).slice(0, 1).toUpperCase())}</div><span class="call-nm">${mineTile ? "Ti" : esc(name)}</span><span class="call-st"></span>`;
    return t;
  }

  function addTile(peer) {
    if (cur.ui.querySelector(`.call-tile[data-u="${peer.uid}"]`)) return;
    const t = tile(peer.uid, nameOf(cur.call, peer.uid), false);
    cur.ui.querySelector(".call-grid").appendChild(t);
    paintTile(peer);
    layout();
  }

  function paintTile(peer) {
    if (!cur) return;
    const t = cur.ui.querySelector(`.call-tile[data-u="${peer.uid}"]`);
    if (!t) return;
    const v = t.querySelector("video");
    if (v.srcObject !== peer.stream) { v.srcObject = peer.stream; v.play().catch(() => {}); }
    const hasVideo = peer.stream.getVideoTracks().some((x) => x.readyState === "live");
    t.classList.toggle("novid", !hasVideo);
    const s = peer.pc.connectionState;
    t.querySelector(".call-st").textContent = s === "connected" ? "" : s === "failed" ? "Veza prekinuta" + (cur.turn ? "" : " (nema TURN)") : "Povezujem…";
  }

  const layout = () => { if (cur) cur.ui.querySelector(".call-grid").dataset.n = String(cur.ui.querySelectorAll(".call-tile").length); };

  // ---------- tok poziva ----------
  function onCallDoc(c) {
    if (!cur) return;
    if (!c) return end("Poziv je završen.");
    cur.call = { ...cur.call, ...c };
    const uid = me().uid;
    const others = c.joined.filter((u) => u !== uid);
    if (!c.joined.includes(uid)) return; // naš upis još nije stigao
    others.forEach((u) => { if (!cur.peers.has(u)) ensurePeer(u, uid < u); }); // manji uid šalje ponudu, pa nema sudara
    [...cur.peers.keys()].forEach((u) => { if (!others.includes(u)) { closePeer(u); toast(`${nameOf(cur.call, u)} je izašao iz poziva.`); } });
    if (others.length) cur.hadPeers = true;
    clearTimeout(cur.alone);
    if (!others.length) cur.alone = setTimeout(() => end(cur && cur.hadPeers ? "Poziv je završen." : "Niko se nije javio."), cur.hadPeers ? 4000 : RING_MS);
  }

  async function begin(call, local, host) {
    cur = { id: call.id, call, kind: call.kind, chatId: call.chatId, local, peers: new Map(), early: new Map(), ice: STUN, unsubs: [], t0: Date.now(), entered: host };
    const mine = cur;
    const extra = await backend.iceServers();
    cur.ice = [...STUN, ...extra];
    if (cur !== mine) return;
    cur.turn = extra.some((x) => [].concat(x.urls).some((u) => /^turns?:/.test(u)));
    if (!cur.turn) toast("TURN server nije stigao sa push servera: preko mobilnih podataka poziv verovatno neće uspeti.");
    buildUi();
    if (!host) await backend.clearSignals(call.id, me().uid); // stari signali iz prethodnog ulaska
    cur.unsubs.push(backend.subscribeSignals(call.id, me().uid, onSignal));
    cur.unsubs.push(backend.subscribeCall(call.id, onCallDoc));
    if (!host) {
      try { await backend.joinCall(call.id); } catch (e) { end(e.message || "Ne mogu da uđem u poziv."); return; }
    }
    cur.entered = true;
    cur.hb = setInterval(() => { cur.ui.querySelector(".call-time").textContent = fmtTime((Date.now() - cur.t0) / 1000); }, 1000);
    cur.hb2 = setInterval(() => backend.beatCall(cur.id), 20000); // otkucaj: po njemu ostali znaju da poziv traje
    try { navigator.wakeLock && navigator.wakeLock.request("screen").then((l) => { if (cur) cur.wl = l; else l.release(); }).catch(() => {}); } catch (_) { /* nema wake lock */ }
    emit();
  }

  async function join(call) {
    if (cur) return toast("Već si u pozivu.");
    if (!callsSupported()) return toast("Ovaj pregledač ne podržava pozive.");
    if ((call.joined || []).length >= MAX) return toast("Poziv je pun (najviše 4 osobe).");
    const local = await getMedia(call.kind);
    if (local) await begin(call, local, false);
  }

  async function start(chat, kind) {
    if (cur) return toast("Već si u pozivu.");
    if (!callsSupported()) return toast("Ovaj pregledač ne podržava pozive.");
    const m = me();
    const local = await getMedia(kind);
    if (!local) return;
    let id;
    try {
      id = await backend.startCall({ chatId: chat.id, kind, title: chat.type === "group" ? chat.name : m.username, members: chat.members });
    } catch (e) {
      local.getTracks().forEach((t) => t.stop());
      return toast(e.message || "Poziv nije uspeo.");
    }
    await begin({ id, chatId: chat.id, kind, hostName: m.username, title: chat.name || "", members: chat.members, joined: [m.uid] }, local, true);
  }

  function end(msg) {
    if (!cur) return;
    const c = cur;
    cur = null;
    clearInterval(c.hb); clearInterval(c.hb2); clearTimeout(c.alone);
    c.unsubs.forEach((u) => u());
    c.peers.forEach((p) => { p.pc.ontrack = p.pc.onicecandidate = p.pc.onconnectionstatechange = null; p.pc.close(); });
    c.local.getTracks().forEach((t) => t.stop());
    if (c.wl) c.wl.release().catch(() => {});
    if (c.ui) c.ui.remove();
    document.body.classList.remove("in-call");
    if (c.entered) backend.leaveCall(c.id, !(c.call.joined || []).some((u) => u !== me().uid));
    if (msg) toast(msg);
    emit();
  }

  addEventListener("pagehide", () => end());

  return {
    start, join, end, ongoing, onCalls,
    active: () => (cur ? cur.chatId : ""),
    on: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
    stop: () => { end(); hideRing(); list = []; },
  };
}
