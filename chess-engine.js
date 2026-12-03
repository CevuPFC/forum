// Šahovski pravila i računar (bez spoljnih biblioteka).
// Tabla: niz od 64 polja, indeks = red * 8 + kolona. Red 0 je osmi red (gore), kolona 0 je linija "a".
// Figure: velika slova su beli (P N B R Q K), mala crni (p n b r q k), prazno polje je "".

export const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

const KNIGHT = [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]];
const KING = [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]];
const DIAG = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
const ORTHO = [[-1, 0], [1, 0], [0, -1], [0, 1]];

export const colorOf = (p) => (p === "" ? "" : p === p.toUpperCase() ? "w" : "b");
export const sqName = (i) => "abcdefgh"[i & 7] + (8 - (i >> 3));

export class Position {
  constructor(fen = START_FEN) {
    const [placement, turn, castling, ep, half, full] = fen.split(" ");
    this.board = new Array(64).fill("");
    let i = 0;
    for (const ch of placement) {
      if (ch === "/") continue;
      if (/\d/.test(ch)) i += Number(ch);
      else this.board[i++] = ch;
    }
    this.turn = turn || "w";
    this.castling = castling && castling !== "-" ? castling : "";
    this.ep = ep && ep !== "-" ? (8 - Number(ep[1])) * 8 + "abcdefgh".indexOf(ep[0]) : -1;
    this.half = Number(half) || 0;
    this.full = Number(full) || 1;
  }

  clone() {
    const p = Object.create(Position.prototype);
    p.board = this.board.slice();
    p.turn = this.turn;
    p.castling = this.castling;
    p.ep = this.ep;
    p.half = this.half;
    p.full = this.full;
    return p;
  }

  fen() {
    let s = "";
    for (let r = 0; r < 8; r++) {
      let empty = 0;
      for (let c = 0; c < 8; c++) {
        const p = this.board[r * 8 + c];
        if (!p) empty++;
        else { if (empty) { s += empty; empty = 0; } s += p; }
      }
      if (empty) s += empty;
      if (r < 7) s += "/";
    }
    return `${s} ${this.turn} ${this.castling || "-"} ${this.ep >= 0 ? sqName(this.ep) : "-"} ${this.half} ${this.full}`;
  }

  // Ključ za ponavljanje pozicije (bez brojača poteza).
  key() {
    return `${this.board.join(",")}|${this.turn}|${this.castling}|${this.ep >= 0 && this.epPossible() ? this.ep : -1}`;
  }

  epPossible() {
    if (this.ep < 0) return false;
    const me = this.turn;
    const dir = me === "w" ? 1 : -1; // pešak koji hvata stoji "ispod" ciljnog polja
    const r = (this.ep >> 3) + dir;
    const c = this.ep & 7;
    const pawn = me === "w" ? "P" : "p";
    return (c > 0 && this.board[r * 8 + c - 1] === pawn) || (c < 7 && this.board[r * 8 + c + 1] === pawn);
  }

  findKing(color) {
    const k = color === "w" ? "K" : "k";
    return this.board.indexOf(k);
  }

  // Da li polje napada neka figura date boje.
  attacked(sq, by) {
    const b = this.board;
    const r = sq >> 3, c = sq & 7;
    // pešaci
    const pr = by === "w" ? r + 1 : r - 1;
    const pawn = by === "w" ? "P" : "p";
    if (pr >= 0 && pr < 8) {
      if (c > 0 && b[pr * 8 + c - 1] === pawn) return true;
      if (c < 7 && b[pr * 8 + c + 1] === pawn) return true;
    }
    const knight = by === "w" ? "N" : "n";
    for (const [dr, dc] of KNIGHT) {
      const rr = r + dr, cc = c + dc;
      if (rr >= 0 && rr < 8 && cc >= 0 && cc < 8 && b[rr * 8 + cc] === knight) return true;
    }
    const king = by === "w" ? "K" : "k";
    for (const [dr, dc] of KING) {
      const rr = r + dr, cc = c + dc;
      if (rr >= 0 && rr < 8 && cc >= 0 && cc < 8 && b[rr * 8 + cc] === king) return true;
    }
    const bishop = by === "w" ? "B" : "b";
    const rook = by === "w" ? "R" : "r";
    const queen = by === "w" ? "Q" : "q";
    for (const [dr, dc] of DIAG) {
      let rr = r + dr, cc = c + dc;
      while (rr >= 0 && rr < 8 && cc >= 0 && cc < 8) {
        const p = b[rr * 8 + cc];
        if (p) { if (p === bishop || p === queen) return true; break; }
        rr += dr; cc += dc;
      }
    }
    for (const [dr, dc] of ORTHO) {
      let rr = r + dr, cc = c + dc;
      while (rr >= 0 && rr < 8 && cc >= 0 && cc < 8) {
        const p = b[rr * 8 + cc];
        if (p) { if (p === rook || p === queen) return true; break; }
        rr += dr; cc += dc;
      }
    }
    return false;
  }

  inCheck(color = this.turn) {
    const k = this.findKing(color);
    return k >= 0 && this.attacked(k, color === "w" ? "b" : "w");
  }

  // Svi potezi koji prate pravila kretanja figura (kralj još može da ostane u šahu).
  pseudoMoves() {
    const out = [];
    const b = this.board;
    const me = this.turn;
    const enemy = me === "w" ? "b" : "w";
    for (let from = 0; from < 64; from++) {
      const p = b[from];
      if (!p || colorOf(p) !== me) continue;
      const r = from >> 3, c = from & 7;
      const t = p.toLowerCase();
      if (t === "p") {
        const dir = me === "w" ? -1 : 1;
        const startRow = me === "w" ? 6 : 1;
        const lastRow = me === "w" ? 0 : 7;
        const r1 = r + dir;
        if (r1 < 0 || r1 > 7) continue;
        const push = (to, flag = "") => {
          if ((to >> 3) === lastRow) for (const pr of ["q", "r", "b", "n"]) out.push({ from, to, promo: pr, flag });
          else out.push({ from, to, promo: "", flag });
        };
        if (!b[r1 * 8 + c]) {
          push(r1 * 8 + c);
          if (r === startRow && !b[(r + 2 * dir) * 8 + c]) out.push({ from, to: (r + 2 * dir) * 8 + c, promo: "", flag: "double" });
        }
        for (const dc of [-1, 1]) {
          const cc = c + dc;
          if (cc < 0 || cc > 7) continue;
          const to = r1 * 8 + cc;
          if (b[to] && colorOf(b[to]) === enemy) push(to);
          else if (to === this.ep && !b[to]) out.push({ from, to, promo: "", flag: "ep" });
        }
      } else if (t === "n" || t === "k") {
        for (const [dr, dc] of t === "n" ? KNIGHT : KING) {
          const rr = r + dr, cc = c + dc;
          if (rr < 0 || rr > 7 || cc < 0 || cc > 7) continue;
          const to = rr * 8 + cc;
          if (!b[to] || colorOf(b[to]) === enemy) out.push({ from, to, promo: "", flag: "" });
        }
        if (t === "k") {
          const home = me === "w" ? 60 : 4;
          if (from === home && !this.attacked(home, enemy)) {
            const ks = me === "w" ? "K" : "k", qs = me === "w" ? "Q" : "q";
            const rook = me === "w" ? "R" : "r";
            if (this.castling.includes(ks) && b[home + 3] === rook && !b[home + 1] && !b[home + 2]
              && !this.attacked(home + 1, enemy)) out.push({ from, to: home + 2, promo: "", flag: "castle" });
            if (this.castling.includes(qs) && b[home - 4] === rook && !b[home - 1] && !b[home - 2] && !b[home - 3]
              && !this.attacked(home - 1, enemy)) out.push({ from, to: home - 2, promo: "", flag: "castle" });
          }
        }
      } else {
        const dirs = t === "b" ? DIAG : t === "r" ? ORTHO : DIAG.concat(ORTHO);
        for (const [dr, dc] of dirs) {
          let rr = r + dr, cc = c + dc;
          while (rr >= 0 && rr < 8 && cc >= 0 && cc < 8) {
            const to = rr * 8 + cc;
            if (!b[to]) out.push({ from, to, promo: "", flag: "" });
            else { if (colorOf(b[to]) === enemy) out.push({ from, to, promo: "", flag: "" }); break; }
            rr += dr; cc += dc;
          }
        }
      }
    }
    return out;
  }

  // Izvrši potez; vraća podatke za poništavanje.
  make(m) {
    const b = this.board;
    const piece = b[m.from];
    const me = this.turn;
    const u = {
      m, piece, captured: b[m.to], capSq: m.to,
      castling: this.castling, ep: this.ep, half: this.half, full: this.full,
    };
    if (m.flag === "ep") {
      u.capSq = m.to + (me === "w" ? 8 : -8);
      u.captured = b[u.capSq];
      b[u.capSq] = "";
    }
    b[m.to] = m.promo ? (me === "w" ? m.promo.toUpperCase() : m.promo) : piece;
    b[m.from] = "";
    if (m.flag === "castle") {
      if (m.to > m.from) { b[m.from + 1] = b[m.from + 3]; b[m.from + 3] = ""; }
      else { b[m.from - 1] = b[m.from - 4]; b[m.from - 4] = ""; }
    }
    // prava rokade
    let cr = this.castling;
    if (cr) {
      const strip = (sq) => {
        if (sq === 60) cr = cr.replace(/[KQ]/g, "");
        else if (sq === 4) cr = cr.replace(/[kq]/g, "");
        else if (sq === 63) cr = cr.replace("K", "");
        else if (sq === 56) cr = cr.replace("Q", "");
        else if (sq === 7) cr = cr.replace("k", "");
        else if (sq === 0) cr = cr.replace("q", "");
      };
      strip(m.from);
      strip(m.to);
      this.castling = cr;
    }
    this.ep = m.flag === "double" ? (m.from + m.to) >> 1 : -1;
    this.half = piece.toLowerCase() === "p" || u.captured ? 0 : this.half + 1;
    if (me === "b") this.full++;
    this.turn = me === "w" ? "b" : "w";
    return u;
  }

  unmake(u) {
    const b = this.board;
    const m = u.m;
    this.turn = this.turn === "w" ? "b" : "w";
    b[m.from] = u.piece;
    b[m.to] = "";
    if (m.flag === "ep") b[u.capSq] = u.captured;
    else b[m.to] = u.captured;
    if (m.flag === "castle") {
      if (m.to > m.from) { b[m.from + 3] = b[m.from + 1]; b[m.from + 1] = ""; }
      else { b[m.from - 4] = b[m.from - 1]; b[m.from - 1] = ""; }
    }
    this.castling = u.castling;
    this.ep = u.ep;
    this.half = u.half;
    this.full = u.full;
  }

  legalMoves() {
    const me = this.turn;
    const res = [];
    for (const m of this.pseudoMoves()) {
      const u = this.make(m);
      const k = this.findKing(me);
      const bad = k >= 0 && this.attacked(k, this.turn); // posle poteza je na redu protivnik
      this.unmake(u);
      if (!bad) res.push(m);
    }
    return res;
  }

  insufficientMaterial() {
    const minors = [];
    for (const p of this.board) {
      if (!p) continue;
      const t = p.toLowerCase();
      if (t === "k") continue;
      if (t === "n" || t === "b") minors.push(p);
      else return false;
    }
    return minors.length <= 1;
  }
}

export function perft(pos, depth) {
  if (depth === 0) return 1;
  let n = 0;
  for (const m of pos.legalMoves()) {
    const u = pos.make(m);
    n += perft(pos, depth - 1);
    pos.unmake(u);
  }
  return n;
}

// Zapis poteza (npr. Nf3, exd5, O-O, e8=Q+). Poziva se PRE nego što se potez odigra.
export function toSan(pos, m, legal = pos.legalMoves()) {
  const piece = pos.board[m.from];
  const t = piece.toLowerCase();
  let s;
  if (m.flag === "castle") s = m.to > m.from ? "O-O" : "O-O-O";
  else {
    const capture = pos.board[m.to] || m.flag === "ep";
    if (t === "p") {
      s = (capture ? "abcdefgh"[m.from & 7] + "x" : "") + sqName(m.to) + (m.promo ? "=" + m.promo.toUpperCase() : "");
    } else {
      let dis = "";
      const others = legal.filter((o) => o.to === m.to && o.from !== m.from && pos.board[o.from] === piece);
      if (others.length) {
        const sameFile = others.some((o) => (o.from & 7) === (m.from & 7));
        const sameRank = others.some((o) => (o.from >> 3) === (m.from >> 3));
        if (!sameFile) dis = "abcdefgh"[m.from & 7];
        else if (!sameRank) dis = String(8 - (m.from >> 3));
        else dis = sqName(m.from);
      }
      s = t.toUpperCase() + dis + (capture ? "x" : "") + sqName(m.to);
    }
  }
  const u = pos.make(m);
  const check = pos.inCheck();
  const any = check ? pos.legalMoves().length > 0 : true;
  pos.unmake(u);
  return s + (check ? (any ? "+" : "#") : "");
}

/* ---------------------------- Procena i pretraga ---------------------------- */

const VALUE = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };

// Tabele vrednosti polja (iz perspektive belog; prvi red je osmi red).
const PST = {
  p: [0, 0, 0, 0, 0, 0, 0, 0, 50, 50, 50, 50, 50, 50, 50, 50, 10, 10, 20, 30, 30, 20, 10, 10, 5, 5, 10, 25, 25, 10, 5, 5,
    0, 0, 0, 20, 20, 0, 0, 0, 5, -5, -10, 0, 0, -10, -5, 5, 5, 10, 10, -20, -20, 10, 10, 5, 0, 0, 0, 0, 0, 0, 0, 0],
  n: [-50, -40, -30, -30, -30, -30, -40, -50, -40, -20, 0, 0, 0, 0, -20, -40, -30, 0, 10, 15, 15, 10, 0, -30, -30, 5, 15, 20, 20, 15, 5, -30,
    -30, 0, 15, 20, 20, 15, 0, -30, -30, 5, 10, 15, 15, 10, 5, -30, -40, -20, 0, 5, 5, 0, -20, -40, -50, -40, -30, -30, -30, -30, -40, -50],
  b: [-20, -10, -10, -10, -10, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10, -10, 0, 5, 10, 10, 5, 0, -10, -10, 5, 5, 10, 10, 5, 5, -10,
    -10, 0, 10, 10, 10, 10, 0, -10, -10, 10, 10, 10, 10, 10, 10, -10, -10, 5, 0, 0, 0, 0, 5, -10, -20, -10, -10, -10, -10, -10, -10, -20],
  r: [0, 0, 0, 0, 0, 0, 0, 0, 5, 10, 10, 10, 10, 10, 10, 5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, 0, 0, 0, 5, 5, 0, 0, 0],
  q: [-20, -10, -10, -5, -5, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10, -10, 0, 5, 5, 5, 5, 0, -10, -5, 0, 5, 5, 5, 5, 0, -5,
    0, 0, 5, 5, 5, 5, 0, -5, -10, 5, 5, 5, 5, 5, 0, -10, -10, 0, 5, 0, 0, 0, 0, -10, -20, -10, -10, -5, -5, -10, -10, -20],
  k: [-30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30,
    -20, -30, -30, -40, -40, -30, -30, -20, -10, -20, -20, -20, -20, -20, -20, -10, 20, 20, 0, 0, 0, 0, 20, 20, 20, 30, 10, 0, 0, 10, 30, 20],
};

// Procena iz ugla igrača koji je na potezu (veće je bolje za njega).
export function evaluate(pos) {
  let score = 0;
  const b = pos.board;
  for (let i = 0; i < 64; i++) {
    const p = b[i];
    if (!p) continue;
    const t = p.toLowerCase();
    if (p === t) score -= VALUE[t] + PST[t][i ^ 56];
    else score += VALUE[t] + PST[t][i];
  }
  return pos.turn === "w" ? score : -score;
}

const MATE = 100000;

function orderMoves(pos, moves) {
  const b = pos.board;
  const scored = moves.map((m) => {
    let s = 0;
    const cap = m.flag === "ep" ? "p" : b[m.to];
    if (cap) s += 10 * VALUE[cap.toLowerCase()] - VALUE[b[m.from].toLowerCase()] + 1000;
    if (m.promo) s += VALUE[m.promo] + 800;
    return { m, s };
  });
  scored.sort((x, y) => y.s - x.s);
  return scored.map((x) => x.m);
}

class Searcher {
  constructor(pos, deadline) {
    this.pos = pos;
    this.deadline = deadline;
    this.nodes = 0;
    this.aborted = false;
  }

  tick() {
    if ((++this.nodes & 1023) === 0 && Date.now() > this.deadline) this.aborted = true;
    return this.aborted;
  }

  quiesce(alpha, beta, ply) {
    if (this.tick()) return 0;
    const stand = evaluate(this.pos);
    if (stand >= beta) return stand;
    if (stand > alpha) alpha = stand;
    if (ply > 6) return alpha;
    const b = this.pos.board;
    const caps = this.pos.pseudoMoves().filter((m) => b[m.to] || m.flag === "ep" || m.promo === "q");
    for (const m of orderMoves(this.pos, caps)) {
      const me = this.pos.turn;
      const u = this.pos.make(m);
      const k = this.pos.findKing(me);
      if (k >= 0 && this.pos.attacked(k, this.pos.turn)) { this.pos.unmake(u); continue; }
      const score = -this.quiesce(-beta, -alpha, ply + 1);
      this.pos.unmake(u);
      if (this.aborted) return 0;
      if (score >= beta) return score;
      if (score > alpha) alpha = score;
    }
    return alpha;
  }

  search(depth, alpha, beta, ply) {
    if (this.tick()) return 0;
    if (this.pos.half >= 100 || this.pos.insufficientMaterial()) return 0;
    if (depth <= 0) return this.quiesce(alpha, beta, 0);
    const moves = orderMoves(this.pos, this.pos.legalMoves());
    if (!moves.length) return this.pos.inCheck() ? -MATE + ply : 0;
    let best = -Infinity;
    for (const m of moves) {
      const u = this.pos.make(m);
      const score = -this.search(depth - 1, -beta, -alpha, ply + 1);
      this.pos.unmake(u);
      if (this.aborted) return 0;
      if (score > best) best = score;
      if (best > alpha) alpha = best;
      if (alpha >= beta) break;
    }
    return best;
  }

  // window: koliko ispod najboljeg poteza još tražimo tačnu ocenu (za raznolikost na lakšim nivoima)
  rootSearch(depth, moves, window = 0) {
    let best = -Infinity;
    const scored = [];
    for (const m of moves) {
      const alpha = best === -Infinity ? -Infinity : best - window - 1;
      const u = this.pos.make(m);
      const score = -this.search(depth - 1, -Infinity, -alpha, 1);
      this.pos.unmake(u);
      if (this.aborted) return null;
      scored.push({ m, score });
      if (score > best) best = score;
    }
    scored.sort((a, b) => b.score - a.score);
    return scored;
  }
}

export const LEVELS = {
  lako: { depth: 1, ms: 300, random: 0.35, window: 120 },
  srednje: { depth: 3, ms: 900, random: 0, window: 15 },
  tesko: { depth: 5, ms: 2200, random: 0, window: 0 },
};

// Biranje poteza računara. Radi sinhrono, zato ograničavamo vreme po nivou.
export function chooseMove(position, levelName = "srednje") {
  const L = LEVELS[levelName] || LEVELS.srednje;
  const pos = position.clone();
  const moves = pos.legalMoves();
  if (!moves.length) return null;
  if (moves.length === 1) return moves[0];
  if (Math.random() < L.random) return moves[Math.floor(Math.random() * moves.length)];

  const searcher = new Searcher(pos, Date.now() + L.ms);
  let ordered = orderMoves(pos, moves);
  let best = null;
  for (let d = 1; d <= L.depth; d++) {
    const res = searcher.rootSearch(d, ordered, L.window);
    if (!res) break; // vreme je isteklo, ostaje rezultat prethodne dubine
    best = res;
    ordered = res.map((x) => x.m);
    if (res[0].score > MATE - 100) break; // nađen mat
  }
  if (!best) return ordered[0];
  const top = best[0].score;
  const pool = best.filter((x) => x.score >= top - L.window);
  return pool[Math.floor(Math.random() * pool.length)].m;
}

// Stanje partije posle poteza: "mat", "pat", "nerešeno" (pravilo 50 poteza / materijal) ili "" ako se igra dalje.
export function gameStatus(pos, legal = pos.legalMoves()) {
  if (!legal.length) return pos.inCheck() ? "mat" : "pat";
  if (pos.half >= 100) return "50";
  if (pos.insufficientMaterial()) return "materijal";
  return "";
}
