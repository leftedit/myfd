// SUPER BILLIARDZ! — a mid-90s flat-shaded 3D pool mini-game, a homage to the PC pool
// simulators of that era: free camera around the cue ball, aiming guide lines, and a mouse
// stroke (pull the mouse back, push it forward to play the shot). Original code, art and sound.
//
// Clear the table: nine balls, always hit the lowest-numbered ball first. Clear all nine
// for a golden ticket. Fouls just put the balls back; take as many shots as you like.

import * as THREE from 'three';
import { Jukebox } from './jukebox';

// ------------------------------------------------------------------ table geometry (metres)
const L = 2.24, WD = 1.12; // playing surface: x along the length, z across
const HX = L / 2, HZ = WD / 2;
const R = 0.0286; // ball radius
const CG = 0.085; // corner pocket gap along each rail
const SG = 0.062; // side pocket half-gap
const E_BALL = 0.94;
const E_CUSH = 0.72;
const ROLL = 0.32; // rolling deceleration m/s²
const MAX_SPEED = 6.5;
const FOOT = { x: HX / 2, z: 0 };
const HEAD = { x: -HX / 2, z: 0 };

interface Seg {
  ax: number; az: number; bx: number; bz: number;
  rail: boolean; // a real cushion (drawn), not just a pocket jaw
}

const SEGS: Seg[] = [];
function seg(ax: number, az: number, bx: number, bz: number, rail = true) {
  SEGS.push({ ax, az, bx, bz, rail });
}
for (const sz of [-1, 1]) {
  // long rails, either side of the side pocket, with jaws angling into the pockets
  seg(-HX + CG, sz * HZ, -SG, sz * HZ);
  seg(SG, sz * HZ, HX - CG, sz * HZ);
  seg(-SG, sz * HZ, -SG + 0.014, sz * (HZ + 0.045), false);
  seg(SG, sz * HZ, SG - 0.014, sz * (HZ + 0.045), false);
  seg(-HX + CG, sz * HZ, -HX + CG - 0.035, sz * (HZ + 0.045), false);
  seg(HX - CG, sz * HZ, HX - CG + 0.035, sz * (HZ + 0.045), false);
}
for (const sx of [-1, 1]) {
  seg(sx * HX, -HZ + CG, sx * HX, HZ - CG);
  seg(sx * HX, -HZ + CG, sx * (HX + 0.045), -HZ + CG - 0.035, false);
  seg(sx * HX, HZ - CG, sx * (HX + 0.045), HZ - CG + 0.035, false);
}

interface Pocket { x: number; z: number; r: number }
const POCKETS: Pocket[] = [
  { x: -HX - 0.018, z: -HZ - 0.018, r: 0.06 },
  { x: HX + 0.018, z: -HZ - 0.018, r: 0.06 },
  { x: -HX - 0.018, z: HZ + 0.018, r: 0.06 },
  { x: HX + 0.018, z: HZ + 0.018, r: 0.06 },
  { x: 0, z: -HZ - 0.032, r: 0.056 },
  { x: 0, z: HZ + 0.032, r: 0.056 },
];

// ------------------------------------------------------------------ balls
const BALL_COL = ['#f4f4ec', '#f2c000', '#1438c8', '#d01818', '#6a1890', '#f07010', '#0a7a3a', '#7a1010', '#101010', '#f2c000'];

function ballTexture(n: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const g = c.getContext('2d')!;
  const col = BALL_COL[n];
  if (n === 9) {
    g.fillStyle = '#f4f4ec';
    g.fillRect(0, 0, 256, 128);
    g.fillStyle = col;
    g.fillRect(0, 34, 256, 60);
  } else {
    g.fillStyle = col;
    g.fillRect(0, 0, 256, 128);
  }
  if (n > 0) {
    for (const cx of [64, 192]) {
      g.fillStyle = '#f8f8f0';
      g.beginPath();
      g.ellipse(cx, 64, 20, 22, 0, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#000';
      g.font = 'bold 26px Arial, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(String(n), cx, 66);
    }
  } else {
    g.fillStyle = '#c02020'; // a little maker's spot on the cue ball
    g.beginPath();
    g.arc(64, 64, 4, 0, Math.PI * 2);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

interface Ball {
  n: number; // 0 = cue ball
  x: number;
  z: number;
  vx: number;
  vz: number;
  on: boolean; // still on the table
  sink: number; // > 0 while dropping into a pocket
  pocket?: Pocket;
  mesh: THREE.Mesh;
  shadow: THREE.Mesh;
}

// ------------------------------------------------------------------ sound
class Sfx {
  private noise: AudioBuffer | null = null;
  private lastAt = new Map<string, number>();
  constructor(private ctx: BaseAudioContext | null, private dest: AudioNode | null) {
    if (ctx) {
      const b = ctx.createBuffer(1, ctx.sampleRate * 0.2, ctx.sampleRate);
      const d = b.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      this.noise = b;
    }
  }
  private ok(kind: string, gap: number) {
    const now = performance.now();
    if ((this.lastAt.get(kind) ?? 0) > now - gap) return false;
    this.lastAt.set(kind, now);
    return true;
  }
  /** Ball on ball: a bright, short click. */
  click(speed: number) {
    if (!this.ctx || !this.dest || speed < 0.05 || !this.ok('click', 25)) return;
    const t = this.ctx.currentTime, v = Math.min(0.5, speed * 0.12);
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(2600 + Math.random() * 500, t);
    o.frequency.exponentialRampToValueAtTime(1500, t + 0.03);
    g.gain.setValueAtTime(v, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
    o.connect(g).connect(this.dest);
    o.start(t);
    o.stop(t + 0.06);
    this.burst(v * 0.6, 5000, 0.015);
  }
  /** Cushion: a soft thud. */
  thud(speed: number) {
    if (!this.ctx || !this.dest || speed < 0.08 || !this.ok('thud', 30)) return;
    const t = this.ctx.currentTime, v = Math.min(0.4, speed * 0.1);
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(140, t);
    o.frequency.exponentialRampToValueAtTime(70, t + 0.08);
    g.gain.setValueAtTime(v, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
    o.connect(g).connect(this.dest);
    o.start(t);
    o.stop(t + 0.12);
  }
  /** Into the pocket: a knock and a rattle down the return. */
  pocket() {
    if (!this.ctx || !this.dest) return;
    const t = this.ctx.currentTime;
    for (let i = 0; i < 5; i++) {
      const o = this.ctx.createOscillator(), g = this.ctx.createGain();
      const at = t + i * 0.07 + Math.random() * 0.02;
      o.type = 'triangle';
      o.frequency.value = 420 - i * 40 + Math.random() * 60;
      g.gain.setValueAtTime(0.25 / (i + 1), at);
      g.gain.exponentialRampToValueAtTime(0.001, at + 0.06);
      o.connect(g).connect(this.dest);
      o.start(at);
      o.stop(at + 0.08);
    }
  }
  /** Cue tip on the cue ball. */
  strike(speed: number) {
    if (!this.ctx || !this.dest) return;
    this.burst(Math.min(0.6, 0.1 + speed * 0.08), 3000, 0.03);
    this.click(speed * 0.6);
  }
  private burst(v: number, freq: number, len: number) {
    if (!this.ctx || !this.dest || !this.noise) return;
    const t = this.ctx.currentTime;
    const s = this.ctx.createBufferSource(), f = this.ctx.createBiquadFilter(), g = this.ctx.createGain();
    s.buffer = this.noise;
    f.type = 'bandpass';
    f.frequency.value = freq;
    g.gain.setValueAtTime(v, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + len);
    s.connect(f).connect(g).connect(this.dest);
    s.start(t);
    s.stop(t + len + 0.01);
  }
  chime(notes: number[], step = 0.12) {
    if (!this.ctx || !this.dest) return;
    const t = this.ctx.currentTime;
    notes.forEach((n, i) => {
      const o = this.ctx!.createOscillator(), g = this.ctx!.createGain();
      o.type = 'triangle';
      o.frequency.value = 440 * Math.pow(2, (n - 69) / 12);
      g.gain.setValueAtTime(0.15, t + i * step);
      g.gain.exponentialRampToValueAtTime(0.001, t + i * step + step * 2.5);
      o.connect(g).connect(this.dest!);
      o.start(t + i * step);
      o.stop(t + i * step + step * 2.6);
    });
  }
}

// ------------------------------------------------------------------ the game
type State = 'title' | 'aim' | 'roll' | 'won';

export interface PoolOptions {
  audio: { ctx: BaseAudioContext; dest: AudioNode } | null;
  onExit(result: { completed: boolean }): void;
  /** Called when a rack is cleared; return true if this awarded a new golden ticket. */
  onComplete(): boolean;
}

const VW = 640, VH = 480; // render resolution: very 1996

export class PoolGame {
  private root: HTMLDivElement;
  private wrap: HTMLDivElement;
  private canvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(50, VW / VH, 0.02, 60);
  private balls: Ball[] = [];
  private cue!: THREE.Group;
  private guide!: THREE.LineSegments;
  private sfx: Sfx;
  private hud: Record<string, HTMLElement> = {};
  private lampShade?: THREE.Object3D;
  private juke: Jukebox | null = null;
  private jukeTimer = 0;

  private state: State = 'title';
  private aim = 0; // radians, direction the cue ball will travel (in x/z)
  private pitch = 0.32;
  private dist = 1.1;
  private overhead = false;
  private guides = true;
  private ballInHand = true;
  // stroke
  private stroking = false; // mouse button held
  private draw = 0; // how far the cue is pulled back (m)
  private strokeV = 0; // smoothed forward mouse speed
  private charging = false; // space bar
  private charge = 0;
  private chargeT = 0;
  // shot bookkeeping
  private firstHit: number | null = null;
  private pottedThisShot: Ball[] = [];
  private lowestAtShot = 1;
  private shots = 0;
  private fouls = 0;
  private racks = 0;
  private completed = false;
  private wonTicket = false;
  private keys = new Set<string>();
  private raf = 0;
  private last = performance.now();
  private acc = 0;
  private msgTimer = 0;
  private camFrom = new THREE.Vector3();
  private camAt = new THREE.Vector3();

  private onKeyDown = (e: KeyboardEvent) => this.keyDown(e);
  private onKeyUp = (e: KeyboardEvent) => this.keyUp(e);
  private onMouseMove = (e: MouseEvent) => this.mouseMove(e);
  private onMouseUp = (e: MouseEvent) => {
    if (e.button === 0) this.endStroke();
  };
  private onLockChange = () => this.lockChanged();
  private onResize = () => this.fit();

  constructor(host: HTMLElement, private opts: PoolOptions) {
    this.sfx = new Sfx(opts.audio?.ctx ?? null, opts.audio?.dest ?? null);
    this.root = document.createElement('div');
    this.root.className = 'minigame pool';
    this.root.innerHTML = `<div class="pool-wrap">
      <canvas></canvas>
      <div class="pool-top">
        <div class="pool-logo">SUPER BILLIARDZ!</div>
        <div class="pool-stats"></div>
        <div class="pool-ticket"></div>
      </div>
      <div class="pool-bottom"></div>
      <div class="pool-power"><div class="fill"></div><span>POWER</span></div>
      <div class="pool-msg"></div>
      <div class="pool-juke"></div>
      <div class="pool-card"></div>
    </div>`;
    host.appendChild(this.root);
    this.wrap = this.root.querySelector('.pool-wrap')!;
    this.canvas = this.root.querySelector('canvas')!;
    for (const k of ['stats', 'bottom', 'msg', 'card', 'power', 'ticket', 'juke']) this.hud[k] = this.root.querySelector(`.pool-${k}`)!;
    if (opts.audio) {
      this.juke = new Jukebox(opts.audio.ctx, opts.audio.dest);
      this.juke.onSong = (title, artist) => this.nowPlaying(title, artist);
      this.juke.start();
    }
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: false });
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(VW, VH, false);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.buildRoom();
    this.buildTable();
    this.buildBalls();
    this.buildCue();
    this.rack();
    this.fit();

    this.canvas.addEventListener('mousedown', (e) => this.mouseDown(e));
    this.canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.dist = Math.max(0.3, Math.min(3.2, this.dist * (e.deltaY > 0 ? 1.1 : 0.9)));
    }, { passive: false });
    this.hud.card.addEventListener('click', (e) => this.cardClick(e));
    window.addEventListener('keydown', this.onKeyDown, true);
    window.addEventListener('keyup', this.onKeyUp, true);
    document.addEventListener('mousemove', this.onMouseMove);
    window.addEventListener('mouseup', this.onMouseUp);
    document.addEventListener('pointerlockchange', this.onLockChange);
    window.addEventListener('resize', this.onResize);
    this.showTitle();
    this.raf = requestAnimationFrame(this.frame);
  }

  private fit() {
    const s = Math.min((window.innerWidth - 20) / VW, (window.innerHeight - 20) / VH);
    this.wrap.style.width = `${Math.floor(VW * s)}px`;
    this.wrap.style.height = `${Math.floor(VH * s)}px`;
    this.wrap.style.fontSize = `${Math.max(12, Math.round((VH * s) / 30))}px`; // HUD scales with the screen
  }

  close() {
    cancelAnimationFrame(this.raf);
    this.juke?.stop();
    clearTimeout(this.jukeTimer);
    window.removeEventListener('keydown', this.onKeyDown, true);
    window.removeEventListener('keyup', this.onKeyUp, true);
    document.removeEventListener('mousemove', this.onMouseMove);
    window.removeEventListener('mouseup', this.onMouseUp);
    document.removeEventListener('pointerlockchange', this.onLockChange);
    window.removeEventListener('resize', this.onResize);
    if (document.pointerLockElement === this.canvas) document.exitPointerLock();
    this.renderer.dispose();
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      const mat = m.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
      else mat?.dispose();
    });
    this.root.remove();
  }

  private exit() {
    this.close();
    this.opts.onExit({ completed: this.completed });
  }

  // ---------------------------------------------------------------- building the scene
  private mat(col: string, flat = true) {
    return new THREE.MeshLambertMaterial({ color: col, flatShading: flat });
  }

  private box(col: string, x: number, y: number, z: number, sx: number, sy: number, sz: number, parent: THREE.Object3D = this.scene) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), this.mat(col));
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  }

  private buildRoom() {
    const s = this.scene;
    s.background = new THREE.Color('#2a1410');
    s.add(new THREE.HemisphereLight('#fff4e0', '#301810', 0.9));
    const sun = new THREE.DirectionalLight('#ffffff', 1.1);
    sun.position.set(0.6, 3, 0.9);
    s.add(sun);
    const lamp = new THREE.PointLight('#fff0c8', 2.2, 6, 1.2);
    lamp.position.set(0, 1.2, 0);
    s.add(lamp);
    const FLOOR = -0.78;
    // carpet and panelled walls
    this.box('#6a0c0c', 0, FLOOR - 0.01, 0, 9, 0.02, 7);
    for (const [x, z, w, d] of [[0, -3.5, 9, 0.1], [0, 3.5, 9, 0.1], [-4.5, 0, 0.1, 7], [4.5, 0, 0.1, 7]] as const) {
      this.box('#5a2018', x, FLOOR + 1.6, z, w, 3.2, d);
      // raised panels on the long walls
      if (d < 0.2)
        for (let i = -3; i <= 3; i++) {
          const pz = z > 0 ? z - 0.06 : z + 0.06;
          this.box('#4a1810', i * 1.2, FLOOR + 1.6, pz, 1.0, 0.9, 0.04);
          this.box('#3a120c', i * 1.2, FLOOR + 0.55, pz, 1.0, 0.5, 0.04);
        }
    }
    this.box('#3a2010', 0, FLOOR + 0.9, -3.42, 9, 0.06, 0.08); // dado rail
    this.box('#3a2010', 0, FLOOR + 0.9, 3.42, 9, 0.06, 0.08);
    this.box('#d8c89a', -2.6, FLOOR + 1.6, -3.1, 0.6, 3.2, 0.6); // a cream pillar
    // cue rack on the back wall
    this.box('#5a3a1a', 2.2, FLOOR + 1.0, -3.38, 1.4, 0.08, 0.12);
    for (let i = 0; i < 5; i++) {
      const c = this.box('#c8a060', 1.7 + i * 0.25, FLOOR + 1.6, -3.38, 0.025, 1.3, 0.025);
      this.box('#6a1010', 1.7 + i * 0.25, FLOOR + 1.15, -3.38, 0.035, 0.4, 0.035);
      c.rotation.z = 0.02;
    }
    // stools with green seats
    for (const [x, z] of [[-1.9, -2.2], [1.2, -2.4], [2.4, 2.3]] as const) {
      this.box('#1e4a1e', x, FLOOR + 0.78, z, 0.42, 0.08, 0.42);
      for (const [dx, dz] of [[-0.15, -0.15], [0.15, -0.15], [-0.15, 0.15], [0.15, 0.15]]) this.box('#3a1a0c', x + dx, FLOOR + 0.37, z + dz, 0.04, 0.74, 0.04);
      this.box('#3a1a0c', x, FLOOR + 0.28, z, 0.34, 0.03, 0.03);
    }
    // hanging lamp over the table
    const shade = new THREE.Mesh(new THREE.ConeGeometry(0.45, 0.22, 8, 1, true), new THREE.MeshLambertMaterial({ color: '#1e5a28', flatShading: true, side: THREE.DoubleSide }));
    shade.position.set(0, 1.25, 0);
    s.add(shade);
    this.lampShade = shade;
    this.box('#202020', 0, 0.65, 0, 0.015, 1.1, 0.015, shade); // flex up to the ceiling
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6), new THREE.MeshBasicMaterial({ color: '#fff8d0' }));
    bulb.position.set(0, 1.17, 0);
    shade.add(bulb);
    bulb.position.set(0, -0.08, 0);
  }

  private buildTable() {
    const cloth = '#00a02c', cush = '#008a24', wood = '#8a5a2a', woodDark = '#5a3418', metal = '#b8b8b8';
    // cloth (a touch bigger than the playing area, under the cushions)
    const c = new THREE.Mesh(new THREE.PlaneGeometry(L + 0.12, WD + 0.12), this.mat(cloth));
    c.rotation.x = -Math.PI / 2;
    this.scene.add(c);
    // head string (a faint line)
    const hs = new THREE.Mesh(new THREE.PlaneGeometry(0.004, WD), new THREE.MeshBasicMaterial({ color: '#30b850' }));
    hs.rotation.x = -Math.PI / 2;
    hs.position.set(HEAD.x, 0.0006, 0);
    this.scene.add(hs);
    // cushions along each rail segment
    for (const sgm of SEGS) {
      if (!sgm.rail) continue;
      const len = Math.hypot(sgm.bx - sgm.ax, sgm.bz - sgm.az);
      const horiz = sgm.az === sgm.bz;
      const out = horiz ? Math.sign(sgm.az) : Math.sign(sgm.ax);
      const m = this.box(cush, (sgm.ax + sgm.bx) / 2 + (horiz ? 0 : out * 0.024), 0.02, (sgm.az + sgm.bz) / 2 + (horiz ? out * 0.024 : 0), horiz ? len + 0.03 : 0.05, 0.04, horiz ? 0.05 : len + 0.03);
      m.userData.cushion = true;
    }
    // wooden rails, body, legs
    const RW = 0.13, rx = HX + 0.05 + RW / 2, rz = HZ + 0.05 + RW / 2;
    this.box(wood, 0, 0.025, -rz, L + 0.1 + RW * 2, 0.05, RW);
    this.box(wood, 0, 0.025, rz, L + 0.1 + RW * 2, 0.05, RW);
    this.box(wood, -rx, 0.025, 0, RW, 0.05, WD + 0.1);
    this.box(wood, rx, 0.025, 0, RW, 0.05, WD + 0.1);
    this.box(woodDark, 0, -0.18, 0, L + 0.36, 0.34, WD + 0.36); // top sits just under the cloth
    for (const [x, z] of [[-HX, -HZ], [HX, -HZ], [-HX, HZ], [HX, HZ], [0, -HZ], [0, HZ]]) this.box(woodDark, x * 0.92, -0.52, z * 0.85, 0.16, 0.5, 0.16);
    // diamonds (sights) on the rails
    const dmat = new THREE.MeshBasicMaterial({ color: '#f4f4f4' });
    const diamond = (x: number, z: number) => {
      const d = new THREE.Mesh(new THREE.PlaneGeometry(0.03, 0.012), dmat);
      d.rotation.x = -Math.PI / 2;
      d.position.set(x, 0.0505, z);
      this.scene.add(d);
    };
    for (let i = 1; i < 8; i++) if (i !== 4) for (const s of [-1, 1]) diamond(-HX + (L * i) / 8, s * rz);
    for (let i = 1; i < 4; i++) for (const s of [-1, 1]) diamond(s * rx, -HZ + (WD * i) / 4);
    // metal pocket castings and the holes
    const hole = new THREE.MeshBasicMaterial({ color: '#000000' });
    for (const p of POCKETS) {
      const side = p.x === 0, sx = Math.sign(p.x), sz = Math.sign(p.z);
      if (side) this.box(metal, 0, 0.028, p.z + sz * 0.06, 0.2, 0.056, 0.13);
      else this.box(metal, p.x + sx * 0.08, 0.028, p.z + sz * 0.08, 0.18, 0.056, 0.18);
      const disc = (r: number, x: number, y: number, z: number) => {
        const h = new THREE.Mesh(new THREE.CircleGeometry(r, 10), hole);
        h.rotation.x = -Math.PI / 2;
        h.position.set(x, y, z);
        this.scene.add(h);
      };
      disc(p.r + 0.004, p.x, 0.0008, p.z); // the mouth, on the cloth
      disc(0.05, p.x + sx * 0.03, 0.0566, p.z + sz * 0.03); // the hole through the casting
    }
    // guide lines
    this.guide = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: '#ffffff' }));
    this.guide.position.y = 0.002;
    this.scene.add(this.guide);
  }

  private buildBalls() {
    const geo = new THREE.SphereGeometry(R, 20, 14);
    const sgeo = new THREE.CircleGeometry(R * 1.05, 12);
    const smat = new THREE.MeshBasicMaterial({ color: '#000000', transparent: true, opacity: 0.35 });
    for (let n = 0; n <= 9; n++) {
      const mesh = new THREE.Mesh(geo, new THREE.MeshPhongMaterial({ map: ballTexture(n), shininess: 70, specular: '#555555' }));
      mesh.rotation.set(Math.random() * 6, Math.random() * 6, 0);
      const shadow = new THREE.Mesh(sgeo, smat);
      shadow.rotation.x = -Math.PI / 2;
      this.scene.add(mesh, shadow);
      this.balls.push({ n, x: 0, z: 0, vx: 0, vz: 0, on: true, sink: 0, mesh, shadow });
    }
  }

  private buildCue() {
    // Built along +Y from the butt (y=0) to the tip (y=1.45), then oriented each frame.
    const g = new THREE.Group();
    const part = (col: string, r0: number, r1: number, y0: number, y1: number) => {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(r1, r0, y1 - y0, 10), new THREE.MeshLambertMaterial({ color: col, flatShading: true }));
      m.position.y = (y0 + y1) / 2;
      g.add(m);
    };
    part('#2a0a06', 0.0152, 0.015, 0, 0.04); // bumper
    part('#7a1a10', 0.015, 0.0125, 0.04, 0.6); // butt
    part('#d8c070', 0.0125, 0.0068, 0.6, 1.42); // shaft
    part('#f4f4f0', 0.0068, 0.0066, 1.42, 1.44); // ferrule
    part('#3050a0', 0.0066, 0.0064, 1.44, 1.45); // chalked tip
    this.cue = g;
    this.scene.add(g);
  }

  // ---------------------------------------------------------------- racking
  private rack() {
    const order = [1, 2, 3, 4, 9, 5, 6, 7, 8]; // 1 at the apex, 9 in the middle
    const rows = [1, 2, 3, 2, 1];
    const dx = R * 2 * 0.866 + 0.0004, dz = R * 2 + 0.0004;
    let k = 0;
    rows.forEach((count, row) => {
      for (let i = 0; i < count; i++) {
        const b = this.balls[order[k++]];
        b.x = FOOT.x + row * dx;
        b.z = (i - (count - 1) / 2) * dz;
      }
    });
    for (const b of this.balls) {
      b.vx = b.vz = 0;
      b.on = true;
      b.sink = 0;
      b.mesh.visible = b.shadow.visible = true;
    }
    const cue = this.balls[0];
    cue.x = HEAD.x;
    cue.z = 0;
    this.aim = 0;
    this.ballInHand = true;
    this.racks++;
    this.shots = 0;
    this.fouls = 0;
  }

  // ---------------------------------------------------------------- input
  private keyDown(e: KeyboardEvent) {
    e.stopPropagation();
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Tab'].includes(e.code)) e.preventDefault();
    this.keys.add(e.code);
    if (e.repeat) return;
    if (e.code === 'Escape') return this.exit();
    if (e.code === 'KeyJ') return this.juke?.skip();
    if (e.code === 'KeyM' && this.juke) {
      const muted = this.juke.toggleMute();
      this.showJuke(muted ? '♪ JUKEBOX — <em>music off (M to switch back on)</em>' : '♪ JUKEBOX — <em>music on</em>', 2500);
      return;
    }
    if (this.state === 'title') {
      if (e.code === 'Enter' || e.code === 'Space') this.startPlay();
      return;
    }
    if (this.state === 'won') {
      if (e.code === 'Digit1' || e.code === 'Enter') this.playAgain();
      else if (e.code === 'Digit2') this.exit();
      return;
    }
    if (e.code === 'KeyG') this.guides = !this.guides;
    else if (e.code === 'KeyV') this.overhead = !this.overhead;
    else if (e.code === 'KeyR') {
      this.rack();
      this.message('NEW RACK');
    } else if (e.code === 'Space' && this.state === 'aim' && !this.stroking) {
      this.charging = true;
      this.chargeT = 0;
    }
  }

  private keyUp(e: KeyboardEvent) {
    e.stopPropagation();
    this.keys.delete(e.code);
    if (e.code === 'Space' && this.charging) {
      this.charging = false;
      if (this.state === 'aim') this.shoot(0.25 + this.charge * (MAX_SPEED - 0.25));
      this.charge = 0;
    }
  }

  private mouseDown(e: MouseEvent) {
    if (this.state === 'title' || this.state === 'won') return;
    if (document.pointerLockElement !== this.canvas) {
      this.canvas.requestPointerLock()?.catch?.(() => {});
      return;
    }
    if (e.button === 0 && this.state === 'aim') {
      this.stroking = true;
      this.draw = 0;
      this.strokeV = 0;
    }
  }

  private endStroke() {
    if (!this.stroking) return;
    this.stroking = false;
    this.draw = 0;
  }

  private mouseMove(e: MouseEvent) {
    if (document.pointerLockElement !== this.canvas || this.state === 'title' || this.state === 'won') return;
    const fine = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
    if (this.stroking && this.state === 'aim') {
      // Pull the mouse back (down) to draw the cue; push forward (up) to play the shot.
      const dy = e.movementY;
      this.strokeV = this.strokeV * 0.6 + -dy * 0.4;
      const before = this.draw;
      this.draw = Math.max(0, Math.min(0.32, this.draw + dy * 0.0012));
      if (dy < 0 && before > 0.004 && this.draw === 0) {
        this.stroking = false;
        this.shoot(Math.max(0.15, Math.min(MAX_SPEED, this.strokeV * 0.16)));
      }
      return;
    }
    if (this.state === 'aim' || this.state === 'roll') {
      this.aim += e.movementX * (fine ? 0.00025 : 0.0028);
      this.pitch = Math.max(0.04, Math.min(1.45, this.pitch + e.movementY * 0.003));
    }
  }

  private lockChanged() {
    if (document.pointerLockElement !== this.canvas) this.endStroke();
    this.updateBottom();
  }

  // ---------------------------------------------------------------- flow
  private showTitle() {
    this.state = 'title';
    this.hud.card.className = 'pool-card show title';
    this.hud.card.innerHTML = `<div class="logo3d">SUPER<br>BILLIARDZ!</div>
      <div class="tag">Nine balls. Six pockets. No mercy.</div>
      <div class="how">
        <b>Mouse</b> aim &amp; look &nbsp;·&nbsp; <b>Shift</b> fine aim &nbsp;·&nbsp; <b>Wheel</b> zoom<br>
        <b>Hold left button</b>, pull the mouse back, then push it forward to strike<br>
        or <b>hold Space</b> for power, release to shoot<br>
        <b>WASD</b> move the cue ball when it's in hand &nbsp;·&nbsp; <b>G</b> guides &nbsp;·&nbsp; <b>V</b> overhead &nbsp;·&nbsp; <b>R</b> re-rack &nbsp;·&nbsp; <b>J</b> next song &nbsp;·&nbsp; <b>M</b> music<br>
        Always hit the <b>lowest ball</b> first. Clear all nine to win a golden ticket.
      </div>
      <button data-act="play">RACK 'EM UP</button> <button data-act="quit">Quit</button>`;
    this.updateHud();
  }

  private cardClick(e: MouseEvent) {
    const act = (e.target as HTMLElement).dataset.act;
    if (act === 'play') this.startPlay();
    else if (act === 'again') this.playAgain();
    else if (act === 'quit') this.exit();
  }

  private startPlay() {
    this.hud.card.className = 'pool-card';
    this.state = 'aim';
    this.canvas.requestPointerLock()?.catch?.(() => {});
    this.sfx.chime([60, 64, 67, 72]);
    this.message('BREAK!');
    this.updateHud();
  }

  private playAgain() {
    this.hud.card.className = 'pool-card';
    this.rack();
    this.state = 'aim';
    this.canvas.requestPointerLock()?.catch?.(() => {});
    this.message('BREAK!');
    this.updateHud();
  }

  private lowestOnTable(): number {
    for (let n = 1; n <= 9; n++) if (this.balls[n].on) return n;
    return 0;
  }

  private shoot(speed: number) {
    const cue = this.balls[0];
    cue.vx = Math.cos(this.aim) * speed;
    cue.vz = Math.sin(this.aim) * speed;
    this.firstHit = null;
    this.pottedThisShot = [];
    this.lowestAtShot = this.lowestOnTable();
    this.ballInHand = false;
    this.state = 'roll';
    this.shots++;
    this.draw = 0;
    this.sfx.strike(speed);
    this.updateHud();
  }

  /** All balls stopped: apply the rules. */
  private endShot() {
    const cue = this.balls[0];
    const scratched = this.pottedThisShot.includes(cue);
    let why = '';
    if (scratched) why = 'SCRATCH!';
    else if (this.firstHit === null) why = 'FOUL: NO BALL HIT';
    else if (this.firstHit !== this.lowestAtShot) why = `FOUL: HIT THE ${this.lowestAtShot} FIRST`;
    if (why) {
      this.fouls++;
      // Put back anything potted on a foul
      for (const b of this.pottedThisShot) if (b.n !== 0) this.respot(b);
      if (scratched) {
        cue.on = true;
        cue.sink = 0;
        cue.mesh.visible = cue.shadow.visible = true;
        this.placeFree(cue, HEAD.x, 0, -1);
        this.ballInHand = true;
      }
      this.message(why + (scratched ? ' BALL IN HAND' : ''), true);
      this.sfx.chime([62, 58], 0.15);
    } else if (this.pottedThisShot.length) {
      const left = this.balls.filter((b) => b.n > 0 && b.on).length;
      if (!left) return this.win();
      this.message(this.pottedThisShot.length > 1 ? `${this.pottedThisShot.length} BALLS! LOVELY.` : pickOne(['NICE SHOT!', 'IN THE HOLE!', 'SMOOTH.', 'TEXTBOOK.', 'GET IN!']));
      this.sfx.chime([72, 76]);
    }
    this.state = 'aim';
    // Point the next shot at the new lowest ball, as a courtesy
    const target = this.balls[this.lowestOnTable()];
    if (target && target.on) this.aim = Math.atan2(target.z - cue.z, target.x - cue.x);
    this.updateHud();
  }

  private respot(b: Ball) {
    b.on = true;
    b.sink = 0;
    b.vx = b.vz = 0;
    b.mesh.visible = b.shadow.visible = true;
    this.placeFree(b, FOOT.x, 0, 1);
  }

  /** Put a ball at (x, z), sliding it along the table length until there is room. */
  private placeFree(b: Ball, x: number, z: number, dir: number) {
    for (let k = 0; k < 80; k++) {
      const off = (k % 2 ? 1 : -1) * Math.ceil(k / 2); // 0, +1, -1, +2, -2 …
      const tx = Math.max(-HX + R, Math.min(HX - R, x + dir * off * R * 2.05));
      if (this.balls.every((o) => o === b || !o.on || Math.hypot(o.x - tx, o.z - z) > R * 2.05)) {
        b.x = tx;
        b.z = z;
        return;
      }
    }
    b.x = x;
    b.z = z;
  }

  private win() {
    this.state = 'won';
    this.completed = true;
    this.wonTicket = this.opts.onComplete();
    if (document.pointerLockElement === this.canvas) document.exitPointerLock();
    this.sfx.chime([60, 64, 67, 72, 76, 79, 84], 0.1);
    this.hud.card.className = 'pool-card show won';
    this.hud.card.innerHTML = `<div class="logo3d small">TABLE CLEARED!</div>
      <div class="tag">${this.shots} shots · ${this.fouls} foul${this.fouls === 1 ? '' : 's'}</div>
      ${this.wonTicket ? `<div class="ticket">★ YOU WIN ONE GOLDEN TICKET! ★</div>` : `<div class="tag">A true hustler.</div>`}
      <button data-act="again">1. Play again</button> <button data-act="quit">2. Quit</button>`;
    this.updateHud();
  }

  private nowPlaying(title: string, artist: string) {
    this.showJuke(`♪ NOW PLAYING — ${title} <em>· ${artist}</em>`, 6000);
  }

  private showJuke(html: string, ms: number) {
    const j = this.hud.juke;
    j.innerHTML = html;
    j.classList.add('show');
    clearTimeout(this.jukeTimer);
    this.jukeTimer = window.setTimeout(() => j.classList.remove('show'), ms);
  }

  private message(text: string, bad = false) {
    const m = this.hud.msg;
    m.textContent = text;
    m.className = `pool-msg show${bad ? ' bad' : ''}`;
    clearTimeout(this.msgTimer);
    this.msgTimer = window.setTimeout(() => (m.className = 'pool-msg'), 1800);
  }

  private updateHud() {
    const left = this.balls.filter((b) => b.n > 0 && b.on).length;
    const low = this.lowestOnTable();
    const ballStyle = (n: number) =>
      n === 9 ? 'background:linear-gradient(#fff 30%, #f2c000 30%, #f2c000 70%, #fff 70%)' : `background:${BALL_COL[n]};color:${n === 8 || n === 2 || n === 4 || n === 7 ? '#fff' : '#000'}`;
    this.hud.stats.innerHTML = `<span>RACK<b>${this.racks}</b></span><span>SHOTS<b>${this.shots}</b></span><span>FOULS<b>${this.fouls}</b></span><span>BALLS LEFT<b>${left}</b></span>${low ? `<span class="next">NEXT BALL<i style="${ballStyle(low)}">${low}</i></span>` : ''}`;
    this.updateBottom();
  }

  private updateBottom() {
    const locked = document.pointerLockElement === this.canvas;
    let t = '';
    if (this.state === 'aim')
      t = !locked
        ? 'Click the table to take the cue'
        : this.ballInHand
          ? 'BALL IN HAND — WASD to place it, then shoot'
          : 'Hold button: pull back, push forward to shoot · Space = power shot';
    else if (this.state === 'roll') t = 'Balls rolling… move the mouse to look around';
    this.hud.bottom.innerHTML = `<span>${t}</span><span class="keys">G guides ${this.guides ? 'ON' : 'OFF'} · V view · J next song · M music · Esc quit</span>`;
  }

  // ---------------------------------------------------------------- physics
  private step(h: number) {
    const bs = this.balls;
    for (const b of bs) {
      if (!b.on) continue;
      const s = Math.hypot(b.vx, b.vz);
      if (s > 0) {
        const ns = Math.max(0, s - (ROLL + 0.08 * s) * h);
        if (ns < 0.004) b.vx = b.vz = 0;
        else {
          b.vx *= ns / s;
          b.vz *= ns / s;
        }
        b.x += b.vx * h;
        b.z += b.vz * h;
      }
    }
    // ball-ball
    for (let i = 0; i < bs.length; i++) {
      const a = bs[i];
      if (!a.on) continue;
      for (let j = i + 1; j < bs.length; j++) {
        const b = bs[j];
        if (!b.on) continue;
        const dx = b.x - a.x, dz = b.z - a.z;
        const d2 = dx * dx + dz * dz;
        if (d2 >= 4 * R * R || d2 === 0) continue;
        const d = Math.sqrt(d2), nx = dx / d, nz = dz / d;
        const push = (2 * R - d) / 2;
        a.x -= nx * push;
        a.z -= nz * push;
        b.x += nx * push;
        b.z += nz * push;
        const rel = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz;
        if (rel <= 0) continue;
        const jn = ((1 + E_BALL) / 2) * rel;
        a.vx -= jn * nx;
        a.vz -= jn * nz;
        b.vx += jn * nx;
        b.vz += jn * nz;
        if (this.firstHit === null && (a.n === 0 || b.n === 0)) this.firstHit = a.n === 0 ? b.n : a.n;
        this.sfx.click(rel);
      }
    }
    // cushions and pocket jaws
    for (const b of bs) {
      if (!b.on) continue;
      for (const s of SEGS) {
        const ex = s.bx - s.ax, ez = s.bz - s.az;
        const len2 = ex * ex + ez * ez;
        let t = ((b.x - s.ax) * ex + (b.z - s.az) * ez) / len2;
        t = Math.max(0, Math.min(1, t));
        const cx = s.ax + ex * t, cz = s.az + ez * t;
        const dx = b.x - cx, dz = b.z - cz;
        const d2 = dx * dx + dz * dz;
        if (d2 >= R * R || d2 === 0) continue;
        const d = Math.sqrt(d2), nx = dx / d, nz = dz / d;
        b.x = cx + nx * R;
        b.z = cz + nz * R;
        const vn = b.vx * nx + b.vz * nz;
        if (vn >= 0) continue;
        b.vx -= (1 + E_CUSH) * vn * nx;
        b.vz -= (1 + E_CUSH) * vn * nz;
        // cushions take a little pace off along the rail too
        b.vx *= 0.97;
        b.vz *= 0.97;
        this.sfx.thud(-vn);
      }
      // pockets
      for (const p of POCKETS) {
        if (Math.hypot(b.x - p.x, b.z - p.z) < p.r) {
          this.pot(b, p);
          break;
        }
      }
      if (b.on && (Math.abs(b.x) > HX + 0.09 || Math.abs(b.z) > HZ + 0.09)) {
        // escaped past the jaws somehow: count it as down the nearest pocket
        let best = POCKETS[0];
        for (const p of POCKETS) if (Math.hypot(b.x - p.x, b.z - p.z) < Math.hypot(b.x - best.x, b.z - best.z)) best = p;
        this.pot(b, best);
      }
    }
  }

  private pot(b: Ball, p: Pocket) {
    b.on = false;
    b.sink = 1;
    b.pocket = p;
    b.vx = b.vz = 0;
    this.pottedThisShot.push(b);
    this.sfx.pocket();
  }

  private moving(): boolean {
    return this.balls.some((b) => (b.on && (b.vx !== 0 || b.vz !== 0)) || b.sink > 0);
  }

  // ---------------------------------------------------------------- per frame
  private frame = (now: number) => {
    this.raf = requestAnimationFrame(this.frame);
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    this.update(dt);
    this.render(dt);
  };

  private update(dt: number) {
    if (this.state === 'title') {
      this.aim += dt * 0.15; // slow attract-mode orbit
      return;
    }
    // keyboard aim and look
    const k = (c: string) => this.keys.has(c);
    const fine = k('ShiftLeft') || k('ShiftRight');
    if (this.state === 'aim' || this.state === 'roll') {
      if (k('ArrowLeft')) this.aim -= dt * (fine ? 0.05 : 0.8);
      if (k('ArrowRight')) this.aim += dt * (fine ? 0.05 : 0.8);
      if (k('ArrowUp')) this.pitch = Math.min(1.45, this.pitch + dt * 0.8);
      if (k('ArrowDown')) this.pitch = Math.max(0.04, this.pitch - dt * 0.8);
    }
    if (this.state === 'aim' && this.ballInHand) {
      const cue = this.balls[0];
      // WASD relative to the view
      const f = (k('KeyW') ? 1 : 0) - (k('KeyS') ? 1 : 0), s = (k('KeyD') ? 1 : 0) - (k('KeyA') ? 1 : 0);
      if (f || s) {
        const ca = Math.cos(this.aim), sa = Math.sin(this.aim);
        const nx = cue.x + (ca * f - sa * s) * dt * 0.5, nz = cue.z + (sa * f + ca * s) * dt * 0.5;
        const ok = nx > -HX + R && nx < (this.shots === 0 ? HEAD.x : HX - R) && Math.abs(nz) < HZ - R &&
          this.balls.every((o) => o.n === 0 || !o.on || Math.hypot(o.x - nx, o.z - nz) > R * 2.02);
        if (ok) {
          cue.x = nx;
          cue.z = nz;
        }
      }
    }
    if (this.charging) {
      this.chargeT += dt;
      this.charge = 0.5 - 0.5 * Math.cos(this.chargeT * 2.2); // swings 0..1..0
    }
    if (this.state === 'roll') {
      this.acc += dt;
      const H = 1 / 600;
      let n = 0;
      while (this.acc >= H && n < 60) {
        this.step(H);
        this.acc -= H;
        n++;
      }
      // potted balls drop out of sight
      for (const b of this.balls)
        if (b.sink > 0) {
          b.sink -= dt * 4;
          if (b.sink <= 0) {
            b.sink = 0;
            b.mesh.visible = b.shadow.visible = false;
          }
        }
      // rolling: spin each ball about the axis across its motion
      for (const b of this.balls) {
        const s = Math.hypot(b.vx, b.vz);
        if (!b.on || s === 0) continue;
        const axis = new THREE.Vector3(b.vz, 0, -b.vx).normalize();
        b.mesh.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(axis, (s * dt) / R));
      }
      if (!this.moving()) this.endShot();
    }
  }

  private render(dt: number) {
    for (const b of this.balls) {
      const y = b.sink > 0 ? R - (1 - b.sink) * R * 2.2 : R;
      const px = b.sink > 0 && b.pocket ? b.x + (b.pocket.x - b.x) * (1 - b.sink) : b.x;
      const pz = b.sink > 0 && b.pocket ? b.z + (b.pocket.z - b.z) * (1 - b.sink) : b.z;
      b.mesh.position.set(px, y, pz);
      b.shadow.position.set(px + 0.006, 0.0009, pz + 0.008);
      b.shadow.visible = b.on;
    }
    const cue = this.balls[0];
    const dirX = Math.cos(this.aim), dirZ = Math.sin(this.aim);
    // camera
    let from: THREE.Vector3, at: THREE.Vector3;
    if (this.lampShade) this.lampShade.visible = !this.overhead;
    if (this.overhead) {
      from = new THREE.Vector3(0.001, 2.6, 0.35);
      at = new THREE.Vector3(0, 0, 0);
    } else {
      const target = this.state === 'title' ? new THREE.Vector3(0, 0, 0) : new THREE.Vector3(cue.x, R, cue.z);
      const dist = this.state === 'title' ? 2.4 : this.dist;
      const pitch = this.state === 'title' ? 0.45 : this.pitch;
      from = new THREE.Vector3(target.x - dirX * dist * Math.cos(pitch), target.y + dist * Math.sin(pitch), target.z - dirZ * dist * Math.cos(pitch));
      at = target.clone().add(new THREE.Vector3(dirX * 0.25, 0, dirZ * 0.25));
    }
    const ease = this.state === 'roll' ? 1 - Math.pow(0.2, dt) : 1 - Math.pow(0.0001, dt);
    this.camFrom.lerp(from, this.camFrom.lengthSq() ? ease : 1);
    this.camAt.lerp(at, this.camAt.lengthSq() ? ease : 1);
    this.camera.position.copy(this.camFrom);
    this.camera.lookAt(this.camAt);

    // cue stick: behind the cue ball, slightly raised at the butt
    const showCue = this.state === 'aim' && cue.on;
    this.cue.visible = showCue;
    if (showCue) {
      const pull = this.stroking ? this.draw : this.charging ? this.charge * 0.3 : 0;
      const elev = 0.07;
      const axis = new THREE.Vector3(dirX * Math.cos(elev), -Math.sin(elev), dirZ * Math.cos(elev)); // butt → tip
      const tip = new THREE.Vector3(cue.x, R + 0.004, cue.z).addScaledVector(axis, -(R + 0.012 + pull));
      this.cue.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis);
      this.cue.position.copy(tip).addScaledVector(axis, -1.45);
    }
    // power meter
    const p = this.stroking ? Math.min(1, Math.max(this.draw / 0.32, this.strokeV * 0.16 / MAX_SPEED)) : this.charging ? this.charge : 0;
    (this.hud.power.firstElementChild as HTMLElement).style.height = `${Math.round(p * 100)}%`;
    this.hud.power.classList.toggle('show', this.stroking || this.charging);
    this.updateGuides(showCue && this.guides);
    this.renderer.render(this.scene, this.camera);
  }

  /** White aiming lines: the cue ball's path, the object ball's path and the cue ball's deflection. */
  private updateGuides(show: boolean) {
    this.guide.visible = show;
    if (!show) return;
    const pts: number[] = [];
    const cue = this.balls[0];
    let px = cue.x, pz = cue.z;
    let dx = Math.cos(this.aim), dz = Math.sin(this.aim);
    for (let bounce = 0; bounce < 3; bounce++) {
      // nearest ball along the path
      let tBall = Infinity, hit: Ball | null = null;
      for (const b of this.balls) {
        if (b.n === 0 || !b.on) continue;
        const ox = b.x - px, oz = b.z - pz;
        const proj = ox * dx + oz * dz;
        if (proj <= 0) continue;
        const perp2 = ox * ox + oz * oz - proj * proj;
        if (perp2 > 4 * R * R) continue;
        const t = proj - Math.sqrt(4 * R * R - perp2);
        if (t < tBall) {
          tBall = t;
          hit = b;
        }
      }
      // rail (ball centre bounds)
      const tx = dx > 0 ? (HX - R - px) / dx : dx < 0 ? (-HX + R - px) / dx : Infinity;
      const tz = dz > 0 ? (HZ - R - pz) / dz : dz < 0 ? (-HZ + R - pz) / dz : Infinity;
      const tRail = Math.min(tx, tz);
      if (hit && tBall < tRail) {
        const gx = px + dx * tBall, gz = pz + dz * tBall;
        pts.push(px, 0, pz, gx, 0, gz);
        // ghost ball outline (a small square, very 90s)
        const q = R * 0.9;
        pts.push(gx - q, 0, gz - q, gx + q, 0, gz - q, gx + q, 0, gz - q, gx + q, 0, gz + q, gx + q, 0, gz + q, gx - q, 0, gz + q, gx - q, 0, gz + q, gx - q, 0, gz - q);
        let nx = hit.x - gx, nz = hit.z - gz;
        const nl = Math.hypot(nx, nz);
        nx /= nl;
        nz /= nl;
        pts.push(hit.x, 0, hit.z, hit.x + nx * 0.5, 0, hit.z + nz * 0.5);
        const dot = dx * nx + dz * nz;
        const tx2 = dx - dot * nx, tz2 = dz - dot * nz;
        const tl = Math.hypot(tx2, tz2);
        if (tl > 0.05) pts.push(gx, 0, gz, gx + (tx2 / tl) * 0.3 * tl, 0, gz + (tz2 / tl) * 0.3 * tl);
        break;
      }
      const ex = px + dx * tRail, ez = pz + dz * tRail;
      pts.push(px, 0, pz, ex, 0, ez);
      px = ex;
      pz = ez;
      if (tx < tz) dx = -dx;
      else dz = -dz;
    }
    const geo = this.guide.geometry;
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    geo.computeBoundingSphere();
  }

  // ---------------------------------------------------------------- test hooks (used from the console)
  /** Shoot at a given angle and speed, skipping the mouse. */
  debugShoot(angle: number, speed: number) {
    if (this.state !== 'aim') return false;
    this.aim = angle;
    this.shoot(speed);
    return true;
  }
}

function pickOne<T>(a: T[]): T {
  return a[Math.floor(Math.random() * a.length)];
}
