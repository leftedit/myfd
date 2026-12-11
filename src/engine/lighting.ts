// Baked per-vertex (Gouraud-style) lighting, the way late-90s engines lit rooms.
// Every static mesh carries an albedo colour per vertex; the baker writes
// albedo * (ambient + sun + Σ lights) into the 'color' attribute.
// Light switches re-sum only the meshes a light touches.

import * as THREE from 'three';
import { Level, LightEntity, floorBase, getWall, getCeiling, getFloor, inBounds } from '../shared/level';
import { STOREY_HEIGHT, wallHeight } from '../shared/materials';

export interface BakeLight {
  id: string;
  group: string;
  pos: THREE.Vector3;
  color: THREE.Color;
  intensity: number;
  radius: number;
  floor: number;
  on: boolean;
  flicker: boolean;
  level: number; // current multiplier (flicker / switching)
}

interface Contribution {
  light: BakeLight;
  idx: Int32Array; // vertex indices
  rgb: Float32Array; // 3 per index
}

interface LitMesh {
  mesh: THREE.Mesh;
  albedo: Float32Array;
  base: Float32Array; // albedo * (ambient + sun)
  contribs: Contribution[];
}

const SKY: Record<Level['sky'], { amb: THREE.Color; sun: THREE.Color; sunDir: THREE.Vector3; indoor: THREE.Color }> = {
  afternoon: {
    amb: new THREE.Color(0.42, 0.44, 0.48),
    sun: new THREE.Color(0.75, 0.68, 0.55),
    sunDir: new THREE.Vector3(-0.5, 0.7, 0.3).normalize(),
    indoor: new THREE.Color(0.07, 0.065, 0.06),
  },
  dusk: {
    amb: new THREE.Color(0.2, 0.17, 0.22),
    sun: new THREE.Color(0.75, 0.38, 0.18),
    sunDir: new THREE.Vector3(-0.85, 0.28, 0.25).normalize(),
    indoor: new THREE.Color(0.035, 0.03, 0.032),
  },
  night: {
    amb: new THREE.Color(0.04, 0.05, 0.09),
    sun: new THREE.Color(0.05, 0.07, 0.12),
    sunDir: new THREE.Vector3(0.3, 0.8, -0.4).normalize(),
    indoor: new THREE.Color(0.015, 0.015, 0.02),
  },
};

export class LightBaker {
  readonly lights: BakeLight[] = [];
  private lit: LitMesh[] = [];
  private byLight = new Map<BakeLight, LitMesh[]>();
  private lightGrid = new Map<number, BakeLight[]>();
  private sky;

  constructor(private level: Level) {
    this.sky = SKY[level.sky];
    for (const e of level.entities) {
      if (e.type !== 'light') continue;
      this.addLight(e);
    }
  }

  private addLight(e: LightEntity) {
    const h =
      e.style === 'lamp' ? 1.3 : e.style === 'wall' ? 2.1 : e.style === 'lamppost' ? 3.0 : e.style === 'chandelier' ? 2.6 : 3.0;
    const L: BakeLight = {
      id: e.id,
      group: e.group,
      pos: new THREE.Vector3(e.x + 0.5, floorBase(e.floor) + h, e.y + 0.5),
      color: new THREE.Color(e.color),
      intensity: e.intensity,
      radius: e.radius,
      floor: e.floor,
      on: e.on,
      flicker: !!e.flicker,
      level: e.on ? 1 : 0,
    };
    // Lights mounted in a double-height space (no ceiling here) sit higher.
    if (e.style === 'chandelier' && !getCeiling(this.level, e.floor, e.x, e.y)) L.pos.y = floorBase(e.floor) + 5;
    this.lights.push(L);
    const r = Math.ceil(e.radius);
    for (let y = e.y - r; y <= e.y + r; y++)
      for (let x = e.x - r; x <= e.x + r; x++) {
        const k = y * 100000 + x;
        let a = this.lightGrid.get(k);
        if (!a) this.lightGrid.set(k, (a = []));
        a.push(L);
      }
  }

  /** Can the light see this point? 2D DDA through wall cells on the light's floor. */
  private visible(L: BakeLight, px: number, py: number, pz: number): boolean {
    const L0 = this.level;
    let x = L.pos.x, z = L.pos.z;
    const dx = px - x, dz = pz - z;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.01) return true;
    const steps = Math.ceil(dist / 0.25);
    const sx = dx / steps, sz = dz / steps, sy = (py - L.pos.y) / steps;
    let y = L.pos.y;
    for (let i = 1; i < steps; i++) {
      x += sx;
      z += sz;
      y += sy;
      const cx = Math.floor(x), cz = Math.floor(z);
      const f = Math.max(0, Math.min(L0.floors.length - 1, Math.floor(y / STOREY_HEIGHT)));
      const w = getWall(L0, f, cx, cz);
      if (w && y < floorBase(f) + wallHeight(w)) return false;
    }
    return true;
  }

  /** Sun visibility: march toward the sun over the grid checking wall tops. */
  private sunVisible(px: number, py: number, pz: number): boolean {
    const d = this.sky.sunDir;
    const horiz = Math.hypot(d.x, d.z);
    const rise = d.y / horiz; // height gained per metre travelled
    let x = px, z = pz, y = py;
    for (let i = 0; i < 48; i++) {
      x += (d.x / horiz) * 0.5;
      z += (d.z / horiz) * 0.5;
      y += rise * 0.5;
      if (y > 8) return true;
      const cx = Math.floor(x), cz = Math.floor(z);
      if (!inBounds(this.level, cx, cz)) return true;
      for (let f = 0; f < this.level.floors.length; f++) {
        const w = getWall(this.level, f, cx, cz);
        if (w && y > floorBase(f) && y < floorBase(f) + wallHeight(w)) return false;
        if (getCeiling(this.level, f, cx, cz) && y < floorBase(f) + STOREY_HEIGHT && y > floorBase(f)) return false;
      }
    }
    return true;
  }

  private isOutdoorPoint(px: number, py: number, pz: number): boolean {
    const cx = Math.floor(px), cz = Math.floor(pz);
    const f = Math.max(0, Math.floor((py + 0.05) / STOREY_HEIGHT));
    for (let k = f; k < this.level.floors.length; k++) if (getCeiling(this.level, k, cx, cz)) return false;
    // Roof tops etc. count as outdoor
    return true;
  }

  /** Register a static mesh. Its 'color' attribute is treated as albedo. */
  register(mesh: THREE.Mesh, opts: { emissive?: boolean } = {}) {
    const geo = mesh.geometry as THREE.BufferGeometry;
    mesh.updateMatrixWorld(true);
    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    let nor = geo.getAttribute('normal') as THREE.BufferAttribute | undefined;
    if (!nor) {
      geo.computeVertexNormals();
      nor = geo.getAttribute('normal') as THREE.BufferAttribute;
    }
    let col = geo.getAttribute('color') as THREE.BufferAttribute | undefined;
    const n = pos.count;
    if (!col) {
      col = new THREE.BufferAttribute(new Float32Array(n * 3).fill(1), 3);
      geo.setAttribute('color', col);
    }
    const albedo = new Float32Array(col.array as Float32Array);
    if (opts.emissive) return;

    const base = new Float32Array(n * 3);
    const m = mesh.matrixWorld;
    const nm = new THREE.Matrix3().getNormalMatrix(m);
    const p = new THREE.Vector3();
    const nv = new THREE.Vector3();
    const tmp = new THREE.Vector3();
    const perLight = new Map<BakeLight, { idx: number[]; rgb: number[] }>();
    const sky = this.sky;

    for (let i = 0; i < n; i++) {
      p.fromBufferAttribute(pos, i).applyMatrix4(m);
      nv.fromBufferAttribute(nor, i).applyMatrix3(nm).normalize();
      const sx = p.x + nv.x * 0.06, sy = p.y + nv.y * 0.06, sz = p.z + nv.z * 0.06;
      let r = 0, g = 0, b = 0;
      if (this.isOutdoorPoint(sx, sy, sz)) {
        // Hemisphere ambient + crude AO near the ground + sun
        const up = 0.65 + 0.35 * nv.y;
        const ao = this.groundAO(sx, sy, sz);
        r = sky.amb.r * up * ao;
        g = sky.amb.g * up * ao;
        b = sky.amb.b * up * ao;
        const ndl = nv.dot(sky.sunDir);
        if (ndl > 0 && this.sunVisible(sx, sy, sz)) {
          r += sky.sun.r * ndl;
          g += sky.sun.g * ndl;
          b += sky.sun.b * ndl;
        }
      } else {
        const ao = this.groundAO(sx, sy, sz);
        r = sky.indoor.r * ao;
        g = sky.indoor.g * ao;
        b = sky.indoor.b * ao;
      }
      base[i * 3] = albedo[i * 3] * r;
      base[i * 3 + 1] = albedo[i * 3 + 1] * g;
      base[i * 3 + 2] = albedo[i * 3 + 2] * b;

      const lights = this.lightGrid.get(Math.floor(sz) * 100000 + Math.floor(sx));
      if (!lights) continue;
      for (const L of lights) {
        // Only light its own storey, or the storey above if it hangs in a void.
        const vf = Math.floor((sy + 0.05) / STOREY_HEIGHT);
        if (vf !== L.floor) {
          if (vf !== L.floor + 1) continue;
          if (getFloor(this.level, L.floor + 1, Math.floor(L.pos.x), Math.floor(L.pos.z))) continue;
        }
        tmp.set(L.pos.x - sx, L.pos.y - sy, L.pos.z - sz);
        const d = tmp.length();
        if (d > L.radius) continue;
        tmp.divideScalar(d || 1);
        const ndl = Math.max(0, nv.dot(tmp)) * 0.85 + 0.15;
        const att = Math.pow(1 - d / L.radius, 2);
        const k = ndl * att * L.intensity;
        if (k < 0.004) continue;
        if (!this.visible(L, sx, sy, sz)) continue;
        let e = perLight.get(L);
        if (!e) perLight.set(L, (e = { idx: [], rgb: [] }));
        e.idx.push(i);
        e.rgb.push(albedo[i * 3] * L.color.r * k, albedo[i * 3 + 1] * L.color.g * k, albedo[i * 3 + 2] * L.color.b * k);
      }
    }

    const entry: LitMesh = { mesh, albedo, base, contribs: [] };
    for (const [L, e] of perLight) {
      entry.contribs.push({ light: L, idx: Int32Array.from(e.idx), rgb: Float32Array.from(e.rgb) });
      let arr = this.byLight.get(L);
      if (!arr) this.byLight.set(L, (arr = []));
      arr.push(entry);
    }
    this.lit.push(entry);
    this.resum(entry);
  }

  /** Approximate ambient occlusion from adjacent walls (corners and wall bases get darker). */
  private groundAO(x: number, y: number, z: number): number {
    const f = Math.max(0, Math.min(this.level.floors.length - 1, Math.floor((y + 0.05) / STOREY_HEIGHT)));
    const localY = y - floorBase(f);
    let occ = 0;
    for (const [dx, dz] of [[0.5, 0], [-0.5, 0], [0, 0.5], [0, -0.5], [0.4, 0.4], [-0.4, 0.4], [0.4, -0.4], [-0.4, -0.4]]) {
      if (getWall(this.level, f, Math.floor(x + dx), Math.floor(z + dz))) occ++;
    }
    const heightFade = Math.min(1, localY / 1.5);
    return 1 - (occ / 8) * 0.55 * (1 - heightFade * 0.7);
  }

  private resum(entry: LitMesh) {
    const col = entry.mesh.geometry.getAttribute('color') as THREE.BufferAttribute;
    const arr = col.array as Float32Array;
    arr.set(entry.base);
    for (const c of entry.contribs) {
      const lv = c.light.level;
      if (lv <= 0) continue;
      const { idx, rgb } = c;
      for (let j = 0; j < idx.length; j++) {
        const i = idx[j] * 3;
        arr[i] += rgb[j * 3] * lv;
        arr[i + 1] += rgb[j * 3 + 1] * lv;
        arr[i + 2] += rgb[j * 3 + 2] * lv;
      }
    }
    col.needsUpdate = true;
  }

  /** Change a light's brightness multiplier and update the meshes it touches. */
  setLightLevel(L: BakeLight, level: number) {
    if (Math.abs(L.level - level) < 0.001) return;
    L.level = level;
    for (const e of this.byLight.get(L) ?? []) this.resum(e);
  }

  /** Brightness at a point, for dynamic objects (doors, items) that aren't baked. */
  sampleAt(p: THREE.Vector3, out = new THREE.Color()): THREE.Color {
    if (this.isOutdoorPoint(p.x, p.y, p.z)) out.copy(this.sky.amb).multiplyScalar(1.1);
    else out.copy(this.sky.indoor);
    const lights = this.lightGrid.get(Math.floor(p.z) * 100000 + Math.floor(p.x)) ?? [];
    for (const L of lights) {
      if (L.level <= 0) continue;
      const d = L.pos.distanceTo(p);
      if (d > L.radius) continue;
      if (Math.floor((p.y + 0.05) / STOREY_HEIGHT) !== L.floor) continue;
      if (!this.visible(L, p.x, p.y, p.z)) continue;
      const k = Math.pow(1 - d / L.radius, 2) * L.intensity * L.level * 0.75;
      out.r += L.color.r * k;
      out.g += L.color.g * k;
      out.b += L.color.b * k;
    }
    return out;
  }

  lightsInGroup(group: string): BakeLight[] {
    return this.lights.filter((l) => l.group === group);
  }
}
