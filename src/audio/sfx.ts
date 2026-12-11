// Synthesised sound effects: footsteps, one-shots, looping positional emitters
// and ambience beds. Everything is built from noise, oscillators and filters.

import type { SoundEntity } from '../shared/level';
import type { FootSurface } from '../shared/materials';
import { chance, cleanup, filter, gain, mtof, noise, noiseHit, pick, ri, rnd, toneHit } from './util';

export type BaseSfxName =
  | 'door_open' | 'door_close' | 'door_locked' | 'unlock' | 'switch'
  | 'paper' | 'pickup' | 'inventory' | 'gate_rattle' | 'bell';

// ---------------------------------------------------------------- building blocks

/** Stick-slip creak: a low-rate sawtooth "impulse train" through resonant bandpasses. */
export function creak(ctx: BaseAudioContext, dest: AudioNode, t: number, dur: number, pitch = 1, level = 0.5): number {
  const osc = ctx.createOscillator();
  osc.type = 'sawtooth';
  const n = 24;
  const curve = new Float32Array(n);
  let r = rnd(30, 45);
  for (let i = 0; i < n; i++) {
    r = Math.max(14, Math.min(90, r + rnd(-12, 14)));
    curve[i] = r * pitch;
  }
  osc.frequency.setValueCurveAtTime(curve, t, dur);
  const b1 = filter(ctx, 'bandpass', 650 * pitch, 9);
  const b2 = filter(ctx, 'bandpass', 1450 * pitch, 11);
  const b3 = filter(ctx, 'bandpass', 2900 * pitch, 6);
  const g = gain(ctx, 0);
  // jittery amplitude: the wood grabs and lets go
  const amp = new Float32Array(n);
  for (let i = 0; i < n; i++) amp[i] = level * Math.sin((Math.PI * (i + 0.5)) / n) * rnd(0.35, 1);
  g.gain.setValueCurveAtTime(amp, t, dur);
  osc.connect(b1).connect(g);
  osc.connect(b2).connect(g);
  osc.connect(b3).connect(g);
  g.connect(dest);
  osc.start(t);
  osc.stop(t + dur + 0.05);
  cleanup(osc, osc, b1, b2, b3, g);
  return t + dur;
}

/** Inharmonic metallic ring (sum of decaying sines). */
export function metal(ctx: BaseAudioContext, dest: AudioNode, t: number, base: number, ratios: number[], level: number, decay: number): void {
  ratios.forEach((r, i) => toneHit(ctx, dest, t, { freq: base * r, gain: level / (1 + i * 0.6), decay: decay / (1 + i * 0.35) }));
}

/** A small click: high transient plus a tiny body. */
export function click(ctx: BaseAudioContext, dest: AudioNode, t: number, freq: number, level: number): void {
  noiseHit(ctx, dest, t, { type: 'highpass', freq: freq * 2, gain: level, decay: 0.008 });
  noiseHit(ctx, dest, t, { type: 'bandpass', freq, q: 3, gain: level * 0.7, decay: 0.025 });
}

// ---------------------------------------------------------------- footsteps

/** Overall footstep level relative to other sfx (kept deliberately light). */
const FOOT_LEVEL = 0.45;
/** Per-surface trims so soft and hard surfaces end up at similar loudness. */
const SURFACE_TRIM: Record<FootSurface, number> = { carpet: 3, hard: 1.3, tile: 1.15, wood: 3, grass: 1, gravel: 3, tarmac: 3 };

/** Light, short "pitter-patter" steps: mostly high-frequency taps, very little thud. */
export function footstep(ctx: BaseAudioContext, dest: AudioNode, surface: FootSurface, running: boolean): void {
  const t = ctx.currentTime + 0.005;
  const p = rnd(0.92, 1.12) * (running ? 1.08 : 1);
  const v = rnd(0.7, 1) * (running ? 1.25 : 1) * FOOT_LEVEL * SURFACE_TRIM[surface];
  const d = running ? 0.75 : 1; // runs are snappier
  switch (surface) {
    case 'carpet': // soft pat
      noiseHit(ctx, dest, t, { type: 'lowpass', freq: 900 * p, gain: 0.45 * v, attack: 0.004, decay: 0.045 * d });
      noiseHit(ctx, dest, t, { type: 'bandpass', freq: 2200 * p, q: 1, gain: 0.05 * v, attack: 0.006, decay: 0.03 });
      break;
    case 'hard': {
      // crisp tap with a faint echo off the hard surfaces
      const tap = (dt: number, g: number) => {
        noiseHit(ctx, dest, t + dt, { type: 'highpass', freq: 3500 * p, gain: 0.35 * v * g, decay: 0.015 });
        noiseHit(ctx, dest, t + dt, { type: 'bandpass', freq: 4200 * p, q: 5, gain: 0.25 * v * g, decay: 0.04 });
      };
      toneHit(ctx, dest, t, { freq: 260 * p, freqEnd: 180, gain: 0.06 * v, decay: 0.025 });
      tap(0, 1);
      tap(0.07, 0.18);
      tap(0.14, 0.06);
      break;
    }
    case 'tile':
      noiseHit(ctx, dest, t, { type: 'highpass', freq: 4000 * p, gain: 0.3 * v, decay: 0.012 });
      noiseHit(ctx, dest, t, { type: 'bandpass', freq: 5200 * p, q: 8, gain: 0.3 * v, decay: 0.05 });
      break;
    case 'wood':
      noiseHit(ctx, dest, t, { type: 'bandpass', freq: 900 * p, q: 1.5, gain: 0.35 * v, decay: 0.04 * d });
      noiseHit(ctx, dest, t, { type: 'bandpass', freq: 2600 * p, q: 3, gain: 0.1 * v, decay: 0.02 });
      toneHit(ctx, dest, t, { freq: 180 * p, freqEnd: 130, gain: 0.1 * v, decay: 0.03 });
      if (chance(running ? 0.05 : 0.12)) creak(ctx, dest, t + 0.02, rnd(0.1, 0.22), rnd(0.9, 1.4), 0.06 * v);
      break;
    case 'grass':
      noiseHit(ctx, dest, t, { type: 'bandpass', freq: 4500 * p, q: 0.9, gain: 0.25 * v, attack: 0.012, decay: 0.07 * d });
      noiseHit(ctx, dest, t, { type: 'bandpass', freq: 7000 * p, q: 1, gain: 0.08 * v, attack: 0.01, decay: 0.05 });
      break;
    case 'gravel': {
      const spread = 0.07 * d;
      for (let i = 0, n = ri(6, 10); i < n; i++) {
        noiseHit(ctx, dest, t + Math.pow(Math.random(), 1.6) * spread, {
          type: 'bandpass', freq: rnd(2000, 5000) * p, q: 2.5, gain: rnd(0.06, 0.16) * v, decay: rnd(0.006, 0.018),
        });
      }
      break;
    }
    case 'tarmac':
      noiseHit(ctx, dest, t, { type: 'bandpass', freq: 1800 * p, q: 1, gain: 0.3 * v, attack: 0.003, decay: 0.035 });
      noiseHit(ctx, dest, t + 0.015, { type: 'bandpass', freq: 3500 * p, q: 0.7, gain: (running ? 0.12 : 0.06) * v, attack: 0.01, decay: 0.04 });
      break;
  }
}

// ---------------------------------------------------------------- one-shots

/** Play a named effect into `dest`. Returns its approximate duration (s). */
export function playSfx(ctx: BaseAudioContext, dest: AudioNode, name: BaseSfxName): number {
  const t = ctx.currentTime + 0.01;
  switch (name) {
    case 'door_open': {
      click(ctx, dest, t, 1800, 0.25); // latch
      toneHit(ctx, dest, t + 0.02, { freq: 140, freqEnd: 110, gain: 0.12, decay: 0.06 });
      const dur = rnd(0.9, 1.4);
      creak(ctx, dest, t + 0.12, dur, rnd(0.85, 1.15), 0.45);
      noiseHit(ctx, dest, t + 0.1, { kind: 'pink', type: 'lowpass', freq: 400, gain: 0.08, attack: 0.4, decay: 0.7 }); // air
      return dur + 0.3;
    }
    case 'door_close':
      toneHit(ctx, dest, t, { freq: 75, freqEnd: 42, gain: 0.5, decay: 0.35 });
      noiseHit(ctx, dest, t, { kind: 'brown', type: 'lowpass', freq: 500, gain: 0.4, decay: 0.22 });
      noiseHit(ctx, dest, t, { type: 'bandpass', freq: 900, q: 1.5, gain: 0.2, decay: 0.08 });
      click(ctx, dest, t + 0.045, 2200, 0.3); // latch catches
      metal(ctx, dest, t + 0.045, 1900, [1, 1.53, 2.4], 0.025, 0.12);
      return 0.6;
    case 'door_locked': {
      toneHit(ctx, dest, t, { freq: 160, freqEnd: 120, gain: 0.2, decay: 0.06 }); // handle bottoms out
      let tt = t;
      for (let i = 0, n = ri(3, 4); i < n; i++) {
        const g = 1 - i * 0.18;
        noiseHit(ctx, dest, tt, { type: 'bandpass', freq: rnd(2400, 3200), q: 4, gain: 0.35 * g, decay: 0.03 });
        metal(ctx, dest, tt, rnd(1600, 1800), [1, 1.56], 0.05 * g, 0.06);
        toneHit(ctx, dest, tt, { freq: rnd(140, 180), gain: 0.12 * g, decay: 0.04 });
        tt += rnd(0.06, 0.1);
      }
      return tt - t + 0.2;
    }
    case 'unlock':
      click(ctx, dest, t, 2600, 0.2); // key in
      for (let i = 0; i < 3; i++) click(ctx, dest, t + 0.08 + i * 0.035, 3800, 0.06); // ratchet
      noiseHit(ctx, dest, t + 0.22, { type: 'bandpass', freq: 1500, q: 2, gain: 0.5, decay: 0.05 }); // bolt clack
      toneHit(ctx, dest, t + 0.22, { freq: 900, freqEnd: 650, gain: 0.15, decay: 0.06 });
      metal(ctx, dest, t + 0.22, 3100, [1, 1.41, 2.2], 0.035, 0.18);
      return 0.5;
    case 'switch':
      noiseHit(ctx, dest, t, { type: 'highpass', freq: 3000, gain: 0.45, decay: 0.006 });
      toneHit(ctx, dest, t, { freq: 1050, gain: 0.08, decay: 0.02 });
      noiseHit(ctx, dest, t, { type: 'bandpass', freq: 480, q: 2, gain: 0.3, decay: 0.035 });
      return 0.1;
    case 'paper': {
      const dur = rnd(0.35, 0.55);
      for (let i = 0, n = ri(7, 12); i < n; i++) {
        noiseHit(ctx, dest, t + rnd(0, dur), {
          type: 'bandpass', freq: rnd(2500, 6500), q: rnd(0.8, 2), gain: rnd(0.05, 0.2), attack: rnd(0.004, 0.02), decay: rnd(0.025, 0.09),
        });
      }
      noiseHit(ctx, dest, t, { type: 'highpass', freq: 4000, gain: 0.05, attack: 0.1, decay: dur });
      return dur + 0.1;
    }
    case 'pickup':
      noiseHit(ctx, dest, t, { type: 'lowpass', freq: 900, gain: 0.3, attack: 0.008, decay: 0.08 });
      toneHit(ctx, dest, t, { freq: 230, freqEnd: 180, gain: 0.14, decay: 0.08 });
      noiseHit(ctx, dest, t + 0.05, { type: 'bandpass', freq: 2200, q: 0.8, gain: 0.06, attack: 0.05, decay: 0.15 });
      return 0.3;
    case 'inventory':
      noiseHit(ctx, dest, t, { type: 'highpass', freq: 5000, gain: 0.05, decay: 0.005 });
      toneHit(ctx, dest, t, { freq: 1500, gain: 0.07, decay: 0.03 });
      toneHit(ctx, dest, t + 0.035, { freq: 1000, gain: 0.05, decay: 0.04 });
      return 0.1;
    case 'gate_rattle': {
      toneHit(ctx, dest, t, { freq: 60, freqEnd: 45, gain: 0.5, decay: 0.3 });
      const IRON = [1, 1.47, 2.09, 2.56, 3.3];
      let tt = t;
      for (let i = 0, n = ri(3, 5); i < n; i++) {
        const g = 1 - i * 0.15;
        metal(ctx, dest, tt, rnd(170, 260), IRON, 0.07 * g, rnd(0.4, 0.8));
        noiseHit(ctx, dest, tt, { type: 'bandpass', freq: 1500, q: 1, gain: 0.25 * g, decay: 0.08 });
        tt += rnd(0.12, 0.25);
      }
      // loose chain / bolts
      for (let i = 0; i < 14; i++) {
        noiseHit(ctx, dest, t + rnd(0, tt - t + 0.2), { type: 'bandpass', freq: rnd(2500, 5000), q: 5, gain: rnd(0.04, 0.12), decay: 0.03 });
      }
      return tt - t + 0.9;
    }
    case 'bell': {
      const f = 2250 * rnd(0.99, 1.01);
      noiseHit(ctx, dest, t, { type: 'highpass', freq: 5000, gain: 0.15, decay: 0.006 });
      const parts: [number, number, number][] = [[1, 0.22, 2.6], [1.0035, 0.18, 2.6], [2.32, 0.1, 1.2], [4.25, 0.05, 0.6], [6.63, 0.025, 0.3]];
      for (const [r, g, d] of parts) toneHit(ctx, dest, t, { freq: f * r, gain: g, decay: d });
      return 3;
    }
  }
}

// ---------------------------------------------------------------- loops

/** A running loop (emitter or ambience bed). tick() is called ~20x per second. */
export interface Loop {
  tick(now: number): void;
  stop(fade?: number): void;
  /** Moving emitters: speed in m/s and a doppler pitch ratio (1 = none). */
  setMotion?(speed: number, doppler: number): void;
}

export abstract class LoopBase implements Loop {
  protected out: GainNode;
  protected sources: AudioScheduledSourceNode[] = [];
  protected stopped = false;

  constructor(protected ctx: BaseAudioContext, dest: AudioNode, level: number, fadeIn = 1) {
    this.out = gain(ctx, 0);
    this.out.connect(dest);
    const now = ctx.currentTime;
    this.out.gain.setValueAtTime(0, now);
    this.out.gain.linearRampToValueAtTime(level, now + fadeIn);
  }

  tick(_now: number): void {}

  stop(fade = 1): void {
    if (this.stopped) return;
    this.stopped = true;
    const now = this.ctx.currentTime;
    const g = this.out.gain;
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    g.linearRampToValueAtTime(0, now + fade);
    setTimeout(() => {
      for (const s of this.sources) {
        try {
          s.stop();
        } catch {
          /* ignore */
        }
      }
      this.out.disconnect();
    }, (fade + 0.2) * 1000);
  }

  /** Start and remember a continuous source. */
  protected run<T extends AudioScheduledSourceNode>(src: T, offset = false): T {
    if (offset && src instanceof AudioBufferSourceNode) src.start(0, Math.random() * 1.9);
    else src.start();
    this.sources.push(src);
    return src;
  }
}

/** Events at (roughly) regular intervals with lookahead. */
export abstract class EventLoop extends LoopBase {
  protected next: number;
  constructor(ctx: BaseAudioContext, dest: AudioNode, level: number, firstIn = 0.2) {
    super(ctx, dest, level, 0.3);
    this.next = ctx.currentTime + firstIn;
  }
  tick(now: number): void {
    if (this.stopped) return;
    if (this.next < now - 1) this.next = now + 0.05;
    while (this.next < now + 0.2) this.next += this.event(this.next);
  }
  /** Schedule an event at t; return the delay until the next one. */
  protected abstract event(t: number): number;
}

class Drip extends EventLoop {
  private period = rnd(1.1, 2.2);
  protected event(t: number): number {
    const f = rnd(900, 1400);
    toneHit(this.ctx, this.out, t, { freq: f, freqEnd: f * rnd(1.6, 2.2), sweep: 0.03, gain: 0.35, decay: 0.07 });
    noiseHit(this.ctx, this.out, t, { type: 'highpass', freq: 3000, gain: 0.06, decay: 0.01 });
    if (chance(0.15)) toneHit(this.ctx, this.out, t + 0.12, { freq: f * 1.3, freqEnd: f * 2.4, sweep: 0.025, gain: 0.12, decay: 0.05 });
    return this.period * rnd(0.85, 1.15);
  }
}

class Clock extends EventLoop {
  private tock = false;
  protected event(t: number): number {
    this.tock = !this.tock;
    noiseHit(this.ctx, this.out, t, { type: 'bandpass', freq: this.tock ? 2600 : 3300, q: 4, gain: 1.0, decay: 0.035 });
    toneHit(this.ctx, this.out, t, { freq: this.tock ? 900 : 1150, gain: 0.12, decay: 0.03 });
    return 1;
  }
}

class Hum extends LoopBase {
  constructor(ctx: BaseAudioContext, dest: AudioNode) {
    super(ctx, dest, 0.5, 1.5);
    const saw = this.run(ctx.createOscillator());
    saw.type = 'sawtooth';
    saw.frequency.value = 50;
    const lp = filter(ctx, 'lowpass', 320, 2);
    saw.connect(lp).connect(gain(ctx, 0.12)).connect(this.out);
    const sine = this.run(ctx.createOscillator());
    sine.frequency.value = 100;
    sine.connect(gain(ctx, 0.08)).connect(this.out);
    const buzz = this.run(ctx.createOscillator());
    buzz.type = 'square';
    buzz.frequency.value = 100;
    buzz.connect(filter(ctx, 'bandpass', 2200, 1)).connect(gain(ctx, 0.012)).connect(this.out);
    // slow wobble
    const lfo = this.run(ctx.createOscillator());
    lfo.frequency.value = 0.23;
    const depth = gain(ctx, 0.08);
    lfo.connect(depth).connect(this.out.gain);
  }
}

class Fountain extends LoopBase {
  private band: BiquadFilterNode;
  private bg: GainNode;
  private nextMod = 0;
  constructor(ctx: BaseAudioContext, dest: AudioNode) {
    super(ctx, dest, 0.6, 1.5);
    const a = this.run(noise(ctx, 'pink'), true);
    a.connect(filter(ctx, 'highpass', 250)).connect(filter(ctx, 'lowpass', 3200)).connect(gain(ctx, 0.5)).connect(this.out);
    const b = this.run(noise(ctx, 'white'), true);
    this.band = filter(ctx, 'bandpass', 1500, 1.2);
    this.bg = gain(ctx, 0.1);
    b.connect(this.band).connect(this.bg).connect(this.out);
  }
  tick(now: number): void {
    if (this.stopped || now < this.nextMod) return;
    this.bg.gain.setTargetAtTime(rnd(0.03, 0.22), now, 0.04);
    this.band.frequency.setTargetAtTime(rnd(900, 2800), now, 0.06);
    this.nextMod = now + rnd(0.05, 0.15);
  }
}

/** Static on a badly tuned radio with a faint, original dance tune underneath. */
class Radio extends LoopBase {
  private stat: GainNode;
  private tune: GainNode;
  private nextNote: number;
  private i = 0;
  private nextMod = 0;
  // [midi note or 0 = rest, beats]
  private static TUNE: [number, number][] = [
    [76, 1], [79, 0.5], [76, 0.5], [74, 1], [72, 1], [69, 2], [72, 1], [74, 1],
    [76, 1.5], [74, 0.5], [72, 1], [69, 1], [67, 3], [0, 1],
    [69, 1], [72, 0.5], [69, 0.5], [67, 1], [65, 1], [64, 2], [67, 1], [69, 1],
    [71, 1.5], [72, 0.5], [74, 1], [71, 1], [72, 3], [0, 1],
  ];
  constructor(ctx: BaseAudioContext, dest: AudioNode) {
    super(ctx, dest, 1, 1);
    const n = this.run(noise(ctx, 'white'), true);
    this.stat = gain(ctx, 0.08);
    n.connect(filter(ctx, 'bandpass', 2200, 0.6)).connect(this.stat).connect(this.out);
    this.tune = gain(ctx, 0.5);
    this.tune.connect(filter(ctx, 'bandpass', 1100, 0.8)).connect(this.out);
    this.nextNote = ctx.currentTime + 0.3;
  }
  tick(now: number): void {
    if (this.stopped) return;
    if (now > this.nextMod) {
      // reception drifts in and out
      const s = rnd(0.03, 0.14);
      this.stat.gain.setTargetAtTime(s, now, 0.3);
      this.tune.gain.setTargetAtTime(Math.max(0.05, 0.6 - s * 3.5), now, 0.4);
      if (chance(0.3)) noiseHit(this.ctx, this.out, now + 0.05, { type: 'highpass', freq: 2000, gain: rnd(0.05, 0.2), decay: 0.01 });
      this.nextMod = now + rnd(0.3, 1.2);
    }
    if (this.nextNote < now - 1) this.nextNote = now + 0.1;
    const spb = 60 / 96;
    while (this.nextNote < now + 0.2) {
      const [n, b] = Radio.TUNE[this.i++ % Radio.TUNE.length];
      if (n) {
        const t = this.nextNote;
        const dur = b * spb * 0.9;
        for (const [type, g, det] of [['triangle', 0.35, 0], ['square', 0.08, 6]] as const) {
          const o = this.ctx.createOscillator();
          o.type = type;
          o.frequency.value = mtof(n);
          o.detune.value = det;
          const e = gain(this.ctx, 0);
          e.gain.setValueAtTime(0, t);
          e.gain.linearRampToValueAtTime(g, t + 0.02);
          e.gain.setTargetAtTime(g * 0.5, t + 0.02, 0.2);
          e.gain.setTargetAtTime(0, t + dur, 0.05);
          o.connect(e).connect(this.tune);
          o.start(t);
          o.stop(t + dur + 0.3);
          cleanup(o, o, e);
        }
      }
      this.nextNote += b * spb;
    }
  }
}

/** Gusting filtered noise; `whistle` adds a thin resonant tone (window cracks). */
class Wind extends LoopBase {
  private band: BiquadFilterNode;
  private g1: GainNode;
  private g2: GainNode;
  private wh?: { f: BiquadFilterNode; g: GainNode };
  private nextGust = 0;
  constructor(ctx: BaseAudioContext, dest: AudioNode, level: number, whistle: boolean) {
    super(ctx, dest, level, 2);
    const a = this.run(noise(ctx, 'pink'), true);
    this.band = filter(ctx, 'bandpass', 500, 0.8);
    this.g1 = gain(ctx, 0.2);
    a.connect(this.band).connect(this.g1).connect(this.out);
    const b = this.run(noise(ctx, 'brown'), true);
    this.g2 = gain(ctx, 0.2);
    b.connect(filter(ctx, 'lowpass', 220)).connect(this.g2).connect(this.out);
    if (whistle) {
      const f = filter(ctx, 'bandpass', 1100, 14);
      const g = gain(ctx, 0.15);
      a.connect(f).connect(g).connect(this.out);
      this.wh = { f, g };
    }
  }
  tick(now: number): void {
    if (this.stopped || now < this.nextGust) return;
    const gust = chance(0.25) ? rnd(1.3, 2) : 1;
    this.g1.gain.setTargetAtTime(rnd(0.06, 0.25) * gust, now, rnd(0.5, 1.2));
    this.band.frequency.setTargetAtTime(rnd(300, 800) * gust, now, 1);
    this.g2.gain.setTargetAtTime(rnd(0.1, 0.35) * gust, now, 1.2);
    if (this.wh) {
      this.wh.f.frequency.setTargetAtTime(rnd(800, 1600) * gust, now, 0.8);
      this.wh.g.gain.setTargetAtTime(rnd(0, 0.25) * gust, now, 0.6);
    }
    this.nextGust = now + rnd(0.8, 2.8);
  }
}

/** Create a looping emitter for a SoundEntity sound. */
export function createEmitterLoop(ctx: BaseAudioContext, dest: AudioNode, sound: SoundEntity['sound']): Loop {
  switch (sound) {
    case 'drip':
      return new Drip(ctx, dest, 0.8, rnd(0, 1));
    case 'clock':
      return new Clock(ctx, dest, 0.6, rnd(0, 1));
    case 'hum':
      return new Hum(ctx, dest);
    case 'fountain':
      return new Fountain(ctx, dest);
    case 'radio':
      return new Radio(ctx, dest);
    case 'wind':
      return new Wind(ctx, dest, 0.8, true);
  }
}

// ---------------------------------------------------------------- ambience beds

class IndoorBed extends LoopBase {
  private nextCreak: number;
  constructor(ctx: BaseAudioContext, dest: AudioNode) {
    super(ctx, dest, 1, 2.5);
    const n = this.run(noise(ctx, 'brown'), true);
    n.connect(filter(ctx, 'lowpass', 180)).connect(gain(ctx, 0.1)).connect(this.out);
    const h = this.run(ctx.createOscillator());
    h.frequency.value = 50;
    h.connect(gain(ctx, 0.006)).connect(this.out);
    const h2 = this.run(ctx.createOscillator());
    h2.frequency.value = 100;
    h2.connect(gain(ctx, 0.003)).connect(this.out);
    this.nextCreak = ctx.currentTime + rnd(15, 40);
  }
  tick(now: number): void {
    if (this.stopped || now < this.nextCreak) return;
    // the old building settling somewhere far away
    const lp = filter(this.ctx, 'lowpass', 900);
    lp.connect(this.out);
    const end = creak(this.ctx, lp, now + 0.05, rnd(0.3, 0.8), rnd(0.6, 0.9), 0.05);
    setTimeout(() => lp.disconnect(), (end - now + 0.5) * 1000);
    this.nextCreak = now + rnd(20, 60);
  }
}

class GardenBed extends Wind {
  private nextBird: number;
  constructor(ctx: BaseAudioContext, dest: AudioNode) {
    super(ctx, dest, 0.5, false);
    this.nextBird = ctx.currentTime + rnd(2, 6);
  }
  tick(now: number): void {
    super.tick(now);
    if (this.stopped || now < this.nextBird) return;
    this.bird(now + 0.05);
    this.nextBird = now + rnd(4, 14);
  }
  private bird(t: number): void {
    const ctx = this.ctx;
    const pan = ctx.createStereoPanner();
    pan.pan.value = rnd(-0.85, 0.85);
    const g = gain(ctx, rnd(0.25, 0.6));
    g.connect(pan).connect(this.out);
    let tt = t;
    const f0 = rnd(2600, 4600);
    if (chance(0.35)) {
      // trill
      for (let i = 0, n = ri(8, 14); i < n; i++, tt += 0.028) toneHit(ctx, g, tt, { freq: f0 * 1.1, freqEnd: f0 * 0.9, sweep: 0.02, gain: 0.04, attack: 0.003, decay: 0.02 });
    } else {
      // a few chirps
      for (let i = 0, n = ri(2, 5); i < n; i++) {
        const f = f0 * rnd(0.85, 1.15);
        const len = rnd(0.05, 0.12);
        toneHit(ctx, g, tt, { freq: f, freqEnd: f * pick([0.6, 0.8, 1.3, 1.5]), sweep: len, gain: 0.05, attack: 0.01, decay: len });
        tt += len + rnd(0.06, 0.16);
      }
    }
    setTimeout(() => pan.disconnect(), (tt - t + 1) * 1000);
  }
}

class NightBed extends Wind {
  private crickets: { f: number; pan: StereoPannerNode; period: number; next: number; pulses: number }[] = [];
  constructor(ctx: BaseAudioContext, dest: AudioNode) {
    super(ctx, dest, 0.3, false);
    for (let i = 0; i < 3; i++) {
      const pan = ctx.createStereoPanner();
      pan.pan.value = rnd(-0.9, 0.9);
      pan.connect(this.out);
      this.crickets.push({ f: rnd(4200, 5200), pan, period: rnd(0.5, 0.9), next: ctx.currentTime + rnd(0, 2), pulses: ri(2, 4) });
    }
  }
  tick(now: number): void {
    super.tick(now);
    if (this.stopped) return;
    for (const c of this.crickets) {
      if (c.next < now - 1) c.next = now + 0.1;
      while (c.next < now + 0.2) {
        for (let p = 0; p < c.pulses; p++) {
          toneHit(this.ctx, c.pan, c.next + p * 0.032, { freq: c.f, gain: 0.03, attack: 0.004, decay: 0.022 });
        }
        // occasionally fall silent for a while
        c.next += chance(0.04) ? rnd(3, 8) : c.period * rnd(0.95, 1.05);
      }
    }
  }
  stop(fade = 1): void {
    super.stop(fade);
    setTimeout(() => this.crickets.forEach((c) => c.pan.disconnect()), (fade + 0.5) * 1000);
  }
}

export function createAmbience(ctx: BaseAudioContext, dest: AudioNode, kind: 'indoor' | 'wind' | 'garden' | 'night'): Loop {
  switch (kind) {
    case 'indoor':
      return new IndoorBed(ctx, dest);
    case 'wind':
      return new Wind(ctx, dest, 1, true);
    case 'garden':
      return new GardenBed(ctx, dest);
    case 'night':
      return new NightBed(ctx, dest);
  }
}
