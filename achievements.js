// Dostignuća i serije. Serija = koliko dana zaredom je korisnik otvorio Glas (računa se po lokalnom datumu uređaja).
// U bazi je samo serija (achievements/{ime}); bedževi za igre se računaju iz tabela rezultata kad se otvori profil.
export const dayKey = (d = new Date()) => d.toLocaleDateString("sv-SE"); // GGGG-MM-DD

const yesterdayKey = () => { const d = new Date(); d.setDate(d.getDate() - 1); return dayKey(d); };

// prev = {streak, best, lastDay} ili null. Vraća novu seriju i changed=false ako je današnji dan već upisan.
export function nextStreak(prev, today = dayKey()) {
  if (prev && prev.lastDay === today) return { streak: prev.streak, best: prev.best, lastDay: today, changed: false };
  const streak = prev && prev.lastDay === yesterdayKey() ? prev.streak + 1 : 1;
  return { streak, best: Math.max(streak, prev ? prev.best : 0), lastDay: today, changed: true };
}

// Serija koja se prikazuje: važi samo ako je poslednji dan juče ili danas, inače je prekinuta.
export const currentStreak = (a) => (a && (a.lastDay === dayKey() || a.lastDay === yesterdayKey()) ? a.streak : 0);

export const STREAK_BADGES = [
  [3, "🔥", "Tri u nizu", "3 dana zaredom na Glasu"],
  [7, "⚡", "Nedelja dana", "7 dana zaredom na Glasu"],
  [30, "🌟", "Mesec dana", "30 dana zaredom na Glasu"],
  [100, "💎", "Stotka", "100 dana zaredom na Glasu"],
];

export const GAME_BADGES = [
  ["zmijice", 25, "🐍", "Zmijin učenik", "25 ili više u Zmijicama"],
  ["zmijice", 75, "🐉", "Zmijin majstor", "75 ili više u Zmijicama"],
  ["blast", 500, "💥", "Blast početnik", "500 ili više u Blast-u"],
  ["blast", 2000, "🎆", "Blast majstor", "2000 ili više u Blast-u"],
  ["tetris", 3000, "🧩", "Tetris početnik", "3000 ili više u Tetrisu"],
  ["tetris", 15000, "🏅", "Tetris majstor", "15000 ili više u Tetrisu"],
  ["letac", 10, "🐦", "Letač početnik", "10 ili više u Letaču"],
  ["letac", 30, "🦅", "Letač majstor", "30 ili više u Letaču"],
];

// info = {best, scores: {igra: rezultat}} -> [[emoji, ime, opis, dobijen]]
export const achievementList = (info) => [
  ...STREAK_BADGES.map(([n, e, name, d]) => [e, name, d, (info.best || 0) >= n]),
  ...GAME_BADGES.map(([g, n, e, name, d]) => [e, name, d, ((info.scores || {})[g] || 0) >= n]),
];
