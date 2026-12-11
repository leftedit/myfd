// Piano recital: J. S. Bach, Prelude in C major, BWV 846 (Well-Tempered Clavier I), 1722.
// Public domain. Each bar is one five-note chord, broken in Bach's figure
// (n1 n2 n3 n4 n5 n3 n4 n5, twice per bar); the bass notes are held through each half-bar.

import { Synth } from './synth';

/** One chord per bar, lowest note first (MIDI note numbers). */
const BARS: number[][] = [
  [60, 64, 67, 72, 76], // C
  [60, 62, 69, 74, 77], // Dm7/C
  [59, 62, 67, 74, 77], // G7/B
  [60, 64, 67, 72, 76], // C
  [60, 64, 69, 76, 81], // Am/C
  [60, 62, 66, 69, 74], // D7/C
  [59, 62, 67, 74, 79], // G/B
  [59, 60, 64, 67, 72], // Cmaj7/B
  [57, 60, 64, 67, 72], // Am7
  [50, 57, 62, 66, 72], // D7
  [55, 59, 62, 67, 71], // G
  [55, 58, 64, 67, 73], // Edim7/G
  [53, 57, 62, 69, 74], // Dm/F
  [53, 56, 62, 65, 71], // Bdim7/F
  [52, 55, 60, 67, 72], // C/E
  [52, 53, 57, 60, 65], // Fmaj7/E
  [50, 53, 57, 60, 65], // Dm7
  [43, 50, 55, 59, 65], // G7
  [48, 52, 55, 60, 64], // C
  [48, 55, 58, 60, 64], // C7
  [41, 53, 57, 60, 64], // Fmaj7
  [42, 48, 57, 60, 63], // F#dim7
  [44, 53, 59, 60, 62], // Bdim7/Ab
  [43, 53, 55, 59, 62], // G7
  [43, 52, 55, 60, 64], // C/G
  [43, 50, 55, 60, 65], // Gsus4
  [43, 50, 55, 59, 65], // G7
  [43, 51, 57, 60, 66], // F#dim7/G
  [43, 52, 55, 60, 67], // C/G
  [43, 50, 55, 60, 65], // Gsus4
  [43, 50, 55, 59, 65], // G7
  [36, 48, 55, 58, 64], // C7 over a pedal C
];

interface Note {
  t: number; // seconds from the start
  note: number;
  vel: number;
  dur: number;
}

function score(sixteenth: number): Note[] {
  const notes: Note[] = [];
  let t = 0;
  BARS.forEach((ch, bar) => {
    const swell = 70 + Math.round(18 * Math.sin((bar / BARS.length) * Math.PI)); // gentle arch
    for (let half = 0; half < 2; half++) {
      const fig = [ch[0], ch[1], ch[2], ch[3], ch[4], ch[2], ch[3], ch[4]];
      fig.forEach((n, i) => {
        const held = i === 0 ? 7.8 : i === 1 ? 6.8 : 1.6; // bass notes ring through the half-bar
        const accent = i === 0 ? 10 : i === 2 ? 4 : 0;
        notes.push({ t: t + i * sixteenth * (1 + (Math.random() - 0.5) * 0.04), note: n, vel: swell + accent - (i > 4 ? 6 : 0), dur: held * sixteenth });
      });
      t += 8 * sixteenth;
    }
  });
  // Coda: the closing broken figure over the C pedal, then the final chord.
  const coda = [36, 48, 53, 57, 60, 65, 60, 57, 60, 57, 53, 57, 53, 50, 53, 50];
  coda.forEach((n, i) => notes.push({ t: t + i * sixteenth, note: n, vel: 72, dur: i < 2 ? 16 * sixteenth : 1.6 * sixteenth }));
  t += 16 * sixteenth;
  const coda2 = [36, 47, 67, 71, 74, 77, 74, 71, 74, 71, 67, 71, 62, 65, 64, 62];
  coda2.forEach((n, i) => notes.push({ t: t + i * sixteenth * (1 + i * 0.006), note: n, vel: 70, dur: i < 2 ? 16 * sixteenth : 1.6 * sixteenth }));
  t += 16 * sixteenth * 1.05;
  for (const [n, d] of [[36, 0], [48, 0.03], [64, 0.07], [67, 0.1], [72, 0.13]]) notes.push({ t: t + d, note: n, vel: 80, dur: 4.5 });
  return notes.sort((a, b) => a.t - b.t);
}

/** Plays the prelude on a Synth, scheduling a little ahead of time so voices aren't stolen early. */
export class Recital {
  readonly duration: number;
  private notes: Note[];
  private i = 0;
  private start = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  done = false;

  constructor(private ctx: BaseAudioContext, private synth: Synth, tempo = 1) {
    this.notes = score(0.135 / tempo);
    const last = this.notes[this.notes.length - 1];
    this.duration = last.t + last.dur + 1;
    this.synth.programChange(0, 0); // acoustic grand
  }

  play(when = this.ctx.currentTime + 0.1) {
    this.start = when;
    this.pump();
    this.timer = setInterval(() => this.pump(), 80);
  }

  private pump() {
    const horizon = this.ctx.currentTime + 0.35;
    while (this.i < this.notes.length && this.start + this.notes[this.i].t < horizon) {
      const n = this.notes[this.i++];
      const at = this.start + n.t;
      this.synth.noteOn(0, n.note, n.vel, at);
      this.synth.noteOff(0, n.note, at + n.dur);
    }
    if (this.i >= this.notes.length && this.ctx.currentTime > this.start + this.duration) this.stop();
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.done = true;
  }
}
