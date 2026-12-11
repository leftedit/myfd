// Turns a Level's grids into merged, chunked meshes: walls, floors, ceilings,
// roofs, stairs and door lintels.

import * as THREE from 'three';
import {
  Level,
  StairsEntity,
  DoorEntity,
  floorBase,
  getWall,
  getFloor,
  getCeiling,
  stairRect,
  inBounds,
} from '../shared/level';
import { WALLS, FLOORS, CEILINGS, STOREY_HEIGHT, CEILING_HEIGHT, wallHeight } from '../shared/materials';
import { BucketSet, Bucket, materialFor } from './geom';
import { TEXTURE_SCALE } from './textures';

const CHUNK = 16;
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

const SIDES = [
  { dx: 1, dz: 0, n: V(1, 0, 0) },
  { dx: -1, dz: 0, n: V(-1, 0, 0) },
  { dx: 0, dz: 1, n: V(0, 0, 1) },
  { dx: 0, dz: -1, n: V(0, 0, -1) },
];

function scaleOf(key: string): number | 'cell' {
  return TEXTURE_SCALE[key] ?? 2;
}

function hash2(x: number, y: number): number {
  let h = (x * 374761393 + y * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

/** Vertical wall face on one side of a cell, from y0 to y1, split for vertex lighting. */
function wallFace(b: Bucket, key: string, cx: number, cz: number, side: (typeof SIDES)[number], y0: number, y1: number, storeyBase: number) {
  const { dx, dz, n } = side;
  // the two horizontal end points of the face edge
  let p0: THREE.Vector3, p1: THREE.Vector3;
  if (dx === 1) { p0 = V(cx + 1, 0, cz + 1); p1 = V(cx + 1, 0, cz); }
  else if (dx === -1) { p0 = V(cx, 0, cz); p1 = V(cx, 0, cz + 1); }
  else if (dz === 1) { p0 = V(cx, 0, cz + 1); p1 = V(cx + 1, 0, cz + 1); }
  else { p0 = V(cx + 1, 0, cz); p1 = V(cx, 0, cz); }
  // p0 → p1 runs left → right as seen from the front.
  const right = V(p1.x - p0.x, 0, p1.z - p0.z);
  const sc = scaleOf(key);
  const segs = Math.max(1, Math.ceil((y1 - y0) / 1.2));
  for (let s = 0; s < segs; s++) {
    const ya = y0 + ((y1 - y0) * s) / segs;
    const yb = y0 + ((y1 - y0) * (s + 1)) / segs;
    let uvs: [number, number][];
    if (sc === 'cell') {
      const va = (ya - storeyBase) / STOREY_HEIGHT, vb = (yb - storeyBase) / STOREY_HEIGHT;
      uvs = [[0, va], [1, va], [1, vb], [0, vb]];
    } else {
      const u0 = (p0.x * right.x + p0.z * right.z) / sc;
      const u1 = u0 + 1 / sc;
      uvs = [[u0, ya / sc], [u1, ya / sc], [u1, yb / sc], [u0, yb / sc]];
    }
    b.quadAuto(V(p0.x, ya, p0.z), V(p1.x, ya, p1.z), V(p1.x, yb, p1.z), V(p0.x, yb, p0.z), n, uvs);
  }
}

function horizQuad(b: Bucket, key: string, x0: number, z0: number, x1: number, z1: number, y: number, up: boolean) {
  const sc = scaleOf(key);
  const s = sc === 'cell' ? 1 : sc;
  const uvs: [number, number][] = [[x0 / s, z0 / s], [x0 / s, z1 / s], [x1 / s, z1 / s], [x1 / s, z0 / s]];
  b.quadAuto(V(x0, y, z0), V(x0, y, z1), V(x1, y, z1), V(x1, y, z0), V(0, up ? 1 : -1, 0), uvs);
}

/** Axis-aligned box made of quads (used for stairs and lintels). */
export function boxQuads(b: Bucket, key: string, min: THREE.Vector3, max: THREE.Vector3, faces = 0b111111) {
  const sc = scaleOf(key);
  const s = sc === 'cell' ? 1 : sc;
  const { x: x0, y: y0, z: z0 } = min;
  const { x: x1, y: y1, z: z1 } = max;
  if (faces & 1) horizQuad(b, key, x0, z0, x1, z1, y1, true);
  if (faces & 2) horizQuad(b, key, x0, z0, x1, z1, y0, false);
  const side = (a: THREE.Vector3, c: THREE.Vector3, n: THREE.Vector3) => {
    const horizA = n.x !== 0 ? a.z : a.x;
    const horizC = n.x !== 0 ? c.z : c.x;
    b.quadAuto(
      V(a.x, y0, a.z), V(c.x, y0, c.z), V(c.x, y1, c.z), V(a.x, y1, a.z), n,
      [[horizA / s, y0 / s], [horizC / s, y0 / s], [horizC / s, y1 / s], [horizA / s, y1 / s]],
    );
  };
  if (faces & 4) side(V(x1, 0, z0), V(x1, 0, z1), V(1, 0, 0));
  if (faces & 8) side(V(x0, 0, z0), V(x0, 0, z1), V(-1, 0, 0));
  if (faces & 16) side(V(x0, 0, z1), V(x1, 0, z1), V(0, 0, 1));
  if (faces & 32) side(V(x0, 0, z0), V(x1, 0, z0), V(0, 0, -1));
}

export interface BuiltLevel {
  group: THREE.Group;
  meshes: THREE.Mesh[];
}

export function buildLevel(level: Level): BuiltLevel {
  const chunks = new Map<string, BucketSet>();
  const chunkOf = (f: number, x: number, z: number) => {
    const k = `${f}:${Math.floor(x / CHUNK)}:${Math.floor(z / CHUNK)}`;
    let c = chunks.get(k);
    if (!c) chunks.set(k, (c = new BucketSet()));
    return c;
  };
  const W = level.width, H = level.height, NF = level.floors.length;
  const stairs = level.entities.filter((e): e is StairsEntity => e.type === 'stairs');
  const doors = level.entities.filter((e): e is DoorEntity => e.type === 'door');

  // Hedge tops vary a little so the maze doesn't look like a CAD drawing.
  const wallTop = (f: number, x: number, z: number) => {
    const w = getWall(level, f, x, z);
    if (!w) return floorBase(f);
    let h = wallHeight(w);
    if (WALLS[w].key === 'hedge') h += (hash2(x, z) - 0.5) * 0.3;
    return floorBase(f) + h;
  };

  // Indoors = covered by a ceiling on this storey or one above (double-height rooms).
  const indoorAt = (f: number, x: number, z: number) => {
    for (let k = f; k < NF; k++) if (getCeiling(level, k, x, z)) return true;
    return false;
  };

  for (let f = 0; f < NF; f++) {
    const base = floorBase(f);
    for (let z = 0; z < H; z++)
      for (let x = 0; x < W; x++) {
        const set = chunkOf(f, x, z);
        const w = getWall(level, f, x, z);
        if (w) {
          const def = WALLS[w];
          const top = wallTop(f, x, z);
          for (const side of SIDES) {
            const nx = x + side.dx, nz = z + side.dz;
            if (!inBounds(level, nx, nz)) continue;
            const nw = getWall(level, f, nx, nz);
            let y0 = base;
            if (nw) {
              const ntop = wallTop(f, nx, nz);
              if (ntop >= top - 0.001) continue;
              y0 = Math.max(base, ntop);
            }
            let key = def.key;
            // Inside faces of the facade read as plaster; windows stay windows.
            if (key === 'facade' && indoorAt(f, nx, nz)) key = 'plaster';
            wallFace(set.get(key), key, x, z, side, y0, top, base);
          }
          // Top cap if nothing sits on top of the wall
          const covered =
            f + 1 < NF && (getWall(level, f + 1, x, z) || getFloor(level, f + 1, x, z)) && top >= base + STOREY_HEIGHT - 0.01;
          const roofed = getCeiling(level, f, x, z) !== 0;
          if (!covered && !roofed) {
            const capKey = def.key === 'brick' ? 'stone' : def.key === 'facade' || def.key === 'window' ? 'flatroof' : def.key;
            horizQuad(set.get(capKey), capKey, x, z, x + 1, z + 1, top, true);
          }
          if (roofed && !covered) horizQuad(set.get('flatroof'), 'flatroof', x, z, x + 1, z + 1, base + STOREY_HEIGHT, true);
          // Short walls (balustrades) under a ceiling: still draw the ceiling above them
          const ce = getCeiling(level, f, x, z);
          if (ce && top < base + CEILING_HEIGHT) {
            const key = CEILINGS[ce].key;
            horizQuad(set.get(key), key, x, z, x + 1, z + 1, base + CEILING_HEIGHT, false);
          }
          // Underside of a wall floating over a void (gallery balustrades)
          if (f > 0 && !getFloor(level, f, x, z)) {
            const below = getWall(level, f - 1, x, z);
            if (!below || wallTop(f - 1, x, z) < base - 0.01) horizQuad(set.get(def.key), def.key, x, z, x + 1, z + 1, base, false);
          }
          continue;
        }

        const fl = getFloor(level, f, x, z);
        if (fl) {
          const key = FLOORS[fl].key;
          horizQuad(set.get(key), key, x, z, x + 1, z + 1, base, true);
          // Slab edge where an upper floor ends over a void (stairwells, balconies)
          if (f > 0)
            for (const side of SIDES) {
              const nx = x + side.dx, nz = z + side.dz;
              if (!inBounds(level, nx, nz)) continue;
              if (getFloor(level, f, nx, nz) || getWall(level, f, nx, nz)) continue;
              wallFace(set.get('plaster'), 'plaster', x, z, side, base - (STOREY_HEIGHT - CEILING_HEIGHT), base, base);
            }
        }

        const ce = getCeiling(level, f, x, z);
        if (ce) {
          const key = CEILINGS[ce].key;
          const cy = base + CEILING_HEIGHT;
          horizQuad(set.get(key), key, x, z, x + 1, z + 1, cy, false);
          // Soffit where the ceiling stops at an open (non-wall, non-ceiling) neighbour
          for (const side of SIDES) {
            const nx = x + side.dx, nz = z + side.dz;
            if (!inBounds(level, nx, nz)) continue;
            if (getCeiling(level, f, nx, nz) || getWall(level, f, nx, nz)) continue;
            const indoorBeyond = f + 1 < NF && getCeiling(level, f + 1, nx, nz);
            const sk = indoorBeyond ? 'plaster' : 'facade';
            wallFace(set.get(sk), sk, x, z, side, cy, base + STOREY_HEIGHT, base);
          }
          // Roof on top if nothing above
          const above = f + 1 < NF ? getFloor(level, f + 1, x, z) || getWall(level, f + 1, x, z) : 0;
          if (!above) horizQuad(set.get('flatroof'), 'flatroof', x, z, x + 1, z + 1, base + STOREY_HEIGHT, true);
        }
      }
  }

  // Stairs: individual steps with treads, risers and sides.
  for (const s of stairs) buildStairs(chunkOf(s.floor, s.x, s.y), s);

  // Door lintels: fill the wall above each doorway.
  for (const d of doors) {
    const base = floorBase(d.floor);
    const [ax, az] = d.axis === 'x' ? [1, 0] : [0, 1];
    const nwall = getWall(level, d.floor, d.x + ax, d.y + az) || getWall(level, d.floor, d.x - ax, d.y - az) || 1;
    let key = WALLS[nwall].key;
    if (key === 'window' || key === 'hedge') key = key === 'hedge' ? 'hedge' : 'facade';
    if (d.style === 'gate' || d.style === 'cubicle') continue;
    const top = Math.min(base + wallHeight(nwall), base + STOREY_HEIGHT);
    // Thinner than the wall so it reads as a recess.
    const inset = 0.15;
    const min = d.axis === 'x' ? V(d.x, base + 2.25, d.y + inset) : V(d.x + inset, base + 2.25, d.y);
    const max = d.axis === 'x' ? V(d.x + 1, top, d.y + 1 - inset) : V(d.x + 1 - inset, top, d.y + 1);
    boxQuads(chunkOf(d.floor, d.x, d.y).get(key), key, min, max, 0b111111);
  }

  const group = new THREE.Group();
  group.name = 'level';
  const meshes: THREE.Mesh[] = [];
  for (const set of chunks.values())
    for (const [key, bucket] of set.map) {
      if (bucket.empty) continue;
      const mesh = new THREE.Mesh(bucket.build(), materialFor(key));
      mesh.matrixAutoUpdate = false;
      group.add(mesh);
      meshes.push(mesh);
    }
  return { group, meshes };
}

function buildStairs(set: BucketSet, s: StairsEntity) {
  const r = stairRect(s);
  const base = floorBase(s.floor);
  const horizontal = s.dir === 'E' || s.dir === 'W';
  const len = horizontal ? r.w : r.h;
  const width = horizontal ? r.h : r.w;
  const run = s.dir === 'N' ? V(0, 0, -1) : s.dir === 'S' ? V(0, 0, 1) : s.dir === 'E' ? V(1, 0, 0) : V(-1, 0, 0);
  const across = horizontal ? V(0, 0, 1) : V(1, 0, 0);
  const origin =
    s.dir === 'N' ? V(r.x, base, r.y + r.h) : s.dir === 'W' ? V(r.x + r.w, base, r.y) : V(r.x, base, r.y);
  const at = (u: number, v: number, y: number) =>
    V(origin.x + run.x * u + across.x * v, base + y, origin.z + run.z * u + across.z * v);

  const steps = Math.round(STOREY_HEIGHT / 0.19);
  const rise = STOREY_HEIGHT / steps;
  const depth = len / steps;
  const treadKey = s.style === 'stone' ? 'stairstone' : s.style === 'wood' ? 'wood' : 'carpetred';
  const sideKey = s.style === 'stone' ? 'stairstone' : 'panelling';
  const tread = set.get(treadKey);
  const side = set.get(sideKey);
  const back = run.clone().negate();
  const acrossNeg = across.clone().negate();
  for (let i = 0; i < steps; i++) {
    const u0 = i * depth, u1 = (i + 1) * depth;
    const y0 = i * rise, y1 = (i + 1) * rise;
    // tread (top)
    tread.quadAuto(at(u0, 0, y1), at(u1, 0, y1), at(u1, width, y1), at(u0, width, y1), V(0, 1, 0),
      [[0, u0], [0, u1], [width, u1], [width, u0]]);
    // riser (faces back down the stairs)
    tread.quadAuto(at(u0, 0, y0), at(u0, width, y0), at(u0, width, y1), at(u0, 0, y1), back,
      [[0, y0], [width, y0], [width, y1], [0, y1]]);
    // sides
    side.quadAuto(at(u0, 0, 0), at(u1, 0, 0), at(u1, 0, y1), at(u0, 0, y1), acrossNeg,
      [[u0 / 2, 0], [u1 / 2, 0], [u1 / 2, y1 / 2], [u0 / 2, y1 / 2]]);
    side.quadAuto(at(u0, width, 0), at(u1, width, 0), at(u1, width, y1), at(u0, width, y1), across,
      [[u0 / 2, 0], [u1 / 2, 0], [u1 / 2, y1 / 2], [u0 / 2, y1 / 2]]);
  }
}
