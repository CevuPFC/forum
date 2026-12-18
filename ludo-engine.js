// Ne ljuti se čoveče: pravila igre bez ikakvog prikaza. Stanje se uvek računa iz liste poteza (replay),
// pa svi igrači iz iste liste dobiju istu partiju.
//
// Pešak ima "napredak" p: -1 = u kućici, 0..39 = staza (0 je njegovo polazno polje), 40..43 = ciljna polja.
// Potez je ceo broj: kocka*10 + pešak (0..3), kocka*10 + 9 = nema poteza, 99 = preskočen igrač koji se ne javlja.

export const TRACK = 40;
export const GOAL = 40;
export const PASS = 9;
export const SKIP = 99;

// polazno polje sedišta na stazi: sa dva igrača sede jedan naspram drugog
export const startOf = (n, seat) => 10 * (n === 2 ? [0, 2][seat] : seat);
export const absSquare = (n, seat, p) => (startOf(n, seat) + p) % TRACK;

export function initState(n) {
  return { n, pos: Array.from({ length: n }, () => [-1, -1, -1, -1]), turn: 0, tries: 0, winner: -1, last: null };
}

const clone = (s) => ({ ...s, pos: s.pos.map((r) => r.slice()) });
const onTrack = (row) => row.some((p) => p >= 0 && p < GOAL);

// pešaci koje igrač sme da pomeri ovom kockom
export function legalMoves(s, seat, dice) {
  const out = [];
  const row = s.pos[seat];
  for (let k = 0; k < 4; k++) {
    const p = row[k];
    const t = p === -1 ? (dice === 6 ? 0 : -1) : p + dice;
    if (t < 0 || t > GOAL + 3 || (p === -1 && dice !== 6)) continue;
    if (row.some((q, j) => j !== k && q === t)) continue; // ne može na svoje polje
    out.push(k);
  }
  return out;
}

// primeni potez m za igrača koji je na redu; vraća novo stanje
export function applyMove(s, m) {
  const x = clone(s);
  const seat = x.turn;
  const next = () => { x.turn = (seat + 1) % x.n; x.tries = 0; };
  if (m === SKIP) { next(); x.last = { seat, dice: 0, skipped: true }; return x; }
  const dice = Math.floor(m / 10), k = m % 10;
  x.last = { seat, dice, pawn: k === PASS ? -1 : k };
  if (k === PASS) {
    if (onTrack(x.pos[seat]) || !x.pos[seat].includes(-1)) next();
    else if (++x.tries >= 3) next(); // bez pešaka na stazi: tri pokušaja da padne šestica
    return x;
  }
  const p = x.pos[seat][k];
  const t = p === -1 ? 0 : p + dice;
  x.pos[seat][k] = t;
  if (t < GOAL) { // preskakanje protivnika: ko stoji na istom polju ide kući
    const sq = absSquare(x.n, seat, t);
    x.pos.forEach((row, o) => { if (o !== seat) row.forEach((q, j) => { if (q >= 0 && q < GOAL && absSquare(x.n, o, q) === sq) row[j] = -1; }); });
  }
  if (x.pos[seat].every((q) => q >= GOAL)) { x.winner = seat; return x; }
  if (dice === 6) x.tries = 0; // šestica: igra opet
  else next();
  return x;
}

export function replay(n, moves) {
  let s = initState(n);
  for (const m of moves) { if (s.winner >= 0) break; s = applyMove(s, m); }
  return s;
}

// računar bira: hvatanje, ulazak u cilj, izlazak iz kućice, pa najdalji pešak
export function botPick(s, seat, dice) {
  const opts = legalMoves(s, seat, dice);
  if (!opts.length) return -1;
  const score = (k) => {
    const p = s.pos[seat][k];
    const t = p === -1 ? 0 : p + dice;
    let v = t + (p === -1 ? 30 : 0);
    if (t >= GOAL) v += 60;
    else {
      const sq = absSquare(s.n, seat, t);
      if (s.pos.some((row, o) => o !== seat && row.some((q) => q >= 0 && q < GOAL && absSquare(s.n, o, q) === sq))) v += 100;
    }
    return v;
  };
  return opts.sort((a, b) => score(b) - score(a))[0];
}
