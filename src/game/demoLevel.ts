// The phase-1 demo slice, built in code. Export it to public/maps/demo.json with
// `npm run export:demo` so the map tool can open and edit it.
//
// Layout (1 cell = 1 m, y grows south):
//   Perimeter brick wall around 100 x 120, locked main gate on the south side.
//   Drive north from the gate to a turning circle with a fountain, car park to the east.
//   Hotel x30..95, y30..62, two floors (the east wing x70..94 was added later): reception with a double-height gallery and
//   grand stairs, corridor, dining hall, the Gold Room (conference / ballroom),
//   ladies' and gents' toilets, lounge bar; upstairs guest rooms, a suite, an office.
//   Gardens to the east and north, a hedge maze to the west.

import {
  Level,
  Entity,
  Dir,
  createEmptyLevel,
  newId,
  DoorEntity,
  LightEntity,
  NoteEntity,
  ItemEntity,
  Zone,
  MusicSpec,
  Reverb,
  Ambience,
} from '../shared/level';

// Wall ids
const PLASTER = 1, WALLPAPER = 2, PANEL = 3, WALLTILE = 4, FACADE = 5, WINDOW = 6, BRICK = 7, HEDGE = 8, LOWWALL = 9;
// Floor ids
const CARPET = 1, CARPETRED = 2, MARBLE = 3, FLOORTILE = 4, PARQUET = 5, GRASS = 6, GRAVEL = 7, TARMAC = 8, PAVING = 9;
// Ceiling ids
const C_PLASTER = 1, C_TILE = 2, C_ORNATE = 3;

export function rng(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export class LB {
  L: Level;
  constructor(w: number, h: number, name: string) {
    this.L = createEmptyLevel(w, h, name);
  }
  private i(x: number, y: number) {
    return y * this.L.width + x;
  }
  ok(x: number, y: number) {
    return x >= 0 && y >= 0 && x < this.L.width && y < this.L.height;
  }
  wall(f: number, x: number, y: number, id: number) {
    if (this.ok(x, y)) this.L.floors[f].walls[this.i(x, y)] = id;
  }
  getWall(f: number, x: number, y: number) {
    return this.ok(x, y) ? this.L.floors[f].walls[this.i(x, y)] : 0;
  }
  floor(f: number, x0: number, y0: number, x1: number, y1: number, id: number) {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (this.ok(x, y)) this.L.floors[f].floors[this.i(x, y)] = id;
  }
  ceil(f: number, x0: number, y0: number, x1: number, y1: number, id: number) {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (this.ok(x, y)) this.L.floors[f].ceilings[this.i(x, y)] = id;
  }
  hline(f: number, x0: number, x1: number, y: number, id: number) {
    for (let x = x0; x <= x1; x++) this.wall(f, x, y, id);
  }
  vline(f: number, x: number, y0: number, y1: number, id: number) {
    for (let y = y0; y <= y1; y++) this.wall(f, x, y, id);
  }
  rect(f: number, x0: number, y0: number, x1: number, y1: number, id: number) {
    this.hline(f, x0, x1, y0, id);
    this.hline(f, x0, x1, y1, id);
    this.vline(f, x0, y0, y1, id);
    this.vline(f, x1, y0, y1, id);
  }
  clearWall(f: number, x0: number, y0: number, x1 = x0, y1 = y0) {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) this.wall(f, x, y, 0);
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  add<T extends Entity = Entity>(e: any): T {
    const ent = { id: e.id ?? newId(e.type as string), ...e } as T;
    this.L.entities.push(ent);
    return ent;
  }
  prop(f: number, x: number, y: number, model: string, rot = 0, inspect?: string) {
    this.add({ type: 'prop', floor: f, x, y, model, rot, inspect });
  }
  /** Hang a painting in cell (x,y) on the wall to its `wall` side. */
  paint(f: number, x: number, y: number, wall: Dir, large = false) {
    const rot = { N: 0, E: 1, S: 2, W: 3 }[wall];
    this.prop(f, x, y, large ? 'painting_large' : 'painting', rot);
  }
  door(f: number, x: number, y: number, axis: 'x' | 'y', style: DoorEntity['style'], opts: Partial<DoorEntity> = {}) {
    this.clearWall(f, x, y);
    this.add<DoorEntity>({ type: 'door', floor: f, x, y, axis, style, locked: false, ...opts });
  }
  light(f: number, x: number, y: number, style: LightEntity['style'], group: string, opts: Partial<LightEntity> = {}) {
    this.add<LightEntity>({ type: 'light', floor: f, x, y, style, group, color: '#ffd39a', intensity: 1.1, radius: 7, on: true, ...opts });
  }
  sw(f: number, x: number, y: number, group: string, facing: Dir) {
    this.add({ type: 'switch', floor: f, x, y, group, facing });
  }
  note(f: number, x: number, y: number, title: string, text: string, style: NoteEntity['style'], height = 0) {
    this.add<NoteEntity>({ type: 'note', floor: f, x, y, title, text, style, height });
  }
  item(f: number, x: number, y: number, itemId: string, name: string, description: string, model: ItemEntity['model'], height = 0) {
    this.add<ItemEntity>({ type: 'item', floor: f, x, y, itemId, name, description, model, height });
  }
  zone(name: string, floor: number, x0: number, y0: number, x1: number, y1: number, music?: MusicSpec, reverb?: Reverb, ambience?: Ambience) {
    const z: Zone = { id: newId('zone'), name, floor, x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1, music, reverb, ambience };
    this.L.zones.push(z);
  }
}

export const mood = (m: string): MusicSpec => ({ kind: 'mood', mood: m });
export const midi = (file: string): MusicSpec => ({ kind: 'midi', file });

/** Recursive-backtracker hedge maze in the rectangle (odd width/height), with some loops. */
export function hedgeMaze(b: LB, x0: number, y0: number, w: number, h: number, seed: number) {
  const r = rng(seed);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) b.wall(0, x0 + x, y0 + y, HEDGE);
  const cw = (w - 1) / 2, ch = (h - 1) / 2;
  const seen = new Uint8Array(cw * ch);
  const stack: [number, number][] = [[0, 0]];
  seen[0] = 1;
  b.clearWall(0, x0 + 1, y0 + 1);
  while (stack.length) {
    const [cx, cy] = stack[stack.length - 1];
    const opts = ([[1, 0], [-1, 0], [0, 1], [0, -1]] as [number, number][]).filter(([dx, dy]) => {
      const nx = cx + dx, ny = cy + dy;
      return nx >= 0 && ny >= 0 && nx < cw && ny < ch && !seen[ny * cw + nx];
    });
    if (!opts.length) {
      stack.pop();
      continue;
    }
    const [dx, dy] = opts[Math.floor(r() * opts.length)];
    const nx = cx + dx, ny = cy + dy;
    seen[ny * cw + nx] = 1;
    b.clearWall(0, x0 + 1 + cx * 2 + dx, y0 + 1 + cy * 2 + dy);
    b.clearWall(0, x0 + 1 + nx * 2, y0 + 1 + ny * 2);
    stack.push([nx, ny]);
  }
  // Knock through a few extra walls so it isn't a perfect maze (more getting lost).
  for (let k = 0; k < (w * h) / 40; k++) {
    const x = 2 + Math.floor(r() * (w - 4)), y = 2 + Math.floor(r() * (h - 4));
    const horiz = b.getWall(0, x0 + x - 1, y0 + y) === 0 && b.getWall(0, x0 + x + 1, y0 + y) === 0;
    const vert = b.getWall(0, x0 + x, y0 + y - 1) === 0 && b.getWall(0, x0 + x, y0 + y + 1) === 0;
    if (horiz !== vert) b.clearWall(0, x0 + x, y0 + y);
  }
}

export function buildDemoLevel(): Level {
  const W = 130, H = 124;
  const b = new LB(W, H, 'The Hotel — demo slice');
  const L = b.L;
  L.sky = 'dusk';
  L.defaultMusic = mood('garden');
  const r = rng(1977);

  // ------------------------------------------------------------------ grounds
  b.floor(0, 0, 0, W - 1, H - 1, GRASS);
  b.rect(0, 0, 0, W - 1, 119, BRICK);
  b.floor(0, 0, 120, W - 1, H - 1, TARMAC); // the lane outside the wall (unreachable)

  // Main gate: two locked gate leaves between brick piers
  b.clearWall(0, 48, 119, 51, 119);
  b.prop(0, 48, 119, 'pier');
  b.prop(0, 51, 119, 'pier');
  const gateMsg = 'The gates are chained and padlocked from the outside.';
  b.door(0, 49, 119, 'x', 'gate', { locked: true, message: gateMsg });
  b.door(0, 50, 119, 'x', 'gate', { locked: true, message: gateMsg });
  b.note(0, 47, 117, 'Notice', 'THE ASHGROVE HOTEL\n\nCLOSED FOR THE WINTER SEASON\n\nAll deliveries by the north lane.\nThe management thanks you for your custom\nand looks forward to welcoming you again.', 'card', 0);

  // Drive, turning circle, fountain
  b.floor(0, 48, 63, 51, 118, GRAVEL);
  b.floor(0, 40, 63, 59, 77, GRAVEL);
  b.prop(0, 48, 68, 'fountain');
  b.add({ type: 'sound', floor: 0, x: 49, y: 69, sound: 'fountain', radius: 14 });
  for (const y of [82, 94, 106]) {
    for (const x of [46, 53]) {
      b.prop(0, x, y, 'lamppost');
      b.light(0, x, y, 'lamppost', '', { color: '#ffc070', radius: 10, intensity: 1.3, flicker: (x === 46 && y === 94) || (x === 53 && y === 82) });
    }
  }
  b.add({ type: 'sound', floor: 0, x: 49, y: 116, sound: 'wind', radius: 16 });

  // Car park
  b.floor(0, 60, 80, 82, 102, TARMAC);
  b.floor(0, 52, 88, 59, 91, TARMAC);
  for (const [x, y] of [[62, 82], [65, 82], [71, 82], [77, 82], [62, 96], [68, 96], [74, 96]]) {
    if (r() < 0.75) b.prop(0, x, y, 'car');
  }
  for (const [x, y] of [[69, 90], [80, 90]]) {
    b.prop(0, x, y, 'lamppost');
    b.light(0, x, y, 'lamppost', '', { color: '#ffb060', radius: 11, intensity: 1.2, flicker: x === 80 });
  }

  // Avenue of conifers along the drive
  for (let y = 84; y < 116; y += 4) {
    b.prop(0, 44, y, 'conifer');
    b.prop(0, 55, y + 2, 'conifer');
  }

  // ------------------------------------------------------------------ hedge maze (west)
  hedgeMaze(b, 4, 8, 23, 23, 31);
  // Open central chamber
  b.clearWall(0, 13, 17, 17, 21);
  b.floor(0, 13, 17, 17, 21, GRAVEL);
  b.prop(0, 15, 19, 'statue', 0, 'A weathered stone figure. Its face has been worn smooth, as if by many hands.');
  b.note(0, 14, 21, 'Scrap of paper',
    'I have walked this maze every evening since the guests left.\n\nIt is never the same way twice.\n\nTonight the hedges were closer.', 'hand', 0);
  // Entrance on the south side, path to the hotel's west door
  b.clearWall(0, 15, 30);
  b.floor(0, 15, 31, 15, 46, PAVING);
  b.floor(0, 15, 46, 29, 46, PAVING);
  b.zone('The Hedge Maze', 0, 4, 8, 26, 30, mood('maze'), 'outdoor', 'garden');
  // Just inside the entrance, turn right: a flyer cut in the shape of a snail.
  b.item(0, 17, 29, 'snail_flyer', 'Snail flyer',
    'A flyer cut in the shape of a snail. "ESCARGOT ESCAPE — five mazes, one snail, not much time. Beat all five for a GOLDEN TICKET!" Double-click to play.', 'flyer');

  // ------------------------------------------------------------------ gardens (east & north)
  b.floor(0, 96, 46, 116, 46, PAVING);
  b.floor(0, 116, 16, 116, 60, PAVING);
  b.floor(0, 110, 24, 122, 36, PAVING);
  b.prop(0, 116, 30, 'statue', 0, 'A bronze plaque: "In memory of those who stayed on." No names are given.');
  for (const [x, y] of [[112, 26], [120, 26], [112, 34], [120, 34], [114, 26], [118, 34]]) b.prop(0, x, y, 'rosebed');
  b.prop(0, 111, 30, 'bench', 3);
  b.prop(0, 121, 30, 'bench', 1);
  for (const [x, y, fl] of [[115, 44, true], [115, 20, false], [104, 45, true]] as [number, number, boolean][]) {
    b.prop(0, x, y, 'lamppost');
    b.light(0, x, y, 'lamppost', '', { color: '#ffb868', radius: 10, intensity: 1.2, flicker: fl });
  }
  for (let x = 32; x < 95; x += 4) b.prop(0, x, 27, 'topiary');
  b.zone('The Rose Garden', 0, 108, 20, 124, 40, mood('garden'), 'outdoor', 'garden');
  // Scatter trees, avoiding paths, buildings and the maze
  for (let i = 0; i < 95; i++) {
    const x = 2 + Math.floor(r() * (W - 4)), y = 2 + Math.floor(r() * 115);
    const inHotel = x > 26 && x < 99 && y > 24 && y < 80;
    const inMaze = x < 29 && y > 5 && y < 34;
    const inPark = x > 41 && x < 84 && y > 60;
    const onPath = (x > 107 && x < 125 && y > 13 && y < 62) || y === 46 || (x === 15 && y < 50);
    if (inHotel || inMaze || inPark || onPath) continue;
    b.prop(0, x, y, r() < 0.6 ? 'tree' : 'conifer');
  }

  // ------------------------------------------------------------------ hotel shell
  const X0 = 30, Y0 = 30, X1 = 95, Y1 = 62;
  for (let f = 0; f < 2; f++) {
    b.rect(f, X0, Y0, X1, Y1, FACADE);
    b.floor(f, X0 + 1, Y0 + 1, X1 - 1, Y1 - 1, CARPET);
    b.ceil(f, X0 + 1, Y0 + 1, X1 - 1, Y1 - 1, C_PLASTER);
    // Windows every third cell along the facade
    for (let x = X0 + 2; x < X1; x += 3) {
      b.wall(f, x, Y0, WINDOW);
      b.wall(f, x, Y1, WINDOW);
    }
    for (let y = Y0 + 2; y < Y1; y += 3) {
      b.wall(f, X0, y, WINDOW);
      b.wall(f, X1, y, WINDOW);
    }
  }
  b.floor(0, X0, Y0, X1, Y1, CARPET); // under facade walls too (no grass poking through doorways)

  // ---------------- ground floor
  // Corridor (y45..47) between north rooms and the south block
  b.hline(0, X0 + 1, X1 - 1, 44, WALLPAPER);
  b.hline(0, X0 + 1, X1 - 1, 48, PLASTER);
  b.vline(0, 49, 31, 43, WALLPAPER);
  b.zone('Ground floor corridor', 0, 31, 45, 94, 47, mood('corridor'), 'room', 'indoor');
  for (const x of [34, 40, 46, 52, 58, 64, 70, 76, 82, 88, 93]) b.light(0, x, 46, 'ceiling', 'corridor', { radius: 6.5, flicker: x === 58 || x === 82 });
  b.sw(0, 31, 45, 'corridor', 'N');
  b.add({ type: 'sound', floor: 0, x: 58, y: 46, sound: 'hum', radius: 6 });
  // Side doors out to the grounds
  b.door(0, X0, 46, 'y', 'glass');
  b.door(0, X1, 46, 'y', 'glass');

  // Reception / lobby: x40..59, y49..61. North strip under the gallery, rest double height.
  b.floor(0, 40, 49, 59, 61, MARBLE);
  b.ceil(0, 40, 52, 59, 61, 0);
  b.vline(0, 39, 49, 61, PANEL);
  b.vline(0, 60, 49, 61, PANEL);
  b.door(0, 49, 48, 'x', 'glass', { open: true });
  b.door(0, 50, 48, 'x', 'glass', { open: true });
  b.door(0, 49, Y1, 'x', 'glass');
  b.door(0, 50, Y1, 'x', 'glass');
  b.floor(0, 49, Y1, 50, Y1, MARBLE);
  b.add({ type: 'stairs', floor: 0, x: 45, y: 52, w: 3, len: 8, dir: 'N', style: 'carpet' });
  b.prop(0, 51, 50, 'reception_desk');
  b.prop(0, 52, 49, 'keyrack', 0, 'Forty hooks, numbered in brass. Every key is here except one: the Gold Room.');
  b.prop(0, 54, 50, 'bell');
  b.prop(0, 40, 49, 'clock', 3);
  b.add({ type: 'sound', floor: 0, x: 40, y: 49, sound: 'clock', radius: 12 });
  b.prop(0, 55, 56, 'piano', 0);
  b.prop(0, 41, 59, 'armchair', 3);
  b.prop(0, 41, 61, 'armchair', 3);
  b.prop(0, 42, 60, 'table_round');
  b.prop(0, 58, 59, 'sofa', 1);
  b.prop(0, 59, 49, 'plant');
  b.prop(0, 48, 61, 'plant');
  b.prop(0, 51, 61, 'plant');
  b.note(0, 52, 50, 'Guest register',
    'THE ASHGROVE HOTEL — GUEST REGISTER\n\n29 Oct 1977   Mr & Mrs Harding    Room 12\n29 Oct 1977   Dr. P. Lowell       Room 21\n30 Oct 1977   Miss E. Crane       Room 23\n30 Oct 1977   The Fenwick Society (conference, Gold Room)\n31 Oct 1977   \n31 Oct 1977   \n31 Oct 1977   \n\nThe last three lines have been signed, but the ink has run until nothing can be read.',
    'typed', 1.13);
  b.item(0, 54, 49, 'key_gold', 'Gold Room key', 'A heavy brass key on a red leather fob stamped "GOLD ROOM".', 'key', 0);
  b.light(0, 47, 56, 'chandelier', 'lobby', { radius: 13, intensity: 1.2 });
  b.light(0, 53, 56, 'chandelier', 'lobby', { radius: 13, intensity: 1.2 });
  b.light(0, 51, 50, 'hidden', 'lobby', { radius: 5, intensity: 0.8 });
  b.light(0, 42, 60, 'lamp', 'lobby', { radius: 5, intensity: 0.9 });
  b.sw(0, 48, 61, 'lobby', 'S');
  // Detail: rugs, luggage, coffee table, umbrella stand, and four big paintings
  b.prop(0, 40, 58, 'rug', 0);
  b.prop(0, 49, 53, 'rug', 0);
  b.prop(0, 56, 50, 'luggage_trolley', 0);
  b.prop(0, 57, 59, 'coffee_table', 1);
  b.prop(0, 47, 61, 'umbrella_stand');
  b.prop(0, 44, 49, 'plant');
  b.paint(0, 40, 54, 'W'); // west wall backs onto the toilets: normal-sized pictures,
  b.paint(0, 40, 56, 'W'); // clear of the Ladies (y52) and Gents (y58) doors
  b.paint(0, 59, 52, 'E', true);
  b.paint(0, 59, 57, 'E', true);
  b.zone('Reception', 0, 40, 49, 59, 61, midi('lobby.mid'), 'hall', 'indoor');
  b.add({ type: 'npc', floor: 0, x: 43, y: 56, npcId: 'biscuit', facing: 'E' });
  // Bobby the receptionist: his post is behind the desk, facing the guests
  b.add({ type: 'npc', floor: 0, x: 52, y: 49, npcId: 'bobby', facing: 'S' });

  // Toilets: x31..37, y49..61, double wall so each side gets its own finish
  b.floor(0, 31, 49, 37, 61, FLOORTILE);
  b.ceil(0, 31, 49, 37, 61, C_TILE);
  b.vline(0, 38, 49, 61, WALLTILE);
  b.hline(0, 31, 37, 55, WALLTILE);
  for (const y of [52, 58]) {
    b.clearWall(0, 38, y);
    b.floor(0, 38, y, 39, y, FLOORTILE);
    b.door(0, 39, y, 'y', 'panel');
  }
  // Ladies (north half)
  for (const x of [31, 32, 33, 34]) b.prop(0, x, 49, 'cubicle');
  for (const x of [33, 34, 35, 36]) b.prop(0, x, 54, 'sink', 2);
  b.light(0, 34, 52, 'ceiling', 'ladies', { color: '#e8f0ff', radius: 6, flicker: true });
  b.sw(0, 37, 51, 'ladies', 'E');
  b.add({ type: 'sound', floor: 0, x: 35, y: 54, sound: 'drip', radius: 7 });
  b.note(0, 36, 54, 'Lipstick on the mirror', 'DON\'T GO UPSTAIRS', 'hand', 0.9);
  b.zone('Ladies', 0, 31, 49, 37, 54, midi('rap.mid'), 'tiled', 'indoor');
  // Gents (south half)
  for (const x of [31, 32, 33]) b.prop(0, x, 56, 'cubicle');
  for (const x of [32, 33, 34, 35]) b.prop(0, x, 61, 'urinal', 2);
  for (const x of [35, 36]) b.prop(0, x, 56, 'sink');
  b.light(0, 34, 58, 'ceiling', 'gents', { color: '#e8f0ff', radius: 6, on: false });
  b.sw(0, 37, 57, 'gents', 'E');
  b.add({ type: 'sound', floor: 0, x: 33, y: 60, sound: 'drip', radius: 6 });
  b.zone('Gentlemen', 0, 31, 56, 37, 61, midi('rap.mid'), 'tiled', 'indoor');

  // Lounge bar: x61..68, y49..61
  b.door(0, 60, 55, 'y', 'panel');
  b.prop(0, 63, 50, 'bar');
  b.prop(0, 62, 55, 'armchair', 3);
  b.prop(0, 63, 55, 'table_round');
  b.prop(0, 64, 55, 'armchair', 1);
  b.prop(0, 66, 59, 'sofa', 2);
  b.prop(0, 66, 58, 'table_round');
  b.prop(0, 68, 52, 'bookshelf', 1);
  b.prop(0, 68, 53, 'bookshelf', 1);
  b.item(0, 65, 50, 'lighter', 'Brass lighter', 'Engraved: "To D., for 25 years of service — The Ashgrove, 1952–1977". It still works.', 'lighter', 1.15);
  b.light(0, 61, 49, 'lamp', 'bar', { radius: 6, color: '#ffb070' });
  b.light(0, 67, 60, 'lamp', 'bar', { radius: 6, color: '#ffb070' });
  b.light(0, 63, 55, 'hidden', 'bar', { radius: 5, color: '#ff9a60', intensity: 0.6 });
  b.sw(0, 61, 56, 'bar', 'W');
  b.prop(0, 62, 61, 'fireplace', 2);
  b.paint(0, 68, 57, 'E');
  b.paint(0, 66, 49, 'N');
  b.add({ type: 'sound', floor: 0, x: 66, y: 50, sound: 'radio', radius: 8 });
  b.zone('The Lounge Bar', 0, 61, 49, 68, 61, { kind: 'silence' }, 'room', 'indoor');

  // Dining hall: x31..48, y31..43
  b.floor(0, 31, 31, 48, 43, PARQUET);
  b.ceil(0, 31, 31, 48, 43, C_ORNATE);
  b.door(0, 39, 44, 'x', 'glass', { open: true });
  b.door(0, 40, 44, 'x', 'glass');
  for (const x of [34, 38, 42, 46]) {
    for (const y of [33, 38]) {
      b.prop(0, x, y, 'table_long');
      for (let k = 0; k < 3; k++) {
        b.prop(0, x - 1, y + k, 'chair', 3);
        b.prop(0, x + 1, y + k, 'chair', 1);
      }
    }
  }
  b.note(0, 42, 34, 'Menu card', 'THE ASHGROVE — DINNER\nThursday 31st October\n\nConsommé Julienne\n~\nDover Sole Meunière\n~\nRoast Saddle of Lamb\n~\nBaked Alaska\n\nDinner is served at eight.\nGuests are kindly asked not to be late.', 'card', 0.78);
  b.light(0, 36, 37, 'chandelier', 'dining', { radius: 10, on: false });
  b.light(0, 44, 37, 'chandelier', 'dining', { radius: 10, on: false });
  b.sw(0, 41, 43, 'dining', 'S');
  for (const x of [34, 40, 46]) b.paint(0, x, 31, 'N');
  b.zone('Dining Hall', 0, 31, 31, 48, 43, mood('dining'), 'hall', 'indoor');

  // The Gold Room (conference / ballroom): x50..68, y31..43, double height, locked
  b.floor(0, 50, 31, 68, 43, CARPETRED);
  b.ceil(0, 50, 31, 68, 43, 0);
  const goldMsg = 'The Gold Room. The doors are locked. A brass plate reads "Private Function".';
  b.door(0, 58, 44, 'x', 'panel', { locked: true, keyId: 'key_gold', message: goldMsg });
  b.door(0, 59, 44, 'x', 'panel', { locked: true, keyId: 'key_gold', message: goldMsg });
  for (let y = 36; y <= 42; y += 2)
    for (let x = 52; x <= 66; x += 2) if (x !== 58) b.prop(0, x, y, 'chair', 2);
  b.prop(0, 59, 32, 'lectern');
  b.note(0, 59, 32, 'Conference agenda', 'THE FENWICK SOCIETY\nAutumn Meeting — The Gold Room\n\nDay 1  Welcome. Reports of the Committee.\nDay 2  Address: "On Places That Keep Their Guests"\nDay 3  \n\nMembers are reminded that attendance on the final evening is compulsory.', 'typed', 1.18);
  b.prop(0, 50, 31, 'plant');
  b.prop(0, 68, 31, 'plant');
  b.light(0, 54, 37, 'chandelier', 'gold', { radius: 14, intensity: 1.3, color: '#ffe0a0' });
  b.light(0, 64, 37, 'chandelier', 'gold', { radius: 14, intensity: 1.3, color: '#ffe0a0' });
  b.light(0, 59, 33, 'hidden', 'gold', { radius: 7, intensity: 0.7 });
  b.paint(0, 50, 35, 'W', true);
  b.paint(0, 68, 35, 'E', true);
  b.paint(0, 50, 40, 'W');
  b.paint(0, 68, 40, 'E');
  b.zone('The Gold Room', 0, 50, 31, 68, 43, midi('ballroom.mid'), 'hall', 'indoor');

  // ---------------- first floor
  // Voids: over the Gold Room and over the lobby (double-height spaces)
  b.floor(1, 50, 31, 68, 43, 0);
  b.ceil(1, 50, 31, 68, 43, C_ORNATE);
  b.floor(1, 40, 52, 59, 61, 0);
  b.ceil(1, 40, 52, 59, 61, C_ORNATE);
  b.hline(1, X0 + 1, X1 - 1, 44, PLASTER);
  b.vline(1, 49, 31, 43, PLASTER);
  // Gallery balustrade around the stairwell, gap where the stairs arrive
  b.hline(1, 40, 44, 52, LOWWALL);
  b.hline(1, 48, 59, 52, LOWWALL);
  b.vline(1, 39, 48, 61, PANEL);
  b.vline(1, 60, 48, 61, PANEL);
  b.hline(1, 31, 39, 48, PLASTER);
  b.hline(1, 60, 68, 48, PLASTER);
  b.zone('First floor', 1, 31, 45, 68, 47, mood('corridor'), 'room', 'indoor');
  b.zone('East wing, first floor', 1, 69, 45, 94, 47, mood('corridor'), 'room', 'indoor');
  b.zone('The Gallery', 1, 40, 48, 59, 51, mood('lobby'), 'hall', 'indoor');
  for (const x of [34, 40, 46, 52, 58, 64, 70, 76, 82, 88, 93]) b.light(1, x, 46, 'ceiling', 'f1', { radius: 6.5, intensity: 0.9, flicker: x === 40 || x === 88 });
  b.light(1, 42, 50, 'wall', 'f1', { radius: 5 });
  b.light(1, 57, 50, 'wall', 'f1', { radius: 5 });

  // Guest rooms 21–23 above the dining hall
  b.vline(1, 36, 31, 43, WALLPAPER);
  b.vline(1, 42, 31, 43, WALLPAPER);
  const rooms: [string, number, number, number][] = [['21', 31, 35, 33], ['22', 37, 41, 39], ['23', 43, 48, 45]];
  for (const [num, x0, x1, dx] of rooms) {
    if (num === '22') {
      b.door(1, dx, 44, 'x', 'panel', { locked: true, message: 'Room 22. A card hangs from the handle: PLEASE DO NOT DISTURB.' });
    } else b.door(1, dx, 44, 'x', 'panel');
    b.prop(1, x0, 31, 'bed');
    b.prop(1, x1, 31, 'wardrobe', 0);
    b.prop(1, x1, 40, 'armchair', 1);
    b.light(1, x0 + 2, 32, 'lamp', `room${num}`, { radius: 6, on: num === '23' });
    b.sw(1, dx + 1, 43, `room${num}`, 'S');
    b.paint(1, x0 + 3, 31, 'N');
    b.zone(`Room ${num}`, 1, x0, 31, x1, 43, mood('night'), 'small', 'indoor');
  }
  b.note(1, 46, 36, 'Diary page',
    '31st Oct.\n\nThe others went down for dinner at eight. I stayed in my room because of my head.\n\nThe music started at nine. Then it stopped, all at once, in the middle of a bar, and I haven\'t heard a single sound from downstairs since.\n\nIt is very late now. I can see the gate from my window. Someone has chained it.\n\n— E.C.', 'hand', 0);
  b.item(1, 44, 41, 'photo_crane', 'Photograph', 'A group photograph on the hotel steps, dated October 1977. Every face is turned towards the camera except one, near the back, looking up at a first-floor window.', 'photo', 0);

  // The suite (west, over the toilets)
  b.door(1, 35, 48, 'x', 'panel');
  b.prop(1, 31, 50, 'bed', 3);
  b.prop(1, 37, 49, 'wardrobe', 1);
  b.prop(1, 36, 54, 'sofa', 1);
  b.prop(1, 35, 54, 'table_round');
  b.light(1, 34, 52, 'ceiling', 'suite', { radius: 7, on: false });
  b.sw(1, 36, 49, 'suite', 'N');
  b.hline(1, 31, 35, 58, WALLTILE);
  b.vline(1, 35, 58, 61, WALLTILE);
  b.floor(1, 31, 59, 34, 61, FLOORTILE);
  b.ceil(1, 31, 59, 34, 61, C_TILE);
  b.door(1, 32, 58, 'x', 'panel');
  b.prop(1, 31, 61, 'toilet', 2);
  b.prop(1, 34, 59, 'sink');
  b.light(1, 33, 60, 'ceiling', 'suitebath', { radius: 4, color: '#e8f0ff', flicker: true });
  b.add({ type: 'sound', floor: 1, x: 33, y: 60, sound: 'drip', radius: 5 });
  b.zone('The Garden Suite', 1, 31, 49, 38, 61, mood('night'), 'small', 'indoor');
  b.zone('En-suite', 1, 31, 59, 34, 61, midi('rap.mid'), 'tiled', 'indoor');

  // Manager's office: locked, no key in this demo
  b.door(1, 64, 48, 'x', 'metal', { locked: true, message: 'MANAGER — PRIVATE. The lock is new; there are fresh scratches around the keyhole.' });

  // ---------------- east wing (x70..94)
  for (let f = 0; f < 2; f++) {
    b.vline(f, 69, 31, 43, PLASTER);
    b.vline(f, 69, 49, 61, PLASTER);
  }
  b.hline(1, 69, 94, 48, PLASTER);

  // Ground floor: billiard room and library (north), conveniences and staff room (south)
  b.vline(0, 82, 31, 43, PANEL);
  b.floor(0, 70, 31, 94, 43, PARQUET);
  b.door(0, 75, 44, 'x', 'wood');
  b.door(0, 88, 44, 'x', 'wood');
  b.prop(0, 75, 36, 'billiards');
  b.prop(0, 70, 31, 'bookshelf');
  b.prop(0, 81, 31, 'armchair', 0);
  b.prop(0, 71, 42, 'armchair', 2);
  b.prop(0, 77, 30 + 1, 'clock');
  b.paint(0, 73, 31, 'N');
  b.paint(0, 70, 38, 'W');
  b.paint(0, 81, 38, 'E');
  b.light(0, 76, 37, 'chandelier', 'billiards', { radius: 9, color: '#ffe0a0' });
  b.sw(0, 76, 43, 'billiards', 'S');
  b.zone('The Billiard Room', 0, 70, 31, 81, 43, mood('lobby'), 'room', 'indoor');
  b.note(0, 76, 37, 'Scorecard', 'BILLIARDS — 31st October\n\nMr Harding ...... 112\nDr Lowell ....... 98\nThe Manager ..... 0\n\n"The Manager did not take his shot. He said he heard the music stop."', 'card', 0.86);

  for (let x = 84; x <= 94; x += 2) for (const y of [31, 36]) b.prop(0, x, y, 'bookshelf');
  b.prop(0, 94, 39, 'fireplace', 1);
  b.prop(0, 91, 38, 'armchair', 3);
  b.prop(0, 91, 41, 'armchair', 3);
  b.prop(0, 89, 38, 'rug', 0);
  b.light(0, 84, 41, 'lamp', 'library', { radius: 6, color: '#ffc080' });
  b.light(0, 92, 41, 'lamp', 'library', { radius: 6, color: '#ffc080' });
  b.sw(0, 89, 43, 'library', 'S');
  b.paint(0, 83, 34, 'W');
  b.paint(0, 94, 33, 'E');
  b.item(0, 88, 39, 'book_pigeons', 'A Field Guide to Pigeons', 'Heavily annotated in pencil. Almost every page says "WATCH THIS ONE". Signed: W.', 'book', 0);
  b.zone('The Library', 0, 83, 31, 94, 43, mood('night'), 'room', 'indoor');

  // The Grand Conveniences: ten cubicles, urinals and a long row of basins
  b.vline(0, 82, 49, 61, WALLTILE);
  b.floor(0, 70, 49, 81, 61, FLOORTILE);
  b.ceil(0, 70, 49, 81, 61, C_TILE);
  b.door(0, 75, 48, 'x', 'panel');
  for (let x = 70; x <= 81; x++) if (x !== 75) b.prop(0, x, 49, 'cubicle');
  for (let x = 71; x <= 80; x += 1) b.prop(0, x, 61, x < 76 ? 'urinal' : 'sink', 2);
  b.prop(0, 70, 56, 'sink', 3);
  b.prop(0, 70, 58, 'sink', 3);
  b.light(0, 73, 55, 'ceiling', 'conv', { color: '#e8f0ff', radius: 7, flicker: true });
  b.light(0, 79, 55, 'ceiling', 'conv', { color: '#e8f0ff', radius: 7 });
  b.sw(0, 70, 53, 'conv', 'W');
  b.add({ type: 'sound', floor: 0, x: 77, y: 58, sound: 'drip', radius: 7 });
  b.note(0, 78, 61, 'Cleaning rota', 'TOILETS — ALL FLOORS\n\nMon  Barrymore\nTue  Barrymore\nWed  Barrymore\nThu  Barrymore\nFri  Barrymore\nSat  Barrymore\nSun  Barrymore (CD-ROM club 9pm, boiler room)', 'typed', 0.92);
  b.zone('The Grand Conveniences', 0, 70, 49, 81, 61, midi('rap.mid'), 'tiled', 'indoor');

  b.floor(0, 83, 49, 94, 61, FLOORTILE);
  b.door(0, 88, 48, 'x', 'panel');
  b.prop(0, 87, 54, 'table_long', 1);
  for (const x of [87, 88, 89]) {
    b.prop(0, x, 53, 'chair', 0);
    b.prop(0, x, 55, 'chair', 2);
  }
  b.prop(0, 92, 60, 'sofa', 2);
  b.prop(0, 83, 61, 'wardrobe', 2);
  b.light(0, 88, 55, 'ceiling', 'staff', { radius: 7, intensity: 0.9 });
  b.sw(0, 89, 49, 'staff', 'N');
  b.note(0, 88, 54, 'Note on the staff table', 'Whoever keeps borrowing my Windows 95 disc: I know it was you, Bobby. I have the box. I have the MANUAL.\n\nPut it back in the boiler room by Friday or there will be consequences.\n\n— Barrymore', 'hand', 0.78);
  b.paint(0, 93, 49, 'N');
  b.zone('Staff Room', 0, 83, 49, 94, 61, mood('corridor'), 'room', 'indoor');

  // First floor: eight more guest rooms, each with its own en-suite
  const eastRooms: [number, number][] = [[70, 74], [76, 80], [82, 86], [88, 94]];
  eastRooms.forEach(([x0, x1], i) => {
    if (i < 3) b.vline(1, x1 + 1, 31, 43, WALLPAPER);
    if (i < 3) b.vline(1, x1 + 1, 49, 61, WALLPAPER);
    for (const north of [true, false]) {
      const num = String(north ? 24 + i : 28 + i);
      const [ya, yb] = north ? [31, 43] : [49, 61];
      const dy = north ? 44 : 48;
      const dx = x0 + 2;
      b.door(1, dx, dy, 'x', 'panel', num === '29' ? { locked: true, message: `Room ${num}. Someone inside is snoring loudly.` } : {});
      // en-suite in the outer corner: wall line, door, toilet, basin, bath
      const by = north ? 34 : 58; // bathroom inner wall row
      const wx = x1 - 2;
      b.hline(1, wx, x1, by, WALLTILE);
      b.vline(1, wx, north ? 31 : 58, north ? 34 : 61, WALLTILE);
      const bathY0 = north ? 31 : 59, bathY1 = north ? 33 : 61;
      b.floor(1, wx + 1, bathY0, x1, bathY1, FLOORTILE);
      b.ceil(1, wx + 1, bathY0, x1, bathY1, C_TILE);
      b.door(1, wx, north ? 33 : 59, 'y', 'panel');
      b.prop(1, wx + 1, north ? 31 : 61, 'toilet', north ? 0 : 2);
      b.prop(1, x1, north ? 31 : 61, 'sink', north ? 0 : 2);
      b.prop(1, x1, north ? 32 : 59, 'bath', 0);
      b.light(1, wx + 1, north ? 32 : 60, 'ceiling', `bath${num}`, { color: '#e8f0ff', radius: 3.5, intensity: 0.9, flicker: num === '26' });
      b.zone(`En-suite ${num}`, 1, wx + 1, bathY0, x1, bathY1, midi('rap.mid'), 'tiled', 'indoor');
      // bedroom
      b.prop(1, x0, north ? 31 : 60, 'bed', north ? 0 : 2);
      b.prop(1, x0, north ? 42 : 50, 'wardrobe', north ? 2 : 0);
      b.prop(1, x0 + 1, north ? 39 : 54, 'armchair', north ? 0 : 2);
      b.paint(1, x0, north ? 31 : 61, north ? 'N' : 'S');
      b.paint(1, x1, north ? 40 : 53, 'E');
      b.light(1, x0 + 2, north ? 33 : 59, 'lamp', `room${num}`, { radius: 6, on: (i + (north ? 0 : 1)) % 2 === 0 });
      b.sw(1, dx + 1, north ? 43 : 49, `room${num}`, north ? 'S' : 'N');
      b.zone(`Room ${num}`, 1, x0, ya, x1, yb, mood('night'), 'small', 'indoor');
    }
  });
  b.note(1, 84, 41, 'Letter on the pillow', 'Dear Guest,\n\nWelcome to Room 26. Your room has a toilet.\nBobby is very proud of this.\n\nPlease do not feed the pigeons. Please do not mention pigeons to the groundsman.\n\n— The Management', 'typed', 0);

  // Paintings along the corridors
  for (const x of [36, 44, 54, 64, 72, 80, 92]) b.paint(0, x, 45, 'N');
  for (const x of [34, 43, 56, 66, 79, 92]) b.paint(0, x, 47, 'S');
  for (const x of [36, 42, 52, 58, 64, 75, 81, 87, 93]) b.paint(1, x, 45, 'N');
  for (const x of [32, 37, 62, 67, 75, 81, 87, 93]) b.paint(1, x, 47, 'S');

  // People about the place
  b.add({ type: 'npc', floor: 1, x: 80, y: 46, npcId: 'barrymore', facing: 'W' });
  b.add({ type: 'npc', floor: 0, x: 36, y: 72, npcId: 'wilbur', facing: 'E' });
  b.add({ type: 'npc', floor: 0, x: 70, y: 70, npcId: 'child_a', facing: 'S' });
  b.add({ type: 'npc', floor: 0, x: 96, y: 76, npcId: 'child_b', facing: 'W' });
  b.add({ type: 'npc', floor: 0, x: 38, y: 92, npcId: 'child_c', facing: 'N' });

  b.zone('The Ashgrove Hotel', -1, X0, Y0, X1, Y1, mood('corridor'), 'room', 'indoor');
  b.zone('Front drive', 0, 40, 63, 59, 110, mood('garden'), 'outdoor', 'wind');
  b.zone('Car park', 0, 60, 78, 84, 104, mood('night'), 'outdoor', 'wind');
  b.zone('The Main Gate', 0, 38, 108, 61, 118, mood('gate'), 'outdoor', 'wind');
  b.zone('The Grounds', 0, 0, 0, W - 1, H - 1, mood('garden'), 'outdoor', 'garden');

  // Spawn on the drive, looking up at the hotel
  b.add({ type: 'spawn', floor: 0, x: 49, y: 100, facing: 'N' });
  return L;
}
