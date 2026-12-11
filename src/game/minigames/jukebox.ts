// The bar jukebox: original blues and rock tunes played live on the built-in synth
// (drums, bass, organ, piano) plus an overdriven electric guitar built here.
// Every song is generated from a 12-bar or rock progression, so the solos change each play.

import { Synth } from '../../audio/synth';

const DR = 9, BASS = 1, KEYS = 2;
const KICK = 36, SNARE = 38, HAT = 42, OHAT = 46, CRASH = 49, RIDE = 51;

type Style = 'slowblues' | 'boogie' | 'rock' | 'shuffle';

interface Song {
  title: string;
  artist: string;
  style: Style;
  bpm: number;
  key: number; // MIDI note of the root, bass octave
  choruses: number; // 12-bar choruses (or 8-bar sections for rock)
  keys: 'organ' | 'piano';
}

const SONGS: Song[] = [
  { title: 'Rack ’Em Blues', artist: 'Slim Corner & the Side Pockets', style: 'slowblues', bpm: 70, key: 45, choruses: 3, keys: 'organ' },
  { title: 'Corner Pocket Boogie', artist: 'The Chalk Dusters', style: 'boogie', bpm: 132, key: 40, choruses: 4, keys: 'piano' },
  { title: 'Eight Ball Highway', artist: 'Bank Shot', style: 'rock', bpm: 138, key: 45, choruses: 5, keys: 'organ' },
  { title: 'Last Call Shuffle', artist: 'Big Earl Cushion', style: 'shuffle', bpm: 104, key: 43, choruses: 4, keys: 'piano' },
  { title: 'Felt Green Freeway', artist: 'Bank Shot', style: 'rock', bpm: 126, key: 40, choruses: 5, keys: 'organ' },
];

const BLUES_12 = [0, 0, 0, 0, 5, 5, 0, 0, 7, 5, 0, 7]; // I I I I IV IV I I V IV I V
const PENTA = [0, 3, 5, 6, 7, 10, 12, 15, 17, 19, 22, 24]; // minor pentatonic + blue note
const mtof = (n: number) => 440 * Math.pow(2, (n - 69) / 12);
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T>(a: T[]): T => a[Math.floor(Math.random() * a.length)];

/** Overdriven electric guitar: detuned saws into a waveshaper and a speaker-cab filter. */
class Guitar {
  private input: GainNode;
  constructor(private ctx: BaseAudioContext, dest: AudioNode) {
    this.input = ctx.createGain();
    const shaper = ctx.createWaveShaper();
    const n = 1024, curve = new Float32Array(n), k = 28;
    for (let i = 0; i < n; i++) {
      const x = (i / (n - 1)) * 2 - 1;
      curve[i] = ((1 + k) * x) / (1 + k * Math.abs(x));
    }
    shaper.curve = curve;
    shaper.oversample = '2x';
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 110;
    const cab = ctx.createBiquadFilter();
    cab.type = 'lowpass';
    cab.frequency.value = 3200;
    cab.Q.value = 0.9;
    const mid = ctx.createBiquadFilter();
    mid.type = 'peaking';
    mid.frequency.value = 900;
    mid.gain.value = 4;
    const out = ctx.createGain();
    out.gain.value = 0.16;
    this.input.connect(shaper).connect(hp).connect(mid).connect(cab).connect(out).connect(dest);
  }

  /** Play notes (MIDI) together. mute = palm-muted chug. bendFrom = semitones below to bend up from. */
  play(notes: number[], t: number, dur: number, opts: { vel?: number; mute?: boolean; bendFrom?: number; vibrato?: boolean } = {}) {
    const ctx = this.ctx, vel = opts.vel ?? 0.8;
    const env = ctx.createGain();
    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.setValueAtTime(opts.mute ? 700 : 5000, t);
    if (opts.mute) tone.frequency.exponentialRampToValueAtTime(260, t + 0.12);
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(vel * 0.5, t + 0.004);
    env.gain.setTargetAtTime(vel * (opts.mute ? 0.05 : 0.32), t + 0.01, opts.mute ? 0.05 : 0.5);
    env.gain.setTargetAtTime(0, t + dur, 0.04);
    tone.connect(env).connect(this.input);
    const stop = t + dur + 0.3;
    for (const n of notes) {
      for (const det of [-6, 6]) {
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.detune.value = det;
        const f = mtof(n);
        if (opts.bendFrom) {
          o.frequency.setValueAtTime(mtof(n - opts.bendFrom), t);
          o.frequency.setTargetAtTime(f, t + 0.03, 0.06);
        } else o.frequency.setValueAtTime(f, t);
        if (opts.vibrato && dur > 0.3) {
          const lfo = ctx.createOscillator(), lg = ctx.createGain();
          lfo.frequency.value = 5.5;
          lg.gain.setValueAtTime(0, t);
          lg.gain.linearRampToValueAtTime(f * 0.012, t + dur * 0.6);
          lfo.connect(lg).connect(o.frequency);
          lfo.start(t);
          lfo.stop(stop);
        }
        o.connect(tone);
        o.start(t);
        o.stop(stop);
      }
    }
  }
}

export class Jukebox {
  private out: GainNode;
  private synth: Synth;
  private gtr: Guitar;
  private timer: ReturnType<typeof setInterval> | null = null;
  private song = 0;
  private bar = 0;
  private nextBar = 0;
  private endAt = 0;
  private muted = false;
  /** Called with (title, artist) when a new song starts. */
  onSong: (title: string, artist: string) => void = () => {};

  constructor(private ctx: BaseAudioContext, dest: AudioNode) {
    this.out = ctx.createGain();
    this.out.gain.value = 0.55;
    // a little slapback, like a jukebox in a room
    const delay = ctx.createDelay(0.5), fb = ctx.createGain(), wet = ctx.createGain();
    delay.delayTime.value = 0.11;
    fb.gain.value = 0.18;
    wet.gain.value = 0.16;
    this.out.connect(dest);
    this.out.connect(delay).connect(wet).connect(dest);
    delay.connect(fb).connect(delay);
    this.synth = new Synth(ctx);
    this.synth.out.connect(this.out);
    this.synth.wetOut.connect(this.out);
    this.gtr = new Guitar(ctx, this.out);
    this.song = Math.floor(Math.random() * SONGS.length);
  }

  start() {
    this.begin(this.ctx.currentTime + 0.3);
    this.timer = setInterval(() => this.pump(), 60);
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.synth.dispose();
    this.out.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
    setTimeout(() => this.out.disconnect(), 400);
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    this.out.gain.setTargetAtTime(this.muted ? 0 : 0.55, this.ctx.currentTime, 0.1);
    return this.muted;
  }

  skip() {
    this.synth.allNotesOff(this.ctx.currentTime, 0.1);
    this.song = (this.song + 1) % SONGS.length;
    this.begin(this.ctx.currentTime + 0.4);
  }

  private get cur() {
    return SONGS[this.song];
  }

  private begin(t: number) {
    const s = this.cur;
    this.bar = 0;
    const beat0 = 60 / s.bpm;
    this.nextBar = t + beat0 * 4; // after the count-in
    this.endAt = 0;
    this.synth.programChange(BASS, s.style === 'rock' ? 34 : 33); // picked / finger bass
    this.synth.programChange(KEYS, s.keys === 'organ' ? 17 : 0);
    this.onSong(s.title, s.artist);
    // count-in on the hi-hat
    for (let i = 0; i < 4; i++) this.synth.noteOn(DR, 37, 70, t + beat0 * i);
  }

  private pump() {
    const now = this.ctx.currentTime;
    if (this.endAt) {
      if (now > this.endAt) {
        this.song = (this.song + 1) % SONGS.length;
        this.begin(now + 0.5);
      }
      return;
    }
    const s = this.cur;
    const beat = 60 / s.bpm, barLen = beat * 4;
    const total = s.choruses * (s.style === 'rock' ? 8 : 12);
    while (this.nextBar < now + 0.4) {
      if (this.bar >= total) {
        this.ending(this.nextBar, beat);
        this.endAt = this.nextBar + barLen * 2 + 2.5;
        return;
      }
      this.playBar(this.bar, this.nextBar, beat);
      this.nextBar += barLen;
      this.bar++;
    }
  }

  // ---------------------------------------------------------------- arranging
  private playBar(bar: number, t: number, beat: number) {
    const s = this.cur;
    if (s.style === 'rock') return this.rockBar(bar, t, beat);
    const i = bar % 12;
    const chord = BLUES_12[i];
    const root = s.key + chord;
    const sw = 2 / 3; // shuffle feel: the "and" lands two-thirds through the beat
    const at = (b: number, half = 0) => t + b * beat + (half ? beat * sw : 0);
    const syn = this.synth;
    const slow = s.style === 'slowblues';

    // drums
    for (let b = 0; b < 4; b++) {
      syn.noteOn(DR, slow ? RIDE : HAT, b % 2 ? 72 : 86, at(b));
      syn.noteOn(DR, slow ? RIDE : HAT, 55, at(b, 1));
      if (b % 2 === 1) syn.noteOn(DR, SNARE, slow ? 92 : 104, at(b));
      if (b === 0 || (b === 2 && !slow) || (slow && b === 2 && Math.random() < 0.5)) syn.noteOn(DR, KICK, 100, at(b));
      if (!slow && b === 3) syn.noteOn(DR, KICK, 70, at(b, 1));
    }
    if (i === 0) syn.noteOn(DR, CRASH, 90, at(0));
    if (i === 11) {
      syn.noteOn(DR, SNARE, 80, at(3, 1));
      syn.noteOn(DR, 45, 90, at(3)); // tom fill
    }

    // bass: boogie walk (root, 3rd, 5th, 6th, b7, 6th, 5th, 3rd)
    const walk = slow ? [0, 4, 7, 9] : [0, 4, 7, 9, 10, 9, 7, 4];
    walk.forEach((iv, k) => {
      const bt = slow ? k : Math.floor(k / 2), half = slow ? 0 : k % 2;
      const n = root - 12 + (root - 12 < 33 ? 12 : 0) + iv;
      syn.noteOn(BASS, n, 100, at(bt, half));
      syn.noteOff(BASS, n, at(bt, half) + (slow ? beat * 0.9 : beat * 0.45));
    });

    // keys: organ pads or a piano shuffle on the dominant 7th
    const ch7 = [root + 12, root + 16, root + 19, root + 22];
    if (s.keys === 'organ') {
      for (const n of ch7) {
        syn.noteOn(KEYS, n, 58, at(0));
        syn.noteOff(KEYS, n, at(3, 1));
      }
    } else {
      for (let b = 0; b < 4; b++)
        for (const half of [0, 1])
          for (const n of ch7.slice(0, 3)) {
            syn.noteOn(KEYS, n + 12, half ? 50 : 66, at(b, half));
            syn.noteOff(KEYS, n + 12, at(b, half) + beat * 0.25);
          }
    }

    // guitar: boogie riff on the shuffle, or slow-blues stabs
    const gRoot = root + (root < 43 ? 12 : 0);
    if (slow) {
      this.gtr.play([gRoot + 12, gRoot + 16, gRoot + 22], at(1, 1), beat * 0.3, { vel: 0.4 });
      this.gtr.play([gRoot + 12, gRoot + 16, gRoot + 22], at(3, 1), beat * 0.3, { vel: 0.35 });
    } else {
      const riff = [7, 7, 9, 9, 7, 7, 9, 9];
      riff.forEach((iv, k) => this.gtr.play([gRoot, gRoot + iv], at(Math.floor(k / 2), k % 2), beat * 0.32, { vel: 0.7, mute: true }));
    }

    // lead: call-and-response licks in the first two bars of each line, a turnaround in the last
    const chorus = Math.floor(bar / 12);
    const soloing = slow || chorus % 2 === 1;
    if (soloing && (i % 4 === 0 || i % 4 === 1)) this.lick(at, beat, s.key + 24, slow);
    if (i === 11) this.turnaround(at, beat, s.key + 24);
  }

  private lick(at: (b: number, half?: number) => number, beat: number, base: number, slow: boolean) {
    let deg = pick([4, 5, 6, 7]);
    const steps = slow ? Math.floor(rnd(3, 6)) : Math.floor(rnd(4, 8));
    let b = Math.random() < 0.5 ? 0 : 0.5;
    for (let k = 0; k < steps && b < 3.5; k++) {
      deg = Math.max(0, Math.min(PENTA.length - 1, deg + pick([-2, -1, -1, 1, 1, 2])));
      const n = base + PENTA[deg];
      const len = k === steps - 1 ? beat * rnd(1, 2) : beat * (slow ? pick([0.5, 1]) : 0.5);
      const bend = PENTA[deg] % 12 === 3 || PENTA[deg] % 12 === 10 ? (Math.random() < 0.5 ? 1 : 0) : 0;
      this.gtr.play([n], at(Math.floor(b), b % 1 ? 1 : 0), len * 0.95, { vel: 0.75, bendFrom: bend || (Math.random() < 0.15 ? 2 : 0), vibrato: true });
      b += len / beat >= 1 ? Math.round(len / beat) : 0.5;
    }
  }

  private turnaround(at: (b: number, half?: number) => number, beat: number, base: number) {
    // a descending chromatic double-stop over the V chord
    [[12, 16], [11, 15], [10, 14], [9, 13]].forEach(([a, c], k) => this.gtr.play([base + a, base + c], at(k), beat * 0.6, { vel: 0.55 }));
  }

  private rockBar(bar: number, t: number, beat: number) {
    const s = this.cur, syn = this.synth;
    const prog = [0, 0, -2, 5, 0, 0, -2, 7]; // I I bVII IV I I bVII V
    const i = bar % 8;
    const root = s.key + prog[i];
    const e = (k: number) => t + k * beat * 0.5; // straight eighths
    // drums: kick 1 and 3 (and the "and" of 3), snare 2 and 4, eighth-note hats
    for (let k = 0; k < 8; k++) syn.noteOn(DR, k === 7 && i % 4 === 3 ? OHAT : HAT, k % 2 ? 60 : 85, e(k));
    for (const k of [0, 4, 5]) syn.noteOn(DR, KICK, 105, e(k));
    for (const k of [2, 6]) syn.noteOn(DR, SNARE, 112, e(k));
    if (i === 0) syn.noteOn(DR, CRASH, 100, e(0));
    if (i === 7) for (const k of [4, 5, 6, 7]) syn.noteOn(DR, 47 - (k - 4) * 2, 95, e(k)); // tom fill down
    // bass: driving eighths
    const bn = root - 12 + (root - 12 < 33 ? 12 : 0);
    for (let k = 0; k < 8; k++) {
      syn.noteOn(BASS, bn, k % 2 ? 85 : 105, e(k));
      syn.noteOff(BASS, bn, e(k) + beat * 0.42);
    }
    // rhythm guitar: palm-muted power-chord eighths, an open accent on the one
    const g = root + (root < 43 ? 12 : 0);
    const power = [g, g + 7, g + 12];
    this.gtr.play(power, e(0), beat * 0.9, { vel: 0.85 });
    for (let k = 2; k < 8; k++) this.gtr.play(power.slice(0, 2), e(k), beat * 0.4, { vel: 0.7, mute: true });
    // organ swell
    for (const n of [root + 12, root + 19, root + 24]) {
      syn.noteOn(KEYS, n, 45, e(0));
      syn.noteOff(KEYS, n, e(7) + beat * 0.4);
    }
    // a lead riff every other section
    const section = Math.floor(bar / 8);
    if (section % 2 === 1 && (i === 1 || i === 3 || i === 5)) this.lick((b, half) => t + b * beat + (half ? beat * 0.5 : 0), beat, s.key + 24, false);
  }

  private ending(t: number, beat: number) {
    const s = this.cur, syn = this.synth, root = s.key;
    // big final hit, let it ring, a last crash
    syn.noteOn(DR, CRASH, 110, t);
    syn.noteOn(DR, KICK, 110, t);
    const g = root + (root < 43 ? 12 : 0);
    this.gtr.play([g, g + 7, g + 12, g + 16], t, beat * 6, { vel: 0.9, vibrato: true });
    syn.noteOn(BASS, root, 110, t);
    syn.noteOff(BASS, root, t + beat * 6);
    syn.noteOn(DR, CRASH, 90, t + beat * 6);
  }
}
