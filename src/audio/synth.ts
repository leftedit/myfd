// A small General-MIDI-ish polyphonic synth built from Web Audio primitives.
// 16 channels; GM program numbers map onto ~16 patch families. Channel 10
// (index 9) is a synthesised drum kit (program 40 = brush kit, GS-style).
//
// Output: `out` (dry) and `wetOut` (per-channel CC91 reverb send). The owner
// connects these to the mix.

import { filter, gain, mtof, noiseHit, toneHit } from './util';

// ---------------------------------------------------------------- waves

/** Harmonic amplitude tables for custom PeriodicWaves. */
const HARMONICS: Record<string, number[]> = {
  piano: [1, 0.55, 0.32, 0.22, 0.13, 0.09, 0.06, 0.04, 0.025, 0.02, 0.012, 0.01],
  epiano: [1, 0.16, 0.05, 0.02],
  organ: [1, 0.8, 0.55, 0.45, 0, 0.28, 0, 0.22],
  guitar: [1, 0.7, 0.45, 0.33, 0.2, 0.15, 0.1, 0.07, 0.05, 0.03],
  reed: [1, 0.02, 0.48, 0.02, 0.26, 0.01, 0.15, 0, 0.08, 0, 0.05],
  brass: [1, 0.85, 0.68, 0.52, 0.4, 0.3, 0.22, 0.16, 0.12, 0.09, 0.07, 0.05],
  choir: [1, 0.55, 0.35, 0.55, 0.28, 0.12, 0.14, 0.05],
  flute: [1, 0.22, 0.07, 0.03],
};
type WaveName = keyof typeof HARMONICS;

const waveCache = new WeakMap<BaseAudioContext, Map<string, PeriodicWave>>();
function periodicWave(ctx: BaseAudioContext, name: WaveName): PeriodicWave {
  let m = waveCache.get(ctx);
  if (!m) waveCache.set(ctx, (m = new Map()));
  let w = m.get(name);
  if (!w) {
    const h = HARMONICS[name];
    const real = new Float32Array(h.length + 1);
    const imag = new Float32Array(h.length + 1);
    h.forEach((a, i) => (imag[i + 1] = a));
    w = ctx.createPeriodicWave(real, imag);
    m.set(name, w);
  }
  return w;
}

// ---------------------------------------------------------------- patches

interface OscDef {
  wave: OscillatorType | WaveName;
  ratio?: number; // frequency multiplier (may be inharmonic)
  detune?: number; // cents
  gain: number;
  decay?: number; // this partial dies away independently (seconds to ~5%)
  noVib?: boolean;
}

interface Patch {
  osc: OscDef[];
  /** Attack transient (hammer, pluck, breath). */
  noise?: { gain: number; decay: number; freq: number; q?: number };
  /** cutoff = base + f * key; with env, starts at cutoff*env and settles over envDecay. */
  filter: { type: BiquadFilterType; key: number; base: number; q: number; env?: number; envDecay?: number };
  /** a: attack, d: decay (to ~5%), s: sustain level, r: release. */
  amp: { a: number; d: number; s: number; r: number };
  keyDecay?: number; // shorten decay by this factor per octave above middle C
  vibrato?: number; // cents
  gain: number;
}

const PATCHES = {
  piano: {
    osc: [
      { wave: 'piano', detune: -3, gain: 0.7 },
      { wave: 'piano', detune: 4, gain: 0.5 },
      { wave: 'sine', ratio: 2, gain: 0.18, decay: 0.6 },
      { wave: 'sine', ratio: 3.01, gain: 0.08, decay: 0.25 },
    ],
    noise: { gain: 0.06, decay: 0.02, freq: 2500 },
    filter: { type: 'lowpass', key: 5, base: 400, q: 0.4, env: 2.5, envDecay: 0.9 },
    amp: { a: 0.004, d: 3.5, s: 0, r: 0.4 },
    keyDecay: 0.55,
    gain: 0.42,
  },
  epiano: {
    osc: [
      { wave: 'epiano', gain: 0.8 },
      { wave: 'sine', detune: 7, gain: 0.4 },
      { wave: 'sine', ratio: 4, gain: 0.25, decay: 0.18 },
    ],
    filter: { type: 'lowpass', key: 8, base: 500, q: 0.5 },
    amp: { a: 0.003, d: 4, s: 0, r: 0.35 },
    keyDecay: 0.45,
    gain: 0.45,
  },
  celesta: {
    osc: [
      { wave: 'sine', gain: 1 },
      { wave: 'sine', ratio: 4, gain: 0.3, decay: 0.25 },
      { wave: 'sine', ratio: 2, gain: 0.1, decay: 0.5 },
    ],
    filter: { type: 'lowpass', key: 20, base: 2000, q: 0.1 },
    amp: { a: 0.002, d: 2, s: 0, r: 0.5 },
    keyDecay: 0.4,
    gain: 0.4,
  },
  musicbox: {
    osc: [
      { wave: 'sine', gain: 1 },
      { wave: 'sine', ratio: 3, gain: 0.25, decay: 0.4 },
      { wave: 'sine', ratio: 5.4, gain: 0.12, decay: 0.1 },
    ],
    noise: { gain: 0.03, decay: 0.006, freq: 5000 },
    filter: { type: 'lowpass', key: 20, base: 3000, q: 0.1 },
    amp: { a: 0.001, d: 1.6, s: 0, r: 1.2 },
    keyDecay: 0.3,
    gain: 0.38,
  },
  vibes: {
    osc: [
      { wave: 'sine', gain: 1 },
      { wave: 'sine', ratio: 4, gain: 0.22, decay: 0.6 },
      { wave: 'sine', ratio: 10, gain: 0.04, decay: 0.08 },
    ],
    filter: { type: 'lowpass', key: 20, base: 2000, q: 0.1 },
    amp: { a: 0.002, d: 4, s: 0, r: 0.6 },
    keyDecay: 0.3,
    vibrato: 4,
    gain: 0.4,
  },
  bells: {
    osc: [
      { wave: 'sine', gain: 0.7 },
      { wave: 'sine', ratio: 0.5, gain: 0.25 },
      { wave: 'sine', ratio: 2.0, gain: 0.4, decay: 2 },
      { wave: 'sine', ratio: 3.0, gain: 0.3, decay: 1.4 },
      { wave: 'sine', ratio: 4.16, gain: 0.25, decay: 1 },
      { wave: 'sine', ratio: 5.43, gain: 0.15, decay: 0.6 },
    ],
    filter: { type: 'lowpass', key: 12, base: 3000, q: 0.1 },
    amp: { a: 0.002, d: 6, s: 0, r: 2 },
    keyDecay: 0.3,
    gain: 0.3,
  },
  organ: {
    osc: [
      { wave: 'organ', gain: 0.7 },
      { wave: 'organ', detune: 5, gain: 0.35 },
      { wave: 'sine', ratio: 0.5, gain: 0.3 },
    ],
    filter: { type: 'lowpass', key: 10, base: 1000, q: 0.3 },
    amp: { a: 0.015, d: 0.2, s: 1, r: 0.12 },
    gain: 0.2,
  },
  strings: {
    osc: [
      { wave: 'sawtooth', detune: -9, gain: 0.45 },
      { wave: 'sawtooth', detune: 8, gain: 0.45 },
      { wave: 'triangle', detune: 0, gain: 0.4 },
    ],
    filter: { type: 'lowpass', key: 2.5, base: 600, q: 0.6 },
    amp: { a: 0.35, d: 1.5, s: 0.85, r: 0.8 },
    vibrato: 7,
    gain: 0.2,
  },
  pad: {
    osc: [
      { wave: 'sawtooth', detune: -7, gain: 0.35 },
      { wave: 'triangle', detune: 6, gain: 0.6 },
      { wave: 'sine', ratio: 0.5, gain: 0.3 },
    ],
    filter: { type: 'lowpass', key: 1.2, base: 450, q: 1.2 },
    amp: { a: 1.6, d: 2, s: 0.9, r: 2.5 },
    vibrato: 4,
    gain: 0.24,
  },
  choir: {
    osc: [
      { wave: 'choir', detune: -6, gain: 0.55 },
      { wave: 'choir', detune: 7, gain: 0.55 },
    ],
    filter: { type: 'lowpass', key: 2.5, base: 700, q: 1.5 },
    amp: { a: 0.5, d: 1, s: 0.9, r: 1.0 },
    vibrato: 12,
    gain: 0.24,
  },
  brass: {
    osc: [
      { wave: 'brass', detune: -4, gain: 0.55 },
      { wave: 'brass', detune: 5, gain: 0.55 },
    ],
    filter: { type: 'lowpass', key: 2, base: 300, q: 1, env: 2.5, envDecay: 0.35 },
    amp: { a: 0.05, d: 0.8, s: 0.75, r: 0.25 },
    vibrato: 5,
    gain: 0.22,
  },
  reed: {
    osc: [{ wave: 'reed', gain: 1 }],
    noise: { gain: 0.04, decay: 0.06, freq: 2500, q: 1 },
    filter: { type: 'lowpass', key: 4, base: 400, q: 0.7 },
    amp: { a: 0.04, d: 0.5, s: 0.85, r: 0.15 },
    vibrato: 6,
    gain: 0.32,
  },
  flute: {
    osc: [
      { wave: 'flute', gain: 1 },
      { wave: 'sine', ratio: 2, gain: 0.08 },
    ],
    noise: { gain: 0.07, decay: 0.15, freq: 2200, q: 1 },
    filter: { type: 'lowpass', key: 4, base: 800, q: 0.5 },
    amp: { a: 0.09, d: 0.5, s: 0.8, r: 0.25 },
    vibrato: 10,
    gain: 0.38,
  },
  guitar: {
    osc: [
      { wave: 'guitar', gain: 0.9 },
      { wave: 'guitar', detune: 4, gain: 0.3 },
    ],
    noise: { gain: 0.06, decay: 0.01, freq: 2500 },
    filter: { type: 'lowpass', key: 4, base: 200, q: 0.8, env: 3, envDecay: 0.3 },
    amp: { a: 0.002, d: 2.5, s: 0, r: 0.25 },
    keyDecay: 0.5,
    gain: 0.45,
  },
  pizz: {
    osc: [
      { wave: 'sawtooth', detune: -5, gain: 0.5 },
      { wave: 'triangle', gain: 0.6 },
    ],
    filter: { type: 'lowpass', key: 3, base: 200, q: 0.8, env: 2.5, envDecay: 0.15 },
    amp: { a: 0.003, d: 0.45, s: 0, r: 0.15 },
    keyDecay: 0.4,
    gain: 0.4,
  },
  bass: {
    osc: [
      { wave: 'sine', gain: 0.9 },
      { wave: 'triangle', gain: 0.5 },
      { wave: 'sine', ratio: 2, gain: 0.2, decay: 0.3 },
    ],
    noise: { gain: 0.08, decay: 0.015, freq: 700 },
    filter: { type: 'lowpass', key: 3, base: 150, q: 0.6, env: 2, envDecay: 0.15 },
    amp: { a: 0.006, d: 1.6, s: 0.05, r: 0.12 },
    gain: 0.6,
  },
  harp: {
    osc: [
      { wave: 'triangle', gain: 0.8 },
      { wave: 'sine', gain: 0.4 },
      { wave: 'sine', ratio: 2, gain: 0.3, decay: 0.5 },
    ],
    noise: { gain: 0.035, decay: 0.008, freq: 3000 },
    filter: { type: 'lowpass', key: 6, base: 300, q: 0.5, env: 2, envDecay: 0.4 },
    amp: { a: 0.002, d: 3, s: 0, r: 1.5 },
    keyDecay: 0.4,
    gain: 0.45,
  },
} satisfies Record<string, Patch>;

export type PatchName = keyof typeof PATCHES;

/** Map a GM program number (0-127) onto one of our patch families. */
export function gmPatch(program: number): PatchName {
  const p = program & 127;
  if (p <= 3) return 'piano';
  if (p <= 5) return 'epiano';
  if (p <= 7) return 'harp'; // harpsichord / clavi: plucked
  if (p === 8 || p === 9) return 'celesta';
  if (p === 10) return 'musicbox';
  if (p <= 13) return 'vibes';
  if (p === 14) return 'bells';
  if (p === 15) return 'harp';
  if (p <= 23) return 'organ';
  if (p <= 31) return 'guitar';
  if (p <= 39) return 'bass';
  if (p <= 44) return 'strings';
  if (p === 45) return 'pizz';
  if (p === 46) return 'harp';
  if (p === 47) return 'bass'; // timpani
  if (p <= 51) return 'strings';
  if (p <= 54) return 'choir';
  if (p <= 63) return 'brass';
  if (p <= 71) return 'reed';
  if (p <= 79) return 'flute';
  if (p <= 87) return 'reed'; // synth leads
  if (p <= 103) return 'pad';
  if (p <= 111) return 'guitar'; // ethnic plucked
  if (p <= 119) return 'bells';
  return 'pad';
}

// ---------------------------------------------------------------- channels & voices

interface Channel {
  input: GainNode; // volume * expression
  pan: StereoPannerNode;
  send: GainNode; // reverb send (CC91)
  program: number;
  patch: PatchName;
  volume: number;
  expression: number;
  sustain: boolean;
  bend: number; // semitones
  bendRange: number;
}

interface Voice {
  ch: number;
  note: number;
  start: number;
  end: number; // scheduled stop time
  released: boolean;
  held: boolean; // note-off received while sustain pedal down
  stolen?: boolean;
  relAt: number; // time the release starts (Infinity until released)
  amp: GainNode;
  oscs: OscillatorNode[];
  baseDetune: number[];
  r: number;
}

export class Synth {
  readonly out: GainNode;
  readonly wetOut: GainNode;
  /** Lowpass on both outputs; used for "distant" music. */
  readonly tone: BiquadFilterNode;
  private toneWet: BiquadFilterNode;
  private channels: Channel[] = [];
  private voices: Voice[] = [];
  private lfo: OscillatorNode;
  maxVoices = 32;

  constructor(private ctx: BaseAudioContext) {
    this.out = gain(ctx, 1);
    this.wetOut = gain(ctx, 1);
    this.tone = filter(ctx, 'lowpass', 20000, 0.5);
    this.toneWet = filter(ctx, 'lowpass', 20000, 0.5);
    this.tone.connect(this.out);
    this.toneWet.connect(this.wetOut);
    this.lfo = ctx.createOscillator();
    this.lfo.frequency.value = 5.3;
    this.lfo.start();
    for (let i = 0; i < 16; i++) {
      const input = gain(ctx, 1);
      const pan = ctx.createStereoPanner();
      const send = gain(ctx, 0);
      input.connect(pan);
      pan.connect(this.tone);
      pan.connect(send);
      send.connect(this.toneWet);
      const c: Channel = {
        input, pan, send, program: 0, patch: 'piano',
        volume: 100, expression: 127, sustain: false, bend: 0, bendRange: 2,
      };
      this.channels.push(c);
      this.resetChannel(i, 0);
    }
  }

  /** Lowpass both outputs (Hz); 20000 = open. */
  setTone(hz: number, time = this.ctx.currentTime): void {
    this.tone.frequency.setTargetAtTime(hz, time, 0.1);
    this.toneWet.frequency.setTargetAtTime(hz, time, 0.1);
  }

  resetChannel(ch: number, time = this.ctx.currentTime): void {
    const c = this.channels[ch];
    c.volume = 100;
    c.expression = 127;
    c.sustain = false;
    c.bend = 0;
    this.programChange(ch, 0);
    this.applyLevel(c, time);
    c.pan.pan.setValueAtTime(0, time);
    c.send.gain.setValueAtTime(40 / 127, time); // GM default reverb send
  }

  programChange(ch: number, program: number, _time?: number): void {
    const c = this.channels[ch & 15];
    c.program = program & 127;
    c.patch = gmPatch(program);
  }

  controlChange(ch: number, cc: number, value: number, time = this.ctx.currentTime): void {
    const c = this.channels[ch & 15];
    const t = Math.max(time, this.ctx.currentTime);
    switch (cc) {
      case 7:
        c.volume = value;
        this.applyLevel(c, t);
        break;
      case 11:
        c.expression = value;
        this.applyLevel(c, t);
        break;
      case 10:
        c.pan.pan.setTargetAtTime(Math.max(-1, (value - 64) / 63), t, 0.01);
        break;
      case 91:
        c.send.gain.setTargetAtTime(value / 127, t, 0.01);
        break;
      case 64: {
        const on = value >= 64;
        if (c.sustain && !on) {
          for (const v of this.voices) if (v.ch === ch && v.held) this.release(v, t);
        }
        c.sustain = on;
        break;
      }
      case 120: // all sound off
      case 123: // all notes off
        for (const v of this.voices) if (v.ch === ch && !v.released) this.release(v, t);
        break;
      case 121: {
        const p = c.program;
        this.resetChannel(ch, t);
        this.programChange(ch, p);
        break;
      }
    }
  }

  /** value in -1..1, scaled by the channel's bend range (2 semitones). */
  pitchBend(ch: number, value: number, time = this.ctx.currentTime): void {
    const c = this.channels[ch & 15];
    c.bend = value * c.bendRange;
    const t = Math.max(time, this.ctx.currentTime);
    for (const v of this.voices) {
      if (v.ch !== ch) continue;
      v.oscs.forEach((o, i) => o.detune.setValueAtTime(v.baseDetune[i] + c.bend * 100, t));
    }
  }

  noteOn(ch: number, note: number, vel: number, time = this.ctx.currentTime): void {
    ch &= 15;
    if (vel <= 0) return this.noteOff(ch, note, time);
    const ctx = this.ctx;
    const t = Math.max(time, ctx.currentTime);
    const c = this.channels[ch];
    if (ch === 9) {
      drum(ctx, c.input, note, vel, t, c.program === 40);
      return;
    }
    const p: Patch = PATCHES[c.patch];
    this.makeRoom(t);

    const f = mtof(note);
    const v = Math.pow(vel / 127, 1.5);
    const nyq = ctx.sampleRate * 0.45;

    const amp = gain(ctx, 0);
    const flt = ctx.createBiquadFilter();
    flt.type = p.filter.type;
    flt.Q.value = p.filter.q;
    flt.connect(amp);
    amp.connect(c.input);

    // filter (brighter with velocity)
    const cutoff = Math.min(nyq, p.filter.base + f * p.filter.key * (0.6 + 0.8 * v));
    if (p.filter.env) {
      flt.frequency.setValueAtTime(Math.min(nyq, cutoff * p.filter.env), t);
      flt.frequency.setTargetAtTime(cutoff, t, (p.filter.envDecay ?? 0.3) / 3);
    } else {
      flt.frequency.value = cutoff;
    }

    // vibrato: shared LFO, per-voice depth fading in
    let vib: GainNode | null = null;
    if (p.vibrato) {
      vib = gain(ctx, 0);
      vib.gain.setValueAtTime(0, t);
      vib.gain.linearRampToValueAtTime(p.vibrato, t + 0.8);
      this.lfo.connect(vib);
    }

    const keyScale = Math.pow(2, (-(note - 60) / 12) * (p.keyDecay ?? 0));
    const oscs: OscillatorNode[] = [];
    const baseDetune: number[] = [];
    for (const o of p.osc) {
      const freq = f * (o.ratio ?? 1);
      if (freq > nyq) continue;
      const osc = ctx.createOscillator();
      if (o.wave in HARMONICS) osc.setPeriodicWave(periodicWave(ctx, o.wave as WaveName));
      else osc.type = o.wave as OscillatorType;
      osc.frequency.value = freq;
      const det = o.detune ?? 0;
      osc.detune.value = det + c.bend * 100;
      if (vib && !o.noVib) vib.connect(osc.detune);
      const g = gain(ctx, o.gain);
      if (o.decay) {
        g.gain.setValueAtTime(o.gain, t);
        g.gain.setTargetAtTime(0, t, (o.decay * keyScale) / 3);
      }
      osc.connect(g).connect(flt);
      osc.start(t);
      oscs.push(osc);
      baseDetune.push(det);
    }
    if (!oscs.length) {
      flt.disconnect();
      amp.disconnect();
      return;
    }

    // attack transient
    if (p.noise) {
      noiseHit(ctx, amp, t, {
        type: 'bandpass', freq: p.noise.freq, q: p.noise.q ?? 0.7,
        gain: p.noise.gain * 4 * (0.5 + v), decay: p.noise.decay,
      });
    }

    // amplitude envelope (setTarget-only so a release can interrupt at any point)
    const peak = v * p.gain;
    const { a, s, r } = p.amp;
    const d = p.amp.d * keyScale;
    amp.gain.setValueAtTime(0, t);
    amp.gain.setTargetAtTime(peak, t, a / 3);
    amp.gain.setTargetAtTime(peak * s, t + a, d / 3);

    // percussive patches die on their own even without note-off
    const end = s === 0 ? t + a + d * 1.8 + 0.05 : Infinity;
    if (end !== Infinity) for (const o of oscs) o.stop(end);
    const voice: Voice = { ch, note, start: t, end, released: false, held: false, amp, oscs, baseDetune, r, relAt: Infinity };
    oscs[0].onended = () => {
      amp.disconnect();
      flt.disconnect();
      vib?.disconnect();
      const i = this.voices.indexOf(voice);
      if (i >= 0) this.voices.splice(i, 1);
    };
    this.voices.push(voice);
  }

  noteOff(ch: number, note: number, time = this.ctx.currentTime): void {
    ch &= 15;
    if (ch === 9) return;
    const c = this.channels[ch];
    const v = this.voices.find((x) => x.ch === ch && x.note === note && !x.released && !x.held);
    if (!v) return;
    if (c.sustain) v.held = true;
    else this.release(v, Math.max(time, this.ctx.currentTime));
  }

  /** Release everything (quickly, unless fade given). */
  allNotesOff(time = this.ctx.currentTime, fade = 0.05): void {
    const now = this.ctx.currentTime;
    for (const v of this.voices.slice()) this.release(v, Math.max(time, now, v.start), fade);
    for (const c of this.channels) c.sustain = false;
  }

  /** Stop everything and disconnect. The synth is unusable afterwards. */
  dispose(): void {
    this.allNotesOff();
    setTimeout(() => {
      try {
        this.lfo.stop();
      } catch {
        /* ignore */
      }
      this.out.disconnect();
      this.wetOut.disconnect();
    }, 300);
  }

  get activeVoices(): number {
    return this.voices.length;
  }

  // ---------------------------------------------------------------- internals

  private applyLevel(c: Channel, t: number): void {
    const g = Math.pow(c.volume / 127, 2) * Math.pow(c.expression / 127, 2);
    c.input.gain.setTargetAtTime(g, t, 0.01);
  }

  private release(v: Voice, t: number, releaseTime?: number): void {
    const r = releaseTime ?? v.r;
    v.released = true;
    v.held = false;
    v.relAt = Math.min(v.relAt, t);
    v.amp.gain.cancelScheduledValues(t);
    v.amp.gain.setTargetAtTime(0, t, Math.max(0.005, r / 4));
    const end = t + r * 1.5 + 0.05;
    if (end < v.end) {
      v.end = end;
      for (const o of v.oscs) {
        try {
          o.stop(end);
        } catch {
          /* ignore */
        }
      }
    }
  }

  /** Voice stealing: drop released voices first, then the oldest. */
  private makeRoom(t: number): void {
    const now = this.ctx.currentTime;
    const live = this.voices.filter((v) => v.end > now && !v.stolen);
    let excess = live.length - this.maxVoices + 1;
    if (excess <= 0) return;
    const fading = (v: Voice) => Number(v.relAt <= now);
    const order = live.slice().sort((a, b) => fading(b) - fading(a) || a.start - b.start);
    for (const v of order) {
      if (excess-- <= 0) break;
      v.stolen = true;
      this.release(v, Math.max(now, v.start), 0.03);
    }
  }
}

// ---------------------------------------------------------------- drums

/** Synthesised GM drum kit. `brush` = GS brush kit (program 40). */
function drum(ctx: BaseAudioContext, dest: AudioNode, note: number, vel: number, t: number, brush: boolean): void {
  const v = Math.pow(vel / 127, 1.4);
  switch (note) {
    case 35:
    case 36: // kick
      if (brush) {
        toneHit(ctx, dest, t, { freq: 120, freqEnd: 45, sweep: 0.06, gain: v * 0.6, decay: 0.35 });
        noiseHit(ctx, dest, t, { type: 'lowpass', freq: 1500, gain: v * 0.15, decay: 0.01 });
      } else {
        // tight, punchy kick: fast pitch drop, click on top, short sub tail
        toneHit(ctx, dest, t, { freq: 160, freqEnd: 48, sweep: 0.035, gain: v * 1.0, decay: 0.28 });
        toneHit(ctx, dest, t, { type: 'triangle', freq: 58, gain: v * 0.35, attack: 0.004, decay: 0.22 });
        noiseHit(ctx, dest, t, { type: 'highpass', freq: 2500, gain: v * 0.3, decay: 0.008 });
      }
      break;
    case 37: // side stick
      toneHit(ctx, dest, t, { freq: 1700, gain: v * 0.12, decay: 0.02 });
      noiseHit(ctx, dest, t, { type: 'bandpass', freq: 2200, q: 3, gain: v * 0.4, decay: 0.025 });
      break;
    case 38:
    case 39:
    case 40: // snare / clap / brush tap, swirl, slap
      if (brush) {
        if (note === 39) {
          noiseHit(ctx, dest, t, { type: 'bandpass', freq: 3000, freqEnd: 4500, q: 0.6, gain: v * 0.12, attack: 0.15, decay: 0.35 });
        } else {
          noiseHit(ctx, dest, t, { type: 'highpass', freq: 1800, gain: v * (note === 40 ? 0.4 : 0.25), attack: 0.012, decay: 0.16 });
          toneHit(ctx, dest, t, { freq: 200, gain: v * 0.06, decay: 0.05 });
        }
      } else {
        // crisp snare: body thump, mid crack and a bright rattle
        noiseHit(ctx, dest, t, { type: 'bandpass', freq: 2000, q: 0.8, gain: v * 0.7, decay: note === 39 ? 0.12 : 0.16 });
        noiseHit(ctx, dest, t, { type: 'highpass', freq: 5000, gain: v * 0.3, decay: 0.07 });
        toneHit(ctx, dest, t, { type: 'triangle', freq: 230, freqEnd: 175, sweep: 0.03, gain: v * 0.45, decay: 0.07 });
      }
      break;
    case 42:
    case 44: // closed / pedal hat
      noiseHit(ctx, dest, t, { type: 'highpass', freq: 7500, gain: v * 0.22, decay: note === 44 ? 0.03 : 0.045 });
      break;
    case 46: // open hat
      noiseHit(ctx, dest, t, { type: 'highpass', freq: 7000, gain: v * 0.2, decay: 0.35 });
      break;
    case 49:
    case 52:
    case 55:
    case 57: // crash
      noiseHit(ctx, dest, t, { type: 'highpass', freq: 3500, gain: v * 0.25, attack: 0.004, decay: 1.6 });
      break;
    case 51:
    case 59: // ride
      noiseHit(ctx, dest, t, { type: 'highpass', freq: 5500, gain: v * 0.1, decay: 0.9 });
      toneHit(ctx, dest, t, { freq: 3150, gain: v * 0.025, decay: 1 });
      toneHit(ctx, dest, t, { freq: 4870, gain: v * 0.018, decay: 0.8 });
      break;
    case 53: // ride bell
      toneHit(ctx, dest, t, { freq: 2400, gain: v * 0.07, decay: 0.9 });
      toneHit(ctx, dest, t, { freq: 3610, gain: v * 0.05, decay: 0.7 });
      break;
    case 41:
    case 43:
    case 45:
    case 47:
    case 48:
    case 50: {
      // toms
      const f = { 41: 80, 43: 95, 45: 110, 47: 130, 48: 150, 50: 175 }[note] ?? 110;
      toneHit(ctx, dest, t, { freq: f * 1.5, freqEnd: f, sweep: 0.08, gain: v * 0.55, decay: 0.32 });
      noiseHit(ctx, dest, t, { type: 'lowpass', freq: 1200, gain: v * 0.1, decay: 0.05 });
      break;
    }
    default: // anything else: a small woody click
      noiseHit(ctx, dest, t, { type: 'bandpass', freq: 1800 + (note % 12) * 150, q: 4, gain: v * 0.3, decay: 0.04 });
  }
}
