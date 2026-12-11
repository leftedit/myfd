// Small shared helpers for the audio subsystem: randomness, noise buffers,
// node factories and one-shot "hit" generators used by the synth drums and sfx.

export const rnd = (a: number, b: number): number => a + Math.random() * (b - a);
export const ri = (a: number, b: number): number => Math.floor(rnd(a, b + 1));
export const chance = (p: number): boolean => Math.random() < p;
export function pick<T>(a: readonly T[]): T {
  return a[Math.floor(Math.random() * a.length)];
}
export const mtof = (n: number): number => 440 * Math.pow(2, (n - 69) / 12);
export const clamp = (v: number, a: number, b: number): number => (v < a ? a : v > b ? b : v);

// ---------------------------------------------------------------- noise

export type NoiseKind = 'white' | 'pink' | 'brown';
const noiseCache = new WeakMap<BaseAudioContext, Record<NoiseKind, AudioBuffer>>();

/** 2-second mono noise buffers, generated once per context. */
export function noiseBuffer(ctx: BaseAudioContext, kind: NoiseKind = 'white'): AudioBuffer {
  let set = noiseCache.get(ctx);
  if (!set) {
    const len = Math.floor(ctx.sampleRate * 2);
    const white = ctx.createBuffer(1, len, ctx.sampleRate);
    const pink = ctx.createBuffer(1, len, ctx.sampleRate);
    const brown = ctx.createBuffer(1, len, ctx.sampleRate);
    const w = white.getChannelData(0);
    const p = pink.getChannelData(0);
    const br = brown.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, last = 0;
    for (let i = 0; i < len; i++) {
      const x = Math.random() * 2 - 1;
      w[i] = x;
      // Paul Kellet's pink filter
      b0 = 0.99886 * b0 + x * 0.0555179;
      b1 = 0.99332 * b1 + x * 0.0750759;
      b2 = 0.969 * b2 + x * 0.153852;
      b3 = 0.8665 * b3 + x * 0.3104856;
      b4 = 0.55 * b4 + x * 0.5329522;
      b5 = -0.7616 * b5 - x * 0.016898;
      p[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + x * 0.5362) * 0.11;
      b6 = x * 0.115926;
      // leaky integrator = brown noise
      last = (last + 0.02 * x) / 1.02;
      br[i] = last * 3.5;
    }
    set = { white, pink, brown };
    noiseCache.set(ctx, set);
  }
  return set[kind];
}

/** Looping noise source (start it at a random offset for variation). */
export function noise(ctx: BaseAudioContext, kind: NoiseKind = 'white'): AudioBufferSourceNode {
  const s = ctx.createBufferSource();
  s.buffer = noiseBuffer(ctx, kind);
  s.loop = true;
  return s;
}

// ---------------------------------------------------------------- nodes

export function gain(ctx: BaseAudioContext, v = 1): GainNode {
  const g = ctx.createGain();
  g.gain.value = v;
  return g;
}

export function filter(ctx: BaseAudioContext, type: BiquadFilterType, freq: number, q = 0.7): BiquadFilterNode {
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = clamp(freq, 10, ctx.sampleRate * 0.45);
  f.Q.value = q;
  return f;
}

/** Percussive envelope: linear attack to peak then exponential decay.
 *  `decay` is roughly the time to fall to ~5%. Returns a safe stop time. */
export function perc(param: AudioParam, t: number, peak: number, attack: number, decay: number): number {
  param.setValueAtTime(0, t);
  param.linearRampToValueAtTime(peak, t + attack);
  param.setTargetAtTime(0, t + attack, Math.max(0.001, decay / 3));
  return t + attack + decay * 1.7 + 0.02;
}

/** Disconnect nodes once a source has finished. */
export function cleanup(src: AudioScheduledSourceNode, ...nodes: AudioNode[]): void {
  src.onended = () => {
    for (const n of nodes) {
      try {
        n.disconnect();
      } catch {
        /* already gone */
      }
    }
  };
}

// ---------------------------------------------------------------- hits

export interface NoiseHit {
  kind?: NoiseKind;
  type: BiquadFilterType;
  freq: number;
  freqEnd?: number; // exponential sweep target over the decay
  q?: number;
  gain: number;
  attack?: number;
  decay: number;
}

/** Filtered noise burst. Returns end time. */
export function noiseHit(ctx: BaseAudioContext, dest: AudioNode, t: number, o: NoiseHit): number {
  const src = noise(ctx, o.kind ?? 'white');
  const f = filter(ctx, o.type, o.freq, o.q ?? 0.7);
  const a = o.attack ?? 0.002;
  if (o.freqEnd) f.frequency.exponentialRampToValueAtTime(Math.max(20, o.freqEnd), t + a + o.decay);
  const g = gain(ctx, 0);
  const end = perc(g.gain, t, o.gain, a, o.decay);
  src.connect(f).connect(g).connect(dest);
  src.start(t, Math.random() * 1.9);
  src.stop(end);
  cleanup(src, src, f, g);
  return end;
}

export interface ToneHit {
  type?: OscillatorType;
  freq: number;
  freqEnd?: number; // exponential pitch sweep target
  sweep?: number; // sweep time (default = decay)
  gain: number;
  attack?: number;
  decay: number;
}

/** Oscillator blip with optional pitch sweep. Returns end time. */
export function toneHit(ctx: BaseAudioContext, dest: AudioNode, t: number, o: ToneHit): number {
  const osc = ctx.createOscillator();
  osc.type = o.type ?? 'sine';
  osc.frequency.setValueAtTime(o.freq, t);
  if (o.freqEnd) osc.frequency.exponentialRampToValueAtTime(Math.max(1, o.freqEnd), t + (o.sweep ?? o.decay));
  const g = gain(ctx, 0);
  const end = perc(g.gain, t, o.gain, o.attack ?? 0.001, o.decay);
  osc.connect(g).connect(dest);
  osc.start(t);
  osc.stop(end);
  cleanup(osc, osc, g);
  return end;
}
