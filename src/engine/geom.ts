// Geometry accumulation helpers: collect quads/primitives per material key, then
// produce merged non-indexed BufferGeometries with position/normal/uv/color.

import * as THREE from 'three';
import { getTexture } from './textures';

const _e1 = new THREE.Vector3();
const _e2 = new THREE.Vector3();

export class Bucket {
  pos: number[] = [];
  nor: number[] = [];
  uv: number[] = [];
  col: number[] = [];

  /** Quad from 4 corners in CCW order (as seen from the front). */
  quad(
    a: THREE.Vector3Like,
    b: THREE.Vector3Like,
    c: THREE.Vector3Like,
    d: THREE.Vector3Like,
    n: THREE.Vector3Like,
    uvs: [number, number][],
    color: [number, number, number] = [1, 1, 1],
  ) {
    const verts = [a, b, c, a, c, d];
    const uvIdx = [0, 1, 2, 0, 2, 3];
    for (let i = 0; i < 6; i++) {
      const v = verts[i];
      this.pos.push(v.x, v.y, v.z);
      this.nor.push(n.x, n.y, n.z);
      const t = uvs[uvIdx[i]];
      this.uv.push(t[0], t[1]);
      this.col.push(color[0], color[1], color[2]);
    }
  }

  /**
   * Quad whose winding is fixed up automatically so its front faces `n`.
   * uvs correspond to a, b, c, d.
   */
  quadAuto(
    a: THREE.Vector3,
    b: THREE.Vector3,
    c: THREE.Vector3,
    d: THREE.Vector3,
    n: THREE.Vector3,
    uvs: [number, number][],
    color: [number, number, number] = [1, 1, 1],
  ) {
    _e1.subVectors(b, a);
    _e2.subVectors(c, a);
    _e1.cross(_e2);
    if (_e1.dot(n) >= 0) this.quad(a, b, c, d, n, uvs, color);
    else this.quad(a, d, c, b, n, [uvs[0], uvs[3], uvs[2], uvs[1]], color);
  }

  /** Append an existing (any-index) geometry, transformed, with flat albedo colour. */
  addGeometry(geo: THREE.BufferGeometry, matrix: THREE.Matrix4, color: [number, number, number]) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    const p = g.getAttribute('position');
    const n = g.getAttribute('normal');
    const uv = g.getAttribute('uv');
    const nm = new THREE.Matrix3().getNormalMatrix(matrix);
    const v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(matrix);
      this.pos.push(v.x, v.y, v.z);
      v.fromBufferAttribute(n, i).applyMatrix3(nm).normalize();
      this.nor.push(v.x, v.y, v.z);
      this.uv.push(uv ? uv.getX(i) : 0, uv ? uv.getY(i) : 0);
      this.col.push(color[0], color[1], color[2]);
    }
    if (g !== geo) g.dispose();
  }

  get empty() {
    return this.pos.length === 0;
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }
}

/** Buckets keyed by material key. */
export class BucketSet {
  map = new Map<string, Bucket>();
  get(key: string): Bucket {
    let b = this.map.get(key);
    if (!b) this.map.set(key, (b = new Bucket()));
    return b;
  }
}

const matCache = new Map<string, THREE.Material>();

/**
 * Shared material for a key. 'flat' = untextured (vertex colour only).
 * Keys ending in ':cut' use alpha testing (gates, foliage cards).
 */
export function materialFor(key: string): THREE.Material {
  let m = matCache.get(key);
  if (m) return m;
  const [tex, flag] = key.split(':');
  m = new THREE.MeshBasicMaterial({
    map: tex === 'flat' ? null : getTexture(tex),
    vertexColors: true,
    side: flag === 'cut' || flag === 'double' ? THREE.DoubleSide : THREE.FrontSide,
    alphaTest: flag === 'cut' ? 0.5 : 0,
    transparent: false,
  });
  matCache.set(key, m);
  return m;
}
