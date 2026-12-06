// Rubik's Cube solver: Kociemba two-phase search, written from scratch.
// One program solves 10 scrambled cubes. Deterministic: every search is
// capped by node count, never by the clock, so two runs write identical bytes.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const FACES = 'URFDLB';
// The six face turns as cubie permutations (corner/edge) and orientation
// deltas. cp[to] is the corner that moves into slot `to`; co[to] its twist.
// U R F D L B, in that order.
const BASIC = [
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];
// Move m = face*3 + power (0 quarter, 1 half, 2 counter-quarter).
const MCP = new Uint8Array(18 * 8), MCO = new Uint8Array(18 * 8);
const MEP = new Uint8Array(18 * 12), MEO = new Uint8Array(18 * 12);
{
  for (let f = 0; f < 6; f++) {
    let cp = [0, 1, 2, 3, 4, 5, 6, 7], co = [0, 0, 0, 0, 0, 0, 0, 0];
    let ep = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    for (let p = 0; p < 3; p++) {
      const b = BASIC[f], ncp = new Array(8), nco = new Array(8), nep = new Array(12), neo = new Array(12);
      for (let t = 0; t < 8; t++) { ncp[t] = cp[b.cp[t]]; nco[t] = (co[b.cp[t]] + b.co[t]) % 3; }
      for (let t = 0; t < 12; t++) { nep[t] = ep[b.ep[t]]; neo[t] = (eo[b.ep[t]] + b.eo[t]) % 2; }
      cp = ncp; co = nco; ep = nep; eo = neo;
      const m = f * 3 + p;
      for (let t = 0; t < 8; t++) { MCP[m * 8 + t] = cp[t]; MCO[m * 8 + t] = co[t]; }
      for (let t = 0; t < 12; t++) { MEP[m * 12 + t] = ep[t]; MEO[m * 12 + t] = eo[t]; }
    }
  }
}
// In-place move application on a cubie state, reusing module-level scratch
// arrays so the hot G1 replay allocates nothing.
const _tc = new Array(8), _to = new Array(8), _te = new Array(12), _tf = new Array(12);
function applyInPlace(c, m) {
  for (let t = 0; t < 8; t++) { _tc[t] = c.cp[MCP[m * 8 + t]]; _to[t] = (c.co[MCP[m * 8 + t]] + MCO[m * 8 + t]) % 3; }
  for (let t = 0; t < 12; t++) { _te[t] = c.ep[MEP[m * 12 + t]]; _tf[t] = (c.eo[MEP[m * 12 + t]] + MEO[m * 12 + t]) % 2; }
  for (let t = 0; t < 8; t++) { c.cp[t] = _tc[t]; c.co[t] = _to[t]; }
  for (let t = 0; t < 12; t++) { c.ep[t] = _te[t]; c.eo[t] = _tf[t]; }
  return c;
}
function copyCube(c) {
  return { cp: c.cp.slice(), co: c.co.slice(), ep: c.ep.slice(), eo: c.eo.slice() };
}
const applyMove = (c, m) => applyInPlace(copyCube(c), m);
const isSolved = (c) => {
  for (let i = 0; i < 8; i++) if (c.cp[i] !== i || c.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (c.ep[i] !== i || c.eo[i] !== 0) return false;
  return true;
};

// ---- facelet string <-> cubie state (Kociemba order, faces U R F D L B) ----
const fl = (face, n) => 9 * FACES.indexOf(face) + n - 1;
const CF = [
  [fl('U', 9), fl('R', 1), fl('F', 3)], [fl('U', 7), fl('F', 1), fl('L', 3)],
  [fl('U', 1), fl('L', 1), fl('B', 3)], [fl('U', 3), fl('B', 1), fl('R', 3)],
  [fl('D', 3), fl('F', 9), fl('R', 7)], [fl('D', 1), fl('L', 9), fl('F', 7)],
  [fl('D', 7), fl('B', 9), fl('L', 7)], [fl('D', 9), fl('R', 9), fl('B', 7)],
];
const EF = [
  [fl('U', 6), fl('R', 2)], [fl('U', 8), fl('F', 2)], [fl('U', 4), fl('L', 2)], [fl('U', 2), fl('B', 2)],
  [fl('D', 6), fl('R', 8)], [fl('D', 2), fl('F', 8)], [fl('D', 4), fl('L', 8)], [fl('D', 8), fl('B', 8)],
  [fl('F', 6), fl('R', 4)], [fl('F', 4), fl('L', 6)], [fl('B', 6), fl('L', 4)], [fl('B', 4), fl('R', 6)],
];
const CC = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EC = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];
function fromFacelets(s) {
  if (!/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const c = { cp: new Array(8), co: new Array(8), ep: new Array(12), eo: new Array(12) };
  const seenC = new Set(), seenE = new Set();
  for (let i = 0; i < 8; i++) {
    let o = 0;
    while (o < 3 && s[CF[i][o]] !== 'U' && s[CF[i][o]] !== 'D') o++;
    if (o === 3) return null;
    const j = CC.findIndex((cc) => cc[0] === s[CF[i][o]] && cc[1] === s[CF[i][(o + 1) % 3]] && cc[2] === s[CF[i][(o + 2) % 3]]);
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j); c.cp[i] = j; c.co[i] = o;
  }
  for (let i = 0; i < 12; i++) {
    const a = s[EF[i][0]], b = s[EF[i][1]];
    let j = EC.findIndex((ec) => ec[0] === a && ec[1] === b), o = 0;
    if (j < 0) { j = EC.findIndex((ec) => ec[0] === b && ec[1] === a); o = 1; }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j); c.ep[i] = j; c.eo[i] = o;
  }
  return c;
}
function toFacelets(c) {
  const out = new Array(54);
  for (let i = 0; i < 6; i++) out[9 * i + 4] = FACES[i];
  for (let i = 0; i < 8; i++) for (let n = 0; n < 3; n++) out[CF[i][(n + c.co[i]) % 3]] = CC[c.cp[i]][n];
  for (let i = 0; i < 12; i++) for (let n = 0; n < 2; n++) out[EF[i][(n + c.eo[i]) % 2]] = EC[c.ep[i]][n];
  return out.join('');
}

// ---- coordinates ----
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
const twistOf = (co) => { let t = 0; for (let i = 6; i >= 0; i--) t = t * 3 + co[i]; return t; };
const flipOf = (eo) => { let f = 0; for (let i = 10; i >= 0; i--) f = f * 2 + eo[i]; return f; };
// slice: combination rank of the 4 slots holding slice edges (8..11).
const sliceOf = (ep) => {
  let r = 0, k = 0;
  for (let i = 11; i >= 0; i--) if (ep[i] >= 8) { r += Cnk(i, 4 - k); k++; }
  return 494 - r;
};
const Cnk = (n, k) => {
  if (k < 0 || k > n) return 0;
  let r = 1;
  for (let i = 0; i < k; i++) r = r * (n - i) / (i + 1);
  return r;
};
const permRank = (p) => {
  let r = 0;
  for (let i = 0; i < p.length; i++) {
    let s = 0;
    for (let j = i + 1; j < p.length; j++) if (p[j] < p[i]) s++;
    r += s * FACT[p.length - 1 - i];
  }
  return r;
};
const permUnrank = (r, n) => {
  const p = [], avail = [];
  for (let i = 0; i < n; i++) avail.push(i);
  for (let i = 0; i < n; i++) { const f = FACT[n - 1 - i]; const q = (r / f) | 0; r -= q * f; p.push(avail.splice(q, 1)[0]); }
  return p;
};
const sliceUnrank = (r) => {
  // positions (ascending) of the 4 slice edges, from combination rank.
  // Solved (slice edges in their slots) is rank 0.
  r = 494 - r;
  const pos = [];
  let k = 4;
  for (let i = 11; i >= 0 && k > 0; i--) {
    const c = Cnk(i, k);
    if (r >= c) { r -= c; pos.push(i); k--; }
  }
  return pos.reverse();
};

// ---- coordinate move tables (built once at startup) ----
const TW_N = 2187, FL_N = 2048, SL_N = 495, CP_N = 40320, EP_N = 40320, SP_N = 24;
const twMove = new Uint16Array(TW_N * 18), flMove = new Uint16Array(FL_N * 18), slMove = new Uint16Array(SL_N * 18);
const cpMove = new Uint16Array(CP_N * 10), epMove = new Uint16Array(EP_N * 10), spMove = new Uint8Array(SP_N * 10);
// Phase-2 moves: U U2 U' D D2 D' R2 F2 L2 B2
const P2 = [0, 1, 2, 9, 10, 11, 4, 7, 13, 16];
{
  const co = new Array(8), eo = new Array(12), ep = new Array(12);
  for (let t = 0; t < TW_N; t++) {
    let x = t, s = 0;
    for (let i = 0; i < 7; i++) { co[i] = x % 3; s += co[i]; x = (x / 3) | 0; }
    co[7] = (3 - s % 3) % 3;
    for (let m = 0; m < 18; m++) {
      const nc = new Array(8);
      for (let j = 0; j < 8; j++) nc[j] = (co[MCP[m * 8 + j]] + MCO[m * 8 + j]) % 3;
      twMove[t * 18 + m] = twistOf(nc);
    }
  }
  for (let f = 0; f < FL_N; f++) {
    let x = f, s = 0;
    for (let i = 0; i < 11; i++) { eo[i] = x % 2; s += eo[i]; x = (x / 2) | 0; }
    eo[11] = s % 2;
    for (let m = 0; m < 18; m++) {
      const ne = new Array(12);
      for (let j = 0; j < 12; j++) ne[j] = (eo[MEP[m * 12 + j]] + MEO[m * 12 + j]) % 2;
      flMove[f * 18 + m] = flipOf(ne);
    }
  }
  for (let s = 0; s < SL_N; s++) {
    const pos = sliceUnrank(s);
    for (let i = 0; i < 12; i++) ep[i] = -1;
    for (let k = 0; k < 4; k++) ep[pos[k]] = 8 + k;
    let v = 0;
    for (let i = 0; i < 12; i++) if (ep[i] < 0) ep[i] = v++;
    for (let m = 0; m < 18; m++) {
      const ne = new Array(12);
      for (let j = 0; j < 12; j++) ne[j] = ep[MEP[m * 12 + j]];
      slMove[s * 18 + m] = sliceOf(ne);
    }
  }
  for (let c = 0; c < CP_N; c++) {
    const cp = permUnrank(c, 8);
    for (let k = 0; k < 10; k++) {
      const m = P2[k], nc = new Array(8);
      for (let j = 0; j < 8; j++) nc[j] = cp[MCP[m * 8 + j]];
      cpMove[c * 10 + k] = permRank(nc);
    }
  }
  for (let e = 0; e < EP_N; e++) {
    const p = permUnrank(e, 8);
    for (let k = 0; k < 10; k++) {
      const m = P2[k], ne = new Array(8);
      for (let j = 0; j < 8; j++) ne[j] = p[MEP[m * 12 + j]];
      epMove[e * 10 + k] = permRank(ne);
    }
  }
  for (let s = 0; s < SP_N; s++) {
    const p = permUnrank(s, 4);
    for (let k = 0; k < 10; k++) {
      const m = P2[k], ne = new Array(4);
      for (let j = 0; j < 4; j++) ne[j] = p[MEP[m * 12 + 8 + j] - 8];
      spMove[s * 10 + k] = permRank(ne);
    }
  }
}
// ---- pruning tables: BFS depth from solved, one per coordinate ----
function buildPrune(n, moves, tab) {
  const pr = new Int8Array(n).fill(-1);
  pr[0] = 0;
  const q = new Int32Array(n);
  let head = 0, tail = 0;
  q[tail++] = 0;
  while (head < tail) {
    const c = q[head++], d = pr[c] + 1;
    for (let k = 0; k < moves; k++) {
      const nx = tab[c * moves + k];
      if (pr[nx] < 0) { pr[nx] = d; q[tail++] = nx; }
    }
  }
  return pr;
}
const twPrune = buildPrune(TW_N, 18, twMove);
const flPrune = buildPrune(FL_N, 18, flMove);
const slPrune = buildPrune(SL_N, 18, slMove);
const cpPrune = buildPrune(CP_N, 10, cpMove);
const epPrune = buildPrune(EP_N, 10, epMove);
const spPrune = buildPrune(SP_N, 10, spMove);

// ---- whole-cube rotations, from 3D coordinates ----
// Facelet (face,row,col) position, from the kit's net: F at the bottom of
// U's picture and at the top of D's, U up for the side faces.
const POS = [], NOR = [];
{
  const facePos = [
    (r, c) => [c - 1, 1, r - 1],      // U
    (r, c) => [1, 1 - r, 1 - c],      // R
    (r, c) => [c - 1, 1 - r, 1],      // F
    (r, c) => [c - 1, -1, 1 - r],     // D
    (r, c) => [-1, 1 - r, c - 1],     // L
    (r, c) => [1 - c, 1 - r, -1],     // B
  ];
  const faceNor = [[0, 1, 0], [1, 0, 0], [0, 0, 1], [0, -1, 0], [-1, 0, 0], [0, 0, -1]];
  for (let f = 0; f < 6; f++) for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
    POS.push(facePos[f](r, c)); NOR.push(faceNor[f]);
  }
}
const keyOf = (p, n) => p.join(',') + '|' + n.join(',');
const faceletAt = new Map();
for (let i = 0; i < 54; i++) faceletAt.set(keyOf(POS[i], NOR[i]), i);
// A rotation is a 3x3 matrix (row-major). Returns {perm, faceMap} where
// perm[i] is the slot facelet i moves to, and faceMap[old] is the new face
// the old face's centre moves to.
function rotation(M) {
  const mul = (v) => [M[0] * v[0] + M[1] * v[1] + M[2] * v[2], M[3] * v[0] + M[4] * v[1] + M[5] * v[2], M[6] * v[0] + M[7] * v[1] + M[8] * v[2]];
  const perm = new Array(54), faceMap = new Array(6);
  for (let i = 0; i < 54; i++) perm[i] = faceletAt.get(keyOf(mul(POS[i]), mul(NOR[i])));
  const norKey = [[0, 1, 0], [1, 0, 0], [0, 0, 1], [0, -1, 0], [-1, 0, 0], [0, 0, -1]];
  for (let f = 0; f < 6; f++) faceMap[f] = norKey.findIndex((n) => n.join(',') === mul(norKey[f]).join(','));
  return { perm, faceMap };
}
// Reorient a cube so a different face is on top. Returns the reoriented
// cubie state and a move remap: remap[m'] is the original-frame move.
function reorient(cube, M) {
  const { perm, faceMap } = rotation(M);
  const inv = new Array(54);
  for (let i = 0; i < 54; i++) inv[perm[i]] = i;
  const s = toFacelets(cube);
  let s2 = '';
  for (let j = 0; j < 54; j++) s2 += FACES[faceMap[FACES.indexOf(s[inv[j]])]];
  const c2 = fromFacelets(s2);
  const invFace = new Array(6);
  for (let f = 0; f < 6; f++) invFace[faceMap[f]] = f;
  const remap = new Array(18);
  for (let m = 0; m < 18; m++) remap[m] = invFace[(m / 3) | 0] * 3 + m % 3;
  return { cube: c2, remap };
}
// Rotations that put R, then F, on top (U stays U for the first axis).
const AXES = [
  [1, 0, 0, 0, 1, 0, 0, 0, 1],
  [0, -1, 0, 1, 0, 0, 0, 0, 1],   // +x -> +y : R becomes U
  [1, 0, 0, 0, 0, 1, 0, -1, 0],   // +z -> +y : F becomes U
];

// ---- combined pruning tables: (twist,slice) and (flip,slice) for phase 1,
// (corner-perm,slice-perm) and (edge-perm,slice-perm) for phase 2. A pair's
// distance is a far stronger lower bound than the max of the two singles.
const SL495 = 495;
function buildPairPrune(nA, nB, moveA, moveB, moves) {
  const n = nA * nB;
  const pr = new Int8Array(n).fill(-1);
  pr[0] = 0;
  const q = new Int32Array(n);
  let head = 0, tail = 0;
  q[tail++] = 0;
  while (head < tail) {
    const c = q[head++], d = pr[c] + 1;
    const a = (c / nB) | 0, b = c - a * nB;
    for (let k = 0; k < moves; k++) {
      const nx = moveA[a * moves + k] * nB + moveB[b * moves + k];
      if (pr[nx] < 0) { pr[nx] = d; q[tail++] = nx; }
    }
  }
  return pr;
}
const twSlPrune = buildPairPrune(TW_N, SL495, twMove, slMove, 18);
const flSlPrune = buildPairPrune(FL_N, SL495, flMove, slMove, 18);
const twFlPrune = buildPairPrune(TW_N, FL_N, twMove, flMove, 18);
const cpSpPrune = buildPairPrune(CP_N, SP_N, cpMove, spMove, 10);
const epSpPrune = buildPairPrune(EP_N, SP_N, epMove, spMove, 10);

// ---- search ----
const ABORT = {};
let nodes = 0, nodeCap = 0;
const OPP = [3, 4, 5, 0, 1, 2];
const moveFace = (m) => (m / 3) | 0;
const moveName = (m) => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];

// Phase 2: IDA* on (cp, ep, sp) with the 10 G1 moves. path holds P2 indices.
function dfs2(cp, ep, sp, depth, maxDepth, path, prevFace) {
  nodes++;
  if (nodes > nodeCap) throw ABORT;
  const h = Math.max(cpSpPrune[cp * 24 + sp], epSpPrune[ep * 24 + sp]);
  if (depth + h > maxDepth) return false;
  if (cp === 0 && ep === 0 && sp === 0) return true;
  for (let k = 0; k < 10; k++) {
    const f = moveFace(P2[k]);
    if (f === prevFace) continue;
    if (OPP[f] === prevFace && f < prevFace) continue;
    path[depth] = k;
    if (dfs2(cpMove[cp * 10 + k], epMove[ep * 10 + k], spMove[sp * 10 + k], depth + 1, maxDepth, path, f)) return true;
  }
  return false;
}
function search2(cp, ep, sp, limit, path) {
  const h0 = Math.max(cpSpPrune[cp * 24 + sp], epSpPrune[ep * 24 + sp]);
  for (let d = h0; d <= limit; d++) {
    if (dfs2(cp, ep, sp, 0, d, path, -1)) return d;
  }
  return -1;
}

// Phase 1: DFS on (twist, flip, slice), bounded by the phase-1 depth d1.
// At G1 nodes reached at depth exactly d1, try phase 2 with limit N - d1.
// (Bounding phase 1 by its own depth is what makes the pruning tables bite:
// depth + h <= d1 prunes hard near the leaves, where a bound by the total N
// would let the tree grow unchecked.) The d1 loop runs from the phase-1
// lower bound upward; the first total N with a solution is the shortest.
function searchTotal(N, root) {
  const t0 = twistOf(root.co), f0 = flipOf(root.eo), s0 = sliceOf(root.ep);
  const h1 = Math.max(twFlPrune[t0 * 2048 + f0], twSlPrune[t0 * 495 + s0], flSlPrune[f0 * 495 + s0]);
  const path = new Array(N);
  const p2path = new Array(N);
  let found = null;
  const dfs1 = (t, f, s, depth, d1, prevFace) => {
    nodes++;
    if (nodes > nodeCap) throw ABORT;
    const h = Math.max(twFlPrune[t * 2048 + f], twSlPrune[t * 495 + s], flSlPrune[f * 495 + s]);
    if (depth + h > d1) return false;
    if (depth === d1) {
      if (t === 0 && f === 0 && s === 0) {
        // Rebuild the cubie state at this G1 node by replaying the path.
        let c = copyCube(root);
        for (let i = 0; i < depth; i++) applyInPlace(c, path[i]);
        const d2 = search2(permRank(c.cp), permRank(c.ep.slice(0, 8)), permRank(c.ep.slice(8, 12).map((e) => e - 8)), N - d1, p2path);
        if (d2 >= 0) {
          found = path.slice(0, depth);
          for (let i = 0; i < d2; i++) found.push(P2[p2path[i]]);
          return true;
        }
      }
      return false;
    }
    for (let m = 0; m < 18; m++) {
      const fc = moveFace(m);
      if (fc === prevFace) continue;
      if (OPP[fc] === prevFace && fc < prevFace) continue;
      path[depth] = m;
      if (dfs1(twMove[t * 18 + m], flMove[f * 18 + m], slMove[s * 18 + m], depth + 1, d1, fc)) return true;
    }
    return false;
  };
  // Phase-1 depth never needs to exceed 12: every cube reaches G1 within 12
  // moves, so a larger d1 only grows the tree. Phase 2 needs at least 4.
  for (let d1 = Math.max(h1, N - 12); d1 <= Math.min(12, N - 4); d1++) {
    if (dfs1(t0, f0, s0, 0, d1, -1)) return found;
  }
  return null;
}

// ---- per-cube driver ----
// Replay a move list on the cube; true only when it ends solved.
function verify(cube, moves) {
  let c = copyCube(cube);
  for (const m of moves) applyInPlace(c, m);
  return isSolved(c);
}
// A search attempt on one axis: look for a solution of total length <= N.
// Returns 1 when one was found (state.best updated), 0 when N is proven
// impossible on this axis, -1 when the node cap stopped the search.
function attempt(cube, state, axis, N, cap) {
  const { cube: rc, remap } = reorient(cube, AXES[axis]);
  if (!rc) return -1;
  nodeCap = Math.min(nodes + cap, GLOBAL_NODES);
  let sol = null;
  try {
    sol = searchTotal(N, rc);
  } catch (e) {
    if (e !== ABORT) throw e;
    return -1;
  }
  if (sol === null) return 0;
  const moves = sol.map((m) => remap[m]);
  if (verify(cube, moves) && (state.best === null || moves.length < state.best.length)) state.best = moves;
  return 1;
}
// ---- main ----
const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const GLOBAL_NODES = 180000000;
const PER_N_CAP = 10000000;
const ids = readdirSync(I).sort();
const states = [];
// First pass: an insurance solution for every cube, so no cube is ever left
// empty however the budget is spent later.
for (const id of ids) {
  const cube = fromFacelets(readFileSync(join(I, id, 'cube.txt'), 'utf8').trim());
  if (cube === null) throw new Error(`${id}/cube.txt names no cube`);
  const st = { best: null, aborted: false, floors: [14, 14, 14], blocked: [14, 14, 14] };
  let r = attempt(cube, st, 0, 22, 5000000);
  if (r === -1 && nodes < GLOBAL_NODES) {
    // A harder cube can outgrow the first insurance cap; retry once with
    // a fuller cap so no cube is left without a solution.
    r = attempt(cube, st, 0, 22, 20000000);
  }
  if (r === -1) st.aborted = true;
  states.push({ id, cube, st });
}
// Second pass: shorten in rounds. Each round, every cube tries one step
// shorter (N = best - 1) on each axis. A cube that improves stays in; an
// axis that proves N impossible is not retried at that N (floors). This
// spends the budget on the cheapest shortenings first, so no cube starves.
for (;;) {
  if (nodes >= GLOBAL_NODES) break;
  let any = false;
  for (const s of states) {
    if (nodes >= GLOBAL_NODES) break;
    if (!s.st.best || s.st.best.length <= 15) continue;
    for (let a = 0; a < 3; a++) {
      if (nodes >= GLOBAL_NODES) break;
      const N = s.st.best.length - 1;
      if (N < 15 || N <= s.st.floors[a] || N <= s.st.blocked[a]) continue;
      const r = attempt(s.cube, s.st, a, N, PER_N_CAP);
      if (r === 1) { any = true; break; }
      if (r === 0) { s.st.floors[a] = N; continue; }
      s.st.blocked[a] = N;
      s.st.aborted = true;
      break;
    }
  }
  if (!any) break;
}
// Third pass: spend what is left retrying cubes whose descent was cut off
// by a cap, with a bigger cap per attempt, longest solutions first.
for (;;) {
  if (nodes >= GLOBAL_NODES) break;
  let worst = null;
  for (const s of states) {
    if (s.done2 || !s.st.aborted || !s.st.best || s.st.best.length <= 15) continue;
    if (!worst || s.st.best.length > worst.st.best.length) worst = s;
  }
  if (!worst) break;
  let improved = false, stillBlocked = false;
  for (let a = 0; a < 3; a++) {
    if (nodes >= GLOBAL_NODES) break;
    const N = worst.st.best.length - 1;
    if (N < 15 || N <= worst.st.floors[a]) continue;
    const r = attempt(worst.cube, worst.st, a, N, 20000000);
    if (r === 1) { improved = true; break; }
    if (r === 0) { worst.st.floors[a] = N; continue; }
    worst.st.blocked[a] = N;
    stillBlocked = true;
    break;
  }
  worst.st.aborted = improved || stillBlocked;
  if (!worst.st.aborted) worst.done2 = true;
}
for (const { id, st } of states) {
  mkdirSync(join(O, id), { recursive: true });
  const moves = st.best ?? [];
  writeFileSync(join(O, id, 'solution.txt'), moves.map(moveName).join(' ') + '\n');
}
