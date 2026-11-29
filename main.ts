// Rubik's Cube solver for make.fun — rubiks-cube-solver-01-run-20261129.
// Kociemba two-phase algorithm, implemented from scratch in this file:
// cubie model, coordinate move tables, pruning tables built at runtime by
// breadth-first search, and iterative-deepening A* for both phases. Each
// cube is solved in all 24 whole-cube orientations (plus the inverse
// scramble in the 6 axis orientations) and the shortest verified solution
// is kept. No library code, no precomputed tables shipped, no clock, no
// randomness: every search limit is a node count, so two runs produce
// byte-identical output. One run solves all 10 cubes of a set in ~15 s,
// within the 60 s wall.
//
// Usage: node main.ts  (reads $MAKEFUN_INPUT_DIR or /input, writes
// $MAKEFUN_OUTPUT_DIR or /output, one solution.txt per instance id).

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ---------------------------------------------------------------- cube model
// Faces U R F D L B (0..5). A move is face*3+power: power 0 = quarter turn,
// 1 = half turn, 2 = counter-quarter. 18 moves total.
// Corners URF UFL ULB UBR DFR DLF DBL DRB (0..7); edges UR UF UL UB DR DF
// DL DB FR FL BL BR (0..11). A cube is cp/co (corners) and ep/eo (edges);
// cp[to] is the cubie now at position `to`, co/eo its orientation there.
// The six basic face turns below are the standard Kociemba definitions:
// applying turn f once maps the cubie at m.cp[to] to position `to` with the
// orientation shift m.co[to] (corners) / m.eo[to] (edges).

type Cubie = { cp: number[]; co: number[]; ep: number[]; eo: number[] };

const BASIC: Cubie[] = [
  // U
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  // R
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2],
    ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  // F
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0],
    ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  // D
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  // L
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0],
    ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  // B
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1],
    ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];

function solvedCube(): Cubie {
  return { cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] };
}

// Apply move `m` (a Cubie turn) to cube `c`: result = c then m.
function applyTurn(c: Cubie, m: Cubie): Cubie {
  const cp = new Array(8); const co = new Array(8);
  const ep = new Array(12); const eo = new Array(12);
  for (let to = 0; to < 8; to++) { const from = m.cp[to]; cp[to] = c.cp[from]; co[to] = (c.co[from] + m.co[to]) % 3; }
  for (let to = 0; to < 12; to++) { const from = m.ep[to]; ep[to] = c.ep[from]; eo[to] = (c.eo[from] + m.eo[to]) % 2; }
  return { cp, co, ep, eo };
}

// The 18 moves: face f, power p -> basic turn applied p+1 times.
const MOVES: Cubie[] = [];
for (let f = 0; f < 6; f++) {
  let m = solvedCube();
  for (let p = 0; p < 3; p++) { m = applyTurn(m, BASIC[f]); MOVES.push(m); }
}
const MOVE_NAMES = ['U', "U2", "U'", 'R', 'R2', "R'", 'F', 'F2', "F'", 'D', 'D2', "D'", 'L', 'L2', "L'", 'B', 'B2', "B'"];
const MOVE_FACE = [0, 0, 0, 1, 1, 1, 2, 2, 2, 3, 3, 3, 4, 4, 4, 5, 5, 5];

function applyMoves(c: Cubie, moves: number[]): Cubie {
  let cur = c;
  for (const m of moves) cur = applyTurn(cur, MOVES[m]);
  return cur;
}

function isSolved(c: Cubie): boolean {
  for (let i = 0; i < 8; i++) if (c.cp[i] !== i || c.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (c.ep[i] !== i || c.eo[i] !== 0) return false;
  return true;
}

// Inverse of a cubie state (the cube that undoes it).
function invertCube(c: Cubie): Cubie {
  const cp = new Array(8); const co = new Array(8);
  const ep = new Array(12); const eo = new Array(12);
  for (let i = 0; i < 8; i++) { cp[c.cp[i]] = i; co[c.cp[i]] = (3 - c.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { ep[c.ep[i]] = i; eo[c.ep[i]] = c.eo[i]; }
  return { cp, co, ep, eo };
}

// Inverse of a move list: reverse order, each move inverted (power 0 <-> 2).
function invertMoves(moves: number[]): number[] {
  const out = new Array(moves.length);
  for (let i = 0; i < moves.length; i++) {
    const m = moves[moves.length - 1 - i];
    out[i] = (m % 3 === 1) ? m : (m + (m % 3 === 0 ? 2 : -2));
  }
  return out;
}

// Merge consecutive same-face turns (U U' -> none, U U -> U2, U2 U -> U').
function compressMoves(moves: number[]): number[] {
  const out: number[] = [];
  for (const m of moves) {
    const f = MOVE_FACE[m];
    if (out.length > 0 && MOVE_FACE[out[out.length - 1]] === f) {
      const prev = out.pop() as number;
      const total = ((prev % 3) + 1 + (m % 3) + 1) % 4; // quarter turns mod 4
      if (total !== 0) out.push(f * 3 + (total - 1));
    } else out.push(m);
  }
  return out;
}

// ------------------------------------------------------- facelet conversions
// Facelet string: 54 letters, faces U R F D L B, nine facelets each, row by
// row as seen from outside (Kociemba order). Solved cube:
// UUUUUUUUURRRRRRRRRFFFFFFFFFDDDDDDDDDLLLLLLLLLBBBBBBBBB.
const FACES = 'URFDLB';
const CORNER_FACELET = [
  [8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11],
  [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51],
];
const EDGE_FACELET = [
  [5, 10], [7, 19], [3, 37], [1, 46],
  [32, 16], [28, 25], [30, 43], [34, 52],
  [23, 12], [21, 41], [50, 39], [48, 14],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

function faceletsToCube(s: string): Cubie {
  const c = solvedCube();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    const a = s[CORNER_FACELET[i][ori]];
    const b = s[CORNER_FACELET[i][(ori + 1) % 3]];
    const d = s[CORNER_FACELET[i][(ori + 2) % 3]];
    let j = -1;
    for (let k = 0; k < 8; k++) {
      if (CORNER_COLOR[k][0] === a && CORNER_COLOR[k][1] === b && CORNER_COLOR[k][2] === d) { j = k; break; }
    }
    c.cp[i] = j; c.co[i] = ori;
  }
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]]; const b = s[EDGE_FACELET[i][1]];
    let j = -1; let o = 0;
    for (let k = 0; k < 12; k++) {
      if (EDGE_COLOR[k][0] === a && EDGE_COLOR[k][1] === b) { j = k; o = 0; break; }
      if (EDGE_COLOR[k][0] === b && EDGE_COLOR[k][1] === a) { j = k; o = 1; break; }
    }
    c.ep[i] = j; c.eo[i] = o;
  }
  return c;
}

function cubeToFacelets(c: Cubie): string {
  const out = new Array(54);
  for (let i = 0; i < 6; i++) out[9 * i + 4] = FACES[i];
  for (let i = 0; i < 8; i++)
    for (let n = 0; n < 3; n++)
      out[CORNER_FACELET[i][(n + c.co[i]) % 3]] = CORNER_COLOR[c.cp[i]][n];
  for (let i = 0; i < 12; i++)
    for (let n = 0; n < 2; n++)
      out[EDGE_FACELET[i][(n + c.eo[i]) % 2]] = EDGE_COLOR[c.ep[i]][n];
  return out.join('');
}


// ------------------------------------------------------------ coordinates
// Phase 1: twist (corner orientation, 3^7 = 2187), flip (edge orientation,
// 2^11 = 2048), slice (positions of the 4 middle-slice edges among the 12
// edge slots, C(12,4) = 495, combinatorial number system). Solved slice
// coordinate is 494 (slice edges in slots 8..11); twist and flip are 0.
// Phase 2: corner permutation (8! = 40320), edge permutation of the 8 UD
// edges (40320), middle-slice permutation (4! = 24). All move tables and
// pruning tables are built at runtime from the definitions above.

const Cnk: number[][] = [];
for (let n = 0; n <= 12; n++) {
  Cnk.push([]);
  for (let k = 0; k <= 12; k++) Cnk[n][k] = 0;
  Cnk[n][0] = 1;
  for (let k = 1; k <= n; k++) Cnk[n][k] = Cnk[n - 1][k - 1] + Cnk[n - 1][k];
}
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];

function twistOf(co: number[]): number {
  let t = 0;
  for (let i = 6; i >= 0; i--) t = t * 3 + co[i];
  return t;
}
function twistRep(t: number): Cubie {
  const c = solvedCube();
  let sum = 0;
  for (let i = 0; i < 7; i++) { c.co[i] = t % 3; sum += c.co[i]; t = (t / 3) | 0; }
  c.co[7] = (3 - (sum % 3)) % 3;
  return c;
}
function flipOf(eo: number[]): number {
  let f = 0;
  for (let i = 10; i >= 0; i--) f = f * 2 + eo[i];
  return f;
}
function flipRep(f: number): Cubie {
  const c = solvedCube();
  let sum = 0;
  for (let i = 0; i < 11; i++) { c.eo[i] = f % 2; sum += c.eo[i]; f = (f / 2) | 0; }
  c.eo[11] = sum % 2;
  return c;
}
function sliceOf(ep: number[]): number {
  const pos: number[] = [];
  for (let i = 0; i < 12; i++) if (ep[i] >= 8) pos.push(i);
  return Cnk[pos[0]][1] + Cnk[pos[1]][2] + Cnk[pos[2]][3] + Cnk[pos[3]][4];
}
const SOLVED_SLICE = 494;
function sliceRep(s: number): Cubie {
  const c = solvedCube();
  const pos = [0, 0, 0, 0];
  for (let k = 3; k >= 0; k--) {
    let p = k;
    while (Cnk[p + 1][k + 1] <= s) p++;
    pos[k] = p; s -= Cnk[p][k + 1];
  }
  let u = 0; let m = 8;
  for (let i = 0; i < 12; i++) {
    if (i === pos[0] || i === pos[1] || i === pos[2] || i === pos[3]) c.ep[i] = m++;
    else c.ep[i] = u++;
  }
  return c;
}
function permRank(p: number[]): number {
  let r = 0;
  for (let i = 0; i < p.length; i++) {
    let smaller = 0;
    for (let j = i + 1; j < p.length; j++) if (p[j] < p[i]) smaller++;
    r += smaller * FACT[p.length - 1 - i];
  }
  return r;
}
function permUnrank(r: number, n: number): number[] {
  const avail: number[] = [];
  for (let i = 0; i < n; i++) avail.push(i);
  const out = new Array(n);
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const idx = (r / f) | 0;
    r -= idx * f;
    out[i] = avail.splice(idx, 1)[0];
  }
  return out;
}
function cpermOf(cp: number[]): number { return permRank(cp); }
function epermOf(ep: number[]): number { return permRank(ep.slice(0, 8)); }
function mpermOf(ep: number[]): number { return permRank(ep.slice(8).map((v) => v - 8)); }

// Phase-2 moves: U U2 U' D D2 D' R2 L2 F2 B2 (quarter turns of U/D, half
// turns of the side faces — these keep the cube inside subgroup H).
const P2 = [0, 1, 2, 9, 10, 11, 4, 13, 7, 16];

// Move tables, built once at startup.
const twistMove = new Uint16Array(2187 * 18);
const flipMove = new Uint16Array(2048 * 18);
const sliceMove = new Uint16Array(495 * 18);
const cpermMove = new Uint16Array(40320 * 10);
const epermMove = new Uint16Array(40320 * 10);
const mpermMove = new Uint8Array(24 * 10);

function buildMoveTables(): void {
  for (let t = 0; t < 2187; t++) {
    const rep = twistRep(t);
    for (let m = 0; m < 18; m++) twistMove[t * 18 + m] = twistOf(applyTurn(rep, MOVES[m]).co);
  }
  for (let f = 0; f < 2048; f++) {
    const rep = flipRep(f);
    for (let m = 0; m < 18; m++) flipMove[f * 18 + m] = flipOf(applyTurn(rep, MOVES[m]).eo);
  }
  for (let s = 0; s < 495; s++) {
    const rep = sliceRep(s);
    for (let m = 0; m < 18; m++) sliceMove[s * 18 + m] = sliceOf(applyTurn(rep, MOVES[m]).ep);
  }
  for (let c = 0; c < 40320; c++) {
    const rep = permUnrank(c, 8);
    for (let k = 0; k < 10; k++) {
      const mv = MOVES[P2[k]].cp;
      const np = new Array(8);
      for (let to = 0; to < 8; to++) np[to] = rep[mv[to]];
      cpermMove[c * 10 + k] = permRank(np);
    }
  }
  for (let e = 0; e < 40320; e++) {
    const rep = permUnrank(e, 8);
    for (let k = 0; k < 10; k++) {
      const mv = MOVES[P2[k]].ep;
      const np = new Array(8);
      for (let to = 0; to < 8; to++) np[to] = rep[mv[to]];
      epermMove[e * 10 + k] = permRank(np);
    }
  }
  for (let m = 0; m < 24; m++) {
    const rep = permUnrank(m, 4);
    for (let k = 0; k < 10; k++) {
      const mv = MOVES[P2[k]].ep;
      const np = new Array(4);
      for (let to = 0; to < 4; to++) np[to] = rep[mv[8 + to] - 8];
      mpermMove[m * 10 + k] = permRank(np);
    }
  }
}

// ------------------------------------------------------- pruning tables (BFS)
// sliceTwistPrun[s*2187+t], sliceFlipPrun[s*2048+f]: phase-1 distance to
// the subgroup H. cpermPrun, epermPrun, mpermPrun: phase-2 distances.
// mepermPrun[m*40320+e]: combined phase-2 distance over (mperm, eperm).
let sliceTwistPrun: Uint8Array;
let sliceFlipPrun: Uint8Array;
let cpermPrun: Uint8Array;
let epermPrun: Uint8Array;
let mpermPrun: Uint8Array;
let mepermPrun: Uint8Array;
let cmpermPrun: Uint8Array;

function bfsPrune(size: number, start: number, next: (cur: number, move: number) => number, numMoves: number): Uint8Array {
  const prun = new Uint8Array(size);
  prun.fill(255);
  const q = new Int32Array(size);
  let head = 0; let tail = 0;
  prun[start] = 0; q[tail++] = start;
  while (head < tail) {
    const cur = q[head++];
    const d = prun[cur] + 1;
    for (let m = 0; m < numMoves; m++) {
      const nxt = next(cur, m);
      if (prun[nxt] === 255) { prun[nxt] = d; q[tail++] = nxt; }
    }
  }
  return prun;
}

function buildPruningTables(): void {
  sliceTwistPrun = bfsPrune(495 * 2187, SOLVED_SLICE * 2187, (cur, m) => {
    const s = (cur / 2187) | 0; const t = cur % 2187;
    return sliceMove[s * 18 + m] * 2187 + twistMove[t * 18 + m];
  }, 18);
  sliceFlipPrun = bfsPrune(495 * 2048, SOLVED_SLICE * 2048, (cur, m) => {
    const s = (cur / 2048) | 0; const f = cur % 2048;
    return sliceMove[s * 18 + m] * 2048 + flipMove[f * 18 + m];
  }, 18);
  cpermPrun = bfsPrune(40320, 0, (cur, k) => cpermMove[cur * 10 + k], 10);
  epermPrun = bfsPrune(40320, 0, (cur, k) => epermMove[cur * 10 + k], 10);
  mpermPrun = bfsPrune(24, 0, (cur, k) => mpermMove[cur * 10 + k], 10);
  mepermPrun = bfsPrune(24 * 40320, 0, (cur, k) => {
    const m = (cur / 40320) | 0; const e = cur % 40320;
    return mpermMove[m * 10 + k] * 40320 + epermMove[e * 10 + k];
  }, 10);
  cmpermPrun = bfsPrune(40320 * 24, 0, (cur, k) => {
    const c = (cur / 24) | 0; const m = cur % 24;
    return cpermMove[c * 10 + k] * 24 + mpermMove[m * 10 + k];
  }, 10);
}

// Phase-2 heuristic: the strongest of the three combined pruning tables.
function h2fn(c: number, e: number, m: number): number {
  const a = cpermPrun[c];
  const b = mepermPrun[m * 40320 + e];
  const d = cmpermPrun[c * 24 + m];
  return a > b ? (a > d ? a : d) : (b > d ? b : d);
}


// ------------------------------------------------------------------- search
// All limits are node counts, never wall time, so the output is fully
// deterministic: two runs of the program produce byte-identical files.
type Budget = { used: number; cap: number; exhausted: boolean };
function bump(b: Budget): boolean {
  b.used++;
  if (b.used > b.cap) { b.exhausted = true; return false; }
  return true;
}

// Node budgets (tuned on the practice set; grade-local 2026-11-29:
// 192 moves, score 677.315, ~15 s wall for the whole set).
// Measured node rate is ~20M nodes/s on this machine. PER_CUBE_NODES is
// the total per cube, split across orientations by solveCube (identity
// 8M, inverse identity 5M, 5 other axes 3.5M each, 5 inverse axes 1.2M
// each, 18 twists 0.5M each on leftover). Internal caps scale with the
// orientation budget (enum 30%, deep phase-2 15%) so a thin orientation
// cannot sink its whole budget into one enumeration or one call.
const PER_CUBE_NODES = 30000000;
const PHASE1_SOLUTIONS = 2000;
const ENUM_NODES = 12000000;
const PHASE2_CALL_NODES = 2000000;
const GOOD_TOTAL = 17; // stop improving a cube once a solution this short exists

type Ctrl = { stop: boolean };

// Phase 1: enumerate solutions of exactly `depth` moves from (t, f, s) to
// the subgroup H (twist 0, flip 0, slice 494). onSol is called per solution;
// returning true stops the enumeration.
function dfs1(t: number, f: number, s: number, depth: number, prevFace: number,
  moves: number[], budget: Budget, ctrl: Ctrl,
  onSol: (moves: number[]) => boolean): void {
  if (ctrl.stop || !bump(budget)) return;
  if (depth === 0) {
    if (t === 0 && f === 0 && s === SOLVED_SLICE) {
      if (onSol(moves.slice())) ctrl.stop = true;
    }
    return;
  }
  const h = Math.max(sliceTwistPrun[s * 2187 + t], sliceFlipPrun[s * 2048 + f]);
  if (h > depth) return;
  for (let m = 0; m < 18; m++) {
    const face = MOVE_FACE[m];
    if (face === prevFace) continue;
    moves.push(m);
    dfs1(twistMove[t * 18 + m], flipMove[f * 18 + m], sliceMove[s * 18 + m],
      depth - 1, face, moves, budget, ctrl, onSol);
    moves.pop();
    if (ctrl.stop || budget.exhausted) return;
  }
}

// Phase 2: IDA* from (c, e, m) inside H to solved, using only the 10
// phase-2 moves. Opposite-face quarter turns commute, so one order per
// commuting pair is kept (D never right after U, L2 never after R2,
// B2 never after F2) — every state stays reachable, the tree shrinks.
// Scratch space for phase-2 move ordering, one row per recursion depth
// (depth never exceeds 18). Ordering the child moves by their heuristic,
// lowest first, finds shallow solutions with far fewer nodes than a fixed
// order: the search follows the most promising branch first at every level.
const ORDER_K: number[][] = [];
const ORDER_H: number[][] = [];
for (let d = 0; d <= 20; d++) { ORDER_K.push(new Array(10).fill(0)); ORDER_H.push(new Array(10).fill(0)); }

function dfs2(c: number, e: number, m: number, depth: number, prevFace: number,
  moves: number[], holder: { sol: number[] | null }, budget: Budget): void {
  if (holder.sol !== null || !bump(budget)) return;
  if (depth === 0) {
    if (c === 0 && e === 0 && m === 0) holder.sol = moves.slice();
    return;
  }
  const h = h2fn(c, e, m);
  if (h > depth) return;
  const ok = ORDER_K[depth];
  const oh = ORDER_H[depth];
  let n = 0;
  for (let k = 0; k < 10; k++) {
    const mv = P2[k];
    const face = MOVE_FACE[mv];
    if (face === prevFace) continue;
    if (prevFace === 0 && face === 3) continue;
    if (prevFace === 1 && face === 4) continue;
    if (prevFace === 2 && face === 5) continue;
    const ch = h2fn(cpermMove[c * 10 + k], epermMove[e * 10 + k], mpermMove[m * 10 + k]);
    // Insertion-sort the move into the ordered list (ascending heuristic).
    let idx = n;
    ok[idx] = k; oh[idx] = ch;
    while (idx > 0 && oh[idx] < oh[idx - 1]) {
      const tk = ok[idx]; ok[idx] = ok[idx - 1]; ok[idx - 1] = tk;
      const th = oh[idx]; oh[idx] = oh[idx - 1]; oh[idx - 1] = th;
      idx--;
    }
    n++;
  }
  for (let i = 0; i < n; i++) {
    const k = ok[i];
    const mv = P2[k];
    moves.push(mv);
    dfs2(cpermMove[c * 10 + k], epermMove[e * 10 + k], mpermMove[m * 10 + k],
      depth - 1, MOVE_FACE[mv], moves, holder, budget);
    moves.pop();
    if (holder.sol !== null || budget.exhausted) return;
  }
}

type Phase2Result = { sol: number[] | null; complete: boolean };

// IDA* phase-2 search. complete=true means every depth up to maxDepth was
// fully explored (no solution exists within it); complete=false means the
// node cap stopped the search (inconclusive — a retry with a bigger cap
// may still find one).
function phase2Search(c: number, e: number, m: number, maxDepth: number,
  parent: Budget, callCap: number): Phase2Result {
  const h0 = h2fn(c, e, m);
  const local: Budget = { used: 0, cap: callCap, exhausted: false };
  for (let depth = h0; depth <= maxDepth; depth++) {
    const holder: { sol: number[] | null } = { sol: null };
    dfs2(c, e, m, depth, -1, [], holder, local);
    if (holder.sol !== null) {
      parent.used += local.used;
      if (parent.used > parent.cap) parent.exhausted = true;
      return { sol: holder.sol, complete: true };
    }
    if (local.exhausted) break;
    if (parent.used + local.used > parent.cap) { parent.exhausted = true; break; }
  }
  const complete = !local.exhausted && parent.used + local.used <= parent.cap;
  parent.used += local.used;
  if (parent.used > parent.cap) parent.exhausted = true;
  return { sol: null, complete };
}

type Solution = { moves: number[]; total: number };

// Two-phase solve of one cube: deepen phase 1 until its first solutions
// appear (the minimal depth is not the heuristic bound — it can sit several
// levels above it), then solve phase 2 for the enumerated solutions, easiest
// first (lowest phase-2 heuristic), in two passes: a cheap pass with a
// small node cap to establish a good total early (which tightens every
// later call's limit), then a deep pass on the states the cheap pass left
// inconclusive. Up to three deeper phase-1 depths are tried (a longer
// phase 1 can give a shorter total, e.g. 12+6=18 < 10+11=21).
function twoPhase(orig: Cubie, budget: Budget): Solution | null {
  const t0 = twistOf(orig.co);
  const f0 = flipOf(orig.eo);
  const s0 = sliceOf(orig.ep);
  const h1 = Math.max(sliceTwistPrun[s0 * 2187 + t0], sliceFlipPrun[s0 * 2048 + f0]);
  let best: Solution | null = null;
  let minDepthFound = -1;
  for (let d1 = h1; d1 <= 14; d1++) {
    if (budget.exhausted) break;
    if (best !== null && best.total <= GOOD_TOTAL) break;
    if (minDepthFound >= 0 && d1 > minDepthFound + 3) break;
    const sols: number[][] = [];
    const ctrl: Ctrl = { stop: false };
    // The enumeration of one depth gets its own node cap so a wide tree
    // cannot eat the whole per-cube budget before phase 2 runs.
    const enumBudget: Budget = {
      used: 0,
      cap: Math.min(ENUM_NODES, Math.floor(budget.cap * 0.30), Math.max(0, budget.cap - budget.used)),
      exhausted: false,
    };
    dfs1(t0, f0, s0, d1, -1, [], enumBudget, ctrl, (p1) => {
      sols.push(p1.slice());
      if (sols.length >= PHASE1_SOLUTIONS) return true;
      if (budget.exhausted || enumBudget.exhausted) return true;
      return false;
    });
    budget.used += enumBudget.used;
    if (budget.used > budget.cap) budget.exhausted = true;
    if (sols.length > 0 && minDepthFound < 0) minDepthFound = d1;
    // Score every phase-1 end state by its phase-2 heuristic and try the
    // easiest first: a state whose heuristic already exceeds the limit
    // cannot improve the total and is skipped without any search.
    type EndState = { p1: number[]; c: number; e: number; m: number; h: number };
    const ends: EndState[] = [];
    for (const p1 of sols) {
      const end = applyMoves(orig, p1);
      const c = cpermOf(end.cp); const e = epermOf(end.ep); const m = mpermOf(end.ep);
      ends.push({ p1, c, e, m, h: h2fn(c, e, m) });
    }
    ends.sort((a, b) => a.h - b.h);
    const consider = (info: EndState, callCap: number): boolean => {
      // Returns true when this state was left inconclusive (cap hit).
      const limit = best !== null ? best.total - d1 - 1 : 13;
      if (limit < info.h) return false;
      const res = phase2Search(info.c, info.e, info.m, limit, budget, callCap);
      if (res.sol !== null) {
        const moves = compressMoves(info.p1.concat(res.sol));
        if (best === null || moves.length < best.total) {
          best = { moves, total: moves.length };
        }
        return false;
      }
      return !res.complete;
    };
    // Pass A: cheap cap, establish a total fast. Bounded: only the most
    // promising end states (lowest phase-2 heuristic) and at most ~30% of
    // the orientation budget. With PHASE1_SOLUTIONS raised to 2000 an
    // unbounded pass A would burn the whole budget on cheap tries.
    const passAStart = budget.used;
    const passACap = Math.floor(budget.cap * 0.30);
    const pending: EndState[] = [];
    let triedA = 0;
    for (const info of ends) {
      if (best !== null && best.total <= GOOD_TOTAL) break;
      if (budget.exhausted) break;
      if (triedA >= 200) break;
      if (budget.used - passAStart >= passACap) break;
      triedA++;
      if (consider(info, 20000)) pending.push(info);
    }
    // Pass B: deep cap on the inconclusive states, easiest first.
    // The deep cap scales with the orientation budget so thin orientations
    // cannot sink their whole budget into one phase-2 call.
    const deepCap = Math.min(PHASE2_CALL_NODES, Math.max(20000, Math.floor(budget.cap * 0.15)));
    for (const info of pending) {
      if (best !== null && best.total <= GOOD_TOTAL) break;
      if (budget.exhausted) break;
      consider(info, deepCap);
    }
    if (best === null && ends.length > 0 && !budget.exhausted) {
      // Nothing solved at this depth: retry the easiest end state with a
      // generous limit before giving up on the depth.
      const info = ends[0];
      const res = phase2Search(info.c, info.e, info.m, 18, budget, Math.min(500000, Math.max(20000, Math.floor(budget.cap * 0.15))));
      if (res.sol !== null) {
        const moves = compressMoves(info.p1.concat(res.sol));
        best = { moves, total: moves.length };
      }
    }
  }
  return best;
}

// Attempt plan (P0-1 + P0-2): the identity orientation keeps a near-full
// budget (it defines the baseline result), the inverse identity keeps its
// proven budget, the other 5 axes get a solid share, the inverse axes a
// smaller share, and the 18 remaining twists run only on leftover budget.
// Every cap is a node count, so the run stays fully deterministic.
type Attempt = { inverse: boolean; rot: number; cap: number };
const ATTEMPTS: Attempt[] = (() => {
  const list: Attempt[] = [];
  list.push({ inverse: false, rot: 0, cap: 8000000 });
  list.push({ inverse: true, rot: 0, cap: 5000000 });
  for (let r = 1; r <= 5; r++) list.push({ inverse: false, rot: r, cap: 3500000 });
  for (let r = 1; r <= 5; r++) list.push({ inverse: true, rot: r, cap: 1200000 });
  for (let r = 6; r < 24; r++) list.push({ inverse: false, rot: r, cap: 500000 });
  return list;
})();

function solveCube(orig: Cubie, budget: Budget): Solution | null {
  const facelets = cubeToFacelets(orig);
  const invFacelets = cubeToFacelets(invertCube(orig));
  let best: Solution | null = null;
  for (const a of ATTEMPTS) {
    if (budget.exhausted) break;
    if (best !== null && best.total <= GOOD_TOTAL) break;
    const remaining = budget.cap - budget.used;
    if (remaining <= 100000) break;
    const cap = Math.min(a.cap, remaining);
    const sub: Budget = { used: 0, cap, exhausted: false };
    const src = a.inverse ? invFacelets : facelets;
    const rc = faceletsToCube(relabelFacelets(src, ROTATIONS[a.rot].phi, ROTATIONS[a.rot].perm));
    const s = twoPhase(rc, sub);
    budget.used += sub.used;
    if (budget.used > budget.cap) budget.exhausted = true;
    if (s !== null) {
      let moves = mapMovesBack(s.moves, ROTATIONS[a.rot].invPhi);
      if (a.inverse) moves = compressMoves(invertMoves(moves));
      // Safety: only accept a mapped solution our own model says solves.
      if (moves.length > 0 && isSolved(applyMoves(orig, moves))) {
        if (best === null || moves.length < best.total) best = { moves, total: moves.length };
      }
    }
  }
  return best;
}

// ---------------------------------------------------------------------- main
function main(): void {
  buildMoveTables();
  buildPruningTables();
  const inputDir = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  const ids = readdirSync(inputDir).sort();
  for (const id of ids) {
    const facelets = readFileSync(join(inputDir, id, 'cube.txt'), 'utf8').trim();
    const cube = faceletsToCube(facelets);
    const budget: Budget = { used: 0, cap: PER_CUBE_NODES, exhausted: false };
    const sol = solveCube(cube, budget);
    let moves: number[] = sol !== null ? sol.moves : [];
    // Safety net: never emit a move list our own model says does not solve.
    if (moves.length > 0 && !isSolved(applyMoves(cube, moves))) moves = [];
    mkdirSync(join(outputDir, id), { recursive: true });
    writeFileSync(join(outputDir, id, 'solution.txt'),
      moves.map((m) => MOVE_NAMES[m]).join(' ') + '\n');
  }
}


// ==================== rotation machinery (prototype for P0-1) ====================
// Face direction vectors: U=+y, R=+x, F=+z, D=-y, L=-x, B=-z.
const FACE_DIR = [[0, 1, 0], [1, 0, 0], [0, 0, 1], [0, -1, 0], [-1, 0, 0], [0, 0, -1]];
const OPP = [3, 4, 5, 0, 1, 2];

function cross3(a: number[], b: number[]): number[] {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
function faceOfDir(d: number[]): number {
  for (let f = 0; f < 6; f++)
    if (FACE_DIR[f][0] === d[0] && FACE_DIR[f][1] === d[1] && FACE_DIR[f][2] === d[2]) return f;
  return -1;
}

// phi for (up=u, front=w): phi maps old face -> new face. The third axis is
// fixed by the right-hand rule: dir(u) x dir(w) = dir(r) maps to R.
function buildPhi(u: number, w: number): number[] {
  const r = faceOfDir(cross3(FACE_DIR[u], FACE_DIR[w]));
  const phi = new Array(6);
  phi[u] = 0; phi[w] = 2; phi[r] = 1;
  phi[OPP[u]] = 3; phi[OPP[w]] = 5; phi[OPP[r]] = 4;
  return phi;
}

const cornerByFaces = new Map<string, number>();
for (let i = 0; i < 8; i++) {
  const fs = CORNER_FACELET[i].map((p) => (p / 9) | 0).sort((a, b) => a - b).join(',');
  cornerByFaces.set(fs, i);
}
const edgeByFaces = new Map<string, number>();
for (let i = 0; i < 12; i++) {
  const fs = EDGE_FACELET[i].map((p) => (p / 9) | 0).sort((a, b) => a - b).join(',');
  edgeByFaces.set(fs, i);
}

// Facelet position permutation for a rotation: a sticker on old face f moves
// to new face phi[f]; within a corner/edge the facelet follows its face.
function buildFaceletPerm(phi: number[]): number[] {
  const perm = new Array(54).fill(-1);
  for (let f = 0; f < 6; f++) perm[9 * f + 4] = 9 * phi[f] + 4;
  for (let i = 0; i < 8; i++) {
    const faces = CORNER_FACELET[i].map((p) => (p / 9) | 0);
    const key = faces.map((f) => phi[f]).sort((a, b) => a - b).join(',');
    const j = cornerByFaces.get(key) as number;
    for (let n = 0; n < 3; n++) {
      const tf = phi[faces[n]];
      for (let m = 0; m < 3; m++)
        if (((CORNER_FACELET[j][m] / 9) | 0) === tf) { perm[CORNER_FACELET[i][n]] = CORNER_FACELET[j][m]; break; }
    }
  }
  for (let i = 0; i < 12; i++) {
    const faces = EDGE_FACELET[i].map((p) => (p / 9) | 0);
    const key = faces.map((f) => phi[f]).sort((a, b) => a - b).join(',');
    const j = edgeByFaces.get(key) as number;
    for (let n = 0; n < 2; n++) {
      const tf = phi[faces[n]];
      for (let m = 0; m < 2; m++)
        if (((EDGE_FACELET[j][m] / 9) | 0) === tf) { perm[EDGE_FACELET[i][n]] = EDGE_FACELET[j][m]; break; }
    }
  }
  return perm;
}

// Relabel a facelet string into a rotated frame: newStr[perm[p]] = phi(oldStr[p]).
function relabelFacelets(s: string, phi: number[], perm: number[]): string {
  const out = new Array(54);
  for (let p = 0; p < 54; p++) out[perm[p]] = FACES[phi[FACES.indexOf(s[p])]];
  return out.join('');
}

type Rotation = { phi: number[]; invPhi: number[]; perm: number[]; up: number; front: number };

function buildRotations(): Rotation[] {
  const axisFront: Record<number, number> = { 0: 2, 3: 2, 2: 0, 5: 0, 1: 2, 4: 2 };
  const ordered: [number, number][] = [[0, 2]];
  for (const u of [3, 2, 5, 1, 4]) ordered.push([u, axisFront[u]]);
  for (let u = 0; u < 6; u++)
    for (const w of [0, 1, 2, 3, 4, 5]) {
      if (w === u || w === OPP[u]) continue;
      if (ordered.some(([a, b]) => a === u && b === w)) continue;
      ordered.push([u, w]);
    }
  return ordered.map(([u, w]) => {
    const phi = buildPhi(u, w);
    const invPhi = new Array(6);
    for (let f = 0; f < 6; f++) invPhi[phi[f]] = f;
    return { phi, invPhi, perm: buildFaceletPerm(phi), up: u, front: w };
  });
}

const ROTATIONS: Rotation[] = buildRotations();

function mapMovesBack(moves: number[], invPhi: number[]): number[] {
  return compressMoves(moves.map((m) => invPhi[MOVE_FACE[m]] * 3 + (m % 3)));
}


main();
