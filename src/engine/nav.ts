// Grid pathfinding for characters: A* over 1 m cells of one storey, then string-pulled
// into straight segments. Doors are passable unless locked; furniture blocks.

import { Level, getWall, getFloor, floorBase, stairCells, StairsEntity, DoorEntity } from '../shared/level';
import { World, Box } from './world';

export interface NavPath {
  points: { x: number; z: number }[]; // smoothed waypoints (cell centres / world metres)
  cells: Set<number>; // raw cells the route passes through (for door handling)
}

export class NavGrid {
  readonly w: number;
  readonly h: number;
  private walk: Uint8Array;
  private doorAt = new Map<number, DoorEntity>();

  constructor(
    private level: Level,
    world: World,
    readonly floor: number,
    doors: DoorEntity[],
    doorBoxes: Set<Box>,
    private isLocked: (d: DoorEntity) => boolean,
  ) {
    this.w = level.width;
    this.h = level.height;
    this.walk = new Uint8Array(this.w * this.h);
    const base = floorBase(floor);
    const stairs = new Set<number>();
    for (const s of level.entities.filter((e): e is StairsEntity => e.type === 'stairs' && e.floor === floor))
      for (const c of stairCells(s)) stairs.add(c.y * this.w + c.x);
    for (const d of doors) if (d.floor === floor) this.doorAt.set(d.y * this.w + d.x, d);

    for (let y = 0; y < this.h; y++)
      for (let x = 0; x < this.w; x++) {
        const i = y * this.w + x;
        if (getWall(level, floor, x, y)) continue;
        if (floor > 0 && !getFloor(level, floor, x, y)) continue;
        if (stairs.has(i)) continue;
        // Blocked if a solid box covers the middle of the cell at body height
        let blocked = false;
        for (const b of world.boxesAt(x, y)) {
          if (doorBoxes.has(b)) continue;
          if (b.maxY < base + 0.3 || b.minY > base + 1.7) continue;
          if (b.maxX > x + 0.25 && b.minX < x + 0.75 && b.maxZ > y + 0.25 && b.minZ < y + 0.75) {
            blocked = true;
            break;
          }
        }
        if (!blocked) this.walk[i] = 1;
      }
  }

  /** Cells temporarily treated as blocked (e.g. where the player is standing). */
  avoid: Set<number> | null = null;

  walkable(x: number, y: number): boolean {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return false;
    const i = y * this.w + x;
    if (!this.walk[i] || this.avoid?.has(i)) return false;
    const d = this.doorAt.get(i);
    return !(d && this.isLocked(d));
  }

  doorCell(i: number): DoorEntity | undefined {
    return this.doorAt.get(i);
  }

  /** Random walkable cell inside a rectangle, or null. */
  randomCellIn(
    x0: number, y0: number, w: number, h: number,
    accept: (x: number, y: number) => boolean = () => true,
  ): { x: number; y: number } | null {
    for (let k = 0; k < 60; k++) {
      const x = x0 + Math.floor(Math.random() * w), y = y0 + Math.floor(Math.random() * h);
      // Avoid stopping in doorways
      if (this.walkable(x, y) && !this.doorAt.has(y * this.w + x) && accept(x, y)) return { x, y };
    }
    return null;
  }

  find(sx: number, sz: number, tx: number, ty: number): NavPath | null {
    const W = this.w;
    let start = Math.floor(sz) * W + Math.floor(sx);
    const goal = ty * W + tx;
    if (!this.walkable(tx, ty)) return null;
    if (!this.walk[start]) {
      // Standing slightly inside something: start from the nearest walkable neighbour
      const cx = Math.floor(sx), cy = Math.floor(sz);
      let best = -1, bd = 1e9;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++)
          if (this.walkable(cx + dx, cy + dy)) {
            const d = Math.hypot(cx + dx + 0.5 - sx, cy + dy + 0.5 - sz);
            if (d < bd) { bd = d; best = (cy + dy) * W + cx + dx; }
          }
      if (best < 0) return null;
      start = best;
    }

    const g = new Float32Array(W * this.h).fill(Infinity);
    const came = new Int32Array(W * this.h).fill(-1);
    const closed = new Uint8Array(W * this.h);
    const open = new MinHeap();
    const hfn = (i: number) => {
      const dx = Math.abs((i % W) - tx), dy = Math.abs(Math.floor(i / W) - ty);
      return Math.max(dx, dy) + 0.414 * Math.min(dx, dy);
    };
    g[start] = 0;
    open.push(start, hfn(start));
    const N = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [-1, -1, 1.414]];
    let found = false;
    let iter = 0;
    while (open.size && iter++ < 40000) {
      const cur = open.pop();
      if (cur === goal) { found = true; break; }
      if (closed[cur]) continue;
      closed[cur] = 1;
      const cx = cur % W, cy = Math.floor(cur / W);
      for (const [dx, dy, cost] of N) {
        const nx = cx + dx, ny = cy + dy;
        if (!this.walkable(nx, ny)) continue;
        // No corner cutting, and no diagonal moves through doorways
        if (dx && dy && (!this.walkable(cx + dx, cy) || !this.walkable(cx, cy + dy))) continue;
        const ni = ny * W + nx;
        if (dx && dy && (this.doorAt.has(ni) || this.doorAt.has(cur))) continue;
        const ng = g[cur] + cost;
        if (ng < g[ni]) {
          g[ni] = ng;
          came[ni] = cur;
          open.push(ni, ng + hfn(ni));
        }
      }
    }
    if (!found) return null;

    const raw: number[] = [];
    for (let c = goal; c !== -1; c = came[c]) raw.push(c);
    raw.reverse();
    const cells = new Set(raw);

    // String-pull: keep a waypoint only when the straight line to the next one is blocked.
    // Door cells are always kept so characters walk squarely through doorways.
    const centre = (i: number) => ({ x: (i % W) + 0.5, z: Math.floor(i / W) + 0.5 });
    const points: { x: number; z: number }[] = [];
    let anchor = { x: sx, z: sz };
    let k = 0;
    while (k < raw.length - 1) {
      let j = k + 1;
      while (j + 1 < raw.length && this.clear(anchor, centre(raw[j + 1])) && !this.doorAt.has(raw[j])) j++;
      const p = centre(raw[j]);
      points.push(p);
      anchor = p;
      k = j;
    }
    if (!points.length) points.push(centre(goal));
    return { points, cells };
  }

  /** Straight line clear with ~0.3 m of body clearance. */
  private clear(a: { x: number; z: number }, b: { x: number; z: number }): boolean {
    const dx = b.x - a.x, dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    const steps = Math.ceil(len / 0.2);
    const nx = -dz / (len || 1), nz = dx / (len || 1);
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      for (const o of [-0.3, 0, 0.3]) {
        const x = a.x + dx * t + nx * o, z = a.z + dz * t + nz * o;
        const cx = Math.floor(x), cz = Math.floor(z);
        if (!this.walkable(cx, cz)) return false;
      }
    }
    return true;
  }
}

class MinHeap {
  private items: number[] = [];
  private prio: number[] = [];
  get size() {
    return this.items.length;
  }
  push(item: number, p: number) {
    this.items.push(item);
    this.prio.push(p);
    let i = this.items.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this.prio[parent] <= this.prio[i]) break;
      this.swap(i, parent);
      i = parent;
    }
  }
  pop(): number {
    const top = this.items[0];
    const lastI = this.items.pop()!;
    const lastP = this.prio.pop()!;
    if (this.items.length) {
      this.items[0] = lastI;
      this.prio[0] = lastP;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1, r = l + 1;
        let m = i;
        if (l < this.items.length && this.prio[l] < this.prio[m]) m = l;
        if (r < this.items.length && this.prio[r] < this.prio[m]) m = r;
        if (m === i) break;
        this.swap(i, m);
        i = m;
      }
    }
    return top;
  }
  private swap(a: number, b: number) {
    [this.items[a], this.items[b]] = [this.items[b], this.items[a]];
    [this.prio[a], this.prio[b]] = [this.prio[b], this.prio[a]];
  }
}
