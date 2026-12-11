// Preset levels for the map tool: small, self-contained, and a bit silly.
// Each one is built in code with the same helpers as the demo hotel, then loaded into
// the editor like any other map (edit it, play-test it, save it).

import { Level } from '../shared/level';
import { LB, rng, mood, midi, hedgeMaze } from '../game/demoLevel';

// Wall ids
const PLASTER = 1, WALLPAPER = 2, PANEL = 3, WALLTILE = 4, FACADE = 5, WINDOW = 6, BRICK = 7, HEDGE = 8;
// Floor ids
const CARPET = 1, CARPETRED = 2, MARBLE = 3, FLOORTILE = 4, PARQUET = 5, GRASS = 6, GRAVEL = 7, PAVING = 9;
// Ceiling ids
const C_PLASTER = 1, C_ORNATE = 3, C_WOOD = 4;

export interface Preset {
  name: string;
  blurb: string;
  build(): Level;
}

// ---------------------------------------------------------------------------- 1
/** One very long first-floor corridor. Forty-eight doors. Something about it repeats. */
function endlessCorridor(): Level {
  const W = 128, H = 24;
  const b = new LB(W, H, 'The Endless Corridor');
  b.L.sky = 'night';
  b.L.defaultMusic = mood('corridor');
  const F = 1;
  b.rect(F, 1, 4, W - 2, 20, PLASTER);
  b.floor(F, 2, 5, W - 3, 19, CARPET);
  b.ceil(F, 2, 5, W - 3, 19, C_PLASTER);
  // corridor y11..13
  b.hline(F, 2, W - 3, 10, WALLPAPER);
  b.hline(F, 2, W - 3, 14, WALLPAPER);
  b.zone('First floor', F, 2, 11, W - 3, 13, mood('corridor'), 'hall', 'indoor');
  const whispers = [
    'Someone inside is whistling the same four notes, over and over.',
    'A card on the handle: PLEASE DO NOT DISTURB. The card is warm.',
    'You hear a television. It is showing the corridor you are standing in.',
    'Locked. A voice inside says "Not yet."',
    'Locked. Someone is snoring in perfect time with the hum of the lights.',
    'The keyhole is painted on.',
  ];
  let room = 100;
  for (let x = 3, i = 0; x < W - 6; x += 5, i++) {
    for (const north of [true, false]) {
      room++;
      const [y0, y1] = north ? [5, 9] : [15, 19];
      b.vline(F, x + 4, y0, y1, WALLPAPER);
      const dy = north ? 10 : 14;
      const open = (i * 7 + (north ? 3 : 0)) % 5 === 0;
      b.door(F, x + 1, dy, 'x', 'panel', open ? {} : { locked: true, message: `Room ${room}. ${whispers[(i + (north ? 0 : 3)) % whispers.length]}` });
      if (open) {
        b.prop(F, x, north ? 5 : 18, 'bed', north ? 0 : 2);
        b.prop(F, x + 3, north ? 5 : 19, 'wardrobe', north ? 0 : 2);
        b.light(F, x + 2, north ? 7 : 17, 'lamp', `r${room}`, { radius: 5 });
        b.paint(F, x + 2, north ? 5 : 19, north ? 'N' : 'S');
        b.zone(`Room ${room}`, F, x, y0, x + 3, y1, mood('night'), 'small', 'indoor');
      }
    }
    // the corridor itself: lights, paintings, the same chair again and again
    b.light(F, x + 2, 12, 'ceiling', 'corr', { radius: 6, flicker: i % 4 === 2 });
    b.paint(F, x + 3, 11, 'N');
    if (i % 3 === 1) b.prop(F, x + 3, 13, 'chair', 0);
    if (i % 6 === 4) b.prop(F, x + 4, 13, 'plant');
  }
  b.sw(F, 2, 11, 'corr', 'W');
  const notes = [
    'You have walked past this painting before.',
    'If you are reading this, keep walking. Do not count the doors.',
    'Room service has been suspended while the corridor is extended.',
    'I counted forty-eight doors on the way in. I have counted fifty-one on the way out.',
    'IT IS NOT LONGER. YOU ARE SLOWER.',
  ];
  notes.forEach((t, i) => b.note(F, 14 + i * 24, 12, 'Note on the carpet', t, 'hand', 0));
  // the far end
  b.door(F, W - 2, 12, 'y', 'metal', { locked: true, message: 'ROOM 1977. A party is going on inside. Somebody is playing the piano badly.' });
  b.light(F, W - 4, 12, 'wall', 'corr', { radius: 4, color: '#ff8060' });
  b.add({ type: 'npc', floor: F, x: 64, y: 12, npcId: 'barrymore', facing: 'W' });
  b.add({ type: 'spawn', floor: F, x: 3, y: 12, facing: 'E' });
  return b.L;
}

// ---------------------------------------------------------------------------- 2
/** A marble throne room for the most important room in any hotel. */
function toiletPalace(): Level {
  const W = 60, H = 52;
  const b = new LB(W, H, 'The Toilet Palace');
  b.L.sky = 'dusk';
  b.L.defaultMusic = midi('rap.mid');
  for (let f = 0; f < 2; f++) b.rect(f, 4, 4, W - 5, H - 5, WALLTILE);
  b.floor(0, 0, 0, W - 1, H - 1, GRASS);
  b.floor(0, 5, 5, W - 6, H - 6, MARBLE);
  b.floor(1, 5, 5, W - 6, H - 6, 0); // double height
  b.ceil(1, 5, 5, W - 6, H - 6, C_ORNATE);
  b.zone('The Toilet Palace', -1, 5, 5, W - 6, H - 6, midi('rap.mid'), 'hall', 'indoor');
  b.zone('The Grounds', 0, 0, 0, W - 1, H - 1, mood('garden'), 'outdoor', 'garden');
  // Grand entrance
  b.door(0, 29, H - 5, 'x', 'glass');
  b.door(0, 30, H - 5, 'x', 'glass');
  b.floor(0, 29, H - 5, 30, H - 1, PAVING);
  // Two great avenues of cubicles, back to back
  for (const yy of [12, 30]) {
    for (let x = 8; x <= 51; x++) {
      if (x === 29 || x === 30) continue; // aisle down the middle
      b.prop(0, x, yy, 'cubicle', 2); // facing north
      b.prop(0, x, yy + 2, 'cubicle', 0); // facing south
    }
  }
  // Urinals along the east and west walls, basins under the windows
  for (let y = 8; y <= 44; y += 2) {
    b.prop(0, 5, y, 'urinal', 3);
    b.prop(0, W - 6, y, 'urinal', 1);
  }
  for (let x = 8; x <= 51; x += 3) b.prop(0, x, 5, 'sink', 0);
  // The Throne
  b.prop(0, 27, 21, 'rug', 0);
  b.prop(0, 29, 22, 'toilet', 2, 'THE THRONE. Solid gold handle. A small brass plaque: "Reserved for the Toilet King. Flush with reverence."');
  for (const [x, y] of [[27, 21], [32, 21], [27, 23], [32, 23]]) b.prop(0, x, y, 'statue', 0, 'A marble attendant holding a marble toilet brush.');
  b.note(0, 30, 24, "The Toilet King's Decree",
    'BY ROYAL DECREE\n\nI.   Every toilet shall be flushed.\nII.  Every flush shall be admired.\nIII. The music shall never stop.\nIV.  Barrymore shall be knighted.\n\nSigned, the Toilet King (absent, but present in spirit)', 'card', 0);
  for (const [x, y] of [[15, 21], [44, 21], [15, 39], [44, 39], [29, 9], [29, 45]])
    b.light(0, x, y, 'chandelier', 'palace', { radius: 14, intensity: 1.2, color: '#ffe8b0' });
  b.sw(0, 31, H - 6, 'palace', 'S');
  for (const [x, y, w] of [[12, 5, 'N'], [44, 5, 'N']] as [number, number, 'N'][]) b.paint(0, x, y, w, true);
  b.paint(0, 5, 24, 'W', true);
  b.paint(0, W - 6, 24, 'E', true);
  b.add({ type: 'npc', floor: 0, x: 20, y: 26, npcId: 'barrymore', facing: 'E' });
  b.add({ type: 'npc', floor: 0, x: 40, y: 26, npcId: 'biscuit', facing: 'W' });
  b.add({ type: 'sound', floor: 0, x: 29, y: 36, sound: 'drip', radius: 10 });
  b.add({ type: 'spawn', floor: 0, x: 29, y: H - 3, facing: 'N' });
  return b.L;
}

// ---------------------------------------------------------------------------- 3
/** Wilbur's walled garden. The pigeons have formed a council. */
function pigeonIsland(): Level {
  const W = 84, H = 84;
  const b = new LB(W, H, 'Pigeon Island');
  b.L.sky = 'afternoon';
  b.L.defaultMusic = mood('garden');
  const r = rng(44);
  b.floor(0, 0, 0, W - 1, H - 1, GRASS);
  b.rect(0, 0, 0, W - 1, H - 1, BRICK);
  b.zone('The Grounds', 0, 0, 0, W - 1, H - 1, mood('garden'), 'outdoor', 'garden');
  // cross paths and the island in the middle
  b.floor(0, 41, 2, 42, H - 3, GRAVEL);
  b.floor(0, 2, 41, W - 3, 42, GRAVEL);
  const cx = 41.5, cy = 41.5;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const d = Math.hypot(x + 0.5 - cx - 0.5, y + 0.5 - cy - 0.5);
      if (d < 9) b.floor(0, x, y, x, y, PAVING);
      else if (d >= 12 && d < 13 && Math.abs(x - 41.5) > 2 && Math.abs(y - 41.5) > 2) b.wall(0, x, y, HEDGE);
    }
  // The Pigeon Council: a ring of statues facing the middle
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    b.prop(0, Math.round(cx + Math.cos(a) * 6), Math.round(cy + Math.sin(a) * 6), 'statue', 0,
      ['Councillor Coo. Chair of the committee.', 'The Treasurer. Has never paid for anything.', 'A pigeon of no importance. Wilbur says this one is the leader.', 'Sir Strutsalot.'][i % 4]);
  }
  b.prop(0, 41, 41, 'fountain', 0);
  b.add({ type: 'sound', floor: 0, x: 42, y: 42, sound: 'fountain', radius: 14 });
  b.note(0, 41, 45, 'Minutes of the Pigeon Council', 'MINUTES — EXTRAORDINARY MEETING\n\nPresent: all pigeons.\nApologies: none (pigeons do not apologise).\n\n1. The man on the mower knows too much.\n2. Bread is to be accepted only from children.\n3. Coo.\n\nMeeting closed with a flutter.', 'card', 0);
  for (const [x, y] of [[36, 36], [47, 36], [36, 47], [47, 47]]) {
    b.prop(0, x, y, 'lamppost');
    b.light(0, x, y, 'lamppost', '', { radius: 9, flicker: (x + y) % 22 === 0 });
  }
  // Wilbur's shed
  b.rect(0, 8, 8, 14, 13, PANEL);
  b.floor(0, 9, 9, 13, 12, PARQUET);
  b.ceil(0, 9, 9, 13, 12, C_WOOD);
  b.door(0, 11, 13, 'x', 'wood');
  b.wall(0, 14, 10, WINDOW);
  b.prop(0, 9, 9, 'bookshelf');
  b.prop(0, 12, 9, 'armchair', 0);
  b.item(0, 10, 11, 'book_pigeons', 'A Field Guide to Pigeons', 'Every page is annotated: "WATCH THIS ONE". There are no pages about any other bird.', 'book', 0);
  b.note(0, 13, 12, "Wilbur's list", 'THINGS PIGEONS HAVE TAKEN\n\n- my sandwich\n- my good hat\n- the 1976 cup final\n- my peace of mind\n- one (1) small spanner', 'hand', 0);
  b.light(0, 11, 10, 'ceiling', 'shed', { radius: 5 });
  b.zone("Wilbur's Shed", 0, 9, 9, 13, 12, mood('night'), 'small', 'indoor');
  // gardens
  for (let i = 0; i < 26; i++) b.prop(0, 20 + (i % 13) * 3, i < 13 ? 22 : 62, 'rosebed');
  for (let i = 0; i < 70; i++) {
    const x = 2 + Math.floor(r() * (W - 4)), y = 2 + Math.floor(r() * (H - 4));
    if (Math.hypot(x - cx, y - cy) < 15 || Math.abs(x - 41.5) < 3 || Math.abs(y - 41.5) < 3 || (x < 17 && y < 17)) continue;
    b.prop(0, x, y, r() < 0.5 ? 'tree' : 'topiary');
  }
  for (const [x, y, rot] of [[36, 30, 0], [46, 52, 2], [28, 40, 1], [54, 43, 3]]) b.prop(0, x, y, 'bench', rot);
  b.add({ type: 'npc', floor: 0, x: 20, y: 40, npcId: 'wilbur', facing: 'E' });
  for (const [id, x, y] of [['child_a', 30, 60], ['child_b', 60, 30], ['child_c', 55, 60]] as [string, number, number][])
    b.add({ type: 'npc', floor: 0, x, y, npcId: id, facing: 'N' });
  b.add({ type: 'sound', floor: 0, x: 70, y: 70, sound: 'wind', radius: 20 });
  b.add({ type: 'spawn', floor: 0, x: 41, y: H - 4, facing: 'N' });
  return b.L;
}

// ---------------------------------------------------------------------------- 4
/** A huge hedge labyrinth at night. The children know the way. You do not. */
function labyrinth(): Level {
  const W = 77, H = 81;
  const b = new LB(W, H, 'The Night Labyrinth');
  b.L.sky = 'night';
  b.L.defaultMusic = mood('maze');
  b.floor(0, 0, 0, W - 1, H - 1, GRASS);
  b.rect(0, 0, 0, W - 1, H - 1, BRICK);
  hedgeMaze(b, 7, 7, 63, 63, 1977);
  b.clearWall(0, 33, 33, 43, 43);
  b.floor(0, 33, 33, 43, 43, GRAVEL);
  b.prop(0, 37, 37, 'fountain', 0);
  b.add({ type: 'sound', floor: 0, x: 38, y: 38, sound: 'fountain', radius: 12 });
  b.light(0, 38, 35, 'lamppost', '', { radius: 9, color: '#a0c0ff' });
  b.prop(0, 38, 35, 'lamppost');
  b.item(0, 40, 39, 'golden_brush', 'The Golden Toilet Brush', 'Heavier than it looks. A tag reads: "For whoever reaches the middle. Well done. Now find your way out." — B.', 'key', 0);
  b.note(0, 36, 40, 'Pinned to the fountain', 'You found the middle!\n\nThe children found it first. They always do.\nThey left the brush for you.\n\nThe exit is the way you came in. Probably.', 'hand', 0);
  b.clearWall(0, 38, 69);
  b.floor(0, 38, 69, 38, 76, PAVING);
  b.zone('The Hedge Maze', 0, 7, 7, 69, 69, mood('maze'), 'outdoor', 'garden');
  b.zone('The Grounds', 0, 0, 0, W - 1, H - 1, mood('night'), 'outdoor', 'wind');
  for (const [x, y] of [[3, 3], [W - 4, 3], [3, H - 4], [W - 4, H - 4], [34, 74], [42, 74]]) {
    b.prop(0, x, y, 'lamppost');
    b.light(0, x, y, 'lamppost', '', { radius: 10, flicker: true });
  }
  for (const [id, x, y] of [['child_a', 10, 74], ['child_b', 66, 74], ['child_c', 38, 72]] as [string, number, number][])
    b.add({ type: 'npc', floor: 0, x, y, npcId: id, facing: 'N' });
  b.add({ type: 'sound', floor: 0, x: 38, y: 20, sound: 'wind', radius: 30 });
  b.add({ type: 'spawn', floor: 0, x: 38, y: 76, facing: 'N' });
  return b.L;
}

// ---------------------------------------------------------------------------- 5
/** A double-height ballroom, the band has gone home, but the music hasn't. */
function midnightBallroom(): Level {
  const W = 50, H = 50;
  const b = new LB(W, H, 'The Midnight Ballroom');
  b.L.sky = 'night';
  b.L.defaultMusic = midi('ballroom.mid');
  b.floor(0, 0, 0, W - 1, H - 1, GRASS);
  // Foyer (south) and ballroom (north)
  for (let f = 0; f < 2; f++) b.rect(f, 4, 4, 45, 34, FACADE);
  b.rect(0, 15, 34, 34, 44, FACADE);
  for (let x = 6; x < 45; x += 3) b.wall(1, x, 4, WINDOW);
  for (let y = 6; y < 34; y += 3) {
    b.wall(1, 4, y, WINDOW);
    b.wall(1, 45, y, WINDOW);
  }
  b.floor(0, 5, 5, 44, 33, PARQUET);
  b.floor(0, 14, 12, 35, 27, MARBLE); // dance floor
  b.floor(1, 5, 5, 44, 33, 0);
  b.ceil(1, 5, 5, 44, 33, C_ORNATE);
  b.zone('The Ballroom', -1, 5, 5, 44, 33, midi('ballroom.mid'), 'hall', 'indoor');
  b.floor(0, 16, 35, 33, 43, CARPETRED);
  b.ceil(0, 16, 35, 33, 43, C_ORNATE);
  b.zone('Reception', 0, 16, 35, 33, 43, midi('lobby.mid'), 'room', 'indoor');
  b.door(0, 24, 34, 'x', 'glass', { open: true });
  b.door(0, 25, 34, 'x', 'glass', { open: true });
  b.door(0, 24, 44, 'x', 'glass');
  b.door(0, 25, 44, 'x', 'glass');
  b.floor(0, 24, 44, 25, 49, PAVING);
  // Foyer: desk, bell, Bobby, Biscuit
  b.prop(0, 17, 37, 'reception_desk', 0);
  b.prop(0, 20, 37, 'bell');
  b.prop(0, 30, 36, 'luggage_trolley');
  b.prop(0, 31, 41, 'sofa', 1);
  b.prop(0, 16, 42, 'plant');
  b.prop(0, 33, 42, 'plant');
  b.prop(0, 22, 39, 'rug', 0);
  b.light(0, 24, 40, 'chandelier', 'foyer', { radius: 9 });
  b.add({ type: 'npc', floor: 0, x: 18, y: 36, npcId: 'bobby', facing: 'S' });
  b.add({ type: 'npc', floor: 0, x: 26, y: 40, npcId: 'biscuit', facing: 'N' });
  b.note(0, 18, 37, 'Dance card', 'THE MIDNIGHT BALL\n\n1. Waltz ............ (empty)\n2. Foxtrot .......... (empty)\n3. Quickstep ........ (empty)\n4. The Last Dance ... YOU\n\nThe band will play until somebody dances.', 'card', 1.13);
  // Ballroom: ring of chandeliers, tables round the edge, piano, bar, stage
  for (const [x, y] of [[16, 14], [24, 12], [33, 14], [16, 25], [24, 27], [33, 25]])
    b.light(0, x, y, 'chandelier', 'ball', { radius: 13, intensity: 1.2, color: '#ffe0a0' });
  b.light(0, 24, 19, 'chandelier', 'ball', { radius: 15, intensity: 1.4, color: '#ffe8c0' });
  for (let x = 7; x <= 42; x += 5)
    for (const y of [7, 31]) {
      b.prop(0, x, y, 'table_round');
      b.prop(0, x - 1, y, 'chair', 1);
      b.prop(0, x + 1, y, 'chair', 3);
    }
  b.prop(0, 38, 17, 'piano', 0);
  b.prop(0, 6, 17, 'bar', 1);
  b.prop(0, 24, 6, 'lectern', 0);
  for (const [x, y, w] of [[10, 5, 'N'], [36, 5, 'N'], [5, 25, 'W'], [44, 9, 'E'], [44, 25, 'E']] as [number, number, 'N' | 'W' | 'E'][]) b.paint(0, x, y, w, true);
  b.sw(0, 23, 33, 'ball', 'S');
  b.add({ type: 'spawn', floor: 0, x: 24, y: 48, facing: 'N' });
  b.zone('The Grounds', 0, 0, 0, W - 1, H - 1, mood('night'), 'outdoor', 'wind');
  b.prop(0, 22, 46, 'lamppost');
  b.light(0, 22, 46, 'lamppost', '', { radius: 9, flicker: true });
  b.add({ type: 'npc', floor: 0, x: 10, y: 46, npcId: 'child_a', facing: 'E' });
  return b.L;
}

export const PRESETS: Preset[] = [
  { name: 'The Endless Corridor', blurb: 'One first-floor corridor, forty-eight doors, notes that get worse.', build: endlessCorridor },
  { name: 'The Toilet Palace', blurb: 'Eighty cubicles, a throne, rap music and Barrymore in heaven.', build: toiletPalace },
  { name: 'Pigeon Island', blurb: "Wilbur's walled garden: the Pigeon Council, a shed, children.", build: pigeonIsland },
  { name: 'The Night Labyrinth', blurb: 'A huge hedge maze at night. Something golden waits in the middle.', build: labyrinth },
  { name: 'The Midnight Ballroom', blurb: 'Bobby, a bell, a double-height ballroom and no dancers.', build: midnightBallroom },
];
