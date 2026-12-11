// AudioSystem: the engine-facing API for music, ambience, reverb and sfx.
//
// Mix graph:
//   music slots (Synth) ─► musicBus ─► master ─► compressor ─► destination
//          └ CC91 send ─► musicHall (convolver) ─► musicBus
//   musicBus ─► (small send) ─► zone reverb
//   sfx / footsteps / emitters ─► sfxBus ─► master, and ─► zone reverb
//   ambience beds ─► ambBus ─► master
//   inventory UI click ─► uiBus ─► master (dry)
//   zone reverb = two convolvers (A/B) crossfaded on change ─► master

import type { Ambience, MusicSpec, Reverb, SoundEntity } from '../shared/level';
import type { FootSurface } from '../shared/materials';
import { Composer } from './composer';
import { parseMidi, type MidiSong } from './midi';
import { MUSIC_HALL, REVERBS, impulse } from './reverb';
import { Sequencer } from './sequencer';
import { createAmbience, createEmitterLoop, footstep, playSfx, type Loop, type SfxName } from './sfx';
import { Synth } from './synth';
import { gain } from './util';

export type { SfxName } from './sfx';

const MUSIC_LEVEL = 1.0; // music bus level (the synth itself is fairly quiet)
const AMB_LEVEL = 0.6;
const MUSIC_TO_ROOM = 0.25; // how much music feeds the zone reverb
const MUSIC_FADE = 2;
const MAX_EMITTERS = 8;

interface MusicSlot {
  synth: Synth;
  player: Sequencer | Composer;
  dry: GainNode;
  wet: GainNode;
}

interface EmitterDef {
  id: string;
  sound: SoundEntity['sound'];
  x: number;
  y: number;
  z: number;
  radius: number;
}

interface EmitterState {
  def: EmitterDef;
  panner: PannerNode | null;
  loop: Loop | null;
}

type ZoneSpec = { music?: MusicSpec; reverb?: Reverb; ambience?: Ambience };

function musicKey(m: MusicSpec): string {
  switch (m.kind) {
    case 'midi':
      return `midi:${m.file}`;
    case 'mood':
      return `mood:${m.mood}`;
    default:
      return 'silence';
  }
}

export class AudioSystem {
  private ctx: AudioContext | null = null;
  private initPromise: Promise<void> | null = null;
  private _ready = false;

  // buses
  private master!: GainNode;
  private musicBus!: GainNode;
  private musicHall!: ConvolverNode;
  private sfxBus!: GainNode;
  private ambBus!: GainNode;
  private uiBus!: GainNode;
  private reverbIn!: GainNode;
  private conv: { node: ConvolverNode; gain: GainNode }[] = [];
  private activeConv = 0;

  // state
  private volumes = { master: 1, music: 1, sfx: 1 };
  private pending: ZoneSpec = {};
  private musicKeyCur: string | null = null;
  private slot: MusicSlot | null = null;
  private midiCache = new Map<string, Promise<MidiSong>>();
  private reverbCur: Reverb | null = null;
  private ambienceCur: Ambience | null = null;
  private bed: Loop | null = null;
  private emitters = new Map<string, EmitterState>();
  private listener = { x: 0, y: 0, z: 0 };
  private lastEmitterCheck = 0;
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor() {}

  get ready(): boolean {
    return this._ready;
  }

  /** Create/resume the AudioContext. Call from a user gesture. Safe to call repeatedly. */
  init(): Promise<void> {
    if (this.ctx) {
      return this.ctx.state === 'suspended' ? this.ctx.resume().catch(() => {}) : Promise.resolve();
    }
    if (!this.initPromise) this.initPromise = this.doInit();
    return this.initPromise;
  }

  private async doInit(): Promise<void> {
    const Ctor: typeof AudioContext =
      window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctor({ latencyHint: 'interactive' });
    this.ctx = ctx;

    this.master = gain(ctx, this.volumes.master);
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.knee.value = 12;
    comp.ratio.value = 4;
    comp.attack.value = 0.005;
    comp.release.value = 0.25;
    this.master.connect(comp).connect(ctx.destination);

    // zone reverb: two convolvers for crossfading
    this.reverbIn = gain(ctx, 1);
    for (let i = 0; i < 2; i++) {
      const node = ctx.createConvolver();
      node.buffer = impulse(ctx, REVERBS.room);
      const g = gain(ctx, 0);
      this.reverbIn.connect(node).connect(g).connect(this.master);
      this.conv.push({ node, gain: g });
    }

    this.musicBus = gain(ctx, MUSIC_LEVEL * this.volumes.music);
    this.musicBus.connect(this.master);
    this.musicBus.connect(gain(ctx, MUSIC_TO_ROOM)).connect(this.reverbIn);
    this.musicHall = ctx.createConvolver();
    this.musicHall.buffer = impulse(ctx, MUSIC_HALL);
    this.musicHall.connect(gain(ctx, 0.5)).connect(this.musicBus);

    this.sfxBus = gain(ctx, this.volumes.sfx);
    this.sfxBus.connect(this.master);
    this.sfxBus.connect(this.reverbIn);
    this.ambBus = gain(ctx, AMB_LEVEL * this.volumes.sfx);
    this.ambBus.connect(this.master);
    this.uiBus = gain(ctx, this.volumes.sfx);
    this.uiBus.connect(this.master);

    try {
      await ctx.resume();
    } catch {
      /* will resume on the next init() from a gesture */
    }
    this._ready = true;
    this.timer = setInterval(() => this.tick(), 50);

    // apply anything requested before init
    const p = this.pending;
    this.pending = {};
    this.setZone(p);
    this.updateEmitters(true);
  }

  // ---------------------------------------------------------------- zones

  setZone(z: ZoneSpec): void {
    if (!this.ctx) {
      // remember the latest request for each aspect until init()
      if (z.music !== undefined) this.pending.music = z.music;
      if (z.reverb !== undefined) this.pending.reverb = z.reverb;
      if (z.ambience !== undefined) this.pending.ambience = z.ambience;
      return;
    }
    if (z.music !== undefined) this.setMusic(z.music);
    if (z.reverb !== undefined) this.setReverb(z.reverb);
    if (z.ambience !== undefined) this.setAmbience(z.ambience);
  }

  private setMusic(spec: MusicSpec): void {
    const key = musicKey(spec);
    if (key === this.musicKeyCur) return;
    this.musicKeyCur = key;
    this.fadeOutSlot();
    if (spec.kind === 'mood') {
      this.startSlot((ctx, synth) => new Composer(ctx, synth, spec.mood));
    } else if (spec.kind === 'midi') {
      this.loadMidi(spec.file)
        .then((song) => {
          if (this.musicKeyCur !== key) return; // superseded while loading
          this.startSlot((ctx, synth) => new Sequencer(ctx, synth, song, true));
        })
        .catch((e) => console.warn(`[audio] could not load /music/${spec.file}:`, e));
    }
  }

  private loadMidi(file: string): Promise<MidiSong> {
    let p = this.midiCache.get(file);
    if (!p) {
      p = fetch(`/music/${file}`)
        .then((r) => {
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          return r.arrayBuffer();
        })
        .then((b) => parseMidi(b));
      p.catch(() => this.midiCache.delete(file));
      this.midiCache.set(file, p);
    }
    return p;
  }

  private startSlot(make: (ctx: AudioContext, synth: Synth) => Sequencer | Composer): void {
    const ctx = this.ctx!;
    const synth = new Synth(ctx);
    const dry = gain(ctx, 0);
    const wet = gain(ctx, 0);
    synth.out.connect(dry).connect(this.musicBus);
    synth.wetOut.connect(wet).connect(this.musicHall);
    const now = ctx.currentTime;
    for (const g of [dry, wet]) {
      g.gain.setValueAtTime(0, now);
      g.gain.linearRampToValueAtTime(1, now + MUSIC_FADE);
    }
    const player = make(ctx, synth);
    player.start(now + 0.1);
    this.slot = { synth, player, dry, wet };
  }

  private fadeOutSlot(): void {
    const s = this.slot;
    if (!s || !this.ctx) return;
    this.slot = null;
    const now = this.ctx.currentTime;
    for (const g of [s.dry, s.wet]) {
      g.gain.cancelScheduledValues(now);
      g.gain.setValueAtTime(g.gain.value, now);
      g.gain.linearRampToValueAtTime(0, now + MUSIC_FADE);
    }
    setTimeout(() => {
      s.player.stop();
      s.synth.dispose();
      setTimeout(() => {
        s.dry.disconnect();
        s.wet.disconnect();
      }, 4000); // let the hall tail ring out
    }, MUSIC_FADE * 1000 + 100);
  }

  private setReverb(r: Reverb): void {
    if (r === this.reverbCur) return;
    this.reverbCur = r;
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const old = this.conv[this.activeConv];
    const next = this.conv[1 - this.activeConv];
    this.activeConv = 1 - this.activeConv;
    const p = REVERBS[r];
    if (p.wet > 0) next.node.buffer = impulse(ctx, p);
    old.gain.gain.cancelScheduledValues(now);
    old.gain.gain.setTargetAtTime(0, now, 0.4);
    next.gain.gain.cancelScheduledValues(now);
    next.gain.gain.setTargetAtTime(p.wet, now + 0.05, 0.4);
  }

  private setAmbience(a: Ambience): void {
    if (a === this.ambienceCur) return;
    this.ambienceCur = a;
    this.bed?.stop(2.5);
    this.bed = a === 'none' ? null : createAmbience(this.ctx!, this.ambBus, a);
  }

  // ---------------------------------------------------------------- sfx

  footstep(surface: FootSurface, running: boolean): void {
    if (!this.live()) return;
    footstep(this.ctx!, this.sfxBus, surface, running);
  }

  sfx(name: SfxName, pos?: { x: number; y: number; z: number }): void {
    if (!this.live()) return;
    const ctx = this.ctx!;
    if (name === 'inventory') {
      playSfx(ctx, this.uiBus, name);
      return;
    }
    if (!pos) {
      playSfx(ctx, this.sfxBus, name);
      return;
    }
    const p = this.makePanner(pos.x, pos.y, pos.z, false);
    p.connect(this.sfxBus);
    const dur = playSfx(ctx, p, name);
    setTimeout(() => p.disconnect(), (dur + 1) * 1000);
  }

  private makePanner(x: number, y: number, z: number, linear: boolean, radius = 20): PannerNode {
    const p = this.ctx!.createPanner();
    p.panningModel = 'HRTF';
    if (linear) {
      // emitters fade to silence exactly at their radius
      p.distanceModel = 'linear';
      p.refDistance = 1;
      p.maxDistance = Math.max(1.5, radius);
      p.rolloffFactor = 1;
    } else {
      p.distanceModel = 'inverse';
      p.refDistance = 2;
      p.maxDistance = 100;
      p.rolloffFactor = 1.1;
    }
    setPos(p, x, y, z);
    return p;
  }

  // ---------------------------------------------------------------- emitters

  setEmitters(list: EmitterDef[]): void {
    const keep = new Set<string>();
    for (const d of list) {
      keep.add(d.id);
      const e = this.emitters.get(d.id);
      if (!e) {
        this.emitters.set(d.id, { def: { ...d }, panner: null, loop: null });
      } else {
        const changed = e.def.sound !== d.sound || e.def.radius !== d.radius;
        e.def = { ...d };
        if (changed) this.deactivate(e);
        else if (e.panner) setPos(e.panner, d.x, d.y, d.z);
      }
    }
    for (const [id, e] of this.emitters) {
      if (!keep.has(id)) {
        this.deactivate(e);
        this.emitters.delete(id);
      }
    }
    this.updateEmitters(true);
  }

  private activate(e: EmitterState): void {
    if (e.loop || !this.ctx) return;
    const d = e.def;
    e.panner = this.makePanner(d.x, d.y, d.z, true, d.radius);
    e.panner.connect(this.sfxBus);
    e.loop = createEmitterLoop(this.ctx, e.panner, d.sound);
  }

  private deactivate(e: EmitterState): void {
    if (!e.loop) return;
    e.loop.stop(0.6);
    const p = e.panner;
    setTimeout(() => p?.disconnect(), 1200);
    e.loop = null;
    e.panner = null;
  }

  /** Run only the nearest emitters within (or near) their radius. */
  private updateEmitters(force = false): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (!force && now - this.lastEmitterCheck < 0.2) return;
    this.lastEmitterCheck = now;
    const L = this.listener;
    const near: { e: EmitterState; d: number }[] = [];
    for (const e of this.emitters.values()) {
      const d = Math.hypot(e.def.x - L.x, e.def.y - L.y, e.def.z - L.z);
      // hysteresis: start inside radius+1, stop beyond radius+3
      const limit = e.def.radius + (e.loop ? 3 : 1);
      if (d < limit) near.push({ e, d });
      else this.deactivate(e);
    }
    near.sort((a, b) => a.d - b.d);
    near.forEach(({ e }, i) => (i < MAX_EMITTERS ? this.activate(e) : this.deactivate(e)));
  }

  updateListener(x: number, y: number, z: number, yaw: number): void {
    this.listener.x = x;
    this.listener.y = y;
    this.listener.z = z;
    if (!this.ctx) return;
    const l = this.ctx.listener;
    const fx = -Math.sin(yaw);
    const fz = -Math.cos(yaw);
    if (l.positionX) {
      l.positionX.value = x;
      l.positionY.value = y;
      l.positionZ.value = z;
      l.forwardX.value = fx;
      l.forwardY.value = 0;
      l.forwardZ.value = fz;
      l.upX.value = 0;
      l.upY.value = 1;
      l.upZ.value = 0;
    } else {
      l.setPosition(x, y, z);
      l.setOrientation(fx, 0, fz, 0, 1, 0);
    }
    this.updateEmitters();
  }

  // ---------------------------------------------------------------- volumes

  setVolumes(v: { master?: number; music?: number; sfx?: number }): void {
    const c = (n: number) => Math.max(0, Math.min(1, n));
    if (v.master !== undefined) this.volumes.master = c(v.master);
    if (v.music !== undefined) this.volumes.music = c(v.music);
    if (v.sfx !== undefined) this.volumes.sfx = c(v.sfx);
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(this.volumes.master, now, 0.05);
    this.musicBus.gain.setTargetAtTime(MUSIC_LEVEL * this.volumes.music, now, 0.05);
    this.sfxBus.gain.setTargetAtTime(this.volumes.sfx, now, 0.05);
    this.uiBus.gain.setTargetAtTime(this.volumes.sfx, now, 0.05);
    this.ambBus.gain.setTargetAtTime(AMB_LEVEL * this.volumes.sfx, now, 0.05);
  }

  // ---------------------------------------------------------------- internals

  private live(): boolean {
    return !!this.ctx && this.ctx.state === 'running';
  }

  private tick(): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    this.bed?.tick(now);
    for (const e of this.emitters.values()) e.loop?.tick(now);
  }
}

function setPos(p: PannerNode, x: number, y: number, z: number): void {
  if (p.positionX) {
    p.positionX.value = x;
    p.positionY.value = y;
    p.positionZ.value = z;
  } else {
    p.setPosition(x, y, z);
  }
}
