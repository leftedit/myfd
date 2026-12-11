// Hedge maze generator: perfect maze (recursive backtracker) on a coarse grid,
// then extra openings for loops, an open central chamber and entrance/exit gaps.

import { newId, type Dir, type PropEntity } from '../shared/level';
import { PROP_MAP } from '../shared/props';
import type { Editor, Rect } from './editor';

export interface MazeOptions {
  seed: number;
  corridor: 1 | 2; // corridor width in cells (walls are always 1 cell)
  loops: number; // % of remaining internal walls removed
  chamber: number; // central chamber size in maze cells (0 = none)
  entrance: Dir;
  exit: Dir | 'none';
  feature: 'none' | 'statue' | 'fountain' | 'bench' | 'topiary';
}

export const HEDGE = 8;
export const GRASS = 6;

/** mulberry32: small, fast, seedable PRNG. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface MazeResult {
  w: number;
  h: number;
  walls: Uint8Array; // 1 = hedge, row-major w*h over the selected rect
  centre: { x: number; y: number } | null; // centre of chamber, rect-relative
}

export function buildMaze(w: number, h: number, o: MazeOptions): MazeResult | string {
  const cw = o.corridor;
  const p = cw + 1;
  const nx = Math.floor((w - 1) / p);
  const ny = Math.floor((h - 1) / p);
  if (nx < 2 || ny < 2) return `Selection too small for a maze (need at least ${2 * p + 1}×${2 * p + 1}).`;
  const mw = nx * p + 1;
  const mh = ny * p + 1;
  const offx = Math.floor((w - mw) / 2);
  const offy = Math.floor((h - mh) / 2);
  const rnd = mulberry32(o.seed);

  const walls = new Uint8Array(w * h);
  for (let y = offy; y < offy + mh; y++) for (let x = offx; x < offx + mw; x++) walls[y * w + x] = 1;
  const open = (x: number, y: number) => {
    if (x >= 0 && y >= 0 && x < w && y < h) walls[y * w + x] = 0;
  };

  // Passages: openE[i,j] = wall between (i,j) and (i+1,j) removed; openS likewise.
  const openE = new Uint8Array(nx * ny);
  const openS = new Uint8Array(nx * ny);
  const visited = new Uint8Array(nx * ny);
  const stack: number[] = [];
  const start = Math.floor(rnd() * nx * ny);
  visited[start] = 1;
  stack.push(start);
  while (stack.length) {
    const c = stack[stack.length - 1];
    const i = c % nx;
    const j = Math.floor(c / nx);
    const nb: number[] = [];
    if (i > 0 && !visited[c - 1]) nb.push(c - 1);
    if (i < nx - 1 && !visited[c + 1]) nb.push(c + 1);
    if (j > 0 && !visited[c - nx]) nb.push(c - nx);
    if (j < ny - 1 && !visited[c + nx]) nb.push(c + nx);
    if (!nb.length) {
      stack.pop();
      continue;
    }
    const n = nb[Math.floor(rnd() * nb.length)];
    if (n === c + 1) openE[c] = 1;
    else if (n === c - 1) openE[n] = 1;
    else if (n === c + nx) openS[c] = 1;
    else openS[n] = 1;
    visited[n] = 1;
    stack.push(n);
  }

  // Loops: remove a share of the remaining internal walls.
  const cand: number[] = []; // encoded: c*2 + (0 = E, 1 = S)
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const c = j * nx + i;
      if (i < nx - 1 && !openE[c]) cand.push(c * 2);
      if (j < ny - 1 && !openS[c]) cand.push(c * 2 + 1);
    }
  for (let k = cand.length - 1; k > 0; k--) {
    const r = Math.floor(rnd() * (k + 1));
    [cand[k], cand[r]] = [cand[r], cand[k]];
  }
  const removeN = Math.round((Math.max(0, Math.min(100, o.loops)) / 100) * cand.length);
  for (let k = 0; k < removeN; k++) {
    const v = cand[k];
    if (v & 1) openS[v >> 1] = 1;
    else openE[v >> 1] = 1;
  }

  // Central chamber.
  let centre: { x: number; y: number } | null = null;
  const pillars: [number, number][] = [];
  const kc = Math.min(Math.max(0, Math.floor(o.chamber)), nx - 2, ny - 2);
  if (kc > 0) {
    const ci0 = Math.floor((nx - kc) / 2);
    const cj0 = Math.floor((ny - kc) / 2);
    for (let j = cj0; j < cj0 + kc; j++)
      for (let i = ci0; i < ci0 + kc; i++) {
        const c = j * nx + i;
        if (i < ci0 + kc - 1) openE[c] = 1;
        if (j < cj0 + kc - 1) openS[c] = 1;
        if (i < ci0 + kc - 1 && j < cj0 + kc - 1) pillars.push([offx + (i + 1) * p, offy + (j + 1) * p]);
      }
    const ax = offx + 1 + ci0 * p;
    const bx = offx + (ci0 + kc) * p - 1;
    const ay = offy + 1 + cj0 * p;
    const by = offy + (cj0 + kc) * p - 1;
    centre = { x: Math.floor((ax + bx) / 2), y: Math.floor((ay + by) / 2) };
  }

  // Carve cells and passages.
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const c = j * nx + i;
      const x0 = offx + 1 + i * p;
      const y0 = offy + 1 + j * p;
      for (let dy = 0; dy < cw; dy++) for (let dx = 0; dx < cw; dx++) open(x0 + dx, y0 + dy);
      if (openE[c]) for (let dy = 0; dy < cw; dy++) open(x0 + cw, y0 + dy);
      if (openS[c]) for (let dx = 0; dx < cw; dx++) open(x0 + dx, y0 + cw);
    }
  for (const [x, y] of pillars) open(x, y);

  // Entrance / exit gaps in the outer hedge, in the middle of the side.
  const gap = (d: Dir) => {
    const mi = Math.floor(nx / 2);
    const mj = Math.floor(ny / 2);
    for (let k = 0; k < cw; k++) {
      if (d === 'N') open(offx + 1 + mi * p + k, offy);
      if (d === 'S') open(offx + 1 + mi * p + k, offy + mh - 1);
      if (d === 'W') open(offx, offy + 1 + mj * p + k);
      if (d === 'E') open(offx + mw - 1, offy + 1 + mj * p + k);
    }
  };
  gap(o.entrance);
  if (o.exit !== 'none' && o.exit !== o.entrance) gap(o.exit);

  return { w, h, walls, centre };
}

/** Generate into the editor's current floor (as one undoable step). */
export function applyMaze(ed: Editor, r: Rect, o: MazeOptions): string | null {
  const res = buildMaze(r.w, r.h, o);
  if (typeof res === 'string') return res;
  const f = ed.floor;
  ed.transact('Generate maze', () => {
    for (let y = 0; y < r.h; y++)
      for (let x = 0; x < r.w; x++) {
        const gx = r.x + x;
        const gy = r.y + y;
        ed.set(f, 0, gx, gy, res.walls[y * r.w + x] ? HEDGE : 0);
        ed.set(f, 1, gx, gy, GRASS);
        ed.set(f, 2, gx, gy, 0);
      }
    if (res.centre && o.feature !== 'none') {
      const def = PROP_MAP[o.feature];
      if (def) {
        const e: PropEntity = {
          id: newId('prop'),
          type: 'prop',
          model: o.feature,
          rot: 0,
          floor: f,
          x: r.x + res.centre.x - Math.floor((def.w - 1) / 2),
          y: r.y + res.centre.y - Math.floor((def.h - 1) / 2),
        };
        ed.addEntity(e);
      }
    }
  });
  return null;
}
