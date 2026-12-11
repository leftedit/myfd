// Extra synthesised one-shots (flush, dog, kids, ...) and the looping sounds
// used by moving emitters (mower, ufo, squeaky trolley).

import type { SoundEntity } from '../shared/level';
import { LoopBase, click, createEmitterLoop, metal, type Loop } from './sfx';
import { chance, cleanup, filter, gain, noise, noiseHit, pick, ri, rnd, toneHit } from './util';

export type ExtraSfxName = 'flush' | 'fart' | 'drink' | 'dog_bark' | 'dog_whine' | 'kid_laugh' | 'baby_cry' | 'trolley';
export const EXTRA_SFX: readonly ExtraSfxName[] = ['flush', 'fart', 'drink', 'dog_bark', 'dog_whine', 'kid_laugh', 'baby_cry', 'trolley'];
/** Effects that should sound far away somewhere in the building when played without a position. */
export const DISTANT_SFX: readonly string[] = ['kid_laugh', 'baby_cry'];

export type MovingSound = 'mower' | 'ufo' | 'trolley_squeak';
export type EmitterSound = SoundEntity['sound'] | MovingSound;

// ---------------------------------------------------------------- helpers

const curve = (a: number[]): Float32Array => Float32Array.from(a);

/** Random walk of n points in [lo, hi]. */
function walk(n: number, lo: number, hi: number, step: number): number[] {
  const out: number[] = [];
  let v = rnd(lo, hi);
  for (let i = 0; i < n; i++) {
    v = Math.max(lo, Math.min(hi, v + rnd(-step, step)));
    out.push(v);
  }
  return out;
}

interface VoxOpts {
  dur: number;
  f0: number[]; // pitch contour (Hz) spread over dur
  amp: number[]; // amplitude contour; should start and end at 0
  formants: [number, number, number][]; // [freq, q, gain]
  wave?: OscillatorType;
  vib?: { rate: number; cents: number };
  breath?: number; // aspirated noise through the same formants
  level: number;
}

/** Source-filter "voice": an oscillator (+ breath noise) through parallel formant bandpasses. */
function vox(ctx: BaseAudioContext, dest: AudioNode, t: number, o: VoxOpts): number {
  const end = t + o.dur;
  const osc = ctx.createOscillator();
  osc.type = o.wave ?? 'sawtooth';
  osc.frequency.setValueCurveAtTime(curve(o.f0), t, o.dur);
  const env = gain(ctx, 0);
  env.gain.setValueCurveAtTime(curve(o.amp.map((a) => a * o.level)), t, o.dur);
  env.connect(dest);
  const nodes: AudioNode[] = [osc, env];
  const src = gain(ctx, 1);
  osc.connect(src);
  nodes.push(src);
  let n: AudioBufferSourceNode | null = null;
  if (o.breath) {
    n = noise(ctx);
    const ng = gain(ctx, o.breath);
    n.connect(ng).connect(src);
    n.start(t, Math.random());
    n.stop(end + 0.05);
    nodes.push(n, ng);
  }
  for (const [f, q, g] of o.formants) {
    const bp = filter(ctx, 'bandpass', f, q);
    const fg = gain(ctx, g);
    src.connect(bp).connect(fg).connect(env);
    nodes.push(bp, fg);
  }
  let lfo: OscillatorNode | null = null;
  if (o.vib) {
    lfo = ctx.createOscillator();
    lfo.frequency.value = o.vib.rate;
    const lg = gain(ctx, o.vib.cents);
    lfo.connect(lg).connect(osc.detune);
    lfo.start(t);
    lfo.stop(end + 0.05);
    nodes.push(lfo, lg);
  }
  osc.start(t);
  osc.stop(end + 0.05);
  cleanup(osc, ...nodes);
  return end;
}

/** Squeak: a jittery high tone (stick-slip). */
function squeak(ctx: BaseAudioContext, dest: AudioNode, t: number, dur: number, level: number): number {
  const osc = ctx.createOscillator();
  osc.type = 'triangle';
  osc.frequency.setValueCurveAtTime(curve(walk(16, 1500, 2700, 260)), t, dur);
  const bp = filter(ctx, 'bandpass', 2100, 1.5);
  const g = gain(ctx, 0);
  const amp = walk(16, 0.2, 1, 0.5).map((a, i, arr) => a * level * Math.sin((Math.PI * (i + 0.5)) / arr.length));
  amp[0] = 0;
  amp[amp.length - 1] = 0;
  g.gain.setValueCurveAtTime(curve(amp), t, dur);
  osc.connect(bp).connect(g).connect(dest);
  osc.start(t);
  osc.stop(t + dur + 0.02);
  cleanup(osc, osc, bp, g);
  return t + dur;
}

// ---------------------------------------------------------------- one-shots

/** Play an extra effect into `dest`. Returns its approximate duration (s). */
export function playExtraSfx(ctx: BaseAudioContext, dest: AudioNode, name: ExtraSfxName): number {
  const t = ctx.currentTime + 0.01;
  switch (name) {
    case 'flush': {
      const dur = rnd(2.9, 3.4);
      click(ctx, dest, t, 1200, 0.3); // lever
      metal(ctx, dest, t, 900, [1, 1.6], 0.03, 0.15);
      const tt = t + 0.12;
      // main rush: pink noise through a wandering, swirling bandpass
      const n = noise(ctx, 'pink');
      const bp = filter(ctx, 'bandpass', 900, 0.9);
      bp.frequency.setValueCurveAtTime(curve(walk(40, 500, 1700, 180)), tt, dur);
      const swirl = ctx.createOscillator();
      swirl.frequency.value = rnd(2, 3.2);
      const sw = gain(ctx, 250);
      swirl.connect(sw).connect(bp.frequency);
      const g = gain(ctx, 0);
      const env: number[] = [];
      for (let i = 0; i < 40; i++) {
        const x = i / 39;
        const shape = x < 0.1 ? x / 0.1 : x < 0.65 ? 1 : 1 - (x - 0.65) / 0.35;
        env.push(Math.max(0, shape) * rnd(0.75, 1) * 0.9);
      }
      env[39] = 0;
      g.gain.setValueCurveAtTime(curve(env), tt, dur);
      const rumble = filter(ctx, 'lowpass', 260);
      const rg = gain(ctx, 0.6);
      const hiss = filter(ctx, 'highpass', 3500);
      const hg = gain(ctx, 0.15);
      n.connect(bp).connect(g);
      n.connect(rumble).connect(rg).connect(g);
      n.connect(hiss).connect(hg).connect(g);
      g.connect(dest);
      n.start(tt, Math.random());
      swirl.start(tt);
      n.stop(tt + dur + 0.05);
      swirl.stop(tt + dur + 0.05);
      cleanup(n, n, bp, swirl, sw, g, rumble, rg, hiss, hg);
      // gurgles, denser as it drains
      for (let i = 0; i < 34; i++) {
        const bt = tt + 0.5 + Math.pow(Math.random(), 0.6) * (dur - 0.5);
        const f = rnd(200, 650);
        toneHit(ctx, dest, bt, { freq: f, freqEnd: f * rnd(1.6, 2.6), sweep: 0.035, gain: rnd(0.03, 0.08), decay: 0.045 });
      }
      return dur + 0.3;
    }
    case 'fart': {
      const dur = rnd(0.28, 0.5);
      const f = walk(14, 70, 125, 25).map((x, i, a) => x * (1.1 - (0.25 * i) / a.length)); // sags downward
      const amp = walk(14, 0.35, 1, 0.5);
      amp[0] = 0;
      amp[13] = 0;
      vox(ctx, dest, t, { dur, f0: f, amp, formants: [[260, 2, 1], [650, 3, 0.35]], breath: 0.15, level: 0.4 });
      return dur + 0.1;
    }
    case 'drink': {
      for (const dt of [0, rnd(0.35, 0.45)]) {
        toneHit(ctx, dest, t + dt, { freq: 200, freqEnd: rnd(400, 480), sweep: 0.07, gain: 0.25, decay: 0.09 });
        noiseHit(ctx, dest, t + dt, { type: 'lowpass', freq: 600, gain: 0.15, decay: 0.05 });
        noiseHit(ctx, dest, t + dt + 0.03, { type: 'bandpass', freq: 1200, q: 4, gain: 0.1, decay: 0.02 });
      }
      const ct = t + rnd(0.8, 0.95); // glass set down / clink
      noiseHit(ctx, dest, ct, { type: 'highpass', freq: 6000, gain: 0.12, decay: 0.006 });
      metal(ctx, dest, ct, rnd(2900, 3300), [1, 2.32, 4.1, 5.9], 0.07, 0.5);
      return 1.6;
    }
    case 'dog_bark': {
      let tt = t;
      const p = rnd(0.9, 1.1);
      for (let i = 0, n = chance(0.5) ? 1 : 2; i < n; i++) {
        vox(ctx, dest, tt, {
          dur: rnd(0.17, 0.23),
          f0: [280, 340, 300, 230, 180, 150].map((x) => x * p * (i ? 0.96 : 1)),
          amp: [0, 1, 0.9, 0.55, 0.2, 0],
          formants: [[550 * p, 4, 1], [1200 * p, 5, 0.6], [2600, 4, 0.25]],
          breath: 0.35,
          level: 0.9,
        });
        noiseHit(ctx, dest, tt, { type: 'bandpass', freq: 900, q: 1, gain: 0.12, decay: 0.1 });
        tt += rnd(0.26, 0.36);
      }
      return tt - t + 0.3;
    }
    case 'dog_whine': {
      let tt = t;
      for (let i = 0, n = ri(1, 2); i < n; i++) {
        const dur = rnd(0.45, 0.75);
        const b = rnd(650, 800);
        vox(ctx, dest, tt, {
          dur,
          f0: [b, b * 1.4, b * 1.75, b * 1.6, b * 1.3],
          amp: [0, 0.6, 1, 0.8, 0.4, 0],
          formants: [[1000, 2, 1], [2500, 3, 0.4]],
          wave: 'triangle',
          vib: { rate: 7, cents: 40 },
          level: 0.22,
        });
        tt += dur + rnd(0.1, 0.2);
      }
      // happy panting
      for (let i = 0; i < 4; i++) {
        noiseHit(ctx, dest, tt + i * 0.19, { type: 'bandpass', freq: i % 2 ? 1100 : 1450, q: 1.5, gain: 0.16, attack: 0.03, decay: 0.1 });
      }
      return tt - t + 0.9;
    }
    case 'kid_laugh': {
      // a short giggle: aspirated syllables falling in pitch and level
      const vowel: [number, number, number][] = chance(0.5)
        ? [[950, 6, 1], [1900, 8, 0.6], [3300, 8, 0.25]] // "ha"
        : [[450, 6, 1], [2800, 8, 0.7], [3700, 8, 0.25]]; // "hee"
      let f = rnd(380, 460);
      let tt = t;
      let lvl = 0.5;
      for (let i = 0, n = ri(5, 8); i < n; i++) {
        const dur = rnd(0.08, 0.11);
        vox(ctx, dest, tt, { dur, f0: [f, f * 1.06, f * 0.92], amp: [0, 1, 0.7, 0], formants: vowel, breath: 0.5, vib: { rate: 9, cents: 25 }, level: lvl });
        tt += dur + rnd(0.035, 0.06) + i * 0.006;
        f *= rnd(0.95, 0.99);
        lvl *= 0.9;
      }
      return tt - t + 0.3;
    }
    case 'baby_cry': {
      let tt = t;
      // Two short, quiet wails (was three long ones)
      for (let i = 0; i < 2; i++) {
        const dur = rnd(0.45, 0.65);
        const p = rnd(0.8, 0.9);
        vox(ctx, dest, tt, {
          dur,
          f0: [400, 470, 505, 495, 475, 440, 380].map((x) => x * p),
          amp: [0, 0.7, 1, 1, 0.9, 0.8, 0.5, 0],
          formants: [[1100, 5, 1], [1900, 6, 0.5], [3500, 6, 0.2]],
          vib: { rate: 6, cents: 35 },
          breath: 0.15,
          level: 0.22,
        });
        tt += dur;
        // gasp
        noiseHit(ctx, dest, tt + 0.08, { type: 'bandpass', freq: 2200, q: 2, gain: 0.08, attack: 0.08, decay: 0.15 });
        tt += rnd(0.2, 0.3);
      }
      return tt - t + 0.5;
    }
    case 'trolley': {
      let tt = t;
      for (let i = 0, n = ri(1, 3); i < n; i++) {
        const dur = rnd(0.15, 0.4);
        squeak(ctx, dest, tt, dur, 0.18);
        tt += dur + rnd(0.08, 0.25);
      }
      noiseHit(ctx, dest, t, { kind: 'brown', type: 'lowpass', freq: 300, gain: 0.2, attack: 0.1, decay: tt - t });
      return tt - t + 0.3;
    }
  }
}

// ---------------------------------------------------------------- moving loops

const cents = (ratio: number): number => 1200 * Math.log2(Math.max(0.25, Math.min(4, ratio)));

/** Small ride-on mower: 2-stroke-ish putter whose revs rise when it moves. */
class Mower extends LoopBase {
  private fire: OscillatorNode;
  private sub: OscillatorNode;
  private speed = 0;
  private doppler = 1;
  private nextMod = 0;
  constructor(ctx: BaseAudioContext, dest: AudioNode) {
    super(ctx, dest, 0.35, 1.5); // half as loud as before
    this.fire = this.run(ctx.createOscillator());
    this.fire.type = 'sawtooth';
    this.fire.frequency.value = 28;
    this.fire.connect(filter(ctx, 'lowpass', 700, 4)).connect(gain(ctx, 0.35)).connect(this.out);
    this.sub = this.run(ctx.createOscillator());
    this.sub.type = 'square';
    this.sub.frequency.value = 14;
    this.sub.connect(filter(ctx, 'lowpass', 200)).connect(gain(ctx, 0.2)).connect(this.out);
    // exhaust noise amplitude-modulated by the firing
    const n = this.run(noise(ctx), true);
    const am = gain(ctx, 0.12);
    n.connect(filter(ctx, 'bandpass', 900, 1.2)).connect(am).connect(this.out);
    this.fire.connect(gain(ctx, 0.25)).connect(am.gain);
    // blade whine
    const blade = this.run(ctx.createOscillator());
    blade.frequency.value = 190;
    blade.connect(gain(ctx, 0.025)).connect(this.out);
  }
  tick(now: number): void {
    if (this.stopped || now < this.nextMod) return;
    const base = (this.speed > 0.2 ? 36 : 27) * rnd(0.94, 1.06) * this.doppler;
    this.fire.frequency.setTargetAtTime(base, now, 0.12);
    this.sub.frequency.setTargetAtTime(base / 2, now, 0.12);
    this.nextMod = now + rnd(0.15, 0.4);
  }
  setMotion(speed: number, doppler: number): void {
    this.speed = speed;
    this.doppler = doppler;
  }
}

/** Light sci-fi whirr with a slow pitch wobble; pitch also follows doppler. */
class Ufo extends LoopBase {
  private oscs: OscillatorNode[] = [];
  private wob: OscillatorNode;
  private nextMod = 0;
  constructor(ctx: BaseAudioContext, dest: AudioNode) {
    super(ctx, dest, 0.22, 2);
    const am = gain(ctx, 0.7);
    am.connect(this.out);
    const pitchLfo = gain(ctx, 45);
    this.wob = this.run(ctx.createOscillator());
    this.wob.frequency.value = 0.25;
    this.wob.connect(pitchLfo);
    for (const [type, f, g] of [['sine', 330, 0.4], ['sine', 332.5, 0.4], ['triangle', 661, 0.15]] as const) {
      const o = this.run(ctx.createOscillator());
      o.type = type;
      o.frequency.value = f;
      pitchLfo.connect(o.detune);
      o.connect(gain(ctx, g)).connect(am);
      this.oscs.push(o);
    }
    // whirring amplitude flutter
    const whirr = this.run(ctx.createOscillator());
    whirr.frequency.value = 6.5;
    whirr.connect(gain(ctx, 0.3)).connect(am.gain);
    // airy swish
    const n = this.run(noise(ctx), true);
    const sg = gain(ctx, 0.03);
    n.connect(filter(ctx, 'highpass', 4000)).connect(sg).connect(this.out);
  }
  tick(now: number): void {
    if (this.stopped || now < this.nextMod) return;
    this.wob.frequency.setTargetAtTime(rnd(0.15, 0.6), now, 1);
    this.nextMod = now + rnd(2, 5);
  }
  setMotion(_speed: number, doppler: number): void {
    const now = this.ctx.currentTime;
    for (const o of this.oscs) o.detune.setTargetAtTime(cents(doppler), now, 0.15);
  }
}

/** Cleaning trolley: wheel rumble and intermittent squeaks, only while moving. */
class TrolleySqueak extends LoopBase {
  private rumble: GainNode;
  private speed = 0;
  private next = 0;
  constructor(ctx: BaseAudioContext, dest: AudioNode) {
    super(ctx, dest, 0.8, 0.3);
    const n = this.run(noise(ctx, 'brown'), true);
    this.rumble = gain(ctx, 0);
    n.connect(filter(ctx, 'lowpass', 260)).connect(this.rumble).connect(this.out);
  }
  tick(now: number): void {
    if (this.stopped || this.speed < 0.15 || now < this.next) return;
    const dur = rnd(0.12, 0.35);
    squeak(this.ctx, this.out, now + 0.02, dur, rnd(0.08, 0.18));
    if (chance(0.25)) noiseHit(this.ctx, this.out, now + 0.02, { type: 'bandpass', freq: pick([1800, 2600]), q: 4, gain: 0.08, decay: 0.03 });
    this.next = now + dur + rnd(0.3, 1.3) / Math.min(2, Math.max(0.5, this.speed));
  }
  setMotion(speed: number): void {
    this.speed = speed;
    this.rumble.gain.setTargetAtTime(Math.min(0.35, speed * 0.2), this.ctx.currentTime, 0.1);
  }
}

const MOVING: readonly string[] = ['mower', 'ufo', 'trolley_squeak'];

/** Any emitter loop (static SoundEntity sounds or the moving ones). */
export function createAnyEmitterLoop(ctx: BaseAudioContext, dest: AudioNode, sound: EmitterSound): Loop {
  if (!MOVING.includes(sound)) return createEmitterLoop(ctx, dest, sound as SoundEntity['sound']);
  switch (sound as MovingSound) {
    case 'mower':
      return new Mower(ctx, dest);
    case 'ufo':
      return new Ufo(ctx, dest);
    case 'trolley_squeak':
      return new TrolleySqueak(ctx, dest);
  }
}
