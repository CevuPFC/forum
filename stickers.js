// Sličice: male slike u zajedničkoj biblioteci (kolekcija "stickers"). U poruci, objavi ili komentaru
// sličica je oznaka [st:ID], a ovde se oznaka pretvara u sliku i učitava jednom po uređaju.

export const STK_RE = /\[st:([A-Za-z0-9]{8,24})\]/g;
export const STK_ONLY = /^\s*\[st:([A-Za-z0-9]{8,24})\]\s*$/;
export const STICKER_MAX = 60000; // znakova u data URL-u (pravila baze dozvoljavaju isto)
export const STICKERS_PER_USER = 30;

export const stkHtml = (id) => `<img class="stk" data-stk="${id}" alt="Sličica">`;
export const stkLabel = (t) => String(t || "").replace(STK_RE, "🏷 Sličica"); // tekst bez oznaka (pregledi, odgovori)
export const stkInline = (html) => html.replace(STK_RE, (m, id) => stkHtml(id)); // za već escape-ovan tekst

let backend = null;
const cache = new Map(); // id -> Promise<data URL | null>
const known = (id, data) => cache.set(id, Promise.resolve(data));

function load(id) {
  if (!cache.has(id)) {
    const p = backend ? backend.loadSticker(id).catch(() => null) : Promise.resolve(null);
    cache.set(id, p);
    p.then((v) => { if (!v) cache.delete(id); }); // nije uspelo: dozvoli novi pokušaj kasnije
  }
  return cache.get(id);
}

function fill(img) {
  const id = img.dataset.stk;
  if (!id || img.dataset.stkDone === id) return;
  img.dataset.stkDone = id;
  load(id).then((src) => {
    if (src) img.src = src;
    else { img.alt = "Sličica nije dostupna"; img.classList.add("gone"); }
  });
}

export function initStickers(b) {
  backend = b;
  const scan = (root) => {
    if (root.nodeType !== 1) return;
    if (root.matches && root.matches("img[data-stk]")) fill(root);
    root.querySelectorAll && root.querySelectorAll("img[data-stk]").forEach(fill);
  };
  scan(document.body);
  new MutationObserver((list) => list.forEach((m) => m.addedNodes.forEach(scan))).observe(document.body, { childList: true, subtree: true });
}

// Slika -> kvadrat do 256 px sa providnom pozadinom (WebP, a ako pregledač ne zna WebP, PNG), staje u STICKER_MAX.
export function stickerFromFile(file) {
  return new Promise((resolve, reject) => {
    if (!/^image\//.test(file.type)) return reject(new Error("Izaberi sliku (PNG ili WebP sa providnom pozadinom je najbolji)."));
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      try {
        for (const [side, q] of [[256, 0.85], [256, 0.7], [192, 0.7], [144, 0.6], [112, 0.5]]) {
          const c = document.createElement("canvas");
          c.width = c.height = side;
          const k = Math.min(side / img.width, side / img.height);
          const w = img.width * k, h = img.height * k;
          c.getContext("2d").drawImage(img, (side - w) / 2, (side - h) / 2, w, h);
          const out = c.toDataURL("image/webp", q);
          if (/^data:image\/(webp|png);base64,/.test(out) && out.length <= STICKER_MAX) return resolve(out);
        }
        reject(new Error("Slika je previše detaljna za sličicu. Probaj jednostavniju."));
      } catch (e) { reject(e); }
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("Ovu sliku ne mogu da otvorim. Probaj PNG ili WebP.")); };
    img.src = url;
  });
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// Prozor sa sličicama. Vraća ID izabrane sličice ili null. user = { uid, isAdmin }.
export function pickSticker(user, toast = () => {}) {
  return new Promise((resolve) => {
    if (!backend) return resolve(null);
    const wrap = document.createElement("div");
    wrap.className = "stk-sheet";
    wrap.innerHTML = `<div class="stk-back" data-s="close"></div>
      <div class="stk-box" role="dialog" aria-label="Sličice">
        <div class="stk-head">
          <div class="seg" role="tablist"><button type="button" data-s="tab" data-t="mine" class="on">Moje</button><button type="button" data-s="tab" data-t="all">Sve</button></div>
          <button type="button" class="btn btn-small" data-s="add">+ Dodaj sličicu</button>
          <button type="button" class="stk-x" data-s="close" aria-label="Zatvori">✕</button>
        </div>
        <div class="stk-grid" aria-live="polite"></div>
        <p class="stk-note"></p>
        <input type="file" accept="image/*" hidden>
      </div>`;
    document.body.appendChild(wrap);
    const grid = wrap.querySelector(".stk-grid"), note = wrap.querySelector(".stk-note"), file = wrap.querySelector("input");
    let tab = "mine", lists = { mine: null, all: null };

    const done = (v) => { document.removeEventListener("keydown", onKey, true); wrap.remove(); resolve(v); };
    const onKey = (e) => { if (e.key === "Escape") { e.stopPropagation(); done(null); } };
    document.addEventListener("keydown", onKey, true);

    const draw = () => {
      wrap.querySelectorAll('[data-s="tab"]').forEach((b) => b.classList.toggle("on", b.dataset.t === tab));
      const list = lists[tab];
      if (!list) { grid.innerHTML = '<p class="stk-empty">Učitavam…</p>'; return; }
      note.textContent = tab === "mine" ? `${list.length} od ${STICKERS_PER_USER} sličica` : "";
      if (!list.length) { grid.innerHTML = `<p class="stk-empty">${tab === "mine" ? "Još nemaš svoje sličice. Dodaj prvu." : "Još niko nije dodao sličicu."}</p>`; return; }
      grid.innerHTML = list.map((s) => `<div class="stk-item"><button type="button" data-s="use" data-id="${esc(s.id)}" aria-label="Pošalji sličicu"><img src="${esc(s.data)}" alt="Sličica" loading="lazy"></button>${
        s.authorId === user.uid || user.isAdmin ? `<button type="button" class="stk-del" data-s="del" data-id="${esc(s.id)}" aria-label="Obriši sličicu">✕</button>` : ""}</div>`).join("");
    };
    const refresh = async (which) => {
      try {
        const list = await backend.listStickers(which === "mine" ? user.uid : "");
        list.forEach((s) => known(s.id, s.data));
        lists[which] = list;
      } catch (_) { lists[which] = []; toast("Sličice nisu učitane."); }
      if (tab === which) draw();
    };
    draw(); refresh("mine"); refresh("all");

    wrap.addEventListener("click", async (e) => {
      const t = e.target.closest("[data-s]");
      if (!t) return;
      const act = t.dataset.s;
      if (act === "close") done(null);
      else if (act === "tab") { tab = t.dataset.t; draw(); }
      else if (act === "use") done(t.dataset.id);
      else if (act === "add") file.click();
      else if (act === "del") {
        try { await backend.deleteSticker(t.dataset.id); cache.delete(t.dataset.id); } catch (err) { toast(err.message || "Nije uspelo."); return; }
        lists.mine = lists.mine && lists.mine.filter((s) => s.id !== t.dataset.id);
        lists.all = lists.all && lists.all.filter((s) => s.id !== t.dataset.id);
        draw();
      }
    });
    file.addEventListener("change", async () => {
      const f = file.files && file.files[0];
      file.value = "";
      if (!f) return;
      try {
        note.textContent = "Dodajem…";
        const id = await backend.addSticker(await stickerFromFile(f));
        tab = "mine";
        await Promise.all([refresh("mine"), refresh("all")]);
        draw();
        toast("Sličica je dodata");
        void id;
      } catch (err) { note.textContent = ""; toast(err.message || "Sličica nije dodata."); draw(); }
    });
  });
}
