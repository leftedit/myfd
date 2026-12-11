// Low-poly procedural models for props, doors, fixtures and pickups.
// Everything is built from boxes/cylinders with flat albedo colours (vertex colours)
// and a few textures, then lit by the baker like the rest of the level.

import * as THREE from 'three';
import { BucketSet, materialFor } from './geom';
import { PROP_MAP, propFootprint } from '../shared/props';
import { StairsEntity, stairRect, floorBase } from '../shared/level';
import { STOREY_HEIGHT } from '../shared/materials';

type RGB = [number, number, number];
const hex = (h: string): RGB => {
  const c = new THREE.Color(h);
  return [c.r, c.g, c.b];
};

/** Collects primitives in local prop space. */
export class PartBuilder {
  sets = new BucketSet();
  colliders: { min: THREE.Vector3; max: THREE.Vector3 }[] = [];

  box(key: string, color: string, cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, rotY = 0) {
    const g = new THREE.BoxGeometry(sx, sy, sz);
    // scale UVs to metres so textures don't stretch
    const uv = g.getAttribute('uv') as THREE.BufferAttribute;
    const nor = g.getAttribute('normal') as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) {
      const nx = Math.abs(nor.getX(i)), ny = Math.abs(nor.getY(i));
      const [a, b] = nx > 0.5 ? [sz, sy] : ny > 0.5 ? [sx, sz] : [sx, sy];
      uv.setXY(i, uv.getX(i) * a, uv.getY(i) * b);
    }
    const m = new THREE.Matrix4().compose(V3(cx, cy, cz), new THREE.Quaternion().setFromAxisAngle(V3(0, 1, 0), rotY), V3(1, 1, 1));
    this.sets.get(key).addGeometry(g, m, hex(color));
    g.dispose();
  }

  cyl(key: string, color: string, cx: number, cy: number, cz: number, rTop: number, rBot: number, h: number, seg = 8) {
    const g = new THREE.CylinderGeometry(rTop, rBot, h, seg);
    this.sets.get(key).addGeometry(g, new THREE.Matrix4().makeTranslation(cx, cy, cz), hex(color));
    g.dispose();
  }

  sphere(key: string, color: string, cx: number, cy: number, cz: number, r: number, sy = 1, seg = 7) {
    const g = new THREE.SphereGeometry(r, seg, Math.max(4, seg - 2));
    this.sets.get(key).addGeometry(g, new THREE.Matrix4().compose(V3(cx, cy, cz), new THREE.Quaternion(), V3(1, sy, 1)), hex(color));
    g.dispose();
  }

  cone(key: string, color: string, cx: number, cy: number, cz: number, r: number, h: number, seg = 7) {
    const g = new THREE.ConeGeometry(r, h, seg);
    this.sets.get(key).addGeometry(g, new THREE.Matrix4().makeTranslation(cx, cy, cz), hex(color));
    g.dispose();
  }

  /** A flat quad facing +z (rotated by rotY), UVs 0..1 across it (for pictures). */
  plane(key: string, color: string, cx: number, cy: number, cz: number, sx: number, sy: number, rotY = 0) {
    const g = new THREE.PlaneGeometry(sx, sy);
    const m = new THREE.Matrix4().compose(V3(cx, cy, cz), new THREE.Quaternion().setFromAxisAngle(V3(0, 1, 0), rotY), V3(1, 1, 1));
    this.sets.get(key).addGeometry(g, m, hex(color));
    g.dispose();
  }

  /** Invisible box that is the object's interaction target (e.g. a toilet inside a cubicle). */
  hotspots: { c: THREE.Vector3; size: THREE.Vector3 }[] = [];
  hotspot(cx: number, cy: number, cz: number, sx: number, sy: number, sz: number) {
    this.hotspots.push({ c: V3(cx, cy, cz), size: V3(sx, sy, sz) });
  }

  /** A hinged door belonging to the prop: hinge at (x, z), panel extending along +x. */
  hinged: { x: number; z: number; width: number; style: string; open: number }[] = [];
  door(x: number, z: number, width: number, style: string, open = 0) {
    this.hinged.push({ x, z, width, style, open });
  }

  collide(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) {
    this.colliders.push({ min: V3(x0, y0, z0), max: V3(x1, y1, z1) });
  }

  toGroup(): THREE.Group {
    const g = new THREE.Group();
    for (const [key, b] of this.sets.map) {
      if (b.empty) continue;
      const mesh = new THREE.Mesh(b.build(), materialFor(key));
      mesh.userData.materialKey = key;
      g.add(mesh);
    }
    return g;
  }
}

function V3(x: number, y: number, z: number) {
  return new THREE.Vector3(x, y, z);
}

// ----------------------------------------------------------------------------
// Props. Local space: footprint spans x ∈ [0, w], z ∈ [0, h] (rot = 0), y up from floor.
// Convention (shared with the map tool): at rot 0 a prop's FRONT faces south (+z) and its
// back is against the north side. Each rot step turns it clockwise: S → W → N → E.

type PropFn = (p: PartBuilder, w: number, h: number, variant: number) => void;

const BRASS = '#c8a040';

const WOOD = 'wood';

function toiletBowl(p: PartBuilder, z: number) {
  p.box('ceramic', '#ffffff', 0.5, 0.2, z, 0.34, 0.4, 0.5); // pedestal
  p.cyl('ceramic', '#ffffff', 0.5, 0.4, z + 0.05, 0.2, 0.17, 0.08, 10); // bowl rim
  p.cyl('water', '#ffffff', 0.5, 0.445, z + 0.05, 0.15, 0.15, 0.01, 10);
  p.box(WOOD, '#b07a48', 0.5, 0.455, z + 0.06, 0.4, 0.025, 0.46); // wooden seat
  p.box('ceramic', '#ffffff', 0.5, 0.72, 0.1, 0.45, 0.42, 0.18); // cistern
  p.box('ceramic', '#ffffff', 0.5, 0.95, 0.1, 0.48, 0.04, 0.2);
  p.box('flat', '#c8c8c8', 0.35, 0.86, 0.2, 0.09, 0.025, 0.025); // flush lever
}

/** Gilt frame + canvas, back against z = 0. */
function frame(p: PartBuilder, cx: number, cy: number, cw: number, ch: number, v: number, fw: number) {
  const gold = '#b08a3a', dark = '#6a4a1a';
  const z = 0.035;
  p.box('flat', dark, cx, cy, 0.012, cw + fw * 2, ch + fw * 2, 0.024); // backing
  p.box('flat', gold, cx, cy + ch / 2 + fw / 2, z, cw + fw * 2, fw, 0.05);
  p.box('flat', gold, cx, cy - ch / 2 - fw / 2, z, cw + fw * 2, fw, 0.05);
  p.box('flat', gold, cx - cw / 2 - fw / 2, cy, z, fw, ch, 0.05);
  p.box('flat', gold, cx + cw / 2 + fw / 2, cy, z, fw, ch, 0.05);
  p.box('flat', '#e0c070', cx, cy + ch / 2 + fw * 0.2, z + 0.027, cw + fw * 1.2, fw * 0.25, 0.01); // highlight
  p.box('flat', dark, cx, cy - ch / 2 - fw * 0.2, z + 0.027, cw + fw * 1.2, fw * 0.25, 0.01);
  p.plane(`painting${v % 10}`, '#ffffff', cx, cy, 0.03, cw, ch);
  if (fw > 0.1) {
    // little brass picture light above big paintings
    p.box('flat', BRASS, cx, cy + ch / 2 + fw + 0.08, 0.08, 0.6, 0.05, 0.08);
    p.box('flat', BRASS, cx, cy + ch / 2 + fw + 0.04, 0.04, 0.04, 0.1, 0.04);
  }
}
const PROPS_BUILD: Record<string, PropFn> = {
  reception_desk(p, w) {
    // Panelled walnut front with pilasters, brass kick rail, marble transaction ledge
    // on the guests' side and a lower working counter with pigeonholes behind.
    const z0 = 0.3, z1 = 0.88; // carcass depth
    p.box(WOOD, '#7a4a24', w / 2, 0.06, (z0 + z1) / 2, w, 0.12, z1 - z0 + 0.04); // plinth
    p.box('flat', BRASS, w / 2, 0.13, z1 + 0.02, w, 0.03, 0.02); // kick rail
    p.box(WOOD, '#8a5a30', w / 2, 0.58, (z0 + z1) / 2, w - 0.04, 0.92, z1 - z0); // carcass
    const panels = Math.round(w * 1.25);
    const pw = (w - 0.1) / panels;
    for (let i = 0; i < panels; i++) {
      const cx = 0.05 + pw * (i + 0.5);
      p.box(WOOD, '#6a3a1a', cx, 0.6, z1 + 0.012, pw - 0.14, 0.66, 0.02); // recessed panel
      p.box(WOOD, '#9a6a3a', cx, 0.6, z1 + 0.02, pw - 0.24, 0.54, 0.02); // raised field
    }
    for (let i = 0; i <= panels; i++) p.box(WOOD, '#5a3418', 0.05 + pw * i, 0.6, z1 + 0.03, 0.07, 0.95, 0.04); // pilasters
    p.box('marble', '#ffffff', w / 2, 1.07, z1 - 0.06, w + 0.12, 0.05, 0.3); // marble ledge
    p.box('flat', BRASS, w / 2, 1.04, z1 + 0.09, w + 0.12, 0.02, 0.02);
    p.box(WOOD, '#7a4a24', w / 2, 0.82, z0 + 0.14, w - 0.04, 0.04, 0.34); // working counter
    // pigeonholes on the back of the front panel (guests can't see them)
    for (let i = 0; i < Math.floor(w * 3); i++) {
      p.box(WOOD, '#5a3418', 0.18 + i * 0.32, 0.95, z0 + 0.42, 0.02, 0.2, 0.18);
      if (i % 3 !== 1) p.box('paper', '#ffffff', 0.32 + i * 0.32, 0.9, z0 + 0.42, 0.18, 0.06, 0.12);
    }
    // desk lamp, telephone, blotter, brass sign
    p.cyl('flat', '#1a3a2a', 0.4, 0.86, z0 + 0.2, 0.08, 0.08, 0.03, 8);
    p.cyl('flat', BRASS, 0.4, 1.0, z0 + 0.2, 0.012, 0.012, 0.28, 4);
    p.box('flat', '#2a6a4a', 0.4, 1.15, z0 + 0.24, 0.22, 0.06, 0.1);
    p.box('flat', '#1a1a1a', w - 0.5, 0.87, z0 + 0.15, 0.2, 0.07, 0.18); // phone
    p.box('flat', '#1a1a1a', w - 0.5, 0.93, z0 + 0.15, 0.22, 0.04, 0.05);
    p.cyl('flat', '#dcd4c0', w - 0.5, 0.915, z0 + 0.2, 0.05, 0.05, 0.01, 10);
    p.box('flat', '#2a4a2a', w / 2 - 0.4, 0.845, z0 + 0.15, 0.5, 0.01, 0.32);
    p.box('flat', BRASS, w / 2 + 0.9, 1.15, z1 - 0.1, 0.36, 0.11, 0.02); // "RECEPTION" plaque
    p.box('flat', '#2a1a10', w / 2 + 0.9, 1.15, z1 - 0.088, 0.3, 0.05, 0.01);
    p.collide(0, 0, z0, w, 1.1, z1 + 0.1);
  },
  rug(p, w, h) {
    // Large patterned rug: border, field and medallion
    p.box('flat', '#5a1a1a', w / 2, 0.006, h / 2, w - 0.2, 0.012, h - 0.2);
    p.box('flat', '#c8a050', w / 2, 0.009, h / 2, w - 0.45, 0.012, h - 0.45);
    p.box('carpetred', '#ffffff', w / 2, 0.012, h / 2, w - 0.6, 0.012, h - 0.6);
    p.box('flat', '#1a2a4a', w / 2, 0.015, h / 2, 0.9, 0.012, 0.9, Math.PI / 4);
    p.box('flat', '#c8a050', w / 2, 0.018, h / 2, 0.5, 0.012, 0.5, Math.PI / 4);
    for (const x of [0.12, w - 0.12]) for (let z = 0.25; z < h - 0.2; z += 0.12) p.box('flat', '#e8dcc0', x, 0.004, z, 0.1, 0.008, 0.03);
  },
  coffee_table(p, w) {
    p.box(WOOD, '#5a3418', w / 2, 0.42, 0.5, w - 0.3, 0.05, 0.6);
    p.box('flat', '#405058', w / 2, 0.45, 0.5, w - 0.5, 0.01, 0.4);
    for (const [x, z] of [[0.25, 0.27], [w - 0.25, 0.27], [0.25, 0.73], [w - 0.25, 0.73]]) p.box(WOOD, '#4a2a12', x, 0.2, z, 0.05, 0.4, 0.05);
    p.box('paper', '#ffffff', w / 2 - 0.3, 0.46, 0.45, 0.22, 0.01, 0.3, 0.3); // magazines
    p.box('flat', '#b03030', w / 2 - 0.26, 0.47, 0.47, 0.22, 0.01, 0.3, 0.5);
    p.cyl('ceramic', '#e8e0d0', w / 2 + 0.35, 0.47, 0.5, 0.09, 0.07, 0.04, 8); // ashtray
    p.collide(0.15, 0, 0.2, w - 0.15, 0.47, 0.8);
  },
  luggage_trolley(p) {
    p.box('flat', '#3a1a1a', 0.5, 0.18, 0.5, 0.75, 0.04, 0.55); // carpeted deck
    for (const x of [0.15, 0.85]) {
      p.cyl('flat', BRASS, x, 0.95, 0.25, 0.018, 0.018, 1.5, 6);
      p.cyl('flat', BRASS, x, 0.95, 0.75, 0.018, 0.018, 1.5, 6);
      p.box('flat', BRASS, x, 1.7, 0.5, 0.035, 0.035, 0.55);
      p.cyl('flat', '#111111', x, 0.08, 0.25, 0.07, 0.07, 0.04, 8);
      p.cyl('flat', '#111111', x, 0.08, 0.75, 0.07, 0.07, 0.04, 8);
    }
    p.box('flat', BRASS, 0.5, 1.7, 0.25, 0.7, 0.035, 0.035);
    p.box('flat', BRASS, 0.5, 1.7, 0.75, 0.7, 0.035, 0.035);
    p.box('cloth', '#6a4a2a', 0.45, 0.42, 0.45, 0.55, 0.45, 0.3); // suitcases
    p.box('flat', BRASS, 0.45, 0.66, 0.45, 0.15, 0.03, 0.03);
    p.box('cloth', '#2a3a5a', 0.55, 0.78, 0.55, 0.45, 0.28, 0.25);
    p.box('cloth', '#8a2a2a', 0.5, 0.98, 0.5, 0.3, 0.12, 0.2); // hat box
    p.collide(0.1, 0, 0.2, 0.9, 1.75, 0.8);
  },
  umbrella_stand(p) {
    p.cyl('ceramic', '#3a5a6a', 0.5, 0.3, 0.5, 0.13, 0.11, 0.6, 10);
    p.cyl('flat', '#1a1a1a', 0.46, 0.75, 0.48, 0.012, 0.012, 0.6, 4);
    p.cyl('flat', '#5a1a1a', 0.55, 0.72, 0.53, 0.012, 0.012, 0.55, 4);
    p.cyl('flat', '#1a1a2a', 0.46, 1.05, 0.48, 0.04, 0.01, 0.1, 6);
    p.collide(0.35, 0, 0.35, 0.65, 0.9, 0.65);
  },
  fireplace(p, w) {
    p.box('marble', '#e0d8d0', w / 2, 0.6, 0.18, w, 1.2, 0.36);
    p.box('flat', '#120c08', w / 2, 0.42, 0.25, w - 0.8, 0.84, 0.26);
    p.box('marble', '#e8e0d8', w / 2, 1.24, 0.22, w + 0.15, 0.08, 0.46);
    p.box('flat', '#1a1a1a', w / 2, 0.08, 0.3, w - 0.9, 0.06, 0.2); // grate
    for (let i = 0; i < 4; i++) p.box('bark', '#ffffff', w / 2 - 0.3 + i * 0.2, 0.16, 0.3, 0.08, 0.08, 0.3, 0.4 * i);
    p.box('flat', BRASS, w / 2, 0.04, 0.5, w - 0.6, 0.06, 0.04); // fender
    p.cyl('flat', BRASS, w / 2 - 0.5, 1.38, 0.2, 0.05, 0.08, 0.2, 8); // candlesticks
    p.cyl('flat', BRASS, w / 2 + 0.5, 1.38, 0.2, 0.05, 0.08, 0.2, 8);
    p.collide(0, 0, 0, w, 1.3, 0.55);
  },
  bath(p, w, h) {
    p.box('ceramic', '#ffffff', w / 2, 0.3, h / 2, w - 0.15, 0.55, h - 0.1);
    p.box('water', '#ffffff', w / 2, 0.5, h / 2, w - 0.35, 0.02, h - 0.35);
    p.box('ceramic', '#ffffff', w / 2, 0.58, h / 2, w - 0.1, 0.04, h - 0.05);
    p.box('flat', '#c8c8c8', w / 2, 0.75, 0.1, 0.06, 0.3, 0.06);
    p.box('flat', '#c8c8c8', w / 2, 0.88, 0.18, 0.05, 0.05, 0.2);
    p.collide(0.05, 0, 0.03, w - 0.05, 0.6, h - 0.03);
  },
  billiards(p, w, h) {
    p.box('cloth', '#2a7a3a', w / 2, 0.8, h / 2, w - 0.5, 0.04, h - 0.5);
    p.box(WOOD, '#5a2a10', w / 2, 0.83, 0.25 + 0.04, w - 0.4, 0.1, 0.1);
    p.box(WOOD, '#5a2a10', w / 2, 0.83, h - 0.29, w - 0.4, 0.1, 0.1);
    p.box(WOOD, '#5a2a10', 0.29, 0.83, h / 2, 0.1, 0.1, h - 0.4);
    p.box(WOOD, '#5a2a10', w - 0.29, 0.83, h / 2, 0.1, 0.1, h - 0.4);
    p.box(WOOD, '#4a2010', w / 2, 0.6, h / 2, w - 0.6, 0.35, h - 0.6);
    for (const [x, z] of [[0.4, 0.4], [w - 0.4, 0.4], [0.4, h - 0.4], [w - 0.4, h - 0.4]]) p.box(WOOD, '#3a1808', x, 0.25, z, 0.14, 0.5, 0.14);
    const balls = ['#c01818', '#c01818', '#c01818', '#e8d020', '#1a1a1a', '#2a5ac0', '#f0f0f0'];
    balls.forEach((c, i) => p.sphere('flat', c, w / 2 - 0.2 + (i % 4) * 0.08, 0.85, h / 2 - 0.4 + Math.floor(i / 4) * 0.08 + (i === 6 ? 0.9 : 0), 0.03, 1, 6));
    p.box(WOOD, '#c8a060', w / 2 + 0.2, 0.85, h / 2 + 0.2, 0.02, 0.02, 1.4, 0.4); // cue
    p.hotspot(w / 2 - 0.04, 0.86, h / 2 + 0.58, 0.22, 0.2, 0.22); // the cue ball: click to play
    p.collide(0.25, 0, 0.25, w - 0.25, 0.9, h - 0.25);
  },
  painting(p, _w, _h, v) {
    // Hung on the wall behind (north side of the cell). Size varies with the picture.
    const sizes: [number, number][] = [[0.55, 0.72], [0.55, 0.72], [0.85, 0.6], [0.85, 0.6], [0.8, 0.6], [0.6, 0.6], [0.6, 0.72], [0.65, 0.65], [0.85, 0.6], [0.5, 0.62]];
    const [cw, ch] = sizes[v % 10];
    frame(p, 0.5, 1.6, cw, ch, v, 0.07);
  },
  painting_large(p, w, _h, v) {
    frame(p, w / 2, 2.75, w - 0.4, 1.9, v, 0.13);
  },
  keyrack(p) {
    p.box('keyrack', '#ffffff', 0.5, 1.7, 0.06, 0.9, 0.8, 0.08);
  },
  bell(p) {
    p.cyl('flat', '#d8b040', 0.5, 1.17, 0.5, 0.02, 0.07, 0.06, 10);
    p.cyl('flat', '#3a2a10', 0.5, 1.14, 0.5, 0.08, 0.08, 0.02, 10);
  },
  chair(p) {
    p.box(WOOD, '#7a4a2a', 0.5, 0.45, 0.5, 0.45, 0.06, 0.45);
    for (const [x, z] of [[0.3, 0.3], [0.7, 0.3], [0.3, 0.7], [0.7, 0.7]]) p.box(WOOD, '#5a3418', x, 0.22, z, 0.05, 0.45, 0.05);
    p.box('cloth', '#ffffff', 0.5, 0.75, 0.26, 0.45, 0.55, 0.05);
  },
  armchair(p) {
    const c = '#c06060';
    for (const [x, z] of [[0.15, 0.15], [0.85, 0.15], [0.15, 0.85], [0.85, 0.85]]) p.box(WOOD, '#3a1a0a', x, 0.06, z, 0.06, 0.12, 0.06);
    p.box('cloth', c, 0.5, 0.25, 0.5, 0.85, 0.26, 0.8);
    p.box('cloth', '#d07070', 0.5, 0.42, 0.55, 0.6, 0.1, 0.62); // seat cushion
    p.box('cloth', c, 0.5, 0.78, 0.15, 0.85, 0.75, 0.16);
    p.box('cloth', c, 0.5, 1.12, 0.17, 0.7, 0.1, 0.14); // rounded top
    for (let i = 0; i < 6; i++) p.box('flat', '#7a2a2a', 0.3 + (i % 3) * 0.2, 0.68 + Math.floor(i / 3) * 0.22, 0.235, 0.025, 0.025, 0.01); // buttons
    p.box('cloth', c, 0.1, 0.5, 0.52, 0.16, 0.26, 0.78);
    p.box('cloth', c, 0.9, 0.5, 0.52, 0.16, 0.26, 0.78);
    p.box('cloth', '#d07070', 0.1, 0.64, 0.52, 0.18, 0.05, 0.8); // arm rolls
    p.box('cloth', '#d07070', 0.9, 0.64, 0.52, 0.18, 0.05, 0.8);
    p.collide(0.1, 0, 0.05, 0.9, 0.9, 0.9);
  },
  sofa(p, w) {
    const c = '#b06060';
    for (const x of [0.12, w - 0.12]) for (const z of [0.15, 0.85]) p.box(WOOD, '#3a1a0a', x, 0.06, z, 0.06, 0.12, 0.06);
    p.box('cloth', c, w / 2, 0.25, 0.5, w - 0.1, 0.26, 0.85);
    const n = Math.max(2, Math.round(w * 1.5));
    const cw = (w - 0.4) / n;
    for (let i = 0; i < n; i++) {
      p.box('cloth', '#c87070', 0.2 + cw * (i + 0.5), 0.42, 0.55, cw - 0.03, 0.1, 0.62); // seat cushions
      p.box('cloth', '#c87070', 0.2 + cw * (i + 0.5), 0.72, 0.26, cw - 0.05, 0.42, 0.12); // back cushions
    }
    p.box('cloth', c, w / 2, 0.75, 0.12, w - 0.1, 0.7, 0.14);
    p.box('cloth', c, 0.1, 0.5, 0.5, 0.18, 0.28, 0.85);
    p.box('cloth', c, w - 0.1, 0.5, 0.5, 0.18, 0.28, 0.85);
    p.box('cloth', '#d8c080', 0.35, 0.65, 0.4, 0.3, 0.28, 0.1, 0.3); // scatter cushion
    p.collide(0.05, 0, 0.05, w - 0.05, 0.9, 0.9);
  },
  table_round(p) {
    p.cyl(WOOD, '#8a5a30', 0.5, 0.74, 0.5, 0.45, 0.45, 0.04, 12);
    p.cyl(WOOD, '#5a3418', 0.5, 0.37, 0.5, 0.05, 0.05, 0.72, 6);
    p.cyl(WOOD, '#5a3418', 0.5, 0.02, 0.5, 0.25, 0.25, 0.04, 8);
    p.cyl('flat', '#f0ece0', 0.5, 0.765, 0.5, 0.47, 0.47, 0.01, 12);
    p.collide(0.1, 0, 0.1, 0.9, 0.78, 0.9);
  },
  table_long(p, w, h) {
    p.box('flat', '#f2eee2', w / 2, 0.75, h / 2, 0.95, 0.03, h - 0.1);
    p.box(WOOD, '#5a3418', w / 2, 0.37, h / 2, 0.8, 0.7, h - 0.3);
    p.collide(0.05, 0, 0.05, w - 0.05, 0.78, h - 0.05);
  },
  bed(p, w, h) {
    p.box(WOOD, '#5a3418', w / 2, 0.25, h / 2, w - 0.2, 0.3, h - 0.1);
    p.box('bedsheet', '#ffffff', w / 2, 0.5, h / 2 + 0.1, w - 0.25, 0.2, h - 0.35);
    p.box('flat', '#f4f0e8', w / 2, 0.65, 0.35, w - 0.6, 0.12, 0.35);
    p.box(WOOD, '#4a2a12', w / 2, 0.6, 0.08, w - 0.1, 1.2, 0.1);
    p.collide(0.1, 0, 0.05, w - 0.1, 0.65, h - 0.05);
  },
  wardrobe(p) {
    p.box(WOOD, '#7a4a22', 0.5, 1.0, 0.35, 0.95, 2.0, 0.6);
    p.box('flat', '#c8a040', 0.47, 1.1, 0.66, 0.02, 0.15, 0.02);
    p.box('flat', '#c8a040', 0.53, 1.1, 0.66, 0.02, 0.15, 0.02);
    p.collide(0.02, 0, 0.02, 0.98, 2, 0.65);
  },
  bookshelf(p) {
    p.box(WOOD, '#6a3a1a', 0.5, 1.0, 0.2, 0.95, 2.0, 0.35);
    const cols = ['#7a2020', '#203a6a', '#2a5a2a', '#6a5a2a', '#3a2a4a'];
    for (let s = 0; s < 4; s++)
      for (let b = 0; b < 7; b++)
        p.box('flat', cols[(s * 7 + b * 3) % cols.length], 0.12 + b * 0.12, 0.35 + s * 0.45, 0.38, 0.09, 0.3, 0.02);
    p.collide(0.02, 0, 0.02, 0.98, 2, 0.4);
  },
  piano(p) {
    p.box('flat', '#151515', 1.0, 0.85, 1.0, 1.5, 0.3, 1.8);
    p.box('flat', '#101010', 1.4, 1.3, 1.0, 0.05, 0.9, 1.6, 0.2);
    p.box('flat', '#eeeeea', 1.0, 0.75, 1.85, 1.3, 0.04, 0.15);
    for (const [x, z] of [[0.35, 0.3], [1.65, 0.3], [1.0, 1.8]]) p.box('flat', '#151515', x, 0.35, z, 0.1, 0.7, 0.1);
    p.collide(0.25, 0, 0.1, 1.75, 1.0, 1.9);
  },
  bar(p, w) {
    p.box(WOOD, '#7a3a18', w / 2, 0.55, 0.55, w, 1.1, 0.5);
    p.box('flat', '#3a2010', w / 2, 1.12, 0.5, w + 0.1, 0.05, 0.7);
    p.box('flat', BRASS, w / 2, 0.15, 0.85, w, 0.03, 0.03); // foot rail
    const bottles = ['#2a5a2a', '#6a3a1a', '#d8d8c0', '#4a1a1a'];
    for (let i = 0; i < w * 4; i++) p.cyl('flat', bottles[i % 4], 0.2 + i * 0.25, 1.3, 0.12, 0.035, 0.035, 0.3, 6);
    // pumps and glasses on the counter
    for (let i = 0; i < 3; i++) {
      p.cyl('flat', '#1a1008', 0.6 + i * 0.25, 1.28, 0.45, 0.025, 0.03, 0.28, 6);
      p.box('flat', ['#c8a040', '#e8e0d0', '#a02020'][i], 0.6 + i * 0.25, 1.4, 0.47, 0.05, 0.07, 0.015);
    }
    for (let i = 0; i < 4; i++) p.cyl('flat', '#c8a050', w - 0.9 + i * 0.18, 1.2, 0.62, 0.035, 0.03, 0.12, 6);
    p.collide(0, 0, 0.25, w, 1.15, 0.85);
  },
  clock(p) {
    p.box(WOOD, '#4a2008', 0.5, 0.15, 0.25, 0.58, 0.3, 0.4); // base
    p.box(WOOD, '#5a2a0a', 0.5, 0.95, 0.25, 0.44, 1.3, 0.32); // trunk
    p.box('flat', '#1a1008', 0.5, 0.95, 0.415, 0.22, 0.9, 0.01); // trunk window
    p.cyl('flat', BRASS, 0.5, 0.75, 0.42, 0.06, 0.06, 0.01, 10); // pendulum bob (seen through glass)
    p.box('flat', BRASS, 0.5, 1.05, 0.418, 0.012, 0.55, 0.005);
    p.box(WOOD, '#5a2a0a', 0.5, 1.85, 0.25, 0.54, 0.55, 0.38); // hood
    p.box('flat', '#f0e8d0', 0.5, 1.85, 0.445, 0.34, 0.34, 0.01); // dial
    p.box('flat', '#1a1a1a', 0.5, 1.89, 0.452, 0.012, 0.1, 0.005);
    p.box('flat', '#1a1a1a', 0.53, 1.85, 0.452, 0.07, 0.012, 0.005);
    p.box(WOOD, '#4a2008', 0.5, 2.17, 0.25, 0.6, 0.08, 0.42); // cornice
    p.sphere('flat', BRASS, 0.5, 2.27, 0.25, 0.05, 1, 6);
    p.collide(0.2, 0, 0.05, 0.8, 2.2, 0.45);
  },
  plant(p) {
    p.cyl('ceramic', '#b07050', 0.5, 0.25, 0.5, 0.22, 0.16, 0.5, 8);
    p.cyl('ceramic', '#8a5038', 0.5, 0.5, 0.5, 0.24, 0.24, 0.04, 8);
    p.cyl('bark', '#ffffff', 0.5, 0.8, 0.5, 0.025, 0.03, 0.6, 4);
    // a palm: fronds as tilted flat boxes around the top
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      p.box('leaves', '#90c070', 0.5 + Math.sin(a) * 0.28, 1.05 - (i % 2) * 0.08, 0.5 + Math.cos(a) * 0.28, 0.14, 0.03, 0.55, a);
    }
    p.sphere('leaves', '#ffffff', 0.5, 1.1, 0.5, 0.2, 1.2, 6);
    p.collide(0.25, 0, 0.25, 0.75, 1.2, 0.75);
  },
  chandelier(p) {
    // Hangs from the ceiling: the fixture glow is added separately by the light entity.
    p.cyl('flat', '#c8a040', 0.5, 3.0, 0.5, 0.02, 0.02, 0.6, 4);
    p.cyl('flat', '#c8a040', 0.5, 2.7, 0.5, 0.45, 0.2, 0.08, 10);
  },
  lectern(p) {
    p.box(WOOD, '#6a4020', 0.5, 0.55, 0.5, 0.35, 1.1, 0.35);
    p.box(WOOD, '#6a4020', 0.5, 1.15, 0.45, 0.6, 0.05, 0.45, 0);
    p.collide(0.25, 0, 0.25, 0.75, 1.2, 0.75);
  },
  toilet(p) {
    toiletBowl(p, 0.45);
    p.hotspot(0.5, 0.45, 0.4, 0.55, 0.9, 0.75);
    p.collide(0.25, 0, 0, 0.75, 0.6, 0.75);
  },
  cubicle(p, w, h) {
    // A 1x2 cubicle: partitions on both long sides, toilet at the back, door ajar at the front.
    const part = '#7a9a9a';
    p.box('flat', part, 0.03, 1.1, h / 2, 0.05, 1.9, h);
    p.box('flat', part, w - 0.03, 1.1, h / 2, 0.05, 1.9, h);
    toiletBowl(p, 0.38);
    p.box('paper', '#ffffff', w - 0.12, 0.7, 0.55, 0.08, 0.1, 0.1); // loo roll
    p.box('flat', '#c8c8c8', w - 0.1, 0.76, 0.55, 0.04, 0.02, 0.14);
    p.hotspot(0.5, 0.45, 0.4, 0.55, 0.9, 0.75);
    // A real door across the front, hinged on the left partition
    p.door(0.06, h - 0.06, w - 0.12, 'cubicle', 0.75);
    p.box('flat', part, w / 2, 2.02, h - 0.06, w, 0.05, 0.05); // head rail
    p.collide(0, 0, 0, 0.08, 2, h);
    p.collide(w - 0.08, 0, 0, w, 2, h);
    p.collide(0.25, 0, 0, 0.75, 0.6, 0.7);
  },
  urinal(p) {
    p.box('ceramic', '#ffffff', 0.5, 0.9, 0.12, 0.4, 0.6, 0.2);
    p.box('flat', '#c8c8c8', 0.5, 1.4, 0.04, 0.04, 0.5, 0.04);
    p.box('flat', '#d8d8d8', 0.5, 1.7, 0.06, 0.12, 0.08, 0.08);
    p.hotspot(0.5, 1.1, 0.15, 0.45, 1.0, 0.35);
  },
  sink(p) {
    p.box('ceramic', '#ffffff', 0.5, 0.82, 0.25, 0.55, 0.15, 0.4);
    p.cyl('ceramic', '#ffffff', 0.5, 0.45, 0.15, 0.06, 0.08, 0.7, 6);
    p.box('flat', '#c8c8c8', 0.5, 0.95, 0.1, 0.04, 0.12, 0.04);
    // mirror
    p.box('flat', '#8a9aa8', 0.5, 1.55, 0.03, 0.6, 0.7, 0.02);
    p.collide(0.2, 0, 0, 0.8, 0.9, 0.45);
  },
  tree(p) {
    p.cyl('bark', '#ffffff', 0.5, 1.4, 0.5, 0.12, 0.2, 2.8, 6);
    p.sphere('leaves', '#ffffff', 0.5, 3.6, 0.5, 1.6, 0.9, 8);
    p.sphere('leaves', '#ffffff', 0.9, 3.0, 0.2, 1.0, 0.9, 6);
    p.sphere('leaves', '#ffffff', 0.1, 3.2, 0.8, 1.1, 0.9, 6);
    p.collide(0.3, 0, 0.3, 0.7, 3, 0.7);
  },
  conifer(p) {
    p.cyl('bark', '#ffffff', 0.5, 0.5, 0.5, 0.1, 0.15, 1, 6);
    p.cone('leaves', '#a0c0a0', 0.5, 2.4, 0.5, 1.0, 3.2, 8);
    p.cone('leaves', '#a0c0a0', 0.5, 3.6, 0.5, 0.7, 2.0, 8);
    p.collide(0.2, 0, 0.2, 0.8, 3, 0.8);
  },
  topiary(p) {
    p.box('stone', '#ffffff', 0.5, 0.25, 0.5, 0.6, 0.5, 0.6);
    p.sphere('leaves', '#ffffff', 0.5, 0.95, 0.5, 0.42, 1, 7);
    p.sphere('leaves', '#ffffff', 0.5, 1.6, 0.5, 0.28, 1, 6);
    p.collide(0.2, 0, 0.2, 0.8, 1.8, 0.8);
  },
  lamppost(p) {
    p.cyl('flat', '#1a1a1a', 0.5, 1.5, 0.5, 0.05, 0.08, 3, 6);
    p.box('flat', '#1a1a1a', 0.5, 3.1, 0.5, 0.3, 0.06, 0.3);
    p.collide(0.4, 0, 0.4, 0.6, 3, 0.6);
  },
  bench(p, w) {
    p.box(WOOD, '#8a6a40', w / 2, 0.45, 0.5, w - 0.2, 0.05, 0.45);
    p.box(WOOD, '#8a6a40', w / 2, 0.75, 0.28, w - 0.2, 0.4, 0.05);
    p.box('flat', '#2a2a2a', 0.2, 0.22, 0.5, 0.06, 0.45, 0.45);
    p.box('flat', '#2a2a2a', w - 0.2, 0.22, 0.5, 0.06, 0.45, 0.45);
    p.collide(0.1, 0, 0.22, w - 0.1, 0.5, 0.75);
  },
  car(p, w, h) {
    // Boxy 70s saloon; colour varies by position for variety.
    const body = '#8a7a3a';
    p.box('flat', body, w / 2, 0.55, h / 2, 1.7, 0.55, 4.2);
    p.box('flat', body, w / 2, 1.05, h / 2 + 0.2, 1.5, 0.45, 2.0);
    p.box('flat', '#1a2028', w / 2, 1.05, h / 2 + 0.2, 1.52, 0.35, 1.9);
    p.box('flat', '#d8d8d0', w / 2, 0.5, h / 2 - 2.11, 1.6, 0.12, 0.04);
    p.box('flat', '#d8d8d0', w / 2, 0.5, h / 2 + 2.11, 1.6, 0.12, 0.04);
    for (const [x, z] of [[w / 2 - 0.8, h / 2 - 1.3], [w / 2 + 0.8, h / 2 - 1.3], [w / 2 - 0.8, h / 2 + 1.3], [w / 2 + 0.8, h / 2 + 1.3]]) {
      p.box('flat', '#111111', x, 0.3, z, 0.2, 0.6, 0.6);
    }
    p.collide(w / 2 - 0.9, 0, h / 2 - 2.15, w / 2 + 0.9, 1.3, h / 2 + 2.15);
  },
  fountain(p, w, h) {
    p.cyl('stone', '#ffffff', w / 2, 0.3, h / 2, 1.4, 1.5, 0.6, 16);
    p.cyl('water', '#ffffff', w / 2, 0.58, h / 2, 1.3, 1.3, 0.02, 16);
    p.cyl('stone', '#ffffff', w / 2, 1.1, h / 2, 0.15, 0.25, 1.2, 8);
    p.cyl('stone', '#ffffff', w / 2, 1.7, h / 2, 0.6, 0.2, 0.15, 12);
    p.hotspot(w / 2, 0.9, h / 2, 2.9, 1.8, 2.9); // a golf ball glints in the basin: click to play
    // someone has stuck a golf flag in the basin, with a ball beside it
    p.sphere('flat', '#ffffff', w / 2 + 0.7, 0.64, h / 2 + 0.4, 0.07, 1, 8);
    p.cyl('flat', '#f0f0f0', w / 2 + 0.85, 1.25, h / 2 + 0.6, 0.02, 0.02, 1.3, 6);
    p.box('flat', '#e02020', w / 2 + 1.05, 1.75, h / 2 + 0.6, 0.4, 0.26, 0.02);
    p.collide(w / 2 - 1.45, 0, h / 2 - 1.45, w / 2 + 1.45, 1.0, h / 2 + 1.45);
  },
  statue(p) {
    p.box('stone', '#ffffff', 0.5, 0.5, 0.5, 0.8, 1.0, 0.8);
    p.cyl('stone', '#e0e0d8', 0.5, 1.55, 0.5, 0.18, 0.25, 1.1, 7);
    p.sphere('stone', '#e0e0d8', 0.5, 2.25, 0.5, 0.15, 1.1, 7);
    p.box('stone', '#e0e0d8', 0.32, 1.75, 0.5, 0.1, 0.6, 0.1);
    p.collide(0.1, 0, 0.1, 0.9, 2.4, 0.9);
  },
  rosebed(p) {
    p.box('flat', '#3a2a1a', 0.5, 0.1, 0.5, 0.95, 0.2, 0.95);
    p.sphere('leaves', '#ffffff', 0.5, 0.4, 0.5, 0.42, 0.6, 6);
    for (let i = 0; i < 6; i++) p.sphere('flat', '#b01830', 0.2 + (i % 3) * 0.3, 0.62, 0.3 + Math.floor(i / 3) * 0.4, 0.06, 1, 5);
    p.collide(0.05, 0, 0.05, 0.95, 0.6, 0.95);
  },
  pier(p) {
    p.box('brick', '#ffffff', 0.5, 2.0, 0.5, 1.0, 4.0, 1.0);
    p.box('stone', '#ffffff', 0.5, 4.08, 0.5, 1.15, 0.16, 1.15);
    p.sphere('stone', '#ffffff', 0.5, 4.4, 0.5, 0.25, 1, 8);
    p.collide(0, 0, 0, 1, 4.5, 1);
  },
};

export interface PropDoorSpec {
  hinge: THREE.Vector3; // world
  baseRot: number; // pivot rotation.y with the door closed (panel along local +x)
  width: number;
  style: string;
  open: number; // 0..1 how far open it starts
  inward: THREE.Vector3; // a world point on the side the door swings towards
}

export interface BuiltProp {
  group: THREE.Group;
  colliders: { min: THREE.Vector3; max: THREE.Vector3 }[]; // world space
  hotspot?: THREE.Object3D; // interaction target, if the prop has one
  doors: PropDoorSpec[];
}

/** Picture variant for a placed prop (stable per position). */
export function propVariant(x: number, y: number, floor = 0) {
  return Math.abs((x * 7 + y * 13 + floor * 5) | 0) % 10;
}

/** Build a prop placed with its footprint's top-left at cell (x, y), rotated rot quarter turns. */
export function buildProp(model: string, x: number, y: number, baseY: number, rot: number, variant = propVariant(x, y)): BuiltProp | null {
  const def = PROP_MAP[model];
  const fn = PROPS_BUILD[model];
  if (!def || !fn) return null;
  const p = new PartBuilder();
  fn(p, def.w, def.h, variant);
  const inner = p.toGroup();
  let hotspot: THREE.Object3D | undefined;
  if (p.hotspots.length) {
    hotspot = new THREE.Group();
    for (const h of p.hotspots) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(h.size.x, h.size.y, h.size.z), new THREE.MeshBasicMaterial({ visible: false }));
      m.position.copy(h.c);
      hotspot.add(m);
    }
    inner.add(hotspot);
  }
  // Rotate around the footprint centre, then move to the rotated footprint's position.
  const fp = propFootprint(def, rot);
  const angle = (-rot * Math.PI) / 2;
  const pivot = new THREE.Group();
  inner.position.set(-def.w / 2, 0, -def.h / 2);
  pivot.add(inner);
  pivot.rotation.y = angle;
  pivot.position.set(x + fp.w / 2, baseY, y + fp.h / 2);
  const outer = new THREE.Group();
  outer.add(pivot);
  outer.updateMatrixWorld(true);

  const m = new THREE.Matrix4().copy(inner.matrixWorld);
  const colliders = p.colliders.map((c) => {
    const box = new THREE.Box3(c.min, c.max).applyMatrix4(m);
    return { min: box.min, max: box.max };
  });
  const doors: PropDoorSpec[] = p.hinged.map((d) => ({
    hinge: V3(d.x, 0, d.z).applyMatrix4(m),
    baseRot: angle,
    width: d.width,
    style: d.style,
    open: d.open,
    inward: V3(d.x + d.width / 2, 0, d.z - 0.5).applyMatrix4(m),
  }));
  return { group: outer, colliders, hotspot, doors };
}

// ----------------------------------------------------------------------------
// Doors

export function buildDoorPanel(style: string, width = 0.98): { mesh: THREE.Group; width: number; height: number } {
  const p = new PartBuilder();
  const height = style === 'gate' ? 3.4 : style === 'cubicle' ? 1.8 : 2.2;
  // Built with the hinge at local x = 0, panel extending along +x.
  if (style === 'gate') {
    p.box('gate:cut', '#ffffff', width / 2, height / 2, 0, width, height, 0.04);
  } else if (style === 'glass') {
    p.box(WOOD, '#a07040', width / 2, height / 2, 0, width, height, 0.06);
    p.box('flat', '#405060', width / 2, height * 0.6, 0, width - 0.25, height * 0.6, 0.07);
    p.box('flat', '#c8a040', width - 0.12, 1.05, 0.06, 0.12, 0.03, 0.04);
  } else if (style === 'metal') {
    p.box('metal', '#a0a4a8', width / 2, height / 2, 0, width, height, 0.06);
    p.box('flat', '#606060', width - 0.12, 1.05, 0.05, 0.03, 0.25, 0.04);
  } else if (style === 'cubicle') {
    p.box('flat', '#7a9a9a', width / 2, height / 2 + 0.15, 0, width, height, 0.04);
    p.box('flat', '#c8c8c8', width - 0.1, 1.05, 0.03, 0.04, 0.08, 0.02); // engaged/vacant lock
    p.box('flat', '#c8c8c8', width - 0.1, 1.05, -0.03, 0.04, 0.08, 0.02);
  } else {
    const panel = style === 'panel';
    p.box(panel ? 'door' : WOOD, panel ? '#ffffff' : '#b07a48', width / 2, height / 2, 0, width, height, 0.06);
    p.box('flat', '#c8a040', width - 0.12, 1.05, 0.06, 0.1, 0.03, 0.04);
    p.box('flat', '#c8a040', width - 0.12, 1.05, -0.06, 0.1, 0.03, 0.04);
  }
  return { mesh: p.toGroup(), width, height };
}

// ----------------------------------------------------------------------------
// Fixtures (glowing parts are emissive: not baked, toggled with the light)

export function buildLightFixture(style: string, color: string): { group: THREE.Group; glow: THREE.MeshBasicMaterial } {
  const glow = new THREE.MeshBasicMaterial({ color: new THREE.Color(color).lerp(new THREE.Color('#ffffff'), 0.4) });
  const g = new THREE.Group();
  const body = new PartBuilder();
  let glowGeo: THREE.BufferGeometry | null = null;
  let glowPos = V3(0, 0, 0);
  switch (style) {
    case 'ceiling':
      body.cyl('flat', '#c8b890', 0, 3.27, 0, 0.18, 0.18, 0.04, 10);
      glowGeo = new THREE.SphereGeometry(0.16, 10, 6, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2);
      glowPos = V3(0, 3.26, 0);
      break;
    case 'wall':
      body.box('flat', '#c8a040', 0, 2.1, 0, 0.08, 0.2, 0.08);
      glowGeo = new THREE.CylinderGeometry(0.07, 0.11, 0.18, 8);
      glowPos = V3(0, 2.25, 0);
      break;
    case 'lamp':
      body.cyl('flat', '#3a2a1a', 0, 0.02, 0, 0.15, 0.15, 0.04, 8);
      body.cyl('flat', '#c8a040', 0, 0.6, 0, 0.02, 0.02, 1.2, 4);
      glowGeo = new THREE.CylinderGeometry(0.16, 0.25, 0.3, 10, 1, true);
      glowPos = V3(0, 1.3, 0);
      break;
    case 'chandelier':
      glowGeo = new THREE.SphereGeometry(0.35, 10, 6);
      glowPos = V3(0, 2.6, 0);
      break;
    case 'lamppost':
      glowGeo = new THREE.SphereGeometry(0.16, 8, 6);
      glowPos = V3(0, 3.25, 0);
      break;
    default:
      break;
  }
  const bodyGroup = body.toGroup();
  g.add(bodyGroup);
  if (glowGeo) {
    const gm = new THREE.Mesh(glowGeo, glow);
    gm.position.copy(glowPos);
    g.add(gm);
  }
  return { group: g, glow };
}

export function buildSwitchPlate(): THREE.Group {
  const p = new PartBuilder();
  p.box('flat', '#e8e0c8', 0, 0, 0, 0.09, 0.13, 0.015);
  p.box('flat', '#7a6a50', 0, 0, 0.012, 0.025, 0.045, 0.015);
  return p.toGroup();
}

export function buildNote(): THREE.Group {
  const p = new PartBuilder();
  p.box('paper', '#ffffff', 0, 0.002, 0, 0.21, 0.004, 0.28);
  return p.toGroup();
}

export function buildItem(model: string): THREE.Group {
  const p = new PartBuilder();
  switch (model) {
    case 'key':
      p.cyl('flat', '#d8b040', 0, 0.01, 0, 0.035, 0.035, 0.012, 10);
      p.box('flat', '#d8b040', 0.08, 0.01, 0, 0.12, 0.01, 0.015);
      p.box('flat', '#d8b040', 0.13, 0.01, 0.015, 0.015, 0.01, 0.03);
      p.box('flat', '#8a2020', -0.07, 0.012, 0, 0.07, 0.008, 0.05); // fob
      break;
    case 'book':
      p.box('flat', '#5a1a1a', 0, 0.025, 0, 0.17, 0.05, 0.24);
      p.box('flat', '#e8e0c8', 0.005, 0.025, 0, 0.16, 0.04, 0.23);
      break;
    case 'photo':
      p.box('flat', '#f0ece0', 0, 0.002, 0, 0.12, 0.004, 0.09);
      p.box('flat', '#5a5048', 0, 0.004, 0, 0.1, 0.002, 0.07);
      break;
    case 'lighter':
      p.box('metal', '#ffffff', 0, 0.03, 0, 0.04, 0.06, 0.015);
      break;
    case 'flyer':
      // A paper flyer die-cut in the shape of a snail: spiral shell, green foot, eye stalks
      p.cyl('flat', '#e030c8', -0.03, 0.003, 0, 0.11, 0.11, 0.004, 16);
      p.cyl('flat', '#f8e020', -0.035, 0.006, 0.005, 0.075, 0.075, 0.004, 14);
      p.cyl('flat', '#30d8e8', -0.04, 0.009, 0.01, 0.042, 0.042, 0.004, 12);
      p.cyl('flat', '#f08020', -0.042, 0.012, 0.012, 0.016, 0.016, 0.004, 8);
      p.box('flat', '#30b830', 0.02, 0.002, 0.1, 0.3, 0.004, 0.05); // foot
      p.box('flat', '#30b830', 0.15, 0.002, 0.055, 0.06, 0.004, 0.07); // head
      p.box('flat', '#30b830', 0.15, 0.002, -0.01, 0.012, 0.004, 0.08); // eye stalks
      p.box('flat', '#30b830', 0.18, 0.002, 0.0, 0.012, 0.004, 0.065);
      p.box('flat', '#101010', 0.15, 0.003, -0.05, 0.02, 0.004, 0.02);
      p.box('flat', '#101010', 0.18, 0.003, -0.035, 0.02, 0.004, 0.02);
      break;
    case 'ticket':
      p.box('metal', '#f2c335', 0, 0.002, 0, 0.18, 0.004, 0.08);
      p.box('flat', '#8a5a00', -0.05, 0.005, 0, 0.004, 0.002, 0.07);
      break;
    default:
      p.box('flat', '#8a6a4a', 0, 0.05, 0, 0.1, 0.1, 0.1);
  }
  return p.toGroup();
}

// ----------------------------------------------------------------------------
// Staircase dressing: carpet runner with brass rods, tread nosings, turned balusters,
// newel posts and a sloped handrail on both sides (with collision so you can't fall off).

export function buildStairRails(s: StairsEntity): { group: THREE.Group; colliders: { minX: number; maxX: number; minY: number; maxY: number; minZ: number; maxZ: number }[] } {
  const r = stairRect(s);
  const base = floorBase(s.floor);
  const horizontal = s.dir === 'E' || s.dir === 'W';
  const len = horizontal ? r.w : r.h;
  const width = horizontal ? r.h : r.w;
  const run = s.dir === 'N' ? V3(0, 0, -1) : s.dir === 'S' ? V3(0, 0, 1) : s.dir === 'E' ? V3(1, 0, 0) : V3(-1, 0, 0);
  const across = horizontal ? V3(0, 0, 1) : V3(1, 0, 0);
  const origin = s.dir === 'N' ? V3(r.x, 0, r.y + r.h) : s.dir === 'W' ? V3(r.x + r.w, 0, r.y) : V3(r.x, 0, r.y);
  const steps = Math.round(STOREY_HEIGHT / 0.19);
  const rise = STOREY_HEIGHT / steps;
  const depth = len / steps;
  const slope = Math.atan2(STOREY_HEIGHT, len);

  // Work in stair space: x = across (0..width), z = along the run (0..len), y = up.
  const p = new PartBuilder();
  const stone = s.style === 'stone';
  const wood = '#5a2a10', rail = stone ? '#8a8880' : '#4a200c';
  const runnerW = width - 0.7;
  for (let i = 0; i < steps; i++) {
    const z0 = i * depth, y1 = (i + 1) * rise;
    // nosing lip
    p.box(stone ? 'stairstone' : WOOD, stone ? '#d0ccc4' : '#7a4a24', width / 2, y1 - 0.015, z0 + 0.015, width - 0.04, 0.035, 0.05);
    if (s.style === 'carpet') {
      p.box('carpetred', '#ffffff', width / 2, y1 + 0.006, z0 + depth / 2, runnerW, 0.012, depth); // runner on tread
      p.box('carpetred', '#ffffff', width / 2, y1 - rise / 2, z0 + 0.006, runnerW, rise, 0.012); // and riser
      p.box('flat', BRASS, width / 2, y1 - rise + 0.02, z0 + 0.025, runnerW + 0.1, 0.022, 0.022); // stair rod
    }
  }
  const side = (x: number) => {
    // newel posts top and bottom
    p.box(WOOD, rail, x, 0.6, 0.1, 0.14, 1.2, 0.14);
    p.sphere(WOOD, rail, x, 1.27, 0.1, 0.09, 1, 6);
    p.box(WOOD, rail, x, STOREY_HEIGHT + 0.55, len - 0.08, 0.13, 1.1, 0.13);
    // balusters: two per tread
    for (let i = 1; i < steps; i++)
      for (const k of [0.25, 0.75]) {
        const z = i * depth + depth * k;
        const y = (i + 1) * rise;
        p.box(WOOD, '#3a1808', x, y + 0.42, z, 0.035, 0.84, 0.035);
        p.box(WOOD, '#3a1808', x, y + 0.22, z, 0.055, 0.1, 0.055);
      }
  };
  side(0.08);
  side(width - 0.08);
  // Close off the space under the high end with a panelled wall, so you can't walk in
  // underneath the stairs and get wedged.
  p.box('panelling', '#ffffff', width / 2, (STOREY_HEIGHT - 0.25) / 2, len - 0.03, width, STOREY_HEIGHT - 0.25, 0.06);
  const inner = p.toGroup();
  // Handrails: sloped boxes (PartBuilder only rotates about Y, so add them as meshes)
  const railLen = Math.hypot(len, STOREY_HEIGHT);
  for (const x of [0.08, width - 0.08]) {
    const geo = new THREE.BoxGeometry(0.08, 0.07, railLen);
    const col = new THREE.Color(rail);
    const n = geo.getAttribute('position').count;
    const cols = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) cols.set([col.r, col.g, col.b], i * 3);
    geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    const m = new THREE.Mesh(geo, materialFor(WOOD));
    m.position.set(x, rise + 0.9 + STOREY_HEIGHT / 2, len / 2);
    m.rotation.x = -slope;
    inner.add(m);
  }
  // Map stair space to world: world = origin + across*x + up*y + run*z. The rails are
  // symmetric, so if that basis is mirrored use -across from the far side instead.
  let ax = across.clone(), o = origin.clone();
  let mat = new THREE.Matrix4().makeBasis(ax, V3(0, 1, 0), run);
  if (mat.determinant() < 0) {
    o = origin.clone().addScaledVector(across, width);
    ax = across.clone().negate();
    mat = new THREE.Matrix4().makeBasis(ax, V3(0, 1, 0), run);
  }
  mat.setPosition(o.x, base, o.z);
  const group = new THREE.Group();
  inner.applyMatrix4(mat);
  group.add(inner);

  // Colliders: one thin box per step along each side, from the floor to rail height
  const colliders: { minX: number; maxX: number; minY: number; maxY: number; minZ: number; maxZ: number }[] = [];
  for (const x of [0.08, width - 0.08])
    for (let i = 0; i < steps; i += 2) {
      const a = V3(origin.x, 0, origin.z).addScaledVector(across, x).addScaledVector(run, i * depth);
      const b = a.clone().addScaledVector(run, depth * 2);
      const top = Math.min(STOREY_HEIGHT, (i + 2) * rise) + 1.0;
      colliders.push({
        minX: Math.min(a.x, b.x) - 0.05, maxX: Math.max(a.x, b.x) + 0.05,
        minZ: Math.min(a.z, b.z) - 0.05, maxZ: Math.max(a.z, b.z) + 0.05,
        minY: base, maxY: base + top,
      });
    }
  {
    const a = V3(origin.x, 0, origin.z).addScaledVector(run, len - 0.08);
    const b = a.clone().addScaledVector(across, width).addScaledVector(run, 0.1);
    colliders.push({
      minX: Math.min(a.x, b.x), maxX: Math.max(a.x, b.x),
      minZ: Math.min(a.z, b.z), maxZ: Math.max(a.z, b.z),
      minY: base, maxY: base + STOREY_HEIGHT - 0.3,
    });
  }
  return { group, colliders };
}
