// Template stamps: small multi-floor chunks (cells + entities + zones) that can be
// rotated and placed at the cursor.

import { newId, type Entity, type Zone } from '../shared/level';
import { entityRect, rotDirCW, type Editor, type Rect } from './editor';

export interface StampGrid {
  walls: Int16Array; // -1 = leave unchanged
  floors: Int16Array;
  ceilings: Int16Array;
}

export interface Stamp {
  w: number;
  h: number;
  grids: StampGrid[]; // index = floor offset (0 = current floor, 1 = floor above)
  entities: Entity[]; // relative coords, floor = floor offset
  zones: Zone[];
}

export const STAMPS: { key: string; name: string; desc: string }[] = [
  { key: 'toilets', name: 'Toilet block', desc: 'Tiled room, cubicles, sinks, urinals, door, light + switch, "toilets" zone with tiled reverb.' },
  { key: 'guestrooms', name: 'Guest-room corridor', desc: 'Corridor segment with two rooms each side (door, bed, wardrobe). Overlap the end walls to chain.' },
  { key: 'staircore', name: 'Stair core', desc: 'Stairs up to the floor above with the stairwell void carved (no ceiling below, no floor above) and a balustrade.' },
];

class Builder {
  s: Stamp;
  constructor(w: number, h: number, floors: number) {
    const n = w * h;
    const grid = (): StampGrid => ({ walls: new Int16Array(n).fill(-1), floors: new Int16Array(n).fill(-1), ceilings: new Int16Array(n).fill(-1) });
    this.s = { w, h, grids: Array.from({ length: floors }, grid), entities: [], zones: [] };
  }
  cell(df: number, x: number, y: number, wall?: number, floor?: number, ceil?: number): void {
    if (x < 0 || y < 0 || x >= this.s.w || y >= this.s.h) return;
    const g = this.s.grids[df];
    const i = y * this.s.w + x;
    if (wall !== undefined) g.walls[i] = wall;
    if (floor !== undefined) g.floors[i] = floor;
    if (ceil !== undefined) g.ceilings[i] = ceil;
  }
  rect(df: number, x: number, y: number, w: number, h: number, wall?: number, floor?: number, ceil?: number): void {
    for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) this.cell(df, xx, yy, wall, floor, ceil);
  }
  outline(df: number, x: number, y: number, w: number, h: number, wall: number): void {
    for (let yy = y; yy < y + h; yy++)
      for (let xx = x; xx < x + w; xx++) if (xx === x || yy === y || xx === x + w - 1 || yy === y + h - 1) this.cell(df, xx, yy, wall);
  }
  ent(e: Entity): void {
    this.s.entities.push(e);
  }
}

const shortId = () => Math.random().toString(36).slice(2, 6);

function toilets(): Stamp {
  const W = 10;
  const H = 9;
  const b = new Builder(W, H, 1);
  const TILE_WALL = 4;
  const TILE_FLOOR = 4;
  const CEIL_TILE = 2;
  b.rect(0, 0, 0, W, H, 0, TILE_FLOOR, CEIL_TILE);
  b.outline(0, 0, 0, W, H, TILE_WALL);
  const group = `toilets_${shortId()}`;
  // Door in the south wall.
  b.cell(0, 2, H - 1, 0);
  b.ent({ id: '', type: 'door', x: 2, y: H - 1, floor: 0, axis: 'x', style: 'wood', locked: false });
  // Cubicles along the north wall (1x2 each).
  for (let x = 4; x <= 8; x++) b.ent({ id: '', type: 'prop', model: 'cubicle', rot: 0, x, y: 1, floor: 0 });
  // Sinks along the north-west.
  for (let x = 1; x <= 3; x++) b.ent({ id: '', type: 'prop', model: 'sink', rot: 0, x, y: 1, floor: 0 });
  // Urinals on the east wall.
  for (let y = 4; y <= 6; y++) b.ent({ id: '', type: 'prop', model: 'urinal', rot: 1, x: 8, y, floor: 0 });
  b.ent({ id: '', type: 'light', x: 5, y: 4, floor: 0, color: '#e8f4ff', intensity: 0.9, radius: 7, group, style: 'ceiling', on: false, flicker: true });
  b.ent({ id: '', type: 'switch', x: 3, y: H - 2, floor: 0, group, facing: 'S' });
  b.ent({ id: '', type: 'sound', x: 6, y: 3, floor: 0, sound: 'drip', radius: 6 });
  b.s.zones.push({ id: '', name: 'Toilets', floor: 0, x: 1, y: 1, w: W - 2, h: H - 2, music: { kind: 'mood', mood: 'toilets' }, reverb: 'tiled', ambience: 'indoor' });
  return b.s;
}

function guestRooms(): Stamp {
  // x: wall | room A (4) | wall | room B (4) | wall      -> 11
  // y: wall | rooms (4) | wall | corridor (2) | wall | rooms (4) | wall -> 14
  const W = 11;
  const H = 14;
  const b = new Builder(W, H, 1);
  const WALL = 2; // wallpaper
  const ROOM_FLOOR = 1;
  const CORR_FLOOR = 2;
  const CEIL = 1;
  b.rect(0, 0, 0, W, H, 0, ROOM_FLOOR, CEIL);
  b.rect(0, 0, 6, W, 2, 0, CORR_FLOOR, CEIL);
  // Room walls north + south.
  for (const [y0, y1] of [
    [0, 5],
    [8, 13],
  ]) {
    for (let x = 0; x < W; x++) {
      b.cell(0, x, y0, WALL);
      b.cell(0, x, y1, WALL);
    }
    for (let y = y0; y <= y1; y++) for (const x of [0, 5, 10]) b.cell(0, x, y, WALL);
  }
  const rooms: { dx: number; north: boolean }[] = [
    { dx: 1, north: true },
    { dx: 6, north: true },
    { dx: 1, north: false },
    { dx: 6, north: false },
  ];
  for (const r of rooms) {
    const doorX = r.dx + 2;
    const doorY = r.north ? 5 : 8;
    b.cell(0, doorX, doorY, 0, ROOM_FLOOR);
    b.ent({ id: '', type: 'door', x: doorX, y: doorY, floor: 0, axis: 'x', style: 'panel', locked: false });
    if (r.north) {
      b.ent({ id: '', type: 'prop', model: 'bed', rot: 0, x: r.dx, y: 1, floor: 0 });
      b.ent({ id: '', type: 'prop', model: 'wardrobe', rot: 0, x: r.dx + 3, y: 1, floor: 0 });
    } else {
      b.ent({ id: '', type: 'prop', model: 'bed', rot: 2, x: r.dx, y: 11, floor: 0 });
      b.ent({ id: '', type: 'prop', model: 'wardrobe', rot: 2, x: r.dx + 3, y: 12, floor: 0 });
    }
  }
  b.ent({ id: '', type: 'light', x: 5, y: 6, floor: 0, color: '#ffd8a0', intensity: 0.8, radius: 6, group: '', style: 'ceiling', on: true });
  b.s.zones.push({ id: '', name: 'Guest corridor', floor: 0, x: 0, y: 6, w: W, h: 2, music: { kind: 'mood', mood: 'corridor' }, reverb: 'room', ambience: 'indoor' });
  return b.s;
}

function stairCore(): Stamp {
  const W = 4;
  const H = 7;
  const b = new Builder(W, H, 2);
  const WALL = 1;
  const CARPET = 2;
  const CEIL = 1;
  const RAIL = 9; // low wall used as balustrade
  // Lower floor: back wall north, side walls, stairs y1..5, entrance y6 (open to the south).
  b.rect(0, 0, 0, W, H, 0, CARPET, CEIL);
  for (let y = 0; y < H; y++) {
    b.cell(0, 0, y, WALL);
    b.cell(0, W - 1, y, WALL);
  }
  for (let x = 0; x < W; x++) b.cell(0, x, 0, WALL);
  b.rect(0, 1, 1, 2, 5, undefined, undefined, 0); // open stairwell: no ceiling over the flight
  // Upper floor: landing at y0 (open to the north), void over the flight, balustrade at the south end.
  b.rect(1, 0, 0, W, H, 0, CARPET, CEIL);
  for (let y = 0; y < H; y++) {
    b.cell(1, 0, y, WALL);
    b.cell(1, W - 1, y, WALL);
  }
  b.rect(1, 1, 1, 2, 5, 0, 0, undefined); // void: no floor above the stairs
  b.cell(1, 1, H - 1, RAIL);
  b.cell(1, 2, H - 1, RAIL);
  b.ent({ id: '', type: 'stairs', x: 1, y: 1, floor: 0, w: 2, len: 5, dir: 'N', style: 'carpet' });
  return b.s;
}

export function makeStamp(key: string): Stamp {
  if (key === 'guestrooms') return guestRooms();
  if (key === 'staircore') return stairCore();
  return toilets();
}

function rotRect(r: Rect, h: number): Rect {
  // 90° clockwise inside a stamp of height h: (x, y) -> (h - 1 - y, x)
  return { x: h - (r.y + r.h), y: r.x, w: r.h, h: r.w };
}

function rotateOnce(s: Stamp): Stamp {
  const W = s.h;
  const H = s.w;
  const grids = s.grids.map((g) => {
    const out: StampGrid = { walls: new Int16Array(W * H), floors: new Int16Array(W * H), ceilings: new Int16Array(W * H) };
    for (let y = 0; y < s.h; y++)
      for (let x = 0; x < s.w; x++) {
        const nx = s.h - 1 - y;
        const ny = x;
        const i = y * s.w + x;
        const j = ny * W + nx;
        out.walls[j] = g.walls[i];
        out.floors[j] = g.floors[i];
        out.ceilings[j] = g.ceilings[i];
      }
    return out;
  });
  const entities = s.entities.map((e0) => {
    const e = structuredClone(e0);
    const r = rotRect(entityRect(e0), s.h);
    e.x = r.x;
    e.y = r.y;
    if (e.type === 'prop') e.rot = (e.rot + 1) % 4;
    else if (e.type === 'stairs') e.dir = rotDirCW(e.dir);
    else if (e.type === 'door') e.axis = e.axis === 'x' ? 'y' : 'x';
    else if (e.type === 'switch' || e.type === 'spawn') e.facing = rotDirCW(e.facing);
    return e;
  });
  const zones = s.zones.map((z0) => ({ ...structuredClone(z0), ...rotRect(z0, s.h) }));
  return { w: W, h: H, grids, entities, zones };
}

export function rotateStamp(s: Stamp, times: number): Stamp {
  let out = s;
  for (let i = 0; i < ((times % 4) + 4) % 4; i++) out = rotateOnce(out);
  return out;
}

/** Place the stamp with its top-left at (ax, ay) on the editor's current floor. */
export function applyStamp(ed: Editor, s: Stamp, ax: number, ay: number, label: string): void {
  const base = ed.floor;
  ed.transact(`Stamp ${label}`, () => {
    s.grids.forEach((g, df) => {
      const f = base + df;
      if (f >= ed.level.floors.length) return;
      for (let y = 0; y < s.h; y++)
        for (let x = 0; x < s.w; x++) {
          const i = y * s.w + x;
          if (g.walls[i] >= 0) ed.set(f, 0, ax + x, ay + y, g.walls[i]);
          if (g.floors[i] >= 0) ed.set(f, 1, ax + x, ay + y, g.floors[i]);
          if (g.ceilings[i] >= 0) ed.set(f, 2, ax + x, ay + y, g.ceilings[i]);
        }
    });
    for (const e0 of s.entities) {
      const f = base + e0.floor;
      if (f >= ed.level.floors.length) continue;
      const e = structuredClone(e0);
      e.id = newId(e.type);
      e.x += ax;
      e.y += ay;
      e.floor = f;
      ed.addEntity(e);
    }
    if (s.zones.length) ed.touchZones();
    for (const z0 of s.zones) {
      const f = base + z0.floor;
      if (f >= ed.level.floors.length) continue;
      ed.level.zones.push({ ...structuredClone(z0), id: newId('zone'), x: z0.x + ax, y: z0.y + ay, floor: f });
    }
  });
}
