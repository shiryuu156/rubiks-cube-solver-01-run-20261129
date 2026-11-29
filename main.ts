// Rubik's Cube solver for make.fun — rubiks-cube-solver-01-run-20261129.
// Kociemba two-phase algorithm, implemented from scratch in this file:
// cubie model, coordinate move tables, pruning tables built at runtime by
// breadth-first search, and iterative-deepening A* for both phases. No
// library code, no precomputed tables shipped, no clock, no randomness:
// every search limit is a node count, so two runs produce byte-identical
// output. One run solves all 10 cubes of a set within the 60 s wall.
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

// Node budgets (tuned on the practice set; see the run notes in the repo).
const PER_CUBE_NODES = 1000000;
const PHASE1_SOLUTIONS = 150;
const PHASE2_CALL_NODES = 80000;
const GOOD_TOTAL = 18; // stop improving a cube once a solution this short exists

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
function dfs2(c: number, e: number, m: number, depth: number, prevFace: number,
  moves: number[], holder: { sol: number[] | null }, budget: Budget): void {
  if (holder.sol !== null || !bump(budget)) return;
  if (depth === 0) {
    if (c === 0 && e === 0 && m === 0) holder.sol = moves.slice();
    return;
  }
  const h = Math.max(cpermPrun[c], mepermPrun[m * 40320 + e]);
  if (h > depth) return;
  for (let k = 0; k < 10; k++) {
    const mv = P2[k];
    const face = MOVE_FACE[mv];
    if (face === prevFace) continue;
    if (prevFace === 0 && face === 3) continue;
    if (prevFace === 1 && face === 4) continue;
    if (prevFace === 2 && face === 5) continue;
    moves.push(mv);
    dfs2(cpermMove[c * 10 + k], epermMove[e * 10 + k], mpermMove[m * 10 + k],
      depth - 1, face, moves, holder, budget);
    moves.pop();
    if (holder.sol !== null || budget.exhausted) return;
  }
}

function phase2Search(c: number, e: number, m: number, maxDepth: number,
  parent: Budget, callCap: number): number[] | null {
  const h0 = Math.max(cpermPrun[c], mepermPrun[m * 40320 + e]);
  const local: Budget = { used: 0, cap: callCap, exhausted: false };
  for (let depth = h0; depth <= maxDepth; depth++) {
    const holder: { sol: number[] | null } = { sol: null };
    dfs2(c, e, m, depth, -1, [], holder, local);
    if (holder.sol !== null) {
      parent.used += local.used;
      if (parent.used > parent.cap) parent.exhausted = true;
      return holder.sol;
    }
    if (local.exhausted) break;
    if (parent.used + local.used > parent.cap) { parent.exhausted = true; break; }
  }
  parent.used += local.used;
  if (parent.used > parent.cap) parent.exhausted = true;
  return null;
}

type Solution = { moves: number[]; total: number };

// Two-phase solve of one cube: enumerate phase-1 solutions at increasing
// depth, solve phase 2 for each, keep the shortest total.
function twoPhase(orig: Cubie, budget: Budget): Solution | null {
  const t0 = twistOf(orig.co);
  const f0 = flipOf(orig.eo);
  const s0 = sliceOf(orig.ep);
  const h1 = Math.max(sliceTwistPrun[s0 * 2187 + t0], sliceFlipPrun[s0 * 2048 + f0]);
  let best: Solution | null = null;
  let firstP1: number[] | null = null;
  for (let d1 = h1; d1 <= h1 + 2; d1++) {
    if (budget.exhausted) break;
    if (best !== null && best.total <= GOOD_TOTAL) break;
    let count = 0;
    const ctrl: Ctrl = { stop: false };
    dfs1(t0, f0, s0, d1, -1, [], budget, ctrl, (p1) => {
      if (firstP1 === null) firstP1 = p1.slice();
      count++;
      const end = applyMoves(orig, p1);
      const limit = best !== null ? best.total - d1 - 1 : 13;
      if (limit >= 0) {
        const p2 = phase2Search(cpermOf(end.cp), epermOf(end.ep), mpermOf(end.ep),
          limit, budget, PHASE2_CALL_NODES);
        if (p2 !== null) {
          const moves = compressMoves(p1.concat(p2));
          if (best === null || moves.length < best.total) {
            best = { moves, total: moves.length };
          }
        }
      }
      if (count >= PHASE1_SOLUTIONS) return true;
      if (best !== null && best.total <= GOOD_TOTAL) return true;
      if (budget.exhausted) return true;
      return false;
    });
    if (best === null && firstP1 !== null && !budget.exhausted) {
      // Phase 2 failed for every enumerated phase-1 solution at this depth:
      // retry the first one with a generous limit before giving up on it.
      const end = applyMoves(orig, firstP1);
      const p2 = phase2Search(cpermOf(end.cp), epermOf(end.ep), mpermOf(end.ep),
        18, budget, 200000);
      if (p2 !== null) {
        const moves = compressMoves(firstP1.concat(p2));
        best = { moves, total: moves.length };
      }
    }
    if (best !== null && best.total <= GOOD_TOTAL + 1) break;
    if (count === 0 && d1 === h1) {
      // No phase-1 solution at the heuristic depth: the next depth may hold
      // one; keep going (the loop does), unless the budget is nearly spent.
      if (budget.used > budget.cap * 0.5) break;
    }
  }
  return best;
}

function solveCube(orig: Cubie, budget: Budget): Solution | null {
  const best = twoPhase(orig, budget);
  if ((best === null || best.total > GOOD_TOTAL) && !budget.exhausted) {
    // The inverse scramble has the same optimal length but a different
    // two-phase search tree: solve it and invert the answer.
    const inv = invertCube(orig);
    const invBest = twoPhase(inv, budget);
    if (invBest !== null) {
      const moves = compressMoves(invertMoves(invBest.moves));
      if (best === null || moves.length < best.total) {
        return { moves, total: moves.length };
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

main();
