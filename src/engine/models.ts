// Low-poly procedural models for props, doors, fixtures and pickups.
// Everything is built from boxes/cylinders with flat albedo colours (vertex colours)
// and a few textures, then lit by the baker like the rest of the level.

import * as THREE from 'three';
import { BucketSet, materialFor } from './geom';
import { PROP_MAP, propFootprint } from '../shared/props';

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

type PropFn = (p: PartBuilder, w: number, h: number) => void;

const WOOD = 'wood';
const PROPS_BUILD: Record<string, PropFn> = {
  reception_desk(p, w) {
    p.box(WOOD, '#8a5a30', w / 2, 0.55, 0.55, w, 1.1, 0.5);
    p.box('marble', '#ffffff', w / 2, 1.12, 0.5, w + 0.1, 0.05, 0.7);
    p.box(WOOD, '#6a4020', w / 2, 0.4, 0.2, w - 0.2, 0.8, 0.1);
    p.collide(0, 0, 0.2, w, 1.15, 0.9);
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
    p.box('cloth', '#c06060', 0.5, 0.3, 0.5, 0.85, 0.4, 0.8);
    p.box('cloth', '#c06060', 0.5, 0.75, 0.15, 0.85, 0.6, 0.15);
    p.box('cloth', '#c06060', 0.12, 0.6, 0.5, 0.15, 0.3, 0.8);
    p.box('cloth', '#c06060', 0.88, 0.6, 0.5, 0.15, 0.3, 0.8);
    p.collide(0.1, 0, 0.05, 0.9, 0.9, 0.9);
  },
  sofa(p, w) {
    p.box('cloth', '#b06060', w / 2, 0.3, 0.5, w - 0.1, 0.4, 0.85);
    p.box('cloth', '#b06060', w / 2, 0.75, 0.15, w - 0.1, 0.6, 0.18);
    p.box('cloth', '#b06060', 0.1, 0.55, 0.5, 0.18, 0.4, 0.85);
    p.box('cloth', '#b06060', w - 0.1, 0.55, 0.5, 0.18, 0.4, 0.85);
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
    const bottles = ['#2a5a2a', '#6a3a1a', '#d8d8c0', '#4a1a1a'];
    for (let i = 0; i < w * 4; i++) p.cyl('flat', bottles[i % 4], 0.2 + i * 0.25, 1.3, 0.12, 0.035, 0.035, 0.3, 6);
    p.collide(0, 0, 0.25, w, 1.15, 0.85);
  },
  clock(p) {
    p.box(WOOD, '#5a2a0a', 0.5, 1.1, 0.25, 0.5, 2.2, 0.35);
    p.box('flat', '#f0e8d0', 0.5, 1.8, 0.43, 0.3, 0.3, 0.02);
    p.collide(0.2, 0, 0.05, 0.8, 2.2, 0.45);
  },
  plant(p) {
    p.cyl('ceramic', '#b07050', 0.5, 0.25, 0.5, 0.22, 0.16, 0.5, 8);
    p.sphere('leaves', '#ffffff', 0.5, 0.95, 0.5, 0.4, 1.2, 7);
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
    p.box('ceramic', '#ffffff', 0.5, 0.2, 0.45, 0.35, 0.4, 0.5);
    p.box('ceramic', '#ffffff', 0.5, 0.42, 0.45, 0.42, 0.05, 0.55);
    p.box('ceramic', '#ffffff', 0.5, 0.7, 0.1, 0.45, 0.45, 0.18);
    p.collide(0.25, 0, 0, 0.75, 0.6, 0.75);
  },
  cubicle(p, w, h) {
    // A 1x2 cubicle: partitions on both long sides, toilet at the back, door ajar at the front.
    const part = '#7a9a9a';
    p.box('flat', part, 0.03, 1.1, h / 2, 0.05, 1.9, h);
    p.box('flat', part, w - 0.03, 1.1, h / 2, 0.05, 1.9, h);
    p.box('ceramic', '#ffffff', 0.5, 0.2, 0.35, 0.35, 0.4, 0.5);
    p.box('ceramic', '#ffffff', 0.5, 0.42, 0.4, 0.42, 0.05, 0.55);
    p.box('ceramic', '#ffffff', 0.5, 0.7, 0.1, 0.45, 0.45, 0.18);
    // door, swung open into the cubicle
    p.box('flat', part, 0.35, 1.1, h - 0.4, 0.04, 1.8, 0.7, 0);
    p.collide(0, 0, 0, 0.08, 2, h);
    p.collide(w - 0.08, 0, 0, w, 2, h);
    p.collide(0.25, 0, 0, 0.75, 0.6, 0.7);
  },
  urinal(p) {
    p.box('ceramic', '#ffffff', 0.5, 0.9, 0.12, 0.4, 0.6, 0.2);
    p.box('flat', '#c8c8c8', 0.5, 1.4, 0.04, 0.04, 0.5, 0.04);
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

export interface BuiltProp {
  group: THREE.Group;
  colliders: { min: THREE.Vector3; max: THREE.Vector3 }[]; // world space
}

/** Build a prop placed with its footprint's top-left at cell (x, y), rotated rot quarter turns. */
export function buildProp(model: string, x: number, y: number, baseY: number, rot: number): BuiltProp | null {
  const def = PROP_MAP[model];
  const fn = PROPS_BUILD[model];
  if (!def || !fn) return null;
  const p = new PartBuilder();
  fn(p, def.w, def.h);
  const inner = p.toGroup();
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
  return { group: outer, colliders };
}

// ----------------------------------------------------------------------------
// Doors

export function buildDoorPanel(style: string): { mesh: THREE.Group; width: number; height: number } {
  const p = new PartBuilder();
  const width = 0.98, height = style === 'gate' ? 3.4 : style === 'cubicle' ? 1.8 : 2.2;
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
    default:
      p.box('flat', '#8a6a4a', 0, 0.05, 0, 0.1, 0.1, 0.1);
  }
  return p.toGroup();
}
