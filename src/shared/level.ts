// Level format shared by the engine and the map tool.
//
// Coordinates: grid cell (x, y), 1 cell = 1 metre. x grows east, y grows south.
// In 3D, world X = x, world Z = y, world Y = up. North = -Z.
// Floor f has its base at f * STOREY_HEIGHT.

import { STOREY_HEIGHT } from './materials';

export const LEVEL_VERSION = 1;

export type Dir = 'N' | 'E' | 'S' | 'W';
export const DIRS: Dir[] = ['N', 'E', 'S', 'W'];
export const DIR_VEC: Record<Dir, [number, number]> = { N: [0, -1], E: [1, 0], S: [0, 1], W: [-1, 0] };

export interface FloorData {
  name: string;
  walls: number[]; // WALLS ids, length width*height
  floors: number[]; // FLOORS ids
  ceilings: number[]; // CEILINGS ids
}

interface EntityBase {
  id: string;
  x: number; // cell
  y: number; // cell
  floor: number;
}

export interface DoorEntity extends EntityBase {
  type: 'door';
  axis: 'x' | 'y'; // panel runs parallel to this grid axis ('x' = blocks north/south travel)
  style: 'wood' | 'panel' | 'glass' | 'metal' | 'gate' | 'cubicle';
  locked: boolean;
  keyId?: string; // item id that unlocks it (absent + locked = can never open)
  message?: string; // shown when locked
  open?: boolean; // starts open
}

export interface LightEntity extends EntityBase {
  type: 'light';
  color: string; // '#rrggbb'
  intensity: number; // 0..2 typical
  radius: number; // metres
  group: string; // switch group ('' = always on)
  style: 'ceiling' | 'wall' | 'lamp' | 'chandelier' | 'lamppost' | 'hidden';
  on: boolean;
  flicker?: boolean;
}

export interface SwitchEntity extends EntityBase {
  type: 'switch';
  group: string;
  facing: Dir; // which wall of the cell it is mounted on
}

export interface NoteEntity extends EntityBase {
  type: 'note';
  title: string;
  text: string;
  style: 'typed' | 'hand' | 'card';
  height?: number; // metres above floor (0.76 = on a table)
}

export interface ItemEntity extends EntityBase {
  type: 'item';
  itemId: string; // e.g. 'key_room12'
  name: string;
  description: string;
  model: 'key' | 'book' | 'photo' | 'lighter' | 'flyer' | 'ticket' | 'generic';
  height?: number;
}

export interface PropEntity extends EntityBase {
  type: 'prop';
  model: string; // PROPS key
  rot: number; // quarter turns clockwise, 0..3
  inspect?: string; // text shown when examined
}

export interface SpawnEntity extends EntityBase {
  type: 'spawn';
  facing: Dir;
}

export interface StairsEntity extends EntityBase {
  type: 'stairs';
  w: number; // width in cells (across)
  len: number; // run length in cells (along dir)
  dir: Dir; // walking this way goes UP one storey
  style: 'carpet' | 'stone' | 'wood';
}

export interface SoundEntity extends EntityBase {
  type: 'sound';
  sound: 'drip' | 'clock' | 'hum' | 'fountain' | 'radio' | 'wind';
  radius: number;
}

/** A character. x/y is their post (where they stand when idle or summoned). */
export interface NpcEntity extends EntityBase {
  type: 'npc';
  npcId: string; // key into the game's character registry, e.g. 'bobby'
  facing: Dir; // which way they face at their post
}

/** Characters the game knows (their looks, routines and dialogue live in src/game/characters.ts). */
export const NPC_IDS = ['bobby', 'wilbur', 'barrymore', 'biscuit', 'child_a', 'child_b', 'child_c'];

export type Entity =
  | NpcEntity
  | DoorEntity
  | LightEntity
  | SwitchEntity
  | NoteEntity
  | ItemEntity
  | PropEntity
  | SpawnEntity
  | StairsEntity
  | SoundEntity;

export type EntityType = Entity['type'];

export type Reverb = 'none' | 'small' | 'room' | 'hall' | 'tiled' | 'outdoor';
export type Ambience = 'none' | 'indoor' | 'wind' | 'garden' | 'night';

export type MusicSpec =
  | { kind: 'midi'; file: string } // public/music/<file>
  | { kind: 'mood'; mood: string } // generative mood key
  | { kind: 'silence' };

export interface Zone {
  id: string;
  name: string;
  floor: number; // -1 = all floors
  x: number;
  y: number;
  w: number;
  h: number;
  music?: MusicSpec; // absent = inherit from containing zone / keep playing
  reverb?: Reverb;
  ambience?: Ambience;
}

export interface Level {
  version: number;
  name: string;
  width: number;
  height: number;
  floors: FloorData[];
  entities: Entity[];
  zones: Zone[];
  sky: 'afternoon' | 'dusk' | 'night';
  defaultMusic?: MusicSpec;
}

export const FLOOR_NAMES = ['Ground floor', 'First floor'];

export function floorBase(floor: number): number {
  return floor * STOREY_HEIGHT;
}

export function createEmptyLevel(width: number, height: number, name = 'Untitled'): Level {
  const n = width * height;
  return {
    version: LEVEL_VERSION,
    name,
    width,
    height,
    floors: FLOOR_NAMES.map((fname) => ({
      name: fname,
      walls: new Array(n).fill(0),
      floors: new Array(n).fill(0),
      ceilings: new Array(n).fill(0),
    })),
    entities: [],
    zones: [],
    sky: 'dusk',
  };
}

export function cellIndex(level: Level, x: number, y: number): number {
  return y * level.width + x;
}

export function inBounds(level: Level, x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < level.width && y < level.height;
}

export function getWall(level: Level, f: number, x: number, y: number): number {
  if (!inBounds(level, x, y) || !level.floors[f]) return 0;
  return level.floors[f].walls[y * level.width + x];
}
export function getFloor(level: Level, f: number, x: number, y: number): number {
  if (!inBounds(level, x, y) || !level.floors[f]) return 0;
  return level.floors[f].floors[y * level.width + x];
}
export function getCeiling(level: Level, f: number, x: number, y: number): number {
  if (!inBounds(level, x, y) || !level.floors[f]) return 0;
  return level.floors[f].ceilings[y * level.width + x];
}

let idCounter = 0;
export function newId(prefix: string): string {
  idCounter++;
  return `${prefix}_${Date.now().toString(36)}${idCounter.toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
}

// ---------------------------------------------------------------------------
// Serialization. Grids are run-length encoded ("id*count" or "id") to keep files small.

function rleEncode(arr: number[]): string {
  const out: string[] = [];
  let i = 0;
  while (i < arr.length) {
    const v = arr[i];
    let j = i + 1;
    while (j < arr.length && arr[j] === v) j++;
    const run = j - i;
    out.push(run > 1 ? `${v}*${run}` : `${v}`);
    i = j;
  }
  return out.join(',');
}

function rleDecode(s: string, length: number): number[] {
  const out: number[] = [];
  if (s.length) {
    for (const part of s.split(',')) {
      const [v, c] = part.split('*');
      const val = Number(v);
      const count = c ? Number(c) : 1;
      for (let k = 0; k < count; k++) out.push(val);
    }
  }
  while (out.length < length) out.push(0);
  out.length = length;
  return out;
}

export function serializeLevel(level: Level): string {
  const data = {
    ...level,
    floors: level.floors.map((f) => ({
      name: f.name,
      walls: rleEncode(f.walls),
      floors: rleEncode(f.floors),
      ceilings: rleEncode(f.ceilings),
    })),
  };
  return JSON.stringify(data);
}

export function deserializeLevel(json: string | object): Level {
  const raw: any = typeof json === 'string' ? JSON.parse(json) : json;
  const n = raw.width * raw.height;
  const dec = (v: any) => (typeof v === 'string' ? rleDecode(v, n) : Array.isArray(v) ? v.slice() : new Array(n).fill(0));
  const level: Level = {
    version: raw.version ?? LEVEL_VERSION,
    name: raw.name ?? 'Untitled',
    width: raw.width,
    height: raw.height,
    floors: (raw.floors ?? []).map((f: any, i: number) => ({
      name: f.name ?? FLOOR_NAMES[i] ?? `Floor ${i}`,
      walls: dec(f.walls),
      floors: dec(f.floors),
      ceilings: dec(f.ceilings),
    })),
    entities: raw.entities ?? [],
    zones: raw.zones ?? [],
    sky: raw.sky ?? 'dusk',
    defaultMusic: raw.defaultMusic,
  };
  while (level.floors.length < FLOOR_NAMES.length) {
    level.floors.push({
      name: FLOOR_NAMES[level.floors.length],
      walls: new Array(n).fill(0),
      floors: new Array(n).fill(0),
      ceilings: new Array(n).fill(0),
    });
  }
  return level;
}

// ---------------------------------------------------------------------------
// Validation (used by the map tool and logged by the engine).

export interface ValidationIssue {
  severity: 'error' | 'warning';
  message: string;
  x?: number;
  y?: number;
  floor?: number;
}

export function validateLevel(level: Level): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const spawns = level.entities.filter((e) => e.type === 'spawn');
  if (spawns.length === 0) issues.push({ severity: 'error', message: 'No player spawn point placed.' });
  if (spawns.length > 1) issues.push({ severity: 'warning', message: 'More than one spawn point; the first is used.' });

  const itemIds = new Set(level.entities.filter((e): e is ItemEntity => e.type === 'item').map((e) => e.itemId));
  const lightGroups = new Set(level.entities.filter((e): e is LightEntity => e.type === 'light').map((e) => e.group));

  for (const e of level.entities) {
    if (!inBounds(level, e.x, e.y)) {
      issues.push({ severity: 'error', message: `${e.type} ${e.id} is outside the map.`, x: e.x, y: e.y, floor: e.floor });
      continue;
    }
    if (e.type === 'door') {
      if (getWall(level, e.floor, e.x, e.y) !== 0)
        issues.push({ severity: 'error', message: 'Door is placed inside a wall cell.', x: e.x, y: e.y, floor: e.floor });
      const [a, b]: [number, number][] = e.axis === 'x' ? [[-1, 0], [1, 0]] : [[0, -1], [0, 1]];
      // A side is fine if it is a wall, another door leaf (double doors) or a prop such as a gate pier.
      const sideOk = (dx: number, dy: number) =>
        getWall(level, e.floor, e.x + dx, e.y + dy) !== 0 ||
        level.entities.some(
          (o) => o !== e && o.floor === e.floor && o.x === e.x + dx && o.y === e.y + dy && (o.type === 'door' || o.type === 'prop'),
        );
      const hasWalls = sideOk(a[0], a[1]) && sideOk(b[0], b[1]);
      if (!hasWalls)
        issues.push({ severity: 'warning', message: 'Door is not between two walls (check its axis).', x: e.x, y: e.y, floor: e.floor });
      if (e.locked && e.keyId && !itemIds.has(e.keyId))
        issues.push({ severity: 'warning', message: `Door needs key "${e.keyId}" but no such item exists.`, x: e.x, y: e.y, floor: e.floor });
    }
    if (e.type === 'switch' && !lightGroups.has(e.group))
      issues.push({ severity: 'warning', message: `Switch controls group "${e.group}" which has no lights.`, x: e.x, y: e.y, floor: e.floor });
    if (e.type === 'stairs' && e.floor + 1 >= level.floors.length)
      issues.push({ severity: 'error', message: 'Stairs lead above the top floor.', x: e.x, y: e.y, floor: e.floor });
  }
  return issues;
}

/** Cells covered by a stairs entity. */
export function stairCells(s: StairsEntity): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  const horizontal = s.dir === 'E' || s.dir === 'W';
  const cw = horizontal ? s.len : s.w;
  const ch = horizontal ? s.w : s.len;
  for (let dy = 0; dy < ch; dy++) for (let dx = 0; dx < cw; dx++) out.push({ x: s.x + dx, y: s.y + dy });
  return out;
}

/** Footprint rectangle of stairs: x,y is the top-left cell. */
export function stairRect(s: StairsEntity): { x: number; y: number; w: number; h: number } {
  const horizontal = s.dir === 'E' || s.dir === 'W';
  return { x: s.x, y: s.y, w: horizontal ? s.len : s.w, h: horizontal ? s.w : s.len };
}

/** Moods the generative composer knows. */
export const MOODS = ['lobby', 'corridor', 'ballroom', 'dining', 'toilets', 'garden', 'maze', 'gate', 'night'];
