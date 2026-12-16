// Glasovne poruke u četu: snimanje (MediaRecorder), mali plejer sa talasom i prilagođena ikonica.
// Zvuk se čuva u samoj poruci kao tekst "data:audio/...;base64,..." (kao slika), pa se briše zajedno sa porukom posle 7 dana.

export const VOICE_MAX_CHARS = 700000; // isto ograničenje kao u firestore.rules (dokument u bazi sme do ~1 MB)
const MAX_SEC = 60;
const MAX_BYTES = 480000; // ~640000 znakova u base64; poslednji deo snimka je još do ~30 KB, pa ostaje ispod granice
// prvo mp4 (AAC): radi i na iPhone-u i na Androidu; webm/ogg su rezerva
const TYPES = ["audio/mp4;codecs=mp4a.40.2", "audio/mp4", "audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus"];

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export const fmtTime = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

// Ikonica „glas“: kapsula mikrofona sa zvučnim talasima sa obe strane (ne emoji)
export const micIcon = `<svg class="c-micsvg" viewBox="0 0 28 28" width="26" height="26" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
  <rect x="10.5" y="3" width="7" height="13" rx="3.5" fill="currentColor" stroke="none"/>
  <path d="M7.5 13.5a6.5 6.5 0 0 0 13 0"/><path d="M14 20v4M10.5 24h7"/>
  <path class="w1" d="M3.8 10.5v4"/><path class="w2" d="M24.2 10.5v4"/></svg>`;
const playIcon = `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path class="ip" d="M8 5.5v13l11-6.5z" fill="currentColor"/><path class="ia" d="M7 5h4v14H7zM13 5h4v14h-4z" fill="currentColor"/></svg>`;

// oblik talasa je ukras: izvodi se iz oznake poruke, pa je za istu poruku uvek isti
function bars(seed) {
  let h = 7;
  for (const c of String(seed)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return Array.from({ length: 30 }, () => { h = (h * 1103515245 + 12345) >>> 0; return 18 + ((h >>> 16) % 78); });
}

export function voiceHtml(id, dur) {
  return `<div class="c-voice" data-vid="${esc(id)}" data-dur="${Number(dur) || 0}">
    <button type="button" class="c-vplay" data-act="v-play" aria-label="Pusti glasovnu poruku">${playIcon}</button>
    <button type="button" class="c-vwave" data-act="v-seek" aria-label="Pomeri snimak">${bars(id).map((h) => `<i style="height:${h}%"></i>`).join("")}</button>
    <span class="c-vtime">${fmtTime(Number(dur) || 0)}</span></div>`;
}

// Plejer: jedan zvuk u isto vreme. getSrc(id) vraća "data:audio/..." za poruku (ili za snimak koji čeka slanje).
export function voicePlayer(box, getSrc) {
  let a = null;
  let cur = "";
  const find = (id) => [...box.querySelectorAll(".c-voice")].find((e) => e.dataset.vid === id);
  function paint(id, pct, playing, secs) {
    const el = find(id);
    if (!el) return;
    el.classList.toggle("playing", playing);
    const list = el.querySelectorAll(".c-vwave i");
    const on = Math.round(pct * list.length);
    list.forEach((b, i) => b.classList.toggle("on", i < on));
    el.querySelector(".c-vtime").textContent = fmtTime(secs != null ? secs : Number(el.dataset.dur) || 0);
  }
  function reset() {
    if (a) { a.pause(); a.onended = a.ontimeupdate = a.onpause = null; }
    if (cur) paint(cur, 0, false);
    a = null; cur = "";
  }
  function open(id) {
    const src = getSrc(id);
    if (!src) return false;
    reset();
    cur = id;
    a = new Audio(src);
    const dur = () => Number((find(id) || {}).dataset?.dur) || a.duration || 1;
    a.ontimeupdate = () => paint(id, Math.min(1, a.currentTime / dur()), !a.paused, a.currentTime);
    a.onpause = () => { if (a && !a.ended) paint(id, a.currentTime / dur(), false, a.currentTime); };
    a.onended = () => { paint(id, 0, false); a = null; cur = ""; };
    return true;
  }
  return {
    toggle(id) {
      if (cur === id && a) { if (a.paused) a.play().catch(() => {}); else a.pause(); paint(id, a.currentTime / (Number(find(id)?.dataset.dur) || 1), !a.paused, a.currentTime); return; }
      if (open(id)) a.play().then(() => paint(id, 0, true, 0)).catch(() => reset());
    },
    seek(id, frac) {
      if (cur !== id || !a) { if (!open(id)) return; }
      const d = Number(find(id)?.dataset.dur) || a.duration || 0;
      if (d) a.currentTime = Math.max(0, Math.min(d - 0.05, frac * d));
      a.play().catch(() => {});
    },
    repaint() { // posle ponovnog crtanja poruka (innerHTML) vrati prikaz onoga što svira
      if (a && cur) paint(cur, a.currentTime / (Number(find(cur)?.dataset.dur) || 1), !a.paused, a.currentTime);
    },
    stop: reset,
  };
}

// Snimanje. Vraća { stop(), cancel(), done } — done se ispuni sa { data, dur, auto } (auto = stalo je samo od granice; ili null ako je otkazano/prekratko).
// onLevel(0..1) se zove tokom snimanja (za animaciju). Snimanje se samo zaustavlja posle 60 s ili kad stigne do granice veličine
// (iPhone ne poštuje traženu jačinu kompresije, pa snimak tamo bude veći i kraći).
export async function startRecording(onLevel) {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || typeof MediaRecorder === "undefined")
    throw new Error("Ovaj pregledač ne može da snima glas.");
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
  catch { throw new Error("Nema dozvole za mikrofon. Dozvoli ga u podešavanjima telefona ili pregledača."); }
  const type = TYPES.find((t) => MediaRecorder.isTypeSupported(t)) || "";
  let mr;
  try { mr = new MediaRecorder(stream, { ...(type ? { mimeType: type } : {}), audioBitsPerSecond: 24000 }); }
  catch { stream.getTracks().forEach((t) => t.stop()); throw new Error("Ovaj pregledač ne može da snima glas."); }

  const chunks = [];
  let bytes = 0;
  let cancelled = false;
  let auto = false;
  const t0 = Date.now();
  let ac = null, raf = 0;
  try { // živa jačina glasa za animaciju (nije obavezno)
    ac = new (window.AudioContext || window.webkitAudioContext)();
    const an = ac.createAnalyser();
    an.fftSize = 256;
    ac.createMediaStreamSource(stream).connect(an);
    const buf = new Uint8Array(an.fftSize);
    const tick = () => {
      an.getByteTimeDomainData(buf);
      let s = 0;
      for (const v of buf) s += (v - 128) * (v - 128);
      if (onLevel) onLevel(Math.min(1, Math.sqrt(s / buf.length) / 40));
      raf = requestAnimationFrame(tick);
    };
    tick();
  } catch { ac = null; }

  const stop = () => { if (mr.state !== "inactive") mr.stop(); };
  const done = new Promise((resolve) => {
    mr.ondataavailable = (e) => { if (e.data && e.data.size) { chunks.push(e.data); bytes += e.data.size; if (bytes > MAX_BYTES) { auto = true; stop(); } } };
    mr.onstop = () => {
      cancelAnimationFrame(raf);
      if (ac) ac.close().catch(() => {});
      stream.getTracks().forEach((t) => t.stop());
      clearTimeout(limit);
      const dur = Math.max(1, Math.round((Date.now() - t0) / 1000));
      if (cancelled || Date.now() - t0 < 700 || !chunks.length) return resolve(null);
      const r = new FileReader();
      r.onload = () => {
        const data = String(r.result).replace(/^data:([^;,]+)[^,]*;base64,/, "data:$1;base64,");
        resolve({ data, dur: Math.min(dur, MAX_SEC), auto });
      };
      r.onerror = () => resolve(null);
      r.readAsDataURL(new Blob(chunks, { type: mr.mimeType || type || "audio/webm" }));
    };
  });
  const limit = setTimeout(() => { auto = true; stop(); }, MAX_SEC * 1000);
  mr.start(1000);
  return { stop, cancel() { cancelled = true; stop(); }, done };
}
