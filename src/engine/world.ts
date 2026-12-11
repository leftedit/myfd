// Collision and spatial queries over a level. No physics engine: the grid plus a list
// of boxes is all a 90s engine needed.

import {
  Level,
  StairsEntity,
  floorBase,
  getFloor,
  getWall,
  getCeiling,
  stairRect,
  inBounds,
} from '../shared/level';
import { STOREY_HEIGHT, CEILING_HEIGHT, wallHeight, FLOORS, FootSurface } from '../shared/materials';

export interface Box {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  enabled: boolean;
}

export class World {
  readonly level: Level;
  readonly stairs: StairsEntity[];
  private boxes: Box[] = [];
  private boxGrid = new Map<number, Box[]>();

  constructor(level: Level) {
    this.level = level;
    this.stairs = level.entities.filter((e): e is StairsEntity => e.type === 'stairs');
  }

  /** Moving colliders (characters). Checked every query; keep this list short. */
  readonly dynamic: Box[] = [];

  /** Static boxes overlapping a cell. */
  boxesAt(cx: number, cz: number): Box[] {
    return this.boxGrid.get(cz * 100000 + cx) ?? [];
  }

  addBox(b: Box): Box {
    this.boxes.push(b);
    for (let y = Math.floor(b.minZ); y <= Math.floor(b.maxZ); y++)
      for (let x = Math.floor(b.minX); x <= Math.floor(b.maxX); x++) {
        const k = y * 100000 + x;
        let arr = this.boxGrid.get(k);
        if (!arr) this.boxGrid.set(k, (arr = []));
        arr.push(b);
      }
    return b;
  }

  /** Floor index for a height. */
  floorIndexAt(y: number): number {
    return Math.max(0, Math.min(this.level.floors.length - 1, Math.floor((y + 0.6) / STOREY_HEIGHT)));
  }

  stairHeight(s: StairsEntity, x: number, z: number): number | null {
    const r = stairRect(s);
    if (x < r.x || x >= r.x + r.w || z < r.y || z >= r.y + r.h) return null;
    let t: number;
    switch (s.dir) {
      case 'N': t = (r.y + r.h - z) / r.h; break;
      case 'S': t = (z - r.y) / r.h; break;
      case 'E': t = (x - r.x) / r.w; break;
      default: t = (r.x + r.w - x) / r.w;
    }
    return floorBase(s.floor) + STOREY_HEIGHT * Math.max(0, Math.min(1, t));
  }

  /** All walkable surface heights at a point. */
  surfacesAt(x: number, z: number): number[] {
    const out: number[] = [];
    const cx = Math.floor(x), cz = Math.floor(z);
    if (!inBounds(this.level, cx, cz)) return out;
    for (let f = 0; f < this.level.floors.length; f++) {
      if (getFloor(this.level, f, cx, cz) !== 0 || f === 0) out.push(floorBase(f));
    }
    for (const s of this.stairs) {
      const h = this.stairHeight(s, x, z);
      if (h !== null) out.push(h);
    }
    return out;
  }

  /** Highest surface at or below maxY, sampled over the player's footprint. */
  groundAt(x: number, z: number, r: number, maxY: number): number {
    let best = -Infinity;
    const pts = [
      [x, z], [x - r, z - r], [x + r, z - r], [x - r, z + r], [x + r, z + r],
    ];
    for (const [px, pz] of pts)
      for (const s of this.surfacesAt(px, pz)) if (s <= maxY && s > best) best = s;
    return best;
  }

  /** Does an upright box at (x, z) with radius r between y0..y1 hit anything? */
  blocked(x: number, z: number, r: number, y0: number, y1: number): boolean {
    const L = this.level;
    const x0 = Math.floor(x - r), x1 = Math.floor(x + r);
    const z0 = Math.floor(z - r), z1 = Math.floor(z + r);
    for (let cz = z0; cz <= z1; cz++)
      for (let cx = x0; cx <= x1; cx++) {
        if (!inBounds(L, cx, cz)) return true;
        for (let f = 0; f < L.floors.length; f++) {
          const base = floorBase(f);
          const w = getWall(L, f, cx, cz);
          if (w && y1 > base && y0 < base + wallHeight(w)) return true;
          // floor slab of upper storeys
          if (f > 0 && getFloor(L, f, cx, cz) && y1 > base - (STOREY_HEIGHT - CEILING_HEIGHT) && y0 < base) return true;
        }
        const boxes = this.boxGrid.get(cz * 100000 + cx);
        if (boxes)
          for (const b of boxes) {
            if (!b.enabled) continue;
            if (x + r > b.minX && x - r < b.maxX && z + r > b.minZ && z - r < b.maxZ && y1 > b.minY && y0 < b.maxY) return true;
          }
      }
    for (const b of this.dynamic) {
      if (!b.enabled) continue;
      if (x + r > b.minX && x - r < b.maxX && z + r > b.minZ && z - r < b.maxZ && y1 > b.minY && y0 < b.maxY) return true;
    }
    // Surfaces too high to step onto (e.g. the side of a staircase)
    const pts = [[x - r, z - r], [x + r, z - r], [x - r, z + r], [x + r, z + r]];
    for (const [px, pz] of pts)
      for (const s of this.surfacesAt(px, pz)) if (s > y0 && s < y1) return true;
    return false;
  }

  surfaceType(x: number, z: number, y: number): FootSurface {
    const cx = Math.floor(x), cz = Math.floor(z);
    for (const s of this.stairs) {
      const h = this.stairHeight(s, x, z);
      if (h !== null && Math.abs(h - y) < 0.3) return s.style === 'stone' ? 'hard' : s.style === 'wood' ? 'wood' : 'carpet';
    }
    const f = this.floorIndexAt(y);
    const id = getFloor(this.level, f, cx, cz);
    return FLOORS[id]?.surface ?? 'grass';
  }

  isIndoor(x: number, z: number, y: number): boolean {
    const cx = Math.floor(x), cz = Math.floor(z);
    const f = this.floorIndexAt(y);
    for (let k = f; k < this.level.floors.length; k++) if (getCeiling(this.level, k, cx, cz)) return true;
    return false;
  }
}
