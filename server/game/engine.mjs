// Tac-Tik rules and bots: plain JavaScript, no screen code. Shared by every screen of the app.
// Same rules as the web game (index.html), ported unchanged.
import { CONFIG } from './config.mjs';

export const tune = new Proxy({}, { get: (_, k) => CONFIG[k].value });
let seed = Date.now() | 0;
export function setSeed(n) { seed = n | 0; }
export function rng() {
  seed = (seed + 0x6D2B79F5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), seed | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

// =====================================================================================
// RULES ENGINE (pure: works on a board B = {nc, P, pieu} and the game state G)
// A board has 4 colours (2 or 4 players) or 6 colours (6 players); partners sit opposite.
// =====================================================================================
export const HOME = 100;
export const segOf = nc => nc === 6 ? tune.holesPerSeat6 : tune.holesPerSeat;
export const nhOf = nc => segOf(nc) * nc;
export const startOf = (c, nc) => c * segOf(nc) + tune.startOffset;
export const VALUES = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '12', 'P'];
export const PAL = { 4: ['y', 'g', 'r', 'b'], 6: ['y', 'g', 'k', 'r', 'b', 'w'] };
export const HEX = { y: '#f0b03a', g: '#6aa877', r: '#e2665b', b: '#5c8fd6', k: '#4b4650', w: '#f3ece2' };
export const HEXD = { y: '#b97f16', g: '#3f7a4d', r: '#ad3f36', b: '#3a64a8', k: '#25222a', w: '#b5a593' };
export const partnerC = (c, nc) => (c + nc / 2) % nc;
export const teamOf = (c, nc) => c % (nc / 2);
export const nTeams = nc => nc / 2;

export function newBoard(nc) { const a = []; for (let c = 0; c < nc; c++) a.push(c); return { nc, P: a.map(() => [-1, -1, -1, -1]), pieu: a.map(() => [false, false, false, false]) }; }
export function cloneB(B) { return { nc: B.nc, P: B.P.map(a => a.slice()), pieu: B.pieu.map(a => a.slice()) }; }
export function occAt(B, pos, color) { // who sits at pos (home positions belong to one colour)
  for (let s = 0; s < B.nc; s++) {
    if (pos >= HOME && s !== color) continue;
    for (let k = 0; k < 4; k++) if (B.P[s][k] === pos) return [s, k];
  }
  return null;
}
// forward n holes; returns [{to, path, passed}] (several when the pawn may turn into its home)
export function fwd(B, o, k, n) {
  const res = [], S = startOf(o, B.nc), NH = nhOf(B.nc), p0 = B.P[o][k], wasPieu = B.pieu[o][k];
  if (p0 < 0) return res;
  const path = [], passed = [];
  (function rec(pos, left) {
    if (left === 0) { res.push({ to: pos, path: path.slice(), passed: passed.slice() }); return; }
    const nexts = [];
    if (pos >= HOME) { if (pos - HOME < 3) nexts.push(pos + 1); }
    else {
      nexts.push((pos + 1) % NH);
      if (pos === S && !(path.length === 0 && wasPieu)) nexts.push(HOME);
    }
    for (const nx of nexts) {
      const oc = occAt(B, nx, o);
      if (nx >= HOME) { if (oc) continue; }
      else if (oc && B.pieu[oc[0]][oc[1]]) continue; // a pieu blocks everyone
      path.push(nx); if (oc) passed.push(oc);
      rec(nx, left - 1);
      path.pop(); if (oc) passed.pop();
    }
  })(p0, n);
  return res;
}
export function back4(B, o, k) {
  let pos = B.P[o][k]; if (pos < 0 || pos >= HOME) return null;
  const NH = nhOf(B.nc), path = [];
  for (let i = 0; i < 4; i++) {
    pos = (pos - 1 + NH) % NH;
    const oc = occAt(B, pos, o);
    if (oc && B.pieu[oc[0]][oc[1]]) return null;
    path.push(pos);
  }
  const oc = occAt(B, pos, o);
  return { to: pos, path, eat: oc ? [oc] : [] };
}
export function sameP(a, b) { return a && b && a[0] === b[0] && a[1] === b[1]; }
export function onBoard(pos) { return pos >= 0 && pos < HOME; }

// every legal move of value v for colour o ('7' gives one sub-move of up to rem holes)
export function movesFor(B, o, v, rem = 7) {
  const out = [];
  if (v === '1' || v === '10') {
    const k = B.P[o].indexOf(-1);
    if (k >= 0) {
      const S = startOf(o, B.nc), oc = occAt(B, S, o);
      if (!oc || oc[0] !== o) out.push({ t: 'start', o, k, to: S, path: [S], eat: oc ? [oc] : [] });
    }
  }
  if (['1', '2', '3', '5', '6', '8', '9', '10', '12'].includes(v)) {
    const n = +v;
    for (let k = 0; k < 4; k++) for (const r of fwd(B, o, k, n)) {
      const oc = r.to >= HOME ? null : occAt(B, r.to, o);
      const eat = oc && !(oc[0] === o && oc[1] === k) ? [oc] : [];
      out.push({ t: 'fwd', o, k, to: r.to, path: r.path, eat, steps: n });
    }
  }
  if (v === '4') for (let k = 0; k < 4; k++) { const r = back4(B, o, k); if (r) out.push({ t: 'back', o, k, to: r.to, path: r.path, eat: r.eat }); }
  if (v === 'P') {
    for (let k = 0; k < 4; k++) {
      if (!onBoard(B.P[o][k])) continue;
      for (let s = 0; s < B.nc; s++) for (let j = 0; j < 4; j++) {
        if (s === o && j === k) continue;
        if (!onBoard(B.P[s][j])) continue;
        if (B.pieu[s][j] && s !== o) continue; // only its owner swaps a pieu
        if (s === o && j < k && onBoard(B.P[o][j])) continue; // same swap listed once
        out.push({ t: 'swap', o, k, to: B.P[s][j], path: [B.P[s][j]], w: [s, j], eat: [] });
      }
    }
  }
  if (v === '7') {
    for (let k = 0; k < 4; k++) for (let n = 1; n <= rem; n++) for (const r of fwd(B, o, k, n)) {
      const mv = { t: 'fwd', o, k, to: r.to, path: r.path, eat: r.passed.filter(e => !(e[0] === o && e[1] === k)), steps: n, seven: true };
      if (canFinish7(applyB(B, mv), o, rem - n)) out.push(mv);
    }
  }
  return out;
}
export function canFinish7(B, o, rem) {
  if (rem === 0) return true;
  for (let k = 0; k < 4; k++) for (let n = 1; n <= rem; n++) for (const r of fwd(B, o, k, n)) {
    const mv = { t: 'fwd', o, k, to: r.to, path: r.path, eat: r.passed.filter(e => !(e[0] === o && e[1] === k)), steps: n };
    if (canFinish7(applyB(B, mv), o, rem - n)) return true;
  }
  return false;
}
export function applyB(B, mv) {
  const N = cloneB(B);
  for (const [s, j] of mv.eat) { N.P[s][j] = -1; N.pieu[s][j] = false; }
  if (mv.t === 'swap') {
    const [s, j] = mv.w; const a = N.P[mv.o][mv.k];
    N.P[mv.o][mv.k] = N.P[s][j]; N.P[s][j] = a; N.pieu[mv.o][mv.k] = false; N.pieu[s][j] = false;
  } else {
    N.P[mv.o][mv.k] = mv.to; N.pieu[mv.o][mv.k] = mv.t === 'start';
  }
  return N;
}
export const allHome = (B, c) => B.P[c].every(p => p >= HOME);
// seats and colours: with 2 players each seat owns two colours (s and s + 2)
export const seatColors = (G, s) => G.ns === 2 ? [s, s + 2] : [s];
export const seatOf = (G, c) => G.ns === 2 ? c % 2 : c;
export const partnerSeat = (G, s) => (s + G.ns / 2) % G.ns;
export const teamOfSeat = (G, s) => teamOf(seatColors(G, s)[0], G.B.nc);
export function ctrlColors(G, s) {
  if (G.ns === 2) return seatColors(G, s);
  return G.done[s] ? [partnerC(s, G.B.nc)] : [s];
}
export function ctrl(G, s) { return ctrlColors(G, s)[0]; }
// every move for a seat (a 7 already begun keeps to its colour)
export function seatMoves(G, s, v, rem = 7) {
  const cols = G.pend && v === '7' && G.pend.o != null ? [G.pend.o] : ctrlColors(G, s);
  return cols.flatMap(o => movesFor(G.B, o, v, rem));
}
export function cardMoves(G, s, card, rem) {
  // a 7 already begun: only that card plays, with the holes it has left
  if (G.pend && G.pend.seat === s) return card.id === G.pend.cid && seatMoves(G, s, '7', G.pend.rem).length > 0;
  if (card.v === 'J') return VALUES.some(v => seatMoves(G, s, v).length > 0);
  return seatMoves(G, s, card.v, rem).length > 0;
}
export function playable(G, s) { return G.hands[s].filter(c => cardMoves(G, s, c)); }

// ---- Game state --------------------------------------------------------------------
export function makeDeck() {
  const d = []; let id = 1;
  for (const v of VALUES) for (let i = 0; i < 4; i++) d.push({ id: id++, v });
  d.push({ id: id++, v: 'J' });
  return d;
}
export function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
export const fill = (n, v) => Array.from({ length: n }, () => (typeof v === 'function' ? v() : v));
export function newGame(seats, mode) {
  const ns = seats.length, nc = ns === 6 ? 6 : 4;
  return {
    mode, ns, phase: 'lobby', seats, B: newBoard(nc), hands: fill(ns, () => []), deck: shuffle(makeDeck()), discard: [],
    dealer: ns - 1, turn: 0, round: 0, gives: fill(ns, null), done: fill(ns, false),
    pend: null, last: null, n: 0, winner: null, log: [], host: null, seed: Math.floor(rng() * 1e9),
  };
}
export function logp(G, e) { G.log.push(e); if (G.log.length > 6) G.log.shift(); } // entries are {k, ...}: each viewer reads them in their own language
export function draw1(G) {
  if (!G.deck.length) { G.deck = shuffle(G.discard); G.discard = []; }
  return G.deck.pop();
}
export const handSizeOf = G => G.ns === 2 ? tune.handSize2 : tune.handSize;
export function startRound(G) {
  G.round++; G.dealer = (G.dealer + 1) % G.ns;
  for (let s = 0; s < G.ns; s++) G.done[s] = G.ns > 2 && allHome(G.B, s);
  const hs = handSizeOf(G);
  for (let i = 0; i < hs; i++) for (let s = 0; s < G.ns; s++) { const c = draw1(G); if (c) G.hands[s].push(c); }
  G.gives = fill(G.ns, null); G.pend = null;
  G.turn = (G.dealer + 1) % G.ns;
  logp(G, { k: 'round', r: G.round, n: hs });
  if (G.ns === 2) { G.phase = 'play'; return; } // no card exchange with 2 players
  G.phase = 'exchange';
  for (let s = 0; s < G.ns; s++) if (G.seats[s].kind === 'bot') G.gives[s] = botGive(G, s);
  if (G.gives.every(x => x != null)) resolveGives(G); // nobody left to choose
}
export function giveCard(G, s, cid) {
  if (G.phase !== 'exchange' || G.gives[s] != null) return false;
  if (!G.hands[s].some(c => c.id === cid)) return false;
  G.gives[s] = cid;
  if (G.gives.every(x => x != null)) resolveGives(G);
  return true;
}
export function resolveGives(G) {
  const moved = G.gives.map((cid, s) => { const i = G.hands[s].findIndex(c => c.id === cid); return G.hands[s].splice(i, 1)[0]; });
  for (let s = 0; s < G.ns; s++) G.hands[partnerSeat(G, s)].push(moved[s]);
  G.phase = 'play'; G.pend = null;
  logp(G, { k: 'swapped' });
  G.n++; G.last = { n: G.n, kind: 'exchange' };
}
// play one move (or one part of a 7) with card cid played as value `as`
export function playMove(G, s, cid, as, mv) {
  const card = G.hands[s].find(c => c.id === cid); if (!card) return false;
  if (G.phase !== 'play' || G.turn !== s) return false;
  if (G.pend && (G.pend.cid !== cid || as !== '7')) return false;
  const rem = G.pend ? G.pend.rem : 7;
  const legal = seatMoves(G, s, as, rem).some(m => m.o === mv.o && m.t === mv.t && m.k === mv.k && m.to === mv.to && (m.w ? sameP(m.w, mv.w) : !mv.w));
  if (!legal) return false;
  const from = G.B.P[mv.o][mv.k], wfrom = mv.w ? G.B.P[mv.w[0]][mv.w[1]] : null;
  G.B = applyB(G.B, mv);
  const step = { o: mv.o, k: mv.k, from, path: mv.path, eat: mv.eat, w: mv.w || null, wfrom };
  if (as === '7') {
    if (!G.pend) G.pend = { seat: s, cid, rem: 7, o: mv.o, steps: [] };
    G.pend.rem -= mv.steps; G.pend.steps.push(step);
    if (G.pend.rem > 0) { G.n++; G.last = { n: G.n, kind: 'part', seat: s, v: card.v, as, steps: [step] }; G.lc = { seat: s, v: card.v, as, kind: 'play' }; return true; }
    G.pend = null;
    finishCard(G, s, card, as, [step], true);
  } else finishCard(G, s, card, as, [step], false);
  return true;
}
export function describe(G, s, as, steps) {
  const st = steps[steps.length - 1];
  return { k: 'play', s, v: as, out: st.from < 0, sw: !!st.w, eat: steps.reduce((n, x) => n + x.eat.length, 0),
    home: steps.some(x => x.path.length && x.path[x.path.length - 1] >= HOME && x.from < HOME) };
}
export function finishCard(G, s, card, as, steps, partOfSeven) {
  G.hands[s] = G.hands[s].filter(c => c.id !== card.id); G.discard.push(card);
  G.n++; G.last = { n: G.n, kind: partOfSeven ? 'part' : 'play', seat: s, v: card.v, as, steps };
  G.lc = { seat: s, v: card.v, as, kind: 'play' };
  logp(G, describe(G, s, as, steps));
  afterPlay(G, s);
}
// no pawn of mine out on the track (all still in the camp or already home)
export const noneOnBoard = (G, s) => ctrlColors(G, s).every(c => G.B.P[c].every(p => !onBoard(p)));
export function discardCard(G, s, cid) {
  const card = G.hands[s].find(c => c.id === cid); if (!card) return false;
  if (playable(G, s).length) return false;
  if (tune.discardAll && noneOnBoard(G, s)) { // house rule asked for: no move and no pawn on the track = the whole hand goes
    const n = G.hands[s].length;
    G.discard.push(...G.hands[s]); G.hands[s] = [];
    G.n++; G.last = { n: G.n, kind: 'discard', seat: s, v: card.v, steps: [] };
    G.lc = { seat: s, v: card.v, as: card.v, kind: 'discard', all: n };
    logp(G, { k: 'discardAll', s, n });
  } else {
    G.hands[s] = G.hands[s].filter(c => c.id !== cid); G.discard.push(card);
    G.n++; G.last = { n: G.n, kind: 'discard', seat: s, v: card.v, steps: [] };
    G.lc = { seat: s, v: card.v, as: card.v, kind: 'discard' };
    logp(G, { k: 'discard', s, v: card.v });
  }
  afterPlay(G, s);
  return true;
}
export const teamColors = (nc, t) => { const a = []; for (let c = 0; c < nc; c++) if (teamOf(c, nc) === t) a.push(c); return a; };
export function afterPlay(G, s) {
  const nc = G.B.nc;
  for (let t = 0; t < nTeams(nc); t++) if (teamColors(nc, t).every(c => allHome(G.B, c))) {
    G.winner = t; G.phase = 'over'; logp(G, { k: 'win', t }); return;
  }
  if (G.ns > 2 && !G.done[s] && allHome(G.B, s) && G.hands[s].length) {
    G.discard.push(...G.hands[s]); G.hands[s] = [];
    logp(G, { k: 'finished', s });
  }
  nextTurn(G);
}
export function nextTurn(G) {
  for (let i = 1; i <= G.ns; i++) {
    const t = (G.turn + i) % G.ns;
    if (G.hands[t].length) { G.turn = t; return; }
  }
  startRound(G);
}

// ---- Bots ----------------------------------------------------------------------------
export function pawnVal(B, c, k) {
  const p = B.P[c][k];
  if (p < 0) return 0;
  if (p >= HOME) return 110 + (p - HOME) * 3;
  if (B.pieu[c][k]) return 10;
  const NH = nhOf(B.nc), d = (p - startOf(c, B.nc) + NH) % NH;
  return 12 + d * (72 / NH) * 1.3;
}
export function danger(B, c, k) { // an opponent pawn a few holes behind can hit it
  const p = B.P[c][k]; if (!onBoard(p) || B.pieu[c][k]) return 0;
  const NH = nhOf(B.nc), t = teamOf(c, B.nc);
  let r = 0;
  for (let s = 0; s < B.nc; s++) { if (teamOf(s, B.nc) === t) continue;
    for (let j = 0; j < 4; j++) { const q = B.P[s][j]; if (!onBoard(q)) continue;
      const d = (p - q + NH) % NH; if (d >= 1 && d <= 12 && d !== 11) r += 2.5; } }
  return r;
}
export function scoreB(B, t) { // t: the bot's team
  let sc = 0;
  const opp = nTeams(B.nc) - 1;
  for (let c = 0; c < B.nc; c++) {
    const mine = teamOf(c, B.nc) === t;
    for (let k = 0; k < 4; k++) {
      const v = pawnVal(B, c, k) - (mine ? danger(B, c, k) : 0);
      sc += mine ? v : -v * tune.botEatWeight / opp;
    }
  }
  return sc;
}
export function sevenPlans(B, o, rem, seq, out) {
  if (out.length > 250) return;
  if (rem === 0) { out.push(seq.slice()); return; }
  for (const mv of movesFor(B, o, '7', rem)) { seq.push(mv); sevenPlans(applyB(B, mv), o, rem - mv.steps, seq, out); seq.pop(); }
}
export function botPlan(G, s) {
  const t = teamOfSeat(G, s);
  let best = null;
  const have = new Set(G.hands[s].map(c => c.v));
  const consider = (cid, as, moves, cost) => {
    let B = G.B; for (const m of moves) B = applyB(B, m);
    const sc = scoreB(B, t) - cost + rng() * tune.botNoise;
    if (!best || sc > best.sc) best = { sc, cid, as, moves };
  };
  for (const c of G.hands[s]) {
    const vals = c.v === 'J' ? VALUES.filter(v => !have.has(v)) : [c.v];
    const cost = c.v === 'J' ? tune.botJokerCost : 0;
    for (const v of vals) {
      if (v === '7') {
        if (G.pend && G.pend.cid !== c.id) continue;
        const rem = G.pend ? G.pend.rem : 7;
        const cols = G.pend ? [G.pend.o] : ctrlColors(G, s);
        for (const o of cols) { const plans = []; sevenPlans(G.B, o, rem, [], plans); for (const p of plans) consider(c.id, v, p, cost); }
      } else {
        if (G.pend) continue;
        for (const m of seatMoves(G, s, v)) consider(c.id, v, [m], cost);
      }
    }
  }
  return best;
}
export const campOf = (G, cols) => cols.reduce((n, c) => n + G.B.P[c].filter(p => p < 0).length, 0);
export function keepVal(G, s, v) {
  const camp = campOf(G, ctrlColors(G, s));
  return { J: 10, '7': 8, P: 6, '4': 5, '1': camp ? 9 : 3.5, '10': camp ? 9 : 4.5 }[v] ?? (2 + (+v) / 12);
}
export function botGive(G, s) {
  const h = G.hands[s], p = partnerSeat(G, s);
  const pc = campOf(G, ctrlColors(G, p));
  const starts = h.filter(c => c.v === '1' || c.v === '10');
  const myCamp = campOf(G, ctrlColors(G, s));
  if (pc > 0 && starts.length && (starts.length > 1 || myCamp === 0)) return starts[0].id;
  let best = h[0];
  for (const c of h) if (keepVal(G, s, c.v) < keepVal(G, s, best.v) && !(c.v === 'J')) best = c;
  return best.id;
}
export function botAct(G, s) { // one whole turn
  if (G.phase === 'exchange') { if (G.gives[s] == null) giveCard(G, s, botGive(G, s)); return; }
  if (G.phase !== 'play' || G.turn !== s) return;
  const plan = botPlan(G, s);
  if (!plan) {
    let worst = G.hands[s][0];
    for (const c of G.hands[s]) if (keepVal(G, s, c.v) < keepVal(G, s, worst.v)) worst = c;
    discardCard(G, s, worst.id); return;
  }
  if (plan.as === '7') {
    const steps = []; const card = G.hands[s].find(c => c.id === plan.cid);
    for (const m of plan.moves) {
      const from = G.B.P[m.o][m.k];
      G.B = applyB(G.B, m); steps.push({ o: m.o, k: m.k, from, path: m.path, eat: m.eat, w: null });
    }
    G.pend = null;
    finishCard(G, s, card, '7', steps, false);
  } else playMove(G, s, plan.cid, plan.as, plan.moves[0]);
}

