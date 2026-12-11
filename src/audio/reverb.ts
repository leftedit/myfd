// Generated impulse responses for the zone reverbs (and the music hall).

import type { Reverb } from '../shared/level';

interface IrParams {
  decay: number; // seconds to -60 dB
  predelay: number;
  wet: number; // wet level used by the mixer
  bright: number; // initial lowpass coefficient (0..1, 1 = no damping)
  dark: number; // coefficient at the end of the tail
  taps?: [number, number][]; // early reflections: [time s, gain]
  flutter?: { period: number; count: number; gain: number }; // periodic echoes (tiled rooms)
  density?: number; // 0..1, sparse tails for outdoors
}

export const REVERBS: Record<Reverb, IrParams> = {
  none: { decay: 0.1, predelay: 0, wet: 0, bright: 1, dark: 1 },
  small: { decay: 0.45, predelay: 0.003, wet: 0.16, bright: 0.6, dark: 0.15, taps: [[0.007, 0.5], [0.013, 0.35], [0.021, 0.25]] },
  room: { decay: 0.95, predelay: 0.008, wet: 0.22, bright: 0.55, dark: 0.12, taps: [[0.011, 0.45], [0.019, 0.3], [0.031, 0.25]] },
  hall: { decay: 3.2, predelay: 0.028, wet: 0.34, bright: 0.45, dark: 0.06, taps: [[0.031, 0.3], [0.047, 0.25], [0.071, 0.2], [0.097, 0.15]] },
  tiled: { decay: 1.6, predelay: 0.004, wet: 0.36, bright: 0.9, dark: 0.35, flutter: { period: 0.0095, count: 40, gain: 0.5 }, taps: [[0.006, 0.6], [0.015, 0.45]] },
  outdoor: { decay: 0.7, predelay: 0.02, wet: 0.12, bright: 0.35, dark: 0.08, taps: [[0.11, 0.35], [0.23, 0.15], [0.37, 0.07]], density: 0.08 },
};

/** Music hall IR (used as the synth's CC91 reverb, independent of zones). */
export const MUSIC_HALL: IrParams = { decay: 2.6, predelay: 0.02, wet: 1, bright: 0.5, dark: 0.08, taps: [[0.023, 0.3], [0.041, 0.2]] };

const cache = new WeakMap<BaseAudioContext, Map<IrParams, AudioBuffer>>();

export function impulse(ctx: BaseAudioContext, p: IrParams): AudioBuffer {
  let m = cache.get(ctx);
  if (!m) cache.set(ctx, (m = new Map()));
  const hit = m.get(p);
  if (hit) return hit;

  const sr = ctx.sampleRate;
  const len = Math.max(1, Math.floor(sr * (p.predelay + p.decay * 1.1)));
  const buf = ctx.createBuffer(2, len, sr);
  const pre = Math.floor(p.predelay * sr);
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    let y = 0;
    for (let i = pre; i < len; i++) {
      const t = (i - pre) / sr;
      const k = t / p.decay;
      const env = Math.exp(-6.9 * k);
      let x = Math.random() * 2 - 1;
      if (p.density !== undefined && Math.random() > p.density) x = 0; // sparse grains
      else if (p.density !== undefined) x *= 3;
      const a = p.bright + (p.dark - p.bright) * Math.min(1, k * 1.5); // darken over time
      y += a * (x - y);
      // fade in over the first few ms so the onset isn't a hard click
      d[i] = y * env * Math.min(1, t / 0.004);
    }
    // early reflections (slightly different per side for width)
    for (const [time, g] of p.taps ?? []) {
      const i = Math.floor((time * (c ? 1.07 : 0.95)) * sr) + pre;
      if (i < len) d[i] += g * (Math.random() < 0.5 ? -1 : 1);
    }
    if (p.flutter) {
      const f = p.flutter;
      for (let n = 1; n <= f.count; n++) {
        const i = pre + Math.floor((n * f.period + (c ? 0.0007 : 0)) * sr);
        if (i < len) d[i] += f.gain * Math.exp(-n / (f.count / 3)) * (n % 2 ? 1 : -0.8);
      }
    }
  }
  m.set(p, buf);
  return buf;
}
