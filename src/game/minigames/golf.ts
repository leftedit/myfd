// AMAZEBALLS GOLF — one hole in the style of the early-90s PC golf hits: a plain, real-time
// course (chunky textures, dithered sprite trees, low resolution) with a smooth "pre-rendered"
// golfer sprite composited on top, a three-click swing meter, wind, and a redraw after every
// shot. Original course, golfer, art and sound. Hole out in any number of strokes for a ticket.

import * as THREE from 'three';

// ------------------------------------------------------------------ the hole (metres; x right, -z towards the green)
const PAR = 4;
const TEE = { x: 0, z: 0 };
const PIN = { x: 36, z: -340 };
const GREEN = { x: 38, z: -336, rx: 15, rz: 18 };
const CUP_R = 0.054;
const YD = 1.0936;
const BOUNDS = { x0: -95, x1: 135, z0: -395, z1: 22 };

const CENTRE: [number, number][] = [[0, 10], [0, -40], [0, -150], [14, -235], [33, -300], [38, -336]];
function centreX(z: number): number {
  for (let i = 0; i < CENTRE.length - 1; i++) {
    const [x0, z0] = CENTRE[i], [x1, z1] = CENTRE[i + 1];
    if (z <= z0 && z >= z1) return x0 + ((z - z0) / (z1 - z0)) * (x1 - x0);
  }
  return z > 0 ? 0 : 38;
}
function halfWidth(z: number): number {
  if (z > -25) return 0; // no fairway right in front of the tee: carry the rough
  if (z > -60) return 9 + (-25 - z) * 0.2;
  if (z > -260) return 19;
  return 14;
}

interface Ell { x: number; z: number; rx: number; rz: number }
const BUNKERS: Ell[] = [
  { x: 25, z: -222, rx: 6, rz: 10 },
  { x: -14, z: -250, rx: 5, rz: 7 },
  { x: 25, z: -324, rx: 6, rz: 4 },
  { x: 54, z: -338, rx: 4, rz: 7 },
  { x: 41, z: -356, rx: 7, rz: 3 },
];
const POND: Ell = { x: -27, z: -185, rx: 15, rz: 30 };
const ell = (e: Ell, x: number, z: number) => ((x - e.x) / e.rx) ** 2 + ((z - e.z) / e.rz) ** 2;
const smooth = (a: number, b: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

type Surf = 'tee' | 'fairway' | 'rough' | 'green' | 'fringe' | 'bunker' | 'water' | 'deep';

function surf(x: number, z: number): Surf {
  if (ell(POND, x, z) < 1) return 'water';
  const g = ell(GREEN, x, z);
  if (g < 1) return 'green';
  for (const b of BUNKERS) if (ell(b, x, z) < 1) return 'bunker';
  if (g < 1.32) return 'fringe';
  if (Math.abs(x - TEE.x) < 5 && z < 5 && z > -6) return 'tee';
  const off = Math.abs(x - centreX(z));
  if (z < -20 && z > -322 && off < halfWidth(z)) return 'fairway';
  if (off > 62) return 'deep';
  return 'rough';
}

function height(x: number, z: number): number {
  let h = 2.2 * Math.sin(x * 0.031 + 1) + 1.8 * Math.sin(z * 0.021) + 1.2 * Math.sin((x - z) * 0.017);
  const off = Math.abs(x - centreX(z));
  h += Math.max(0, off - 34) * 0.12; // banks rise either side of the hole
  h *= 1 - 0.55 * smooth(30, 0, off); // the fairway itself is gentler
  // tee box: a raised flat pad
  const tee = smooth(10, 5, Math.max(Math.abs(x - TEE.x), Math.abs(z - TEE.z + 0.5)));
  h = h * (1 - tee) + 1.6 * tee;
  // green: a raised plateau that tilts gently back-to-front
  const g = ell(GREEN, x, z);
  const gh = 1.3 + (x - GREEN.x) * -0.012 + (z - GREEN.z) * -0.018;
  h = h * (1 - smooth(1.7, 1.0, g)) + gh * smooth(1.7, 1.0, g);
  for (const b of BUNKERS) h -= 0.55 * smooth(1.1, 0.4, ell(b, x, z));
  h -= 2.6 * smooth(1.4, 0.6, ell(POND, x, z));
  return h;
}
const WATER_Y = height(POND.x, POND.z) + 1.4;

function slope(x: number, z: number): [number, number] {
  const e = 0.25;
  return [(height(x + e, z) - height(x - e, z)) / (2 * e), (height(x, z + e) - height(x, z - e)) / (2 * e)];
}

// ------------------------------------------------------------------ clubs
interface Club { name: string; short: string; carry: number; loft: number; v0?: number }
const CLUBS: Club[] = [
  { name: 'Driver', short: 'DR', carry: 222, loft: 12 },
  { name: '3 Wood', short: '3W', carry: 204, loft: 14 },
  { name: '5 Wood', short: '5W', carry: 190, loft: 16 },
  { name: '3 Iron', short: '3I', carry: 177, loft: 18 },
  { name: '4 Iron', short: '4I', carry: 167, loft: 20 },
  { name: '5 Iron', short: '5I', carry: 157, loft: 22 },
  { name: '6 Iron', short: '6I', carry: 146, loft: 25 },
  { name: '7 Iron', short: '7I', carry: 135, loft: 28 },
  { name: '8 Iron', short: '8I', carry: 123, loft: 31 },
  { name: '9 Iron', short: '9I', carry: 111, loft: 35 },
  { name: 'Pitching Wedge', short: 'PW', carry: 97, loft: 40 },
  { name: 'Sand Wedge', short: 'SW', carry: 72, loft: 50 },
  { name: 'Putter', short: 'PT', carry: 22, loft: 0 },
];
const PUTTER = CLUBS.length - 1;
const DRAG = 0.0042;
const G = 9.81;

/** Carry on flat ground in still air for launch speed v and loft (degrees). */
function carryFor(v: number, loftDeg: number): number {
  const a = (loftDeg * Math.PI) / 180;
  let x = 0, y = 0, vx = v * Math.cos(a), vy = v * Math.sin(a);
  const h = 1 / 120;
  for (let i = 0; i < 2400; i++) {
    const s = Math.hypot(vx, vy);
    vx += -DRAG * s * vx * h;
    vy += (-G - DRAG * s * vy) * h;
    x += vx * h;
    y += vy * h;
    if (y < 0 && vy < 0) return x;
  }
  return x;
}
for (const c of CLUBS) {
  if (c.loft === 0) continue;
  let lo = 10, hi = 120;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (carryFor(mid, c.loft) < c.carry / YD) lo = mid;
    else hi = mid;
  }
  c.v0 = (lo + hi) / 2;
}

const ROLL_DECEL: Record<Surf, number> = { tee: 3.4, fairway: 3.2, rough: 7, green: 0.62, fringe: 2.2, bunker: 12, water: 99, deep: 10 };
const BOUNCE: Record<Surf, [number, number]> = {
  // [vertical restitution, horizontal kept]
  tee: [0.3, 0.7], fairway: [0.32, 0.72], rough: [0.18, 0.45], green: [0.22, 0.6], fringe: [0.26, 0.62], bunker: [0.04, 0.12], water: [0, 0], deep: [0.12, 0.3],
};
const LIE_POWER: Record<Surf, number> = { tee: 1, fairway: 1, rough: 0.84, green: 1, fringe: 0.97, bunker: 0.62, water: 1, deep: 0.7 };
const LIE_NAME: Record<Surf, string> = { tee: 'TEE', fairway: 'FAIRWAY', rough: 'ROUGH', green: 'GREEN', fringe: 'FRINGE', bunker: 'BUNKER', water: 'WATER', deep: 'DEEP ROUGH' };

// ------------------------------------------------------------------ textures (painted, dithered, very 1992)
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => v / 16 - 0.5);

function groundTexture(): THREE.CanvasTexture {
  const W = 1024, H = 2048;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  const img = g.createImageData(W, H);
  const d = img.data;
  const sx = (BOUNDS.x1 - BOUNDS.x0) / W, sz = (BOUNDS.z1 - BOUNDS.z0) / H;
  const COL: Record<Surf, [number, number, number]> = {
    tee: [96, 188, 64], fairway: [92, 176, 52], rough: [54, 128, 36], green: [104, 206, 78], fringe: [80, 170, 56],
    bunker: [226, 210, 158], water: [40, 90, 170], deep: [40, 100, 30],
  };
  for (let py = 0; py < H; py++) {
    const z = BOUNDS.z1 - (py + 0.5) * sz;
    for (let px = 0; px < W; px++) {
      const x = BOUNDS.x0 + (px + 0.5) * sx;
      const s = surf(x, z);
      let [r, gg, b] = COL[s];
      // mowing stripes on the fairway and green, rings on the green
      if (s === 'fairway' || s === 'tee') {
        const stripe = Math.floor((z + 1000) / 9) % 2 ? 1.08 : 0.94;
        r *= stripe;
        gg *= stripe;
        b *= stripe;
      } else if (s === 'green') {
        const stripe = Math.floor((x + z * 0.4 + 1000) / 3) % 2 ? 1.05 : 0.96;
        r *= stripe;
        gg *= stripe;
      }
      // dithered grain: rough is noisy, short grass less so
      const amt = s === 'rough' || s === 'deep' ? 26 : s === 'bunker' ? 14 : 9;
      const n = (Math.random() - 0.5) * amt + BAYER[(py & 3) * 4 + (px & 3)] * amt;
      const i = (py * W + px) * 4;
      d[i] = Math.max(0, Math.min(255, r + n));
      d[i + 1] = Math.max(0, Math.min(255, gg + n));
      d[i + 2] = Math.max(0, Math.min(255, b + n * 0.6));
      d[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.NearestFilter;
  t.anisotropy = 4;
  return t;
}

/** A sprite tree: dithered leafy blobs lit from the upper left, on a trunk. */
function treeTexture(kind: number): THREE.CanvasTexture {
  const W = 96, H = 128;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  const palettes = [
    ['#1c3a12', '#2c5a1a', '#3e7a26', '#5a9a34', '#86bc4e'],
    ['#14301a', '#1e4a24', '#2c6230', '#40803c', '#62a050'],
    ['#2a3a10', '#46601c', '#62822a', '#86a23a', '#b0c860'],
  ];
  const pal = palettes[kind % 3];
  // trunk
  g.fillStyle = '#4a3420';
  g.fillRect(W / 2 - 4, H * 0.55, 8, H * 0.45);
  g.fillStyle = '#6a5034';
  g.fillRect(W / 2 - 4, H * 0.55, 3, H * 0.45);
  const blobs: [number, number, number][] = [];
  const tall = kind === 1;
  for (let i = 0; i < 26; i++) {
    const a = Math.random() * Math.PI * 2, rr = Math.random();
    const cx = W / 2 + Math.cos(a) * rr * (tall ? 18 : 34);
    const cy = (tall ? H * 0.36 : H * 0.38) + Math.sin(a) * rr * (tall ? 40 : 28);
    blobs.push([cx, cy, 8 + Math.random() * (tall ? 9 : 12)]);
  }
  const img = g.getImageData(0, 0, W, H);
  const d = img.data;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      let best = -1;
      for (const [bx, by, br] of blobs) {
        const q = ((x - bx) ** 2 + (y - by) ** 2) / (br * br);
        if (q < 1) {
          // light from the upper left
          const lit = 1 - q * 0.6 + ((bx - x) + (by - y)) / (br * 3);
          best = Math.max(best, lit);
        }
      }
      if (best < 0) continue;
      const v = Math.max(0, Math.min(4, Math.floor(best * 3.2 + BAYER[(y & 3) * 4 + (x & 3)] * 1.6 + (Math.random() - 0.5) * 0.8)));
      const col = new THREE.Color(pal[v]);
      const i = (y * W + x) * 4;
      d[i] = col.r * 255;
      d[i + 1] = col.g * 255;
      d[i + 2] = col.b * 255;
      d[i + 3] = 255;
    }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.NearestFilter;
  return t;
}

function skyTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const g = c.getContext('2d')!;
  const grd = g.createLinearGradient(0, 0, 0, 256);
  grd.addColorStop(0, '#2a5cc8');
  grd.addColorStop(0.55, '#78a8f0');
  grd.addColorStop(0.62, '#c8dcf0');
  grd.addColorStop(1, '#c8dcf0');
  g.fillStyle = grd;
  g.fillRect(0, 0, 512, 256);
  // fluffy, chunky clouds
  for (let i = 0; i < 14; i++) {
    const cx = Math.random() * 512, cy = 30 + Math.random() * 80;
    for (let k = 0; k < 7; k++) {
      g.fillStyle = k < 4 ? 'rgba(255,255,255,0.8)' : 'rgba(220,230,245,0.8)';
      g.beginPath();
      g.ellipse(cx + (Math.random() - 0.5) * 50, cy + (Math.random() - 0.5) * 10, 14 + Math.random() * 16, 6 + Math.random() * 6, 0, 0, Math.PI * 2);
      g.fill();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.mapping = THREE.EquirectangularReflectionMapping;
  return t;
}

// ------------------------------------------------------------------ the golfer, "pre-rendered" at load time
interface Frame { img: HTMLCanvasElement; x: number; y: number }
const VW = 640, VH = 400;
const FOV = 50;
/** The view used for both the course and the golfer render: in the ball's frame (aim along -z). */
const CAM_LOCAL = new THREE.Vector3(0.45, 1.65, 4.2);
const LOOK_LOCAL = new THREE.Vector3(-0.1, 0.2, -40);

interface Rig {
  root: THREE.Group;
  spine: THREE.Group;
  hips: THREE.Group;
  arms: THREE.Group;
  wrist: THREE.Group;
  head: THREE.Object3D;
  clubHead: THREE.Object3D;
  axis: THREE.Vector3;
}

function buildGolfer(putter: boolean): Rig {
  const std = (col: string, rough = 0.55) => new THREE.MeshStandardMaterial({ color: col, roughness: rough, metalness: 0 });
  const shirt = std('#f4d040'), trousers = std('#f2f2ee', 0.7), skin = std('#d8a070', 0.6), cap = std('#fafafa', 0.5), shoe = std('#5a3018', 0.4), glove = std('#ffffff', 0.6);
  const limb = (mat: THREE.Material, r: number, len: number) => {
    const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 6, 14), mat);
    m.position.y = -len / 2;
    const g = new THREE.Group();
    g.add(m);
    return g;
  };
  const root = new THREE.Group();
  // legs: hips above the feet, knees flexed towards the ball (+x)
  const stance = putter ? 0.16 : 0.22;
  for (const z of [-stance, stance]) {
    const thigh = limb(trousers, 0.075, 0.38);
    thigh.position.set(-0.02, 0.92, z);
    thigh.rotation.z = 0.28;
    const shin = limb(trousers, 0.062, 0.38);
    shin.position.set(0, -0.46, 0);
    shin.rotation.z = -0.5;
    thigh.add(shin);
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.27, 0.08, 0.11), shoe);
    foot.position.set(0.06, -0.44, 0);
    foot.rotation.z = 0.22;
    shin.add(foot);
    root.add(thigh);
  }
  const hips = new THREE.Group();
  hips.position.set(-0.04, 0.95, 0);
  root.add(hips);
  const pelvis = new THREE.Mesh(new THREE.CapsuleGeometry(0.15, 0.2, 6, 14), trousers);
  pelvis.rotation.x = Math.PI / 2;
  hips.add(pelvis);
  const belt = new THREE.Mesh(new THREE.TorusGeometry(0.155, 0.02, 6, 18), std('#202020', 0.3));
  belt.rotation.x = Math.PI / 2;
  belt.position.y = 0.06;
  hips.add(belt);
  // spine: tilted over the ball
  const spine = new THREE.Group();
  spine.rotation.z = putter ? -0.75 : -0.55;
  hips.add(spine);
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.17, 0.34, 8, 16), shirt);
  torso.scale.set(0.85, 1, 1.15);
  torso.position.y = 0.3;
  spine.add(torso);
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 0.06, 12), shirt);
  collar.position.y = 0.58;
  spine.add(collar);
  const head = new THREE.Group();
  head.position.y = 0.72;
  head.rotation.z = 0.45; // looking down at the ball
  spine.add(head);
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.105, 18, 14), skin);
  skull.scale.set(1, 1.12, 0.95);
  head.add(skull);
  const capTop = new THREE.Mesh(new THREE.SphereGeometry(0.112, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), cap);
  capTop.position.y = 0.035;
  head.add(capTop);
  const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.012, 14, 1, false, -Math.PI / 2, Math.PI), cap);
  brim.position.set(0.08, 0.03, 0);
  brim.scale.set(1.3, 1, 1.25);
  head.add(brim);
  const ear = new THREE.Mesh(new THREE.SphereGeometry(0.025, 8, 6), skin);
  ear.position.set(-0.01, -0.01, 0.1);
  head.add(ear);
  // arms hang from the shoulders and meet at the hands; the whole group swings on the swing plane
  const arms = new THREE.Group();
  arms.position.set(0.02, 0.5, 0);
  spine.add(arms);
  const handPos = putter ? new THREE.Vector3(0.48, -0.2, -0.02) : new THREE.Vector3(0.52, -0.25, -0.04);
  for (const z of [-0.19, 0.19]) {
    const sh = new THREE.Vector3(0, 0, z);
    const dir = handPos.clone().sub(sh);
    const len = dir.length();
    const sleeve = new THREE.Mesh(new THREE.CapsuleGeometry(0.055, 0.12, 6, 12), shirt);
    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.042, len - 0.1, 6, 12), skin);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir.clone().normalize());
    for (const [m, along] of [[sleeve, 0.08], [arm, len / 2]] as const) {
      m.quaternion.copy(q);
      m.position.copy(sh).addScaledVector(dir.clone().normalize(), along);
      arms.add(m);
    }
  }
  const wrist = new THREE.Group();
  wrist.position.copy(handPos);
  arms.add(wrist);
  const hands = new THREE.Mesh(new THREE.SphereGeometry(0.055, 12, 10), glove);
  hands.scale.set(1, 1.4, 1);
  wrist.add(hands);
  // the club: grip at the hands, head at the ball
  const clubLen = putter ? 0.86 : 1.0;
  const clubDir = putter ? new THREE.Vector3(0.18, -1, 0).normalize() : new THREE.Vector3(0.5, -1, 0.05).normalize();
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.012, clubLen, 8), new THREE.MeshStandardMaterial({ color: '#c8ccd4', metalness: 0.8, roughness: 0.25 }));
  shaft.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), clubDir.clone().negate());
  shaft.position.copy(clubDir).multiplyScalar(clubLen / 2);
  wrist.add(shaft);
  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.22, 8), std('#202020', 0.8));
  grip.quaternion.copy(shaft.quaternion);
  grip.position.copy(clubDir).multiplyScalar(0.06);
  wrist.add(grip);
  const clubHead = new THREE.Mesh(
    putter ? new THREE.BoxGeometry(0.1, 0.03, 0.025) : new THREE.BoxGeometry(0.09, 0.05, 0.025),
    new THREE.MeshStandardMaterial({ color: putter ? '#9098a8' : '#3a3a44', metalness: 0.85, roughness: 0.3 }),
  );
  clubHead.position.copy(clubDir).multiplyScalar(clubLen);
  wrist.add(clubHead);
  // swing-plane axis in the arms' frame: across the target line and the arms
  const axis = new THREE.Vector3(0, 0, 1).cross(handPos.clone().normalize()).normalize();
  root.updateMatrixWorld(true);
  // Stand the golfer so the club head sits on the ball (at the local origin)
  const chw = new THREE.Vector3();
  clubHead.getWorldPosition(chw);
  root.position.set(-chw.x, -chw.y + 0.03, -chw.z);
  return { root, spine, hips, arms, wrist, head, clubHead, axis };
}

/** Pose for swing parameter s: 0 = address, 1 = top of the backswing, -1 = full finish. */
function pose(rig: Rig, s: number, putter: boolean) {
  const back = Math.max(0, s), thru = Math.max(0, -s);
  const ease = (t: number) => t * t * (3 - 2 * t);
  if (putter) {
    rig.arms.quaternion.setFromAxisAngle(rig.axis, -0.32 * s);
    rig.wrist.rotation.set(0, 0, 0);
    rig.spine.rotation.y = 0.05 * s;
    return;
  }
  const arm = 2.3 * ease(back) - 2.6 * ease(thru);
  rig.arms.quaternion.setFromAxisAngle(rig.axis, -arm);
  const cock = 1.5 * Math.pow(back, 1.6) - 1.3 * Math.pow(thru, 1.3);
  rig.wrist.quaternion.setFromAxisAngle(rig.axis, -cock);
  rig.spine.rotation.y = 1.2 * ease(back) - 1.5 * ease(thru);
  rig.hips.rotation.y = 0.45 * ease(back) - 0.9 * ease(thru);
  rig.head.rotation.y = -0.4 * ease(thru) * thru;
}

/** Render the golfer's swing frames with soft studio lighting, then quantise with a dither. */
function renderGolfer(putter: boolean, count: number): Frame[] {
  const SS = 2;
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.setSize(VW * SS, VH * SS, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight('#dcebff', '#4a7a30', 0.9));
  const key = new THREE.DirectionalLight('#fff4e0', 2.4);
  key.position.set(-4, 8, 6);
  scene.add(key);
  const rim = new THREE.DirectionalLight('#c8dcff', 1.2);
  rim.position.set(3, 4, -6);
  scene.add(rim);
  const rig = buildGolfer(putter);
  scene.add(rig.root);
  const cam = new THREE.PerspectiveCamera(FOV, VW / VH, 0.05, 100);
  cam.position.copy(CAM_LOCAL);
  cam.lookAt(LOOK_LOCAL);
  const frames: Frame[] = [];
  const tmp = document.createElement('canvas');
  tmp.width = VW;
  tmp.height = VH;
  const tg = tmp.getContext('2d', { willReadFrequently: true })!;
  for (let i = 0; i < count * 2 + 1; i++) {
    const s = i <= count ? i / count : -(i - count) / count; // 0..1 backswing, then 0..-1 through
    pose(rig, s, putter);
    rig.root.updateMatrixWorld(true);
    renderer.render(scene, cam);
    tg.clearRect(0, 0, VW, VH);
    tg.imageSmoothingEnabled = true;
    tg.imageSmoothingQuality = 'high';
    tg.drawImage(renderer.domElement, 0, 0, VW, VH);
    const img = tg.getImageData(0, 0, VW, VH);
    const d = img.data;
    let x0 = VW, y0 = VH, x1 = 0, y1 = 0;
    for (let y = 0; y < VH; y++)
      for (let x = 0; x < VW; x++) {
        const k = (y * VW + x) * 4;
        if (d[k + 3] < 110) {
          d[k + 3] = 0;
          continue;
        }
        const dither = BAYER[(y & 3) * 4 + (x & 3)];
        for (let c = 0; c < 3; c++) d[k + c] = Math.max(0, Math.min(255, Math.round(d[k + c] / 8 + dither) * 8));
        d[k + 3] = 255;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    if (x1 < x0) {
      frames.push({ img: document.createElement('canvas'), x: 0, y: 0 });
      continue;
    }
    const f = document.createElement('canvas');
    f.width = x1 - x0 + 1;
    f.height = y1 - y0 + 1;
    tg.putImageData(img, 0, 0);
    f.getContext('2d')!.drawImage(tmp, x0, y0, f.width, f.height, 0, 0, f.width, f.height);
    frames.push({ img: f, x: x0, y: y0 });
  }
  renderer.dispose();
  renderer.forceContextLoss();
  return frames;
}

// ------------------------------------------------------------------ sound
class Sfx {
  private noise: AudioBuffer | null = null;
  private amb: GainNode | null = null;
  private birdT = 0;
  constructor(private ctx: BaseAudioContext | null, private dest: AudioNode | null) {
    if (!ctx || !dest) return;
    const b = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.noise = b;
    // a breeze
    const src = ctx.createBufferSource();
    src.buffer = b;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 500;
    this.amb = ctx.createGain();
    this.amb.gain.value = 0.05;
    src.connect(f).connect(this.amb).connect(dest);
    src.start();
  }
  stop() {
    this.amb?.gain.setTargetAtTime(0, this.ctx!.currentTime, 0.1);
  }
  private nz(t: number, len: number, type: BiquadFilterType, f0: number, f1: number, v: number, q = 1) {
    if (!this.ctx || !this.dest || !this.noise) return;
    const s = this.ctx.createBufferSource(), f = this.ctx.createBiquadFilter(), g = this.ctx.createGain();
    s.buffer = this.noise;
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(f0, t);
    f.frequency.exponentialRampToValueAtTime(f1, t + len);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(v, t + len * 0.3);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    s.connect(f).connect(g).connect(this.dest);
    s.start(t, Math.random());
    s.stop(t + len + 0.05);
  }
  private tone(t: number, f0: number, f1: number, len: number, v: number, type: OscillatorType = 'sine') {
    if (!this.ctx || !this.dest) return;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f1, t + len);
    g.gain.setValueAtTime(v, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    o.connect(g).connect(this.dest);
    o.start(t);
    o.stop(t + len + 0.02);
  }
  get now() {
    return this.ctx?.currentTime ?? 0;
  }
  whoosh() {
    this.nz(this.now, 0.32, 'bandpass', 400, 2400, 0.35, 2);
  }
  hit(power: number) {
    const t = this.now;
    this.tone(t, 1800, 900, 0.05, 0.4 * power + 0.1, 'triangle');
    this.nz(t, 0.06, 'highpass', 3000, 2000, 0.4 * power + 0.1);
    this.tone(t, 160, 80, 0.12, 0.3 * power);
  }
  putt() {
    this.tone(this.now, 1200, 800, 0.05, 0.18, 'triangle');
  }
  land(s: Surf) {
    if (s === 'bunker') this.nz(this.now, 0.25, 'bandpass', 1200, 600, 0.3, 0.7);
    else this.tone(this.now, 220, 90, 0.1, 0.25);
  }
  splash() {
    this.nz(this.now, 0.7, 'lowpass', 3000, 300, 0.6);
  }
  leaves() {
    this.nz(this.now, 0.5, 'bandpass', 2500, 1500, 0.4, 0.5);
    this.tone(this.now + 0.05, 600, 300, 0.06, 0.2, 'triangle');
  }
  cup() {
    const t = this.now;
    for (let i = 0; i < 4; i++) this.tone(t + i * 0.08 + Math.random() * 0.02, 1400 - i * 150, 900, 0.07, 0.25 / (i + 1), 'triangle');
  }
  applause(len = 3) {
    if (!this.ctx) return;
    const t = this.now;
    for (let i = 0; i < 70; i++) this.nz(t + Math.random() * len, 0.06, 'bandpass', 1600 + Math.random() * 1500, 1200, 0.05 + Math.random() * 0.08, 1.5);
  }
  birds(dt: number) {
    this.birdT -= dt;
    if (this.birdT > 0) return;
    this.birdT = 2 + Math.random() * 5;
    const t = this.now, f = 2400 + Math.random() * 1600, n = 2 + Math.floor(Math.random() * 4);
    for (let i = 0; i < n; i++) this.tone(t + i * 0.12, f, f * (Math.random() < 0.5 ? 1.25 : 0.8), 0.09, 0.04, 'sine');
  }
}

// ------------------------------------------------------------------ the game
type State = 'title' | 'aim' | 'swing' | 'flight' | 'result' | 'holed';
type Meter = 'idle' | 'back' | 'down' | 'done';

export interface GolfOptions {
  audio: { ctx: BaseAudioContext; dest: AudioNode } | null;
  onExit(result: { completed: boolean }): void;
  onComplete(): boolean;
}

export class GolfGame {
  private root: HTMLDivElement;
  private wrap: HTMLDivElement;
  private canvas: HTMLCanvasElement;
  private over: HTMLCanvasElement;
  private og: CanvasRenderingContext2D;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(FOV, VW / VH, 0.05, 900);
  private hud: Record<string, HTMLElement> = {};
  private sfx: Sfx;
  private swingFrames: Frame[] = [];
  private puttFrames: Frame[] = [];
  private FR = 12; // frames each way
  private ballMesh!: THREE.Mesh;
  private ballDot!: THREE.Points;
  private ballShadow!: THREE.Mesh;
  private golferShadow!: THREE.Mesh;
  private trail!: THREE.Line;
  private trailPts: number[] = [];
  private flag!: THREE.Group;
  private grid!: THREE.LineSegments;
  private trees: { x: number; z: number; r: number; h: number }[] = [];

  private state: State = 'title';
  private ball = new THREE.Vector3();
  private lastLie = new THREE.Vector3();
  private vel = new THREE.Vector3();
  private rolling = false;
  private aim = 0;
  private club = 0;
  private strokes = 0;
  private wind = { x: 0, z: 0, mph: 0 };
  private meter: Meter = 'idle';
  private mp = 0; // meter position 0..1.1
  private power = 0;
  private accuracy = 0;
  private swingS = 0; // golfer pose
  private followT = -1;
  private flightT = 0;
  private resultT = 0;
  private landed = false;
  private showGrid = false;
  private showMap = false;
  private completed = false;
  private wonTicket = false;
  private raf = 0;
  private last = performance.now();
  private msgTimer = 0;
  private onKeyDown = (e: KeyboardEvent) => this.keyDown(e);
  private onResize = () => this.fit();

  constructor(host: HTMLElement, private opts: GolfOptions) {
    this.sfx = new Sfx(opts.audio?.ctx ?? null, opts.audio?.dest ?? null);
    this.root = document.createElement('div');
    this.root.className = 'minigame golf';
    this.root.innerHTML = `<div class="golf-wrap">
      <canvas class="g3d"></canvas><canvas class="gover"></canvas>
      <div class="golf-msg"></div>
      <div class="golf-map"><canvas></canvas><div class="cap">HOLE 1 · OVERVIEW <span>(M to close)</span></div></div>
      <div class="golf-panel">
        <div class="meter"><div class="snap"></div><div class="powermark"></div><div class="pintick" title="Power for the pin"></div><div class="accmark"></div><div class="marker"></div>
          <span class="l">SNAP</span><span class="r">100%</span></div>
        <div class="row">
          <div class="box hole"><b>HOLE 1</b><span>PAR ${PAR} · ${Math.round(Math.hypot(PIN.x - TEE.x, PIN.z - TEE.z) * YD)} YDS</span></div>
          <div class="box pin"><span>TO PIN</span><b class="v"></b></div>
          <div class="box wind"><span>WIND</span><b><i class="arrow">➤</i> <em class="v"></em></b></div>
          <div class="box lie"><span>LIE</span><b class="v"></b></div>
          <div class="box club"><button data-act="clubdown">◀</button><div><span>CLUB</span><b class="v"></b><em class="d"></em></div><button data-act="clubup">▶</button></div>
          <div class="box stroke"><span>STROKE</span><b class="v"></b></div>
          <div class="btns"><button data-act="map">MAP</button><button data-act="grid">GRID</button></div>
        </div>
      </div>
      <div class="golf-card"></div>
    </div>`;
    host.appendChild(this.root);
    this.wrap = this.root.querySelector('.golf-wrap')!;
    this.canvas = this.root.querySelector('canvas.g3d')!;
    this.over = this.root.querySelector('canvas.gover')!;
    this.over.width = VW;
    this.over.height = VH;
    this.og = this.over.getContext('2d')!;
    for (const k of ['msg', 'map', 'panel', 'card']) this.hud[k] = this.root.querySelector(`.golf-${k}`)!;
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: false });
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(VW, VH, false);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.buildCourse();
    this.swingFrames = renderGolfer(false, this.FR);
    this.puttFrames = renderGolfer(true, 6);
    this.drawMap();
    this.fit();

    this.root.addEventListener('mousedown', (e) => this.mouseDown(e));
    this.root.addEventListener('wheel', (e) => {
      if (this.state !== 'aim') return;
      e.preventDefault();
      this.changeClub(e.deltaY > 0 ? 1 : -1);
    }, { passive: false });
    this.root.addEventListener('click', (e) => this.buttonClick(e));
    window.addEventListener('keydown', this.onKeyDown, true);
    window.addEventListener('keyup', this.stopKey, true);
    window.addEventListener('resize', this.onResize);
    this.newRound();
    this.showTitle();
    this.raf = requestAnimationFrame(this.frame);
  }

  private stopKey = (e: KeyboardEvent) => {
    e.stopPropagation();
    this.keys.delete(e.code);
  };
  private keys = new Set<string>();

  private fit() {
    const s = Math.min((window.innerWidth - 20) / VW, (window.innerHeight - 20) / (VH * 1.25));
    this.wrap.style.width = `${Math.floor(VW * s)}px`;
    this.wrap.style.height = `${Math.floor(VH * 1.25 * s)}px`;
    this.wrap.style.fontSize = `${Math.max(11, Math.round((VH * 1.25 * s) / 34))}px`;
  }

  close() {
    cancelAnimationFrame(this.raf);
    this.sfx.stop();
    window.removeEventListener('keydown', this.onKeyDown, true);
    window.removeEventListener('keyup', this.stopKey, true);
    window.removeEventListener('resize', this.onResize);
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

  // ---------------------------------------------------------------- the course
  private buildCourse() {
    const s = this.scene;
    s.background = new THREE.Color('#78a8f0');
    s.fog = new THREE.Fog('#bcd2ec', 160, 640);
    const sky = new THREE.Mesh(new THREE.SphereGeometry(800, 24, 12), new THREE.MeshBasicMaterial({ map: skyTexture(), side: THREE.BackSide, fog: false }));
    s.add(sky);
    s.add(new THREE.HemisphereLight('#e8f0ff', '#507030', 1.1));
    const sun = new THREE.DirectionalLight('#fff6e0', 1.4);
    sun.position.set(-60, 120, 80);
    s.add(sun);

    // terrain
    const nx = 116, nz = 210;
    const geo = new THREE.PlaneGeometry(BOUNDS.x1 - BOUNDS.x0, BOUNDS.z1 - BOUNDS.z0, nx, nz);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const cx = (BOUNDS.x0 + BOUNDS.x1) / 2, cz = (BOUNDS.z0 + BOUNDS.z1) / 2;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i) + cx, z = pos.getZ(i) + cz;
      pos.setXYZ(i, x, height(x, z), z);
    }
    geo.computeVertexNormals();
    const ground = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ map: groundTexture() }));
    s.add(ground);
    // water
    const water = new THREE.Mesh(new THREE.CircleGeometry(1, 32), new THREE.MeshLambertMaterial({ color: '#2a60b8', transparent: true, opacity: 0.92 }));
    water.rotation.x = -Math.PI / 2;
    water.scale.set(POND.rx * 1.15, POND.rz * 1.1, 1);
    water.position.set(POND.x, WATER_Y, POND.z);
    s.add(water);
    // distant hills all round
    const hills = new THREE.Group();
    for (let i = 0; i < 36; i++) {
      const a = (i / 36) * Math.PI * 2;
      const r = 520 + Math.random() * 80;
      const h = new THREE.Mesh(new THREE.ConeGeometry(90 + Math.random() * 80, 40 + Math.random() * 60, 6), new THREE.MeshLambertMaterial({ color: i % 2 ? '#5a7a5a' : '#6a8a68', flatShading: true }));
      h.position.set(30 + Math.cos(a) * r, -5, -180 + Math.sin(a) * r);
      hills.add(h);
    }
    s.add(hills);
    // trees: dithered sprites along both sides of the hole
    const texes = [treeTexture(0), treeTexture(1), treeTexture(2), treeTexture(0)];
    const mats = texes.map((t) => new THREE.SpriteMaterial({ map: t, alphaTest: 0.5, fog: true }));
    let placed = 0;
    for (let tries = 0; tries < 4000 && placed < 330; tries++) {
      const z = BOUNDS.z1 - Math.random() * (BOUNDS.z1 - BOUNDS.z0);
      const side = Math.random() < 0.5 ? -1 : 1;
      const off = halfWidth(z) + 9 + Math.pow(Math.random(), 1.6) * 70;
      const x = centreX(z) + side * off;
      if (x < BOUNDS.x0 + 2 || x > BOUNDS.x1 - 2) continue;
      const sf = surf(x, z);
      if (sf !== 'rough' && sf !== 'deep') continue;
      if (z > -45 && Math.abs(x) < 26) continue; // keep the tee shot open
      if (ell(GREEN, x, z) < 3) continue;
      if (this.trees.some((t) => Math.hypot(t.x - x, t.z - z) < 5)) continue;
      const kind = Math.floor(Math.random() * mats.length);
      const h = 9 + Math.random() * 7 + (kind === 1 ? 4 : 0);
      const sp = new THREE.Sprite(mats[kind]);
      sp.scale.set(h * 0.75, h, 1);
      sp.position.set(x, height(x, z) + h / 2 - 0.3, z);
      s.add(sp);
      this.trees.push({ x, z, r: h * 0.3, h });
      placed++;
    }
    // tee markers
    for (const tx of [-3, 3]) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6), new THREE.MeshLambertMaterial({ color: '#d02020' }));
      m.position.set(TEE.x + tx, height(TEE.x + tx, TEE.z - 1) + 0.1, TEE.z - 1);
      s.add(m);
    }
    // the flag
    this.flag = new THREE.Group();
    const py = height(PIN.x, PIN.z);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 2.3, 6), new THREE.MeshLambertMaterial({ color: '#f4f4f4' }));
    pole.position.y = 1.15;
    const cloth = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.4), new THREE.MeshLambertMaterial({ color: '#e02020', side: THREE.DoubleSide }));
    cloth.position.set(0.3, 2.08, 0);
    const hole = new THREE.Mesh(new THREE.CircleGeometry(0.11, 12), new THREE.MeshBasicMaterial({ color: '#101010' }));
    hole.rotation.x = -Math.PI / 2;
    hole.position.y = 0.02;
    this.flag.add(pole, cloth, hole);
    this.flag.position.set(PIN.x, py, PIN.z);
    s.add(this.flag);
    // putting grid: contour-hugging lines over the green
    const gp: number[] = [];
    const step = 1.5;
    for (let gx = GREEN.x - GREEN.rx - 2; gx <= GREEN.x + GREEN.rx + 2; gx += step)
      for (let gz = GREEN.z - GREEN.rz - 2; gz <= GREEN.z + GREEN.rz + 2; gz += step) {
        if (ell(GREEN, gx, gz) > 1.25) continue;
        if (ell(GREEN, gx + step, gz) <= 1.25) gp.push(gx, height(gx, gz) + 0.03, gz, gx + step, height(gx + step, gz) + 0.03, gz);
        if (ell(GREEN, gx, gz + step) <= 1.25) gp.push(gx, height(gx, gz) + 0.03, gz, gx, height(gx, gz + step) + 0.03, gz + step);
      }
    const gg = new THREE.BufferGeometry();
    gg.setAttribute('position', new THREE.Float32BufferAttribute(gp, 3));
    this.grid = new THREE.LineSegments(gg, new THREE.LineBasicMaterial({ color: '#e8ffe0', transparent: true, opacity: 0.55 }));
    this.grid.visible = false;
    s.add(this.grid);
    // ball, its shadow and its flight trail
    this.ballMesh = new THREE.Mesh(new THREE.SphereGeometry(0.045, 12, 8), new THREE.MeshLambertMaterial({ color: '#ffffff', emissive: '#333333' }));
    s.add(this.ballMesh);
    const dg = new THREE.BufferGeometry();
    dg.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0], 3));
    this.ballDot = new THREE.Points(dg, new THREE.PointsMaterial({ color: '#ffffff', size: 3, sizeAttenuation: false, fog: false }));
    s.add(this.ballDot);
    this.ballShadow = new THREE.Mesh(new THREE.CircleGeometry(0.06, 8), new THREE.MeshBasicMaterial({ color: '#000', transparent: true, opacity: 0.35 }));
    this.ballShadow.rotation.x = -Math.PI / 2;
    s.add(this.ballShadow);
    this.golferShadow = new THREE.Mesh(new THREE.CircleGeometry(1, 16), new THREE.MeshBasicMaterial({ color: '#000', transparent: true, opacity: 0.25 }));
    this.golferShadow.rotation.x = -Math.PI / 2;
    this.golferShadow.scale.set(0.55, 0.32, 1);
    s.add(this.golferShadow);
    this.trail = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: '#fffbd0', transparent: true, opacity: 0.8 }));
    s.add(this.trail);
  }

  private drawMap() {
    const c = this.hud.map.querySelector('canvas')!;
    const W = 180, H = 330;
    c.width = W;
    c.height = H;
    const g = c.getContext('2d')!;
    const img = g.createImageData(W, H);
    const COL: Record<Surf, number[]> = { tee: [90, 190, 60], fairway: [90, 180, 50], rough: [50, 120, 34], green: [110, 215, 80], fringe: [80, 170, 56], bunker: [230, 214, 160], water: [40, 90, 180], deep: [36, 92, 28] };
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const wx = BOUNDS.x0 + (x / W) * (BOUNDS.x1 - BOUNDS.x0), wz = BOUNDS.z1 - (y / H) * (BOUNDS.z1 - BOUNDS.z0);
        const col = COL[surf(wx, wz)];
        const k = (y * W + x) * 4;
        img.data.set([col[0], col[1], col[2], 255], k);
      }
    g.putImageData(img, 0, 0);
    g.fillStyle = '#1e4a16';
    for (const t of this.trees) {
      const [mx, my] = this.mapXY(t.x, t.z);
      g.beginPath();
      g.arc(mx, my, 2.2, 0, Math.PI * 2);
      g.fill();
    }
    this.mapBase = g.getImageData(0, 0, W, H);
  }
  private mapBase: ImageData | null = null;
  private mapXY(x: number, z: number): [number, number] {
    return [((x - BOUNDS.x0) / (BOUNDS.x1 - BOUNDS.x0)) * 180, ((BOUNDS.z1 - z) / (BOUNDS.z1 - BOUNDS.z0)) * 330];
  }
  private updateMap() {
    if (!this.mapBase) return;
    const g = this.hud.map.querySelector('canvas')!.getContext('2d')!;
    g.putImageData(this.mapBase, 0, 0);
    const [bx, by] = this.mapXY(this.ball.x, this.ball.z);
    const [px, py] = this.mapXY(PIN.x, PIN.z);
    // aim line and expected carry
    const c = CLUBS[this.club];
    const carry = this.isPutting() ? this.distToPin() : (c.carry / YD) * LIE_POWER[surf(this.ball.x, this.ball.z)];
    const [ax, ay] = this.mapXY(this.ball.x + Math.sin(this.aim) * carry, this.ball.z - Math.cos(this.aim) * carry);
    g.strokeStyle = '#ffffff';
    g.setLineDash([3, 3]);
    g.beginPath();
    g.moveTo(bx, by);
    g.lineTo(ax, ay);
    g.stroke();
    g.setLineDash([]);
    g.strokeStyle = '#fff';
    g.beginPath();
    g.arc(ax, ay, 4, 0, Math.PI * 2);
    g.stroke();
    g.fillStyle = '#e02020';
    g.fillRect(px - 1, py - 7, 2, 7);
    g.fillRect(px, py - 7, 5, 3);
    g.fillStyle = '#fff';
    g.beginPath();
    g.arc(bx, by, 2.5, 0, Math.PI * 2);
    g.fill();
  }

  // ---------------------------------------------------------------- flow
  private newRound() {
    this.strokes = 0;
    this.ball.set(TEE.x, height(TEE.x, TEE.z) + 0.03, TEE.z);
    this.lastLie.copy(this.ball);
    const a = Math.random() * Math.PI * 2, mph = Math.round(2 + Math.random() * 11);
    this.wind = { x: Math.sin(a) * mph * 0.447, z: -Math.cos(a) * mph * 0.447, mph };
    this.windAngle = a;
    this.setupShot(true);
  }
  private windAngle = 0;

  private distToPin() {
    return Math.hypot(PIN.x - this.ball.x, PIN.z - this.ball.z);
  }

  private isPutting() {
    const s = surf(this.ball.x, this.ball.z);
    return s === 'green' || (s === 'fringe' && this.distToPin() < 22);
  }

  private setupShot(tee = false) {
    this.state = 'aim';
    this.meter = 'idle';
    this.mp = 0;
    this.swingS = 0;
    this.followT = -1;
    this.rolling = false;
    this.landed = false;
    this.trailPts = [];
    this.trail.geometry.setAttribute('position', new THREE.Float32BufferAttribute([], 3));
    // aim: down the fairway from the tee, otherwise at the pin
    const target = tee ? { x: centreX(-215), z: -215 } : PIN;
    this.aim = Math.atan2(target.x - this.ball.x, -(target.z - this.ball.z));
    // pick a club
    const d = this.distToPin();
    if (this.isPutting()) this.club = PUTTER;
    else if (tee) this.club = 0;
    else {
      const lie = surf(this.ball.x, this.ball.z);
      let pick = CLUBS.length - 2;
      for (let i = PUTTER - 1; i >= 0; i--) if ((CLUBS[i].carry / YD) * LIE_POWER[lie] * 1.02 >= d) {
        pick = i;
        break;
      }
      if (lie === 'bunker' && d < 90) pick = PUTTER - 1;
      this.club = pick;
    }
    this.showGrid = this.isPutting();
    this.grid.visible = this.showGrid;
    this.updateHud();
  }

  private showTitle() {
    this.state = 'title';
    const card = this.hud.card;
    card.className = 'golf-card show';
    card.innerHTML = `<div class="logo">AMAZEBALLS<br><span>GOLF</span></div>
      <div class="sub">Hole 1 — The Fountain Folly · Par ${PAR}</div>
      <div class="how">
        <b>←/→</b> or <b>A/D</b> aim &nbsp;·&nbsp; <b>[ ]</b> or <b>wheel</b> change club &nbsp;·&nbsp; <b>M</b> hole map &nbsp;·&nbsp; <b>G</b> green grid<br>
        <b>Click / Space</b> three times to swing: <i>start</i>, set the <i>power</i>, then stop the marker on the <i>SNAP</i> line.<br>
        Miss the snap and the ball hooks or slices. Watch the wind. Sink it in any number of strokes for a golden ticket.
      </div>
      <button data-act="tee">TEE IT UP</button> <button data-act="quit">Quit</button>`;
  }

  private buttonClick(e: MouseEvent) {
    const act = (e.target as HTMLElement).closest('button')?.dataset.act;
    if (!act) return;
    e.stopPropagation();
    if (act === 'tee') {
      this.hud.card.className = 'golf-card';
      this.state = 'aim';
      this.message('HOLE 1 · PAR 4');
    } else if (act === 'quit') this.exit();
    else if (act === 'again') {
      this.hud.card.className = 'golf-card';
      this.newRound();
      this.message('HOLE 1 · PAR 4');
    } else if (act === 'clubdown') this.changeClub(-1);
    else if (act === 'clubup') this.changeClub(1);
    else if (act === 'map') this.toggleMap();
    else if (act === 'grid') {
      this.showGrid = !this.showGrid;
      this.grid.visible = this.showGrid;
    }
  }

  private toggleMap() {
    this.showMap = !this.showMap;
    this.hud.map.classList.toggle('show', this.showMap);
    if (this.showMap) this.updateMap();
  }

  private changeClub(d: number) {
    if (this.state !== 'aim' || this.meter !== 'idle') return;
    if (this.isPutting()) {
      this.club = PUTTER;
    } else this.club = Math.max(0, Math.min(PUTTER - 1, this.club + d));
    this.updateHud();
    if (this.showMap) this.updateMap();
  }

  // ---------------------------------------------------------------- input
  private keyDown(e: KeyboardEvent) {
    e.stopPropagation();
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Tab'].includes(e.code)) e.preventDefault();
    this.keys.add(e.code);
    if (e.repeat) return;
    if (e.code === 'Escape') return this.exit();
    if (this.state === 'title') {
      if (e.code === 'Enter' || e.code === 'Space') {
        this.hud.card.className = 'golf-card';
        this.state = 'aim';
        this.message('HOLE 1 · PAR 4');
      }
      return;
    }
    if (this.state === 'holed') {
      if (e.code === 'Digit1' || e.code === 'Enter') {
        this.hud.card.className = 'golf-card';
        this.newRound();
      } else if (e.code === 'Digit2') this.exit();
      return;
    }
    if (e.code === 'KeyM' || e.code === 'Tab') this.toggleMap();
    else if (e.code === 'KeyG') {
      this.showGrid = !this.showGrid;
      this.grid.visible = this.showGrid;
    } else if (e.code === 'BracketLeft' || e.code === 'KeyQ') this.changeClub(-1);
    else if (e.code === 'BracketRight' || e.code === 'KeyE') this.changeClub(1);
    else if (e.code === 'Space' || e.code === 'Enter') this.swingClick();
  }

  private mouseDown(e: MouseEvent) {
    if (e.button !== 0 || (e.target as HTMLElement).closest('button')) return;
    if (this.state === 'aim' || this.state === 'swing' || this.state === 'result') this.swingClick();
  }

  /** The three-click swing: start, set power, set accuracy. */
  private swingClick() {
    if (this.state === 'result') {
      this.resultT = 99; // skip ahead
      return;
    }
    if (this.state === 'aim' && this.meter === 'idle') {
      this.state = 'swing';
      this.meter = 'back';
      this.mp = 0;
      this.power = 0;
      if (this.showMap) this.toggleMap();
    } else if (this.meter === 'back') {
      this.power = Math.min(1.1, this.mp);
      this.meter = 'down';
    } else if (this.meter === 'down') {
      this.strike(this.mp);
    }
  }

  // ---------------------------------------------------------------- shooting
  private strike(at: number) {
    this.meter = 'done';
    const putting = this.isPutting();
    // the snap line sits at 0; distance from it, in meter units, becomes hook (<0) or slice (>0)
    this.accuracy = Math.max(-1, Math.min(1, at / 0.07));
    if (this.power > 1) this.accuracy += (Math.random() - 0.5) * (this.power - 1) * 8; // overswing
    this.followT = 0;
    this.strokes++;
    this.lastLie.copy(this.ball);
    const lie = surf(this.ball.x, this.ball.z);
    const c = CLUBS[this.club];
    const dir = new THREE.Vector3(Math.sin(this.aim), 0, -Math.cos(this.aim));
    const right = new THREE.Vector3(Math.cos(this.aim), 0, Math.sin(this.aim));
    if (putting) {
      // putt: speed to roll power × 22 m on a flat green
      const dist = Math.max(0.3, this.power * 22);
      const v = Math.sqrt(2 * ROLL_DECEL.green * dist);
      const yaw = this.accuracy * 0.04;
      this.vel.copy(dir).applyAxisAngle(new THREE.Vector3(0, 1, 0), -yaw).multiplyScalar(v);
      this.vel.y = 0;
      this.rolling = true;
      this.landed = true;
      this.sfx.putt();
    } else {
      // power sets the carry directly: 50% power = half the club's carry (on flat ground, no wind)
      const p = Math.max(0.03, Math.min(1.1, this.power)) * LIE_POWER[lie] * (lie === 'bunker' && this.club === PUTTER - 1 ? 1.3 : 1);
      const want = c.carry / YD * p;
      let lo = 1, hi = (c.v0 ?? 40) * 1.3;
      for (let i = 0; i < 30; i++) {
        const mid = (lo + hi) / 2;
        if (carryFor(mid, c.loft) < want) lo = mid;
        else hi = mid;
      }
      const v = (lo + hi) / 2;
      const loft = (c.loft * Math.PI) / 180;
      const yaw = this.accuracy * 0.05;
      const flat = dir.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), -yaw);
      this.vel.copy(flat).multiplyScalar(v * Math.cos(loft));
      this.vel.y = v * Math.sin(loft);
      this.curve = right.clone().multiplyScalar(this.accuracy * 7);
      this.rolling = false;
      this.landed = false;
      this.sfx.hit(p);
      this.sfx.whoosh();
    }
    this.flightT = 0;
    this.state = 'flight';
    this.trailPts = [this.ball.x, this.ball.y, this.ball.z];
    this.updateHud();
  }
  private curve = new THREE.Vector3();

  private stepBall(h: number) {
    const b = this.ball, v = this.vel;
    const putting = this.club === PUTTER;
    if (!this.rolling) {
      // flight: gravity, drag against the wind, and sidespin curve
      const rx = v.x - this.wind.x, rz = v.z - this.wind.z, ry = v.y;
      const s = Math.hypot(rx, ry, rz);
      v.x += (-DRAG * s * rx + this.curve.x * Math.min(1, s / 40)) * h;
      v.z += (-DRAG * s * rz + this.curve.z * Math.min(1, s / 40)) * h;
      v.y += (-G - DRAG * s * ry) * h;
      b.addScaledVector(v, h);
      // trees
      for (const t of this.trees) {
        if (Math.abs(t.x - b.x) > t.r || Math.abs(t.z - b.z) > t.r) continue;
        const d = Math.hypot(t.x - b.x, t.z - b.z);
        const ground = height(t.x, t.z);
        if (d < t.r * 0.8 && b.y > ground + t.h * 0.35 && b.y < ground + t.h) {
          v.multiplyScalar(0.18);
          v.x += (Math.random() - 0.5) * 3;
          v.z += (Math.random() - 0.5) * 3;
          this.sfx.leaves();
          this.message('TIMBER!', true);
          t.r = 0; // only once per tree per shot... and for the rest of the round
        } else if (d < 0.35 && b.y < ground + t.h * 0.4) {
          v.x = -v.x * 0.4;
          v.z = -v.z * 0.4;
          this.sfx.land('rough');
        }
      }
      const gy = height(b.x, b.z);
      if (b.y <= gy && v.y < 0) {
        const sf = surf(b.x, b.z);
        if (sf === 'water') return this.hazard('SPLASH!');
        // straight in the cup?
        if (Math.hypot(b.x - PIN.x, b.z - PIN.z) < 0.12) return this.holed();
        b.y = gy;
        const [e, keep] = BOUNCE[sf];
        if (!this.landed) {
          this.landed = true;
          this.carry = Math.hypot(b.x - this.lastLie.x, b.z - this.lastLie.z);
        }
        this.sfx.land(sf);
        v.y = -v.y * e;
        v.x *= keep;
        v.z *= keep;
        this.curve.multiplyScalar(0.3);
        if (v.y < 1.2) {
          v.y = 0;
          this.rolling = true;
        }
      }
    } else {
      // rolling: surface friction plus the slope
      const sf = surf(b.x, b.z);
      if (sf === 'water') return this.hazard('SPLASH!');
      const [gx, gz] = slope(b.x, b.z);
      v.x += -G * gx * 0.55 * h;
      v.z += -G * gz * 0.55 * h;
      const s = Math.hypot(v.x, v.z);
      const dec = ROLL_DECEL[sf] * h;
      if (s <= dec) {
        v.set(0, 0, 0);
      } else {
        v.x *= (s - dec) / s;
        v.z *= (s - dec) / s;
      }
      b.x += v.x * h;
      b.z += v.z * h;
      b.y = height(b.x, b.z) + 0.03;
      // the cup
      const dc = Math.hypot(b.x - PIN.x, b.z - PIN.z);
      if (dc < CUP_R + 0.02) {
        if (s < 1.6) return this.holed();
        // lip out: a nudge sideways
        const nx = (b.x - PIN.x) / dc, nz = (b.z - PIN.z) / dc;
        v.x += nx * 0.4;
        v.z += nz * 0.4;
        v.multiplyScalar(0.8);
        this.sfx.cup();
        this.message('LIPPED OUT!', true);
      }
      if (putting && s < 0.02 && Math.hypot(gx, gz) < 0.04) v.set(0, 0, 0);
    }
    if (b.x < BOUNDS.x0 + 1 || b.x > BOUNDS.x1 - 1 || b.z < BOUNDS.z0 + 1 || b.z > BOUNDS.z1 - 1) return this.hazard('OUT OF BOUNDS');
  }
  private carry = 0;

  private hazard(what: string) {
    this.sfx[what === 'SPLASH!' ? 'splash' : 'land']('rough');
    this.strokes++; // penalty stroke
    this.ball.copy(this.lastLie);
    this.vel.set(0, 0, 0);
    this.state = 'result';
    this.resultT = 0;
    this.resultText = `${what} +1 PENALTY. REPLAY FROM WHERE YOU WERE.`;
    this.message(what, true);
  }
  private resultText = '';

  private holed() {
    this.state = 'holed';
    this.vel.set(0, 0, 0);
    this.ball.set(PIN.x, height(PIN.x, PIN.z) - 0.05, PIN.z);
    this.sfx.cup();
    this.sfx.applause(this.strokes <= PAR ? 4 : 2);
    const names: Record<number, string> = { 1: 'HOLE IN ONE!!!', 2: 'EAGLE!', 3: 'BIRDIE!', 4: 'PAR', 5: 'BOGEY', 6: 'DOUBLE BOGEY', 7: 'TRIPLE BOGEY' };
    const name = names[this.strokes] ?? `+${this.strokes - PAR}`;
    this.message('IN THE HOLE!');
    this.completed = true;
    this.wonTicket = this.opts.onComplete();
    setTimeout(() => {
      if (this.state !== 'holed') return;
      const card = this.hud.card;
      card.className = 'golf-card show won';
      card.innerHTML = `<div class="logo small">${name}</div>
        <div class="sub">You holed out in ${this.strokes} stroke${this.strokes === 1 ? '' : 's'} on a par ${PAR}.</div>
        ${this.wonTicket ? '<div class="ticket">★ YOU WIN ONE GOLDEN TICKET! ★</div>' : '<div class="sub">The crowd goes mild.</div>'}
        <button data-act="again">1. Play again</button> <button data-act="quit">2. Quit</button>`;
    }, 1800);
  }

  private finishShot() {
    const sf = surf(this.ball.x, this.ball.z);
    const d = this.distToPin();
    const putt = this.club === PUTTER;
    const dist = Math.hypot(this.ball.x - this.lastLie.x, this.ball.z - this.lastLie.z);
    if (putt) this.resultText = d < 1 ? `TAP-IN DISTANCE: ${Math.round(d * 3.28)} FT` : `${Math.round(d * 3.28)} FT TO GO`;
    else
      this.resultText = `${Math.round(dist * YD)} YDS (CARRY ${Math.round(this.carry * YD)}) · ${LIE_NAME[sf]} · ${
        sf === 'green' || sf === 'fringe' ? `${Math.round(d * 3.28)} FT` : `${Math.round(d * YD)} YDS`
      } TO THE PIN`;
    const praise = sf === 'green' && !putt ? 'ON THE DANCEFLOOR!' : sf === 'bunker' ? 'SANDY!' : sf === 'fairway' && this.strokes === 1 ? 'SPLIT THE FAIRWAY!' : sf === 'rough' ? 'IN THE CABBAGE' : '';
    if (praise) this.message(praise, sf === 'bunker' || sf === 'rough');
    this.state = 'result';
    this.resultT = 0;
  }

  private message(text: string, bad = false) {
    const m = this.hud.msg;
    m.textContent = text;
    m.className = `golf-msg show${bad ? ' bad' : ''}`;
    clearTimeout(this.msgTimer);
    this.msgTimer = window.setTimeout(() => (m.className = 'golf-msg'), 2200);
  }

  /** Rough power needed to reach the pin with the current club (for the meter's PIN tick). */
  private pinPower(): number {
    const d = this.distToPin();
    if (this.club === PUTTER) return d / 22;
    const c = CLUBS[this.club];
    const lie = surf(this.ball.x, this.ball.z);
    const roll = this.club < 3 ? 0.88 : this.club < 9 ? 0.93 : 0.97; // leave room for the bounce and roll
    return (d * roll) / ((c.carry / YD) * LIE_POWER[lie]);
  }

  private updateHud() {
    const p = this.hud.panel;
    const set = (sel: string, html: string) => {
      const el = p.querySelector(sel);
      if (el) el.innerHTML = html;
    };
    const d = this.distToPin();
    const onGreen = this.isPutting();
    set('.pin .v', onGreen ? `${Math.round(d * 3.28)} FT` : `${Math.round(d * YD)} YDS`);
    set('.wind .v', `${this.wind.mph} MPH`);
    const arrow = p.querySelector<HTMLElement>('.wind .arrow');
    // arrow points where the wind blows, relative to your aim
    if (arrow) arrow.style.transform = `rotate(${((this.windAngle - this.aim) * 180) / Math.PI - 90}deg)`;
    set('.lie .v', LIE_NAME[surf(this.ball.x, this.ball.z)]);
    const c = CLUBS[this.club];
    set('.club .v', c.name.toUpperCase());
    set('.club .d', this.club === PUTTER ? 'UP TO 70 FT' : `${c.carry} YDS`);
    set('.stroke .v', String(this.strokes + (this.state === 'aim' || this.state === 'swing' ? 1 : 0)));
  }

  // ---------------------------------------------------------------- per frame
  private frame = (now: number) => {
    this.raf = requestAnimationFrame(this.frame);
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    this.update(dt);
    this.render();
  };

  update(dt: number) {
    this.sfx.birds(dt);
    const k = (c: string) => this.keys.has(c);
    if (this.state === 'aim') {
      const fine = k('ShiftLeft') || k('ShiftRight') || this.isPutting();
      const turn = (k('ArrowLeft') || k('KeyA') ? -1 : 0) + (k('ArrowRight') || k('KeyD') ? 1 : 0);
      if (turn) {
        this.aim += turn * dt * (fine ? 0.12 : 0.5);
        this.updateHud();
        if (this.showMap) this.updateMap();
      }
    }
    // swing meter
    const putt = this.isPutting() && this.club === PUTTER;
    if (this.meter === 'back') {
      this.mp += dt / (putt ? 1.6 : 1.05);
      this.swingS = Math.min(1, this.mp);
      if (this.mp >= 1.1) {
        this.power = 1.1;
        this.meter = 'down';
      }
    } else if (this.meter === 'down') {
      this.mp -= dt / (putt ? 0.8 : 0.5);
      this.swingS = Math.max(0, Math.min(this.power, this.mp));
      if (this.mp < -0.12) this.strike(-0.12); // too late: a hook
    }
    if (this.followT >= 0) {
      this.followT += dt;
      this.swingS = -Math.min(1, this.followT / 0.45);
    }
    if (this.state === 'flight') {
      if (this.club === PUTTER || this.followT > 0.05) {
        const H = 1 / 240;
        let n = Math.round(dt / H);
        while (n-- > 0 && this.state === 'flight') this.stepBall(H);
        this.flightT += dt;
        if (!this.rolling || this.trailPts.length < 900) this.trailPts.push(this.ball.x, this.ball.y, this.ball.z);
        if (this.state === 'flight' && this.rolling && this.vel.lengthSq() === 0) this.finishShot();
        if (this.state === 'flight' && this.flightT > 30) this.finishShot();
      }
    } else if (this.state === 'result') {
      this.resultT += dt;
      if (this.resultT > 3.2) this.setupShot();
    }
  }

  private render() {
    const b = this.ball;
    // camera: behind the lie you are playing from (stays put while the ball flies)
    const from = this.state === 'flight' || this.state === 'result' || this.state === 'holed' ? this.lastLie : b;
    const dir = new THREE.Vector3(Math.sin(this.aim), 0, -Math.cos(this.aim));
    const right = new THREE.Vector3(Math.cos(this.aim), 0, Math.sin(this.aim));
    const toWorld = (v: THREE.Vector3) => from.clone().addScaledVector(right, v.x).add(new THREE.Vector3(0, v.y, 0)).addScaledVector(dir, -v.z);
    this.camera.position.copy(toWorld(CAM_LOCAL));
    this.camera.lookAt(toWorld(LOOK_LOCAL));
    // ball
    this.ballMesh.position.copy(b);
    this.ballMesh.visible = this.state !== 'holed';
    (this.ballDot.geometry.attributes.position as THREE.BufferAttribute).setXYZ(0, b.x, b.y, b.z);
    this.ballDot.geometry.attributes.position.needsUpdate = true;
    this.ballDot.visible = this.state === 'flight';
    this.ballShadow.position.set(b.x, height(b.x, b.z) + 0.02, b.z);
    this.ballShadow.visible = this.state !== 'holed';
    const gs = toWorld(new THREE.Vector3(-0.55, 0, 0));
    this.golferShadow.position.set(gs.x, height(gs.x, gs.z) + 0.02, gs.z);
    // trail
    if (this.trailPts.length >= 6) {
      this.trail.geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.trailPts, 3));
      this.trail.visible = true;
    } else this.trail.visible = false;
    this.renderer.render(this.scene, this.camera);

    // the golfer sprite, composited over the course
    const og = this.og;
    og.clearRect(0, 0, VW, VH);
    if (this.state !== 'title') {
      const putt = this.club === PUTTER;
      const frames = putt ? this.puttFrames : this.swingFrames;
      const n = putt ? 6 : this.FR;
      const s = this.swingS;
      const idx = s >= 0 ? Math.round(s * n) : n + Math.round(-s * n);
      const f = frames[Math.max(0, Math.min(frames.length - 1, idx))];
      if (f.img.width) og.drawImage(f.img, f.x, f.y);
    }
    // swing meter
    const p = this.hud.panel;
    const pos = (v: number) => `${8 + ((v + 0.12) / 1.22) * 84}%`;
    (p.querySelector('.marker') as HTMLElement).style.left = pos(this.meter === 'idle' ? 0 : this.mp);
    (p.querySelector('.snap') as HTMLElement).style.left = pos(0);
    const pm = p.querySelector('.powermark') as HTMLElement;
    pm.style.display = this.meter === 'down' || this.meter === 'done' ? 'block' : 'none';
    pm.style.left = pos(this.power);
    p.querySelector('.r')!.textContent = this.isPutting() ? `${Math.round(22 * 3.28)} FT` : '100%';
    const tick = p.querySelector('.pintick') as HTMLElement;
    const need = this.pinPower();
    tick.style.display = need > 0 && need < 1.1 ? 'block' : 'none';
    tick.style.left = pos(need);
    p.classList.toggle('swinging', this.meter === 'back' || this.meter === 'down');
    if (this.state === 'result' && this.resultT < 0.1) this.hud.msg.dataset.sub = this.resultText;
    const sub = this.root.querySelector('.golf-wrap') as HTMLElement;
    sub.dataset.result = this.state === 'result' ? this.resultText : '';
  }

  // ---------------------------------------------------------------- test hooks
  debugShot(aim: number, club: number, power: number, acc = 0) {
    if (this.state !== 'aim') return false;
    this.aim = aim;
    if (!this.isPutting()) this.club = club;
    this.power = power;
    this.strike(acc * 0.07);
    return true;
  }
  aimAtPin() {
    this.aim = Math.atan2(PIN.x - this.ball.x, -(PIN.z - this.ball.z));
  }
  get info() {
    return { state: this.state, strokes: this.strokes, ball: [+this.ball.x.toFixed(1), +this.ball.y.toFixed(2), +this.ball.z.toFixed(1)], lie: surf(this.ball.x, this.ball.z), toPin: +this.distToPin().toFixed(2), club: CLUBS[this.club].name };
  }
}
