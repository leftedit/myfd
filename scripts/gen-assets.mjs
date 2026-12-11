// Generates the game's MIDI music into public/music/ (no dependencies).
// All three pieces are original compositions written out as note data here.
//
//   node scripts/gen-assets.mjs

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'music');
const PPQ = 480;

// ---------------------------------------------------------------- tiny MIDI writer

function vlq(n) {
  const bytes = [n & 0x7f];
  while ((n >>= 7)) bytes.unshift((n & 0x7f) | 0x80);
  return bytes;
}

/** events: [{ tick, data: number[] }] → MTrk chunk bytes. Adds end-of-track at `endTick`. */
function trackChunk(events, endTick) {
  // note-offs before note-ons at the same tick so repeated notes retrigger cleanly
  const prio = (d) => ((d[0] & 0xf0) === 0x80 ? 0 : (d[0] & 0xf0) === 0xb0 || (d[0] & 0xf0) === 0xc0 || d[0] === 0xff ? 1 : 2);
  const evs = events.slice().sort((a, b) => a.tick - b.tick || prio(a.data) - prio(b.data));
  const body = [];
  let last = 0;
  for (const e of evs) {
    body.push(...vlq(Math.max(0, e.tick - last)), ...e.data);
    last = Math.max(last, e.tick);
  }
  body.push(...vlq(Math.max(0, endTick - last)), 0xff, 0x2f, 0x00);
  const len = body.length;
  return [0x4d, 0x54, 0x72, 0x6b, (len >>> 24) & 255, (len >>> 16) & 255, (len >>> 8) & 255, len & 255, ...body];
}

function midiFile(tracks, endTick) {
  const head = [0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 1, 0, tracks.length, (PPQ >> 8) & 255, PPQ & 255];
  const bytes = [...head];
  for (const t of tracks) bytes.push(...trackChunk(t, endTick));
  return Uint8Array.from(bytes);
}

/** Track helper working in beats. */
class Track {
  events = [];
  constructor(name) {
    const b = [...name].map((c) => c.charCodeAt(0));
    this.events.push({ tick: 0, data: [0xff, 0x03, ...vlq(b.length), ...b] });
  }
  t(beat) {
    return Math.round(beat * PPQ);
  }
  tempo(beat, bpm) {
    const us = Math.round(60e6 / bpm);
    this.events.push({ tick: this.t(beat), data: [0xff, 0x51, 0x03, (us >> 16) & 255, (us >> 8) & 255, us & 255] });
  }
  timeSig(beat, num, den) {
    this.events.push({ tick: this.t(beat), data: [0xff, 0x58, 0x04, num, Math.log2(den), 24, 8] });
  }
  program(beat, ch, p) {
    this.events.push({ tick: this.t(beat), data: [0xc0 | ch, p] });
  }
  cc(beat, ch, cc, v) {
    this.events.push({ tick: this.t(beat), data: [0xb0 | ch, cc, v] });
  }
  note(beat, ch, n, dur, vel) {
    const on = this.t(beat);
    const off = Math.max(on + 1, this.t(beat + dur));
    this.events.push({ tick: on, data: [0x90 | ch, n, Math.max(1, Math.min(127, Math.round(vel)))] });
    this.events.push({ tick: off, data: [0x80 | ch, n, 0] });
  }
}

// ---------------------------------------------------------------- helpers

// deterministic RNG so the files are reproducible
let seed = 12345;
const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const human = (v, spread = 8) => v + (rand() - 0.5) * spread;

const NAMES = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
/** "C#4" → 61, "Bb3" → 58 */
function n(name) {
  const m = /^([A-G])(#|b)?(-?\d)$/.exec(name);
  if (!m) throw new Error(`bad note ${name}`);
  return 12 * (Number(m[3]) + 1) + NAMES[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
}

/** "A4:2 D5:1 | r:3 | ..." → per-bar arrays of [note|null, beats]. */
function melody(src) {
  return src
    .split('|')
    .map((bar) => bar.trim())
    .filter(Boolean)
    .map((bar) =>
      bar.split(/\s+/).map((tok) => {
        const [p, d] = tok.split(':');
        return [p === 'r' ? null : n(p), Number(d)];
      }),
    );
}

/** Chord symbol → [bass, ...upper voicing] in a comfortable mid register. */
const CHORDS = {
  Dm: ['D2', 'A3', 'D4', 'F4'], 'Dm/C': ['C2', 'A3', 'D4', 'F4'], 'Dm/A': ['A1', 'A3', 'D4', 'F4'],
  Gm: ['G1', 'Bb3', 'D4', 'G4'], Gm6: ['G1', 'Bb3', 'E4', 'G4'], A7: ['A1', 'G3', 'C#4', 'E4'],
  Bb: ['Bb1', 'Bb3', 'D4', 'F4'], Bbmaj7: ['Bb1', 'A3', 'D4', 'F4'], F: ['F1', 'A3', 'C4', 'F4'],
  C7: ['C2', 'Bb3', 'E4', 'G4'], E7: ['E2', 'G#3', 'D4', 'E4'],
  Am: ['A1', 'E3', 'A3', 'C4'], Fmaj7: ['F1', 'E3', 'A3', 'C4'], Dm7: ['D2', 'C3', 'F3', 'A3'],
  E7n: ['E2', 'D3', 'G#3', 'B3'], Bm7b5: ['B1', 'A3', 'D3', 'F3'], C: ['C2', 'E3', 'G3', 'C4'],
  'G/B': ['B1', 'D3', 'G3', 'B3'], E7sus: ['E2', 'D3', 'A3', 'B3'],
};
const chord = (name) => CHORDS[name].map(n);
/** Move a note by octaves into [lo, hi]. */
const fit = (x, lo, hi) => {
  while (x < lo) x += 12;
  while (x > hi) x -= 12;
  return x;
};
/** Sanity check: every melody bar must fill the bar exactly. */
function checkBars(tune, beats, label) {
  tune.forEach((bar, i) => {
    const sum = bar.reduce((s, [, d]) => s + d, 0);
    if (Math.abs(sum - beats) > 1e-6) throw new Error(`${label}: bar ${i + 1} has ${sum} beats, expected ${beats}`);
  });
}

function save(name, tracks, endBeat) {
  mkdirSync(OUT, { recursive: true });
  const file = join(OUT, name);
  const endTick = Math.round(endBeat * PPQ);
  writeFileSync(file, midiFile(tracks.map((t) => t.events), endTick));
  console.log(`wrote ${file}`);
}

// ---------------------------------------------------------------- ballroom.mid
// A slow, slightly melancholic dance-band waltz in D minor. 32 bars of 3/4 at
// 84 bpm (~69 s). Strings melody, piano oom-pah-pah, upright bass, brushes.

function ballroom() {
  const BPM = 84;
  const bars = [
    // A
    'Dm', 'Dm', 'Gm', 'A7', 'Dm', 'Bb', 'Gm6', 'A7',
    // A'
    'Dm', 'Dm/C', 'Bbmaj7', 'Gm', 'Dm/A', 'A7', 'Dm', 'Dm',
    // B (relative major)
    'F', 'F', 'C7', 'C7', 'Bb', 'Gm', 'E7', 'A7',
    // A''
    'Dm', 'Dm', 'Gm', 'A7', 'Bb', 'Gm6', 'A7', 'Dm',
  ];
  const tune = melody(`
    A4:2 D5:1 | F5:2 E5:1 | D5:2 Bb4:1 | C#5:3 | A4:2 D5:1 | F5:2 D5:1 | E5:1.5 D5:0.5 Bb4:1 | A4:3 |
    A4:1 D5:1 F5:1 | A5:2 G5:1 | F5:2 D5:1 | Bb4:2 D5:1 | F5:1 E5:1 D5:1 | E5:2 C#5:1 | D5:3 | r:3 |
    C5:2 F5:1 | A5:2 G5:1 | G5:2 E5:1 | Bb4:3 | D5:2 F5:1 | Bb5:2 A5:1 | G#5:1.5 F5:0.5 D5:1 | C#5:2 E5:1 |
    A4:2 D5:1 | F5:2 E5:1 | D5:2 Bb4:1 | C#5:2 E5:1 | D5:1 F5:1 Bb5:1 | A5:1.5 G5:0.5 E5:1 | E5:1 C#5:1 A4:1 | D5:3 |
  `);

  checkBars(tune, 3, 'ballroom');
  if (tune.length !== bars.length) throw new Error('ballroom: bar count mismatch');
  const meta = new Track('Ballroom waltz');
  meta.tempo(0, BPM);
  meta.timeSig(0, 3, 4);

  const strings = new Track('Strings');
  const piano = new Track('Piano');
  const bass = new Track('Bass');
  const pad = new Track('Strings (pad)');
  const drums = new Track('Brushes');

  // setup: programs, volumes, pans, reverb sends
  const setup = [
    [strings, 0, 48, 92, 76, 70],
    [piano, 1, 0, 86, 50, 55],
    [bass, 2, 32, 100, 64, 35],
    [pad, 3, 49, 60, 64, 80],
    [drums, 9, 40, 72, 64, 50],
  ];
  for (const [tr, ch, prog, vol, pan, rev] of setup) {
    tr.program(0, ch, prog);
    tr.cc(0, ch, 7, vol);
    tr.cc(0, ch, 10, pan);
    tr.cc(0, ch, 91, rev);
  }

  bars.forEach((name, i) => {
    const b0 = i * 3;
    const [root, ...upper] = chord(name);
    // melody (strings), with a little phrasing in velocity
    let at = b0;
    for (const [note, d] of tune[i]) {
      if (note !== null) strings.note(at, 0, note, d * 0.97, human(d >= 2 ? 72 : 64));
      at += d;
    }
    // bass: root, alternating with the fifth below every other bar
    const bnote = i % 2 === 1 && name !== 'Dm/C' && name !== 'Dm/A' ? root - 5 : root;
    bass.note(b0, 2, fit(bnote, 33, 45), 0.9, human(88));
    if (i % 4 === 3) bass.note(b0 + 2, 2, fit(root + 7, 36, 48), 0.8, human(64)); // pickup
    // piano: light downbeat + oom-pah-pah
    piano.note(b0, 1, fit(root, 40, 52), 0.5, human(40));
    for (const beat of [1, 2]) for (const x of upper) piano.note(b0 + beat, 1, x, 0.5, human(beat === 1 ? 52 : 44));
    // sustained pad: chord tones held over two bars
    if (i % 2 === 0) for (const x of upper.slice(1)) pad.note(b0, 3, x, 5.8, human(40, 4));
    // brushes: soft kick on 1, brush taps on 2 and 3, a swirl every bar
    drums.note(b0, 9, 36, 0.2, human(42));
    drums.note(b0, 9, 39, 1.5, human(48));
    drums.note(b0 + 1, 9, 38, 0.2, human(58));
    drums.note(b0 + 2, 9, 38, 0.2, human(46));
    if (i % 8 === 7) drums.note(b0 + 2.5, 9, 40, 0.2, human(50));
  });

  save('ballroom.mid', [meta, strings, piano, bass, pad, drums], bars.length * 3);
}

// ---------------------------------------------------------------- lobby.mid
// A solo-piano nocturne in A minor: 16 bars of 4/4 at 64 bpm (~60 s).
// Broken-chord left hand with pedal, a slow singing right hand.

function lobby() {
  const BPM = 64;
  const bars = ['Am', 'Fmaj7', 'Dm7', 'E7n', 'Am', 'Fmaj7', 'Bm7b5', 'E7n', 'C', 'G/B', 'Am', 'Fmaj7', 'Dm7', 'E7sus', 'Am', 'E7n'];
  const tune = melody(`
    E5:3 D5:0.5 C5:0.5 | C5:2 A4:2 | F5:1.5 E5:0.5 D5:1 C5:1 | B4:3 G#4:1 |
    A4:1 C5:1 E5:1 A5:1 | G5:2 E5:1 C5:1 | D5:1.5 C5:0.5 B4:1 A4:1 | G#4:4 |
    G5:3 E5:1 | D5:2 r:1 B4:1 | C5:1.5 B4:0.5 A4:1 E5:1 | A5:3 G5:1 |
    F5:2 A4:1 D5:1 | E5:2 D5:1 B4:1 | C5:2 B4:1 A4:1 | G#4:2 B4:1 E5:1 |
  `);
  checkBars(tune, 4, 'lobby');
  if (tune.length !== bars.length) throw new Error('lobby: bar count mismatch');
  const meta = new Track('Nocturne');
  meta.tempo(0, BPM);
  meta.timeSig(0, 4, 4);
  // gentle rubato: a slight slowing into the half-cadences
  meta.tempo(7 * 4 + 2, BPM - 6);
  meta.tempo(8 * 4, BPM);
  meta.tempo(15 * 4 + 2, BPM - 5);

  const pf = new Track('Piano');
  pf.program(0, 0, 0);
  pf.cc(0, 0, 7, 100);
  pf.cc(0, 0, 91, 70);

  bars.forEach((name, i) => {
    const b0 = i * 4;
    const [root, a, b, c] = chord(name);
    // pedal: lift just before each bar and press again just after
    pf.cc(b0 + 0.02, 0, 64, 127);
    pf.cc(b0 + 3.95, 0, 64, 0);
    // left hand: root, fifth-ish, chord tones up and back (eighth notes)
    const lh = [fit(root, 33, 45), a, b, c, a + 12, c, b, a];
    lh.forEach((x, k) => pf.note(b0 + k * 0.5, 0, x, 0.45, human(k === 0 ? 52 : 38, 6)));
    // right hand
    let at = b0;
    for (const [note, d] of tune[i]) {
      if (note !== null) pf.note(at, 0, note, d * 0.95, human(d >= 2 ? 66 : 58));
      at += d;
    }
  });
  save('lobby.mid', [meta, pf], bars.length * 4);
}

// ---------------------------------------------------------------- musicbox.mid
// A small music-box tune in F major with a minor turn: 16 bars of 3/4 at
// 100 bpm (~29 s).

function musicbox() {
  const BPM = 100;
  const tune = melody(`
    C6:1 A5:1 F5:1 | G5:1 Bb5:1 E6:1 | F6:2 C6:1 | D6:1 A5:1 F5:1 |
    D6:1 F6:1 D6:1 | C6:2 G5:1 | Bb5:1 A5:1 G5:1 | E5:3 |
    C6:1 A5:1 F5:1 | C#6:1 E6:1 G6:1 | F6:2 E6:1 | Db6:1.5 C6:0.5 Bb5:1 |
    A5:1 C6:1 F6:1 | E6:1 D6:1 Bb5:1 | A5:3 | F5:1 r:2 |
  `);
  const bassline = ['F4', 'C4', 'F4', 'D4', 'Bb3', 'C4', 'G3', 'C4', 'F4', 'A3', 'D4', 'Bb3', 'C4', 'C4', 'F4', 'F4'].map(n);
  checkBars(tune, 3, 'musicbox');
  const meta = new Track('Music box');
  meta.tempo(0, BPM);
  meta.timeSig(0, 3, 4);
  const mb = new Track('Music box');
  mb.program(0, 0, 10);
  mb.cc(0, 0, 7, 110);
  mb.cc(0, 0, 91, 60);
  tune.forEach((bar, i) => {
    const b0 = i * 3;
    let at = b0;
    for (const [note, d] of bar) {
      if (note !== null) mb.note(at, 0, note, Math.min(d, 1.5), human(72, 14));
      at += d;
    }
    const bn = bassline[i];
    mb.note(b0, 0, bn, 1, human(56, 8));
    if (i % 2 === 0) mb.note(b0 + 1, 0, bn + 7, 1, human(44, 8));
  });
  save('musicbox.mid', [meta, mb], tune.length * 3);
}

// ---------------------------------------------------------------- rap.mid
// An original instrumental boom-bap beat in F minor at 90 bpm: 24 bars of 4/4
// (64 s). Punchy kick/snare with swung hats, a syncopated bass, a dusty
// electric-piano hook and synth-brass stabs in the middle section.
//   bars 1-4 intro (keys + hats) | 5-12 A (full) | 13-20 B (+ brass) | 21-24 A'

function rap() {
  const BPM = 90;
  const BARS = 24;
  // 4-bar progression: Fm7 | Dbmaj7 | Bbm7 | C7
  const prog = [
    { root: n('F1'), keys: ['Ab3', 'C4', 'Eb4', 'G4'] },
    { root: n('Db2'), keys: ['F3', 'Ab3', 'C4', 'Eb4'] },
    { root: n('Bb1'), keys: ['Ab3', 'Db4', 'F4', 'Bb4'] },
    { root: n('C2'), keys: ['G3', 'Bb3', 'E4', 'Ab4'] }, // C7(b9)-ish
  ].map((c) => ({ root: c.root, keys: c.keys.map(n) }));
  // two-bar-per-chord-pair melodic hook for the e-piano: [step (16ths), note, len (16ths)]
  const hook = [
    [[0, 'C5', 3], [3, 'Eb5', 2], [6, 'F5', 4], [12, 'Eb5', 2], [14, 'C5', 2]],
    [[0, 'Ab5', 2], [2, 'G5', 2], [4, 'F5', 4], [10, 'Eb5', 4]],
    [[0, 'F5', 4], [4, 'Db5', 2], [6, 'C5', 4], [12, 'Bb4', 2], [14, 'C5', 2]],
    [[0, 'Bb4', 6], [8, 'C5', 2], [10, 'E5', 6]],
  ].map((bar) => bar.map(([st, nt, len]) => [st, n(nt), len]));

  const SW = 0.055; // swing: delay of the off-beat 16ths (beats)
  const at = (bar, step) => bar * 4 + step * 0.25 + (step % 2 ? SW : 0);

  const meta = new Track('Toilet beat');
  meta.tempo(0, BPM);
  meta.timeSig(0, 4, 4);
  const drums = new Track('Drums');
  const bass = new Track('Bass');
  const keys = new Track('E-piano');
  const brass = new Track('Brass');
  for (const [tr, ch, prog_, vol, pan, rev] of [
    [drums, 9, 0, 110, 64, 20],
    [bass, 1, 33, 112, 64, 10],
    [keys, 0, 4, 92, 54, 45],
    [brass, 2, 61, 78, 76, 40],
  ]) {
    tr.program(0, ch, prog_);
    tr.cc(0, ch, 7, vol);
    tr.cc(0, ch, 10, pan);
    tr.cc(0, ch, 91, rev);
  }

  for (let bar = 0; bar < BARS; bar++) {
    const c = prog[bar % 4];
    const intro = bar < 4;
    const sectB = bar >= 12 && bar < 20;
    const last = bar === BARS - 1;

    // --- drums
    // hats: swung 8ths with accents, an extra 16th here and there, open hat at the end of 4-bar phrases
    for (let st = 0; st < 16; st += 2) {
      const open = st === 14 && bar % 4 === 3;
      drums.note(at(bar, st), 9, open ? 46 : 42, 0.2, human(st % 4 === 0 ? 78 : 60, 10));
      if (!intro && (st === 10 || (sectB && st === 6)) && rand() < 0.7) drums.note(at(bar, st + 1), 9, 42, 0.1, human(42, 8));
    }
    if (!intro) {
      // kick: two patterns alternating, with a skip into the next bar
      const kicks = bar % 2 === 0 ? [0, 7, 10] : [0, 3, 10, 13];
      for (const st of kicks) drums.note(at(bar, st), 9, 36, 0.2, human(st === 0 ? 118 : 100, 8));
      // snare on 2 and 4, occasional ghost notes
      for (const st of [4, 12]) drums.note(at(bar, st), 9, 38, 0.2, human(112, 8));
      if (bar % 2 === 1) drums.note(at(bar, 15), 9, 38, 0.1, human(40, 8));
      if (sectB && bar % 4 === 2) drums.note(at(bar, 9), 9, 38, 0.1, human(36, 8));
      // little fill before each section change
      if (bar === 11 || bar === 19 || last) {
        drums.note(at(bar, 13), 9, 38, 0.1, human(70, 8));
        drums.note(at(bar, 14), 9, 38, 0.1, human(84, 8));
        drums.note(at(bar, 15), 9, 38, 0.1, human(96, 8));
      }
    } else if (bar === 3) {
      drums.note(at(bar, 12), 9, 38, 0.2, human(100, 6)); // pickup snare into the beat
      drums.note(at(bar, 14), 9, 36, 0.2, human(100, 6));
    }
    if (bar === 4 || bar === 12 || bar === 20) drums.note(at(bar, 0), 9, 49, 1, human(80, 6));

    // --- bass (enters with the beat)
    if (!intro) {
      const r = fit(c.root, 33, 44); // A1..G#2
      const line = sectB
        ? [[0, r, 3], [3, r, 1], [6, r + 12, 2], [10, r + 7, 2], [12, r + 10, 2], [14, r + 12, 2]]
        : [[0, r, 4], [7, r, 2], [10, r, 3], [14, r + 7, 2]];
      for (const [st, nt, len] of line) bass.note(at(bar, st), 1, nt, len * 0.25 * 0.9, human(st === 0 ? 108 : 92, 8));
    }

    // --- e-piano: chord stabs on the off-beats, hook on top (not in the intro's first two bars)
    for (const [st, len] of [[0, 5], [6, 2], [10, 4]]) {
      for (const k of c.keys) keys.note(at(bar, st), 0, k, len * 0.25 * 0.9, human(st === 0 ? 62 : 52, 8));
    }
    if (bar >= 2) {
      for (const [st, nt, len] of hook[bar % 4]) keys.note(at(bar, st), 0, nt, len * 0.25 * 0.95, human(76, 10));
    }

    // --- brass stabs (section B): short hits, with a rising answer every 4th bar
    if (sectB) {
      const top = c.keys.slice(1).map((k) => k + 12);
      for (const st of [0, 6]) for (const k of top) brass.note(at(bar, st), 2, k, 0.35, human(90, 8));
      if (bar % 4 === 3) {
        [n('C5'), n('Eb5'), n('F5'), n('G5')].forEach((k, i) => brass.note(at(bar, 10 + i), 2, k, i === 3 ? 0.5 : 0.2, human(84 + i * 4, 6)));
      }
    }
  }
  save('rap.mid', [meta, drums, bass, keys, brass], BARS * 4);
}

ballroom();
lobby();
musicbox();
rap();
