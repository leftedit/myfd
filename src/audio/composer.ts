// Generative ambient composer. Each mood is a small stateful "bar generator"
// that returns notes for the next bar; the Composer schedules them into a Synth
// just ahead of time. Everything is probabilistic so nothing loops obviously.

import type { Synth } from './synth';
import { chance, pick, ri, rnd } from './util';

/** A note relative to the start of a bar, in beats. */
interface NoteEv {
  ch: number;
  note: number;
  vel: number;
  at: number;
  dur: number;
  bend?: number; // pitch bend (-1..1) applied to the channel just before the note
}

interface ChannelSetup {
  ch: number;
  program: number;
  vol?: number; // CC7
  pan?: number; // CC10
  rev?: number; // CC91
}

interface Mood {
  bpm: number;
  beats: number; // beats per bar
  channels: ChannelSetup[];
  tone?: number; // lowpass on the synth output, Hz (distance)
  bar(n: number): NoteEv[];
}

// ---------------------------------------------------------------- helpers

/** All MIDI notes of a scale (root + intervals) within [lo, hi]. */
function scale(root: number, intervals: number[], lo: number, hi: number): number[] {
  const out: number[] = [];
  for (let n = lo; n <= hi; n++) if (intervals.includes((((n - root) % 12) + 12) % 12)) out.push(n);
  return out;
}

/** Random walk over a list of notes, biased back toward the middle. */
class Walker {
  i: number;
  constructor(public notes: number[], start?: number) {
    this.i = start ?? Math.floor(notes.length / 2);
  }
  step(max = 2): number {
    const mid = this.notes.length / 2;
    const bias = (mid - this.i) / this.notes.length; // pull toward centre
    let d = ri(-max, max);
    if (d === 0 && chance(0.6)) d = chance(0.5 + bias) ? 1 : -1;
    if (chance(Math.abs(bias) * 1.5)) d = Math.sign(bias) * Math.abs(d || 1);
    this.i = Math.max(0, Math.min(this.notes.length - 1, this.i + d));
    return this.notes[this.i];
  }
  /** Snap to the nearest note in `targets` (pitch classes) and return it. */
  snap(pcs: number[]): number {
    for (let r = 0; r < this.notes.length; r++) {
      for (const j of [this.i - r, this.i + r]) {
        const n = this.notes[j];
        if (n !== undefined && pcs.includes(n % 12)) {
          this.i = j;
          return n;
        }
      }
    }
    return this.notes[this.i];
  }
}

/** A melodic phrase filling `beats`, with rests. Strong beats prefer chord tones. */
function phrase(
  w: Walker, ch: number, beats: number, durs: number[], vel: [number, number],
  opts: { rest?: number; chordPcs?: number[]; start?: number; maxStep?: number } = {},
): NoteEv[] {
  const out: NoteEv[] = [];
  let at = opts.start ?? 0;
  while (at < beats - 0.01) {
    const dur = Math.min(pick(durs), beats - at);
    if (!chance(opts.rest ?? 0.15)) {
      const strong = Math.abs(at - Math.round(at)) < 0.01;
      const note = strong && opts.chordPcs && chance(0.6) ? w.snap(opts.chordPcs) : w.step(opts.maxStep ?? 2);
      out.push({ ch, note, vel: ri(vel[0], vel[1]), at, dur: dur * rnd(0.85, 1.1) });
    }
    at += dur;
  }
  return out;
}

const pcs = (notes: number[]): number[] => notes.map((n) => ((n % 12) + 12) % 12);
const MINOR = [0, 2, 3, 5, 7, 8, 10];
const WHOLE = [0, 2, 4, 6, 8, 10];

// ---------------------------------------------------------------- moods

const MOODS: Record<string, () => Mood> = {
  /** Sparse, lonely piano over soft strings. A minor. */
  lobby() {
    const chords = [
      [45, 52, 60, 64], // Am
      [41, 48, 57, 64], // Fmaj7
      [38, 45, 53, 60], // Dm7
      [40, 47, 56, 62], // E7
      [48, 55, 60, 64], // C
      [43, 50, 59, 62], // G
    ];
    const progs = [[0, 1, 2, 3], [0, 4, 1, 3], [2, 0, 1, 3], [0, 2, 5, 4], [1, 0, 2, 3]];
    let prog = pick(progs);
    let chord = chords[0];
    const mel = new Walker(scale(57, MINOR, 64, 84));
    let phraseBars = 0;
    return {
      bpm: 56,
      beats: 4,
      channels: [
        { ch: 0, program: 0, vol: 100, rev: 70 },
        { ch: 1, program: 49, vol: 58, rev: 90, pan: 54 },
      ],
      bar(n) {
        const out: NoteEv[] = [];
        if (n % 2 === 0) {
          if (n % 8 === 0) prog = pick(progs);
          chord = chords[prog[(n / 2) % 4]];
          if (chance(0.65)) for (const x of chord.slice(1)) out.push({ ch: 1, note: x, vel: ri(32, 48), at: rnd(0, 0.3), dur: 7.6 });
        }
        if (chance(0.5)) out.push({ ch: 0, note: chord[0] + (chance(0.5) ? 12 : 0), vel: ri(35, 52), at: 0, dur: 4 });
        if (phraseBars > 0 || chance(0.35)) {
          if (phraseBars <= 0) phraseBars = ri(1, 3);
          phraseBars--;
          out.push(...phrase(mel, 0, 4, [1, 1, 1.5, 2, 0.5, 3], [42, 66], { rest: 0.25, chordPcs: pcs(chord), start: rnd(0, 1) > 0.5 ? 1 : 0 }));
        }
        if (chance(0.08)) out.push({ ch: 0, note: pick(scale(57, MINOR, 81, 93)), vel: ri(30, 45), at: ri(0, 3), dur: 3 });
        return out;
      },
    };
  },

  /** Low sustained pad; now and then a slightly detuned bell note. */
  corridor() {
    const roots = [38, 36, 41, 37, 39];
    let root = 38;
    return {
      bpm: 50,
      beats: 4,
      channels: [
        { ch: 0, program: 89, vol: 80, rev: 60 },
        { ch: 1, program: 49, vol: 48, rev: 90 },
        { ch: 2, program: 11, vol: 70, rev: 110, pan: 80 },
      ],
      bar(n) {
        const out: NoteEv[] = [];
        if (n % 2 === 0) {
          if (chance(0.4)) root = pick(roots);
          out.push({ ch: 0, note: root, vel: ri(50, 62), at: 0, dur: 8.8 });
          out.push({ ch: 0, note: root + (chance(0.6) ? 7 : 3), vel: ri(40, 52), at: rnd(0, 1), dur: 8 });
        }
        if (chance(0.25)) out.push({ ch: 1, note: root + 36 + pick([0, 7, 10, 14]), vel: ri(25, 40), at: rnd(0, 2), dur: 5 });
        if (chance(0.28)) {
          const bend = (chance(0.5) ? 1 : -1) * rnd(0.06, 0.18);
          out.push({ ch: 2, note: root + 36 + pick([0, 3, 7, 8, 11, 13]), vel: ri(38, 58), at: rnd(0, 3), dur: 2, bend });
        }
        return out;
      },
    };
  },

  /** A distant, slow dance-band waltz drifting out of the ballroom. D minor. */
  ballroom() {
    // chord = [root (bass), ...upper voicing]
    const C: Record<string, number[]> = {
      Dm: [38, 57, 62, 65], Gm: [43, 58, 62, 67], A7: [45, 55, 61, 64], Bb: [46, 58, 62, 65],
      F: [41, 57, 60, 65], C7: [36, 58, 60, 64], E7: [40, 56, 59, 62], Gm6: [43, 58, 64, 67],
      Dm7: [38, 57, 60, 65],
    };
    const phrases = [
      ['Dm', 'Dm', 'Gm', 'A7', 'Dm', 'Bb', 'Gm6', 'A7'],
      ['F', 'F', 'C7', 'C7', 'Bb', 'Gm', 'E7', 'A7'],
      ['Dm', 'Dm7', 'Bb', 'Gm', 'Dm', 'E7', 'A7', 'Dm'],
    ];
    let cur = phrases[0];
    const mel = new Walker(scale(62, [0, 2, 3, 5, 7, 8, 9, 10, 11], 62, 81));
    const rhythms = [[2, 1], [3], [1, 1, 1], [1.5, 0.5, 1], [2, 1]];
    return {
      bpm: 84,
      beats: 3,
      tone: 1900,
      channels: [
        { ch: 0, program: 0, vol: 80, rev: 120, pan: 50 },
        { ch: 1, program: 48, vol: 82, rev: 120, pan: 74 },
        { ch: 2, program: 32, vol: 95, rev: 100 },
        { ch: 3, program: 49, vol: 50, rev: 120 },
        { ch: 9, program: 40, vol: 70, rev: 110 },
      ],
      bar(n) {
        if (n % 8 === 0) cur = n === 0 ? phrases[0] : pick(phrases);
        const ch = C[cur[n % 8]];
        const out: NoteEv[] = [];
        const swing = () => rnd(-0.03, 0.03);
        // bass: root, alternate fifth every other bar
        out.push({ ch: 2, note: n % 2 && chance(0.6) ? ch[0] + 7 - 12 : ch[0], vel: ri(70, 85), at: 0, dur: 1 });
        // piano oom-pah-pah
        for (const b of [1, 2]) for (const x of ch.slice(1)) out.push({ ch: 0, note: x, vel: ri(36, 50), at: b + swing(), dur: 0.55 });
        // brushes
        out.push({ ch: 9, note: 36, vel: ri(30, 45), at: 0, dur: 0.2 });
        out.push({ ch: 9, note: 38, vel: ri(40, 55), at: 1 + swing(), dur: 0.2 });
        out.push({ ch: 9, note: 38, vel: ri(32, 48), at: 2 + swing(), dur: 0.2 });
        if (chance(0.3)) out.push({ ch: 9, note: 39, vel: ri(40, 55), at: 0, dur: 1 });
        // strings melody
        if ((n % 8) !== 7 || chance(0.3)) {
          let at = 0;
          for (const d of pick(rhythms)) {
            const note = at === 0 ? mel.snap(pcs(ch.slice(1))) : mel.step(2);
            if (!chance(0.1)) out.push({ ch: 1, note, vel: ri(58, 74), at, dur: d * 0.95 });
            at += d;
          }
        }
        // soft sustained harmony
        if (n % 2 === 0 && chance(0.5)) out.push({ ch: 3, note: ch[1] - 12, vel: ri(30, 42), at: 0, dur: 5.8 });
        return out;
      },
    };
  },

  /** Music-box fragments that start, stop and sometimes wind down. F major. */
  dining() {
    const notes = scale(65, [0, 2, 4, 7, 9], 72, 93).concat([73, 85]).sort((a, b) => a - b); // + Db: slightly sour
    const mel = new Walker(notes);
    let rest = 0;
    return {
      bpm: 76,
      beats: 3,
      channels: [{ ch: 0, program: 10, vol: 100, rev: 80 }, { ch: 1, program: 10, vol: 80, rev: 80 }],
      bar() {
        if (rest > 0) {
          rest--;
          return chance(0.15) ? [{ ch: 0, note: pick(notes), vel: ri(40, 60), at: ri(0, 2), dur: 1 }] : [];
        }
        const out: NoteEv[] = [];
        const windDown = chance(0.25);
        const count = ri(4, 9);
        let at = 0;
        let step = pick([0.5, 1]);
        let vel = ri(60, 80);
        for (let i = 0; i < count && at < 6; i++) {
          out.push({ ch: 0, note: mel.step(2), vel: Math.max(20, Math.round(vel)), at, dur: 1 });
          if (i % 3 === 0 && chance(0.4)) out.push({ ch: 1, note: pick([53, 57, 60, 58]) + 12, vel: ri(40, 55), at, dur: 1.5 });
          at += windDown ? (step *= 1.13) : pick([0.5, 0.5, 1, 1, 1.5]);
          if (windDown) vel *= 0.94;
        }
        rest = ri(1, 4);
        // Note: notes may spill into the next bar; that's fine for a music box.
        return out;
      },
    };
  },

  /** Near silence; a lone high celesta note now and then. */
  toilets() {
    const notes = scale(72, [0, 1, 5, 7, 8], 84, 98);
    return {
      bpm: 40,
      beats: 4,
      channels: [{ ch: 0, program: 8, vol: 70, rev: 100 }],
      bar() {
        const out: NoteEv[] = [];
        if (chance(0.16)) {
          out.push({ ch: 0, note: pick(notes), vel: ri(28, 45), at: rnd(0, 3), dur: 2 });
          if (chance(0.25)) out.push({ ch: 0, note: pick(notes), vel: ri(22, 35), at: 3.5, dur: 2 });
        }
        return out;
      },
    };
  },

  /** Airy flute and harp; D lydian with the odd wrong note. */
  garden() {
    const LYD = [0, 2, 4, 6, 7, 9, 11];
    const wrong = (n: number) => (chance(0.1) ? n + pick([-1, 1]) : n);
    const fl = new Walker(scale(62, LYD, 69, 88));
    const chords = [[50, 57, 62, 66, 69, 74], [52, 59, 64, 68, 71, 76], [47, 54, 59, 62, 66, 71], [55, 62, 67, 71, 74, 79]];
    let chord = chords[0];
    let flBars = 0;
    return {
      bpm: 76,
      beats: 4,
      channels: [
        { ch: 0, program: 73, vol: 72, rev: 80, pan: 76 },
        { ch: 1, program: 46, vol: 85, rev: 80, pan: 52 },
        { ch: 2, program: 49, vol: 38, rev: 90 },
      ],
      bar(n) {
        const out: NoteEv[] = [];
        if (n % 2 === 0) chord = chance(0.5) ? chords[0] : pick(chords);
        if (chance(0.6)) {
          // rolled harp arpeggio
          const sp = rnd(0.22, 0.34);
          const len = ri(4, 6);
          const up = chance(0.7);
          for (let i = 0; i < len; i++) {
            const x = up ? chord[i] : chord[len - 1 - i];
            out.push({ ch: 1, note: wrong(x), vel: ri(40, 62), at: i * sp + (chance(0.5) ? 0 : 2), dur: 2 });
          }
        }
        if (flBars > 0 || chance(0.35)) {
          if (flBars <= 0) flBars = ri(1, 2);
          flBars--;
          out.push(...phrase(fl, 0, 4, [1, 1, 2, 1.5, 0.5], [45, 64], { rest: 0.3, chordPcs: pcs(chord) }).map((e) => ({ ...e, note: wrong(e.note) })));
        }
        if (n % 4 === 0 && chance(0.5)) {
          out.push({ ch: 2, note: chord[0], vel: ri(30, 42), at: 0, dur: 15 });
          out.push({ ch: 2, note: chord[0] + 7, vel: ri(26, 38), at: 0.5, dur: 14 });
        }
        return out;
      },
    };
  },

  /** Low drones and whole-tone celesta. */
  maze() {
    const ws = scale(72, WHOLE, 72, 96);
    let drone = [36, 42];
    return {
      bpm: 54,
      beats: 4,
      channels: [
        { ch: 0, program: 89, vol: 78, rev: 70 },
        { ch: 1, program: 49, vol: 52, rev: 90 },
        { ch: 2, program: 8, vol: 78, rev: 115, pan: 40 },
      ],
      bar(n) {
        const out: NoteEv[] = [];
        if (n % 4 === 0) {
          if (chance(0.35)) drone = pick([[36, 42], [38, 44], [34, 40], [37, 43]]);
          for (const x of drone) out.push({ ch: 0, note: x, vel: ri(48, 60), at: rnd(0, 0.5), dur: 17 });
        }
        if (chance(0.55)) {
          for (let i = ri(1, 4); i > 0; i--) out.push({ ch: 2, note: pick(ws), vel: ri(30, 58), at: rnd(0, 3.5), dur: rnd(1, 2) });
        }
        if (chance(0.15)) {
          const b = ri(48, 55);
          out.push({ ch: 1, note: b, vel: ri(30, 44), at: rnd(0, 2), dur: 6 });
          out.push({ ch: 1, note: b + 1, vel: ri(26, 40), at: rnd(0, 2), dur: 6 });
        }
        return out;
      },
    };
  },

  /** Tense low strings with a pizzicato pulse. */
  gate() {
    const clusters = [[40, 41], [40, 46], [39, 40], [41, 47], [38, 39]];
    let cl = clusters[0];
    return {
      bpm: 66,
      beats: 4,
      channels: [
        { ch: 0, program: 48, vol: 85, rev: 70 },
        { ch: 1, program: 45, vol: 80, rev: 50 },
        { ch: 2, program: 0, vol: 70, rev: 90 },
      ],
      bar(n) {
        const out: NoteEv[] = [];
        if (n % 2 === 0) {
          cl = chance(0.5) ? cl : pick(clusters);
          out.push({ ch: 0, note: cl[0], vel: ri(50, 64), at: 0, dur: 8.2 });
          out.push({ ch: 0, note: cl[1], vel: ri(42, 58), at: rnd(0.5, 2), dur: 6.5 });
          if (chance(0.3)) out.push({ ch: 0, note: cl[1] + 12, vel: ri(30, 44), at: 4, dur: 4 });
        }
        if (chance(0.75)) {
          for (let i = 0; i < 8; i++) {
            if (chance(i % 2 ? 0.45 : 0.85)) out.push({ ch: 1, note: chance(0.85) ? cl[0] : cl[1], vel: ri(i % 2 ? 40 : 55, i % 2 ? 55 : 72), at: i * 0.5, dur: 0.3 });
          }
        }
        if (chance(0.1)) {
          out.push({ ch: 2, note: ri(21, 28), vel: ri(55, 75), at: 0, dur: 3 });
          out.push({ ch: 2, note: ri(29, 33), vel: ri(45, 65), at: 0, dur: 3 });
        }
        return out;
      },
    };
  },

  /** Very sparse: a note in the dark now and then. */
  night() {
    const notes = scale(63, [0, 3, 5, 7, 10], 63, 87);
    return {
      bpm: 50,
      beats: 4,
      channels: [
        { ch: 0, program: 0, vol: 70, rev: 100 },
        { ch: 1, program: 89, vol: 42, rev: 80 },
        { ch: 2, program: 11, vol: 58, rev: 110, pan: 84 },
      ],
      bar(n) {
        const out: NoteEv[] = [];
        if (chance(0.2)) {
          const a = pick(notes);
          out.push({ ch: 0, note: a, vel: ri(28, 45), at: rnd(0, 3), dur: 3 });
          if (chance(0.3)) out.push({ ch: 0, note: a - pick([3, 5, 7]), vel: ri(22, 35), at: rnd(0, 3), dur: 3 });
        }
        if (chance(0.07)) out.push({ ch: 2, note: pick(notes) + 12, vel: ri(30, 45), at: rnd(0, 3), dur: 3 });
        if (n % 4 === 0 && chance(0.3)) out.push({ ch: 1, note: 39 + pick([0, 12]), vel: ri(30, 45), at: 0, dur: 14 });
        return out;
      },
    };
  },
};

export const COMPOSER_MOODS = Object.keys(MOODS);

// ---------------------------------------------------------------- scheduler

export class Composer {
  private mood: Mood;
  private timer: ReturnType<typeof setInterval> | null = null;
  private barN = 0;
  private nextBar = 0;

  constructor(private ctx: BaseAudioContext, private synth: Synth, mood: string) {
    const make = MOODS[mood] ?? MOODS.night;
    if (!MOODS[mood]) console.warn(`[audio] unknown mood "${mood}", using "night"`);
    this.mood = make();
  }

  start(when = this.ctx.currentTime + 0.1): void {
    this.stop();
    const s = this.synth;
    for (const c of this.mood.channels) {
      s.programChange(c.ch, c.program);
      s.controlChange(c.ch, 7, c.vol ?? 100);
      s.controlChange(c.ch, 10, c.pan ?? 64);
      s.controlChange(c.ch, 91, c.rev ?? 60);
    }
    s.setTone(this.mood.tone ?? 20000);
    this.barN = 0;
    this.nextBar = when;
    this.timer = setInterval(() => this.tick(), 50);
    this.tick();
  }

  stop(fade = 0): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    this.synth.allNotesOff(this.ctx.currentTime, fade || 0.05);
  }

  private tick(): void {
    const now = this.ctx.currentTime;
    if (this.nextBar < now - 0.5) this.nextBar = now + 0.1; // resync after throttling
    const spb = 60 / this.mood.bpm;
    while (this.nextBar < now + 0.3) {
      const t0 = this.nextBar;
      const notes = this.mood.bar(this.barN++).sort((a, b) => a.at - b.at);
      for (const n of notes) {
        const t = t0 + Math.max(0, n.at) * spb;
        if (n.bend !== undefined) this.synth.pitchBend(n.ch, n.bend, t - 0.005);
        this.synth.noteOn(n.ch, n.note, n.vel, t);
        this.synth.noteOff(n.ch, n.note, t + Math.max(0.05, n.dur * spb));
      }
      this.nextBar += this.mood.beats * spb;
    }
  }
}
