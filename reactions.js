// Reakcije emodžijima: red sa brojačima i izbor emodžija. Koristi se na objavama (data-action) i u četu (data-act).
import { REACTIONS } from "./db.js";

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// map = {uid: emoji}; attr = "data-action" ili "data-act"; add = prikaži dugme „+“ (u četu se otvara iz menija poruke)
export function reactionsHtml(map, uid, rid, open, attr, add) {
  const counts = {};
  for (const e of Object.values(map || {})) counts[e] = (counts[e] || 0) + 1;
  const mine = uid && map ? map[uid] : "";
  const btn = (e, cls, inner) => `<button type="button" class="react ${cls}" ${attr}="react" data-id="${esc(rid)}" data-value="${e}" aria-pressed="${mine === e}">${inner}</button>`;
  const chips = REACTIONS.filter((e) => counts[e]).map((e) => btn(e, mine === e ? "on" : "", `${e} <i>${counts[e]}</i>`)).join("");
  const plus = add ? `<button type="button" class="react add" ${attr}="react-open" data-id="${esc(rid)}" aria-label="Dodaj reakciju" aria-expanded="${open}">☺+</button>` : "";
  const pick = open ? `<span class="react-pick" role="group" aria-label="Izaberi reakciju">${REACTIONS.map((e) => btn(e, "pick" + (mine === e ? " on" : ""), e)).join("")}</span>` : "";
  return chips || plus || pick ? `<div class="reacts">${chips}${plus}${pick}</div>` : "";
}
