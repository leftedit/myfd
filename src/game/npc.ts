// Characters: low-poly models (people, a dog, a ride-on mower), wander routines that go in
// and out of rooms (opening doors on the way), answering the bell, and stopping to talk.

import * as THREE from 'three';
import { DoorEntity, NpcEntity, Zone, floorBase, DIR_VEC } from '../shared/level';
import { NavGrid, NavPath } from '../engine/nav';
import { PartBuilder } from '../engine/models';
import { Box } from '../engine/world';
import { CharacterDef, Look } from './characters';

export interface NpcContext {
  nav: NavGrid;
  zones: Zone[];
  player: THREE.Vector3; // feet
  isIndoorCell(x: number, y: number): boolean;
  isDoorOpen(d: DoorEntity): boolean;
  openDoor(d: DoorEntity, from: { x: number; z: number }): void;
  closeDoor(d: DoorEntity): boolean; // false if something is in the way
  say(name: string, line: string): void;
  sfx(name: string, pos: THREE.Vector3): void;
  emitter(op: 'add' | 'move' | 'remove', id: string, sound?: string, pos?: THREE.Vector3, radius?: number): void;
  light(p: THREE.Vector3, out: THREE.Color): THREE.Color;
}

type State = 'idle' | 'walk' | 'attend' | 'talk';

const pick = <T>(a: T[]) => a[Math.floor(Math.random() * a.length)];
let npcCounter = 0;

// ---------------------------------------------------------------------------- models

interface Rig {
  root: THREE.Group;
  torso?: THREE.Object3D;
  head?: THREE.Object3D;
  legs: THREE.Object3D[]; // swing pairs: [0]/[2] together, [1]/[3] opposite
  arms: THREE.Object3D[];
  tail?: THREE.Object3D;
  wheels?: THREE.Object3D[];
}

function limb(root: THREE.Object3D, x: number, y: number, z: number, build: (p: PartBuilder) => void) {
  const p = new PartBuilder();
  build(p);
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.add(p.toGroup());
  root.add(g);
  return g;
}

function buildHuman(look: Look): Rig {
  const root = new THREE.Group();
  const hips = new PartBuilder();
  hips.box('flat', look.trousers, 0, 0.95, 0, 0.36, 0.16, 0.21);
  root.add(hips.toGroup());

  const torso = new PartBuilder();
  torso.box('flat', look.jacket, 0, 1.22, 0, 0.42, 0.56, 0.23);
  if (look.shirt) torso.box('flat', look.shirt, 0, 1.38, 0.112, 0.13, 0.25, 0.012);
  if (look.tie) torso.box('flat', look.tie, 0, 1.46, 0.124, 0.1, 0.035, 0.012);
  if (look.buttons) {
    torso.box('flat', '#c8a040', 0.06, 1.2, 0.118, 0.025, 0.025, 0.01);
    torso.box('flat', '#c8a040', 0.06, 1.08, 0.118, 0.025, 0.025, 0.01);
  }
  if (look.badge) torso.box('flat', '#d8c890', -0.12, 1.36, 0.118, 0.07, 0.03, 0.01);
  if (look.apron) torso.box('flat', look.apron, 0, 1.05, 0.118, 0.34, 0.5, 0.01);
  torso.box('flat', look.skin, 0, 1.53, 0, 0.09, 0.08, 0.09);
  const torsoG = torso.toGroup();
  root.add(torsoG);

  const head = new PartBuilder();
  head.box('flat', look.skin, 0, 0.13, 0.0, 0.2, 0.25, 0.22);
  if (look.hair !== 'bald') {
    head.box('flat', look.hair, 0, 0.265, -0.01, 0.215, 0.06, 0.235);
    head.box('flat', look.hair, 0, 0.17, -0.105, 0.21, 0.16, 0.03);
  } else {
    head.box('flat', '#8a8078', 0.105, 0.15, -0.03, 0.02, 0.1, 0.14);
    head.box('flat', '#8a8078', -0.105, 0.15, -0.03, 0.02, 0.1, 0.14);
  }
  const brow = look.hair === 'bald' ? '#6a6058' : look.hair;
  head.box('flat', look.skin, 0, 0.12, 0.118, 0.04, 0.06, 0.03); // nose
  head.box('flat', '#1a1410', 0.048, 0.165, 0.111, 0.035, 0.02, 0.01);
  head.box('flat', '#1a1410', -0.048, 0.165, 0.111, 0.035, 0.02, 0.01);
  head.box('flat', brow, 0.048, 0.195, 0.111, 0.05, 0.015, 0.01);
  head.box('flat', brow, -0.048, 0.195, 0.111, 0.05, 0.015, 0.01);
  if (look.moustache) head.box('flat', brow, 0, 0.075, 0.115, 0.11, 0.03, 0.02);
  if (look.beard) head.box('flat', look.beard, 0, 0.04, 0.06, 0.21, 0.12, 0.13);
  head.box('flat', '#8a4a40', 0, 0.045, 0.111, 0.07, 0.012, 0.01);
  if (look.hat === 'cap') {
    head.box('flat', look.hatColor ?? '#5a5040', 0, 0.285, 0.0, 0.23, 0.06, 0.25);
    head.box('flat', look.hatColor ?? '#5a5040', 0, 0.265, 0.15, 0.22, 0.025, 0.1);
  }
  const headG = new THREE.Group();
  headG.position.set(0, 1.56, 0);
  headG.add(head.toGroup());
  root.add(headG);

  const leg = (p: PartBuilder) => {
    p.box('flat', look.trousers, 0, -0.43, 0, 0.14, 0.86, 0.16);
    p.box('flat', look.shoes ?? '#0e0c0a', 0, -0.88, 0.04, 0.13, 0.08, 0.25);
  };
  const arm = (p: PartBuilder) => {
    p.box('flat', look.sleeves ?? look.jacket, 0, -0.29, 0, 0.11, 0.58, 0.13);
    p.box('flat', look.skin, 0, -0.64, 0.01, 0.085, 0.13, 0.09);
  };
  const legs = [limb(root, 0.1, 0.92, 0, leg), limb(root, -0.1, 0.92, 0, leg)];
  const arms = [limb(root, -0.27, 1.47, 0, arm), limb(root, 0.27, 1.47, 0, arm)];
  return { root, torso: torsoG, head: headG, legs, arms };
}

function buildDog(look: Look): Rig {
  const root = new THREE.Group();
  const body = new PartBuilder();
  body.box('flat', look.jacket, 0, 0.42, 0, 0.26, 0.24, 0.62);
  body.box('flat', look.shirt ?? look.jacket, 0, 0.36, 0.05, 0.2, 0.12, 0.5); // pale belly
  body.box('flat', '#8a1a1a', 0, 0.56, 0.3, 0.2, 0.04, 0.05); // collar
  root.add(body.toGroup());
  const head = new PartBuilder();
  head.box('flat', look.jacket, 0, 0.0, 0.0, 0.2, 0.2, 0.2);
  head.box('flat', look.shirt ?? look.jacket, 0, -0.04, 0.14, 0.12, 0.1, 0.14); // snout
  head.box('flat', '#111111', 0, -0.0, 0.215, 0.05, 0.04, 0.02); // nose
  head.box('flat', look.hair, 0.09, 0.08, -0.02, 0.05, 0.14, 0.08); // ears
  head.box('flat', look.hair, -0.09, 0.08, -0.02, 0.05, 0.14, 0.08);
  head.box('flat', '#111111', 0.05, 0.04, 0.101, 0.03, 0.03, 0.01);
  head.box('flat', '#111111', -0.05, 0.04, 0.101, 0.03, 0.03, 0.01);
  head.box('flat', '#c04050', 0, -0.1, 0.17, 0.05, 0.02, 0.06); // tongue
  const headG = new THREE.Group();
  headG.position.set(0, 0.62, 0.36);
  headG.add(head.toGroup());
  root.add(headG);
  const leg = (p: PartBuilder) => p.box('flat', look.trousers, 0, -0.15, 0, 0.07, 0.32, 0.07);
  const legs = [
    limb(root, 0.09, 0.32, 0.22, leg), limb(root, -0.09, 0.32, 0.22, leg),
    limb(root, -0.09, 0.32, -0.22, leg), limb(root, 0.09, 0.32, -0.22, leg),
  ];
  const tail = limb(root, 0, 0.5, -0.31, (p) => p.box('flat', look.jacket, 0, 0.08, -0.06, 0.05, 0.05, 0.2));
  tail.rotation.x = 0.6;
  return { root, head: headG, legs, arms: [], tail };
}

/** Ride-on mower with a seated driver. */
function buildMower(look: Look): Rig {
  const root = new THREE.Group();
  const m = new PartBuilder();
  m.box('flat', '#2a6a2a', 0, 0.42, 0.25, 0.9, 0.22, 1.2); // body
  m.box('flat', '#2a6a2a', 0, 0.6, 0.62, 0.8, 0.2, 0.5); // engine hood
  m.box('flat', '#d8c030', 0, 0.62, 0.88, 0.5, 0.06, 0.02); // grille stripe
  m.box('flat', '#3a3a3a', 0, 0.22, 0.2, 1.1, 0.12, 0.7); // cutting deck
  m.box('flat', '#1a1a1a', 0, 0.7, -0.1, 0.45, 0.08, 0.4); // seat
  m.box('flat', '#1a1a1a', 0, 0.92, -0.3, 0.45, 0.4, 0.06); // backrest
  m.cyl('flat', '#222222', 0, 0.85, 0.35, 0.02, 0.02, 0.4, 4); // column
  m.cyl('flat', '#111111', 0, 1.05, 0.3, 0.16, 0.16, 0.03, 10); // wheel
  root.add(m.toGroup());
  const wheel = (r: number) => (p: PartBuilder) => p.cyl('flat', '#151515', 0, 0, 0, r, r, 0.14, 10);
  const wheels = [
    limb(root, 0.48, 0.26, -0.25, wheel(0.26)), limb(root, -0.48, 0.26, -0.25, wheel(0.26)),
    limb(root, 0.4, 0.16, 0.7, wheel(0.16)), limb(root, -0.4, 0.16, 0.7, wheel(0.16)),
  ];
  for (const w of wheels) w.children[0].rotation.z = Math.PI / 2;
  // Driver sitting: legs forward, hands on the wheel
  const rider = buildHuman(look);
  rider.root.position.set(0, -0.2, -0.12);
  for (const l of rider.legs) l.rotation.x = -1.45;
  for (const a of rider.arms) a.rotation.x = -1.0;
  root.add(rider.root);
  return { root, torso: rider.torso, head: rider.head, legs: [], arms: [], wheels };
}

function buildTrolley(): THREE.Group {
  const p = new PartBuilder();
  p.box('flat', '#c8c8c0', 0, 0.55, 0, 0.5, 0.04, 0.8); // shelf
  p.box('flat', '#c8c8c0', 0, 0.15, 0, 0.5, 0.04, 0.8);
  for (const [x, z] of [[0.23, 0.37], [-0.23, 0.37], [0.23, -0.37], [-0.23, -0.37]]) p.box('flat', '#8a8a8a', x, 0.45, z, 0.03, 0.9, 0.03);
  p.box('flat', '#8a8a8a', 0, 0.95, -0.4, 0.5, 0.03, 0.03); // handle
  p.cyl('flat', '#d8c020', 0.1, 0.72, 0.2, 0.13, 0.11, 0.3, 8); // yellow bucket
  p.cyl('flat', '#3060c0', -0.12, 0.66, -0.1, 0.09, 0.09, 0.18, 8); // spray bottle
  p.box('flat', '#ffffff', -0.1, 0.25, 0.1, 0.3, 0.16, 0.3); // toilet rolls
  p.box('flat', '#202020', 0.1, 0.3, -0.2, 0.25, 0.28, 0.25); // bin bag
  p.cyl('flat', '#c8a060', 0.18, 1.1, 0.25, 0.015, 0.015, 1.2, 4); // mop handle
  p.box('flat', '#d8d8c8', 0.18, 0.58, 0.25, 0.12, 0.1, 0.12); // mop head
  for (const [x, z] of [[0.22, 0.35], [-0.22, 0.35], [0.22, -0.35], [-0.22, -0.35]]) p.cyl('flat', '#111111', x, 0.05, z, 0.05, 0.05, 0.04, 6);
  return p.toGroup();
}

// ---------------------------------------------------------------------------- behaviour

export class Npc {
  readonly name: string;
  readonly group = new THREE.Group();
  readonly pos = new THREE.Vector3();
  yaw = 0; // model faces +z at yaw 0 (rotation.y)
  state: State = 'idle';
  readonly box: Box;
  readonly radius: number;
  /** Per-node position in 'sayOneOf' line cycles. */
  readonly cycles = new Map<string, { order: number[]; i: number }>();

  private rig: Rig;
  private mat = new THREE.MeshBasicMaterial({ vertexColors: true });
  private timer = 2;
  private path: NavPath | null = null;
  private pathI = 0;
  private goal: 'wander' | 'post' = 'wander';
  private openedDoors = new Set<DoorEntity>();
  private phase = 0;
  private moving = 0;
  private lightT = 0;
  private barkCooldown = 20;
  private sfxT = 0;
  private stuckT = 0;
  private resumeState: State = 'idle';
  private tint = new THREE.Color();
  private blocked = new Set<number>(); // cells this character never walks (indoors for gardeners...)
  private emitterId: string | null = null;
  private speedNow: number;

  constructor(readonly def: CharacterDef, readonly entity: NpcEntity, private ctx: NpcContext) {
    this.name = def.name;
    this.speedNow = def.speed;
    this.rig = def.kind === 'dog' ? buildDog(def.look) : def.vehicle === 'mower' ? buildMower(def.look) : buildHuman(def.look);
    this.rig.root.scale.setScalar(def.scale ?? 1);
    this.group.add(this.rig.root);
    if (def.accessory === 'trolley') {
      const t = buildTrolley();
      t.position.set(0, 0, 0.85);
      this.group.add(t);
      for (const a of this.rig.arms) a.rotation.x = -0.9;
    }
    this.group.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).material = this.mat;
    });
    this.radius = def.vehicle === 'mower' ? 0.7 : def.accessory === 'trolley' ? 0.55 : def.kind === 'dog' ? 0.3 : 0.26 * (def.scale ?? 1) + 0.02;

    this.pos.set(entity.x + 0.5, floorBase(entity.floor), entity.y + 0.5);
    this.yaw = this.postYaw();
    this.box = { minX: 0, maxX: 0, minY: 0, maxY: 0, minZ: 0, maxZ: 0, enabled: true };
    this.state = def.answersBell ? 'attend' : 'idle';
    this.timer = def.answersBell ? 6 : 1 + Math.random() * 4;
    this.sfxT = def.randomSfx ? def.randomSfx.every[0] * Math.random() + 3 : 0;

    // Cells to keep out of
    const nav = ctx.nav;
    const avoidZones = (def.avoidZones ?? [])
      .map((n) => ctx.zones.find((z) => z.name === n))
      .filter((z): z is Zone => !!z);
    if (def.outdoorsOnly || avoidZones.length)
      for (let y = 0; y < nav.h; y++)
        for (let x = 0; x < nav.w; x++) {
          if (def.outdoorsOnly && ctx.isIndoorCell(x, y)) this.blocked.add(y * nav.w + x);
          else if (avoidZones.some((z) => x >= z.x - 1 && x <= z.x + z.w && y >= z.y - 1 && y <= z.y + z.h)) this.blocked.add(y * nav.w + x);
        }
    if (def.emitter) {
      this.emitterId = `npc_${++npcCounter}`;
      ctx.emitter('add', this.emitterId, def.emitter.sound, this.pos, def.emitter.radius);
    }
    this.sync();
  }

  get talks(): boolean {
    return !!this.def.dialogue;
  }

  private postYaw() {
    const [dx, dz] = DIR_VEC[this.entity.facing];
    return Math.atan2(dx, dz);
  }

  /** The reception bell. Returns true if they are already at their post. */
  summon(): boolean {
    if (this.state === 'talk') return true;
    const atPost = Math.hypot(this.pos.x - (this.entity.x + 0.5), this.pos.z - (this.entity.y + 0.5)) < 0.6;
    if (atPost) {
      this.state = 'attend';
      this.timer = 25;
      return true;
    }
    this.goTo(this.entity.x, this.entity.y, 'post');
    return false;
  }

  beginTalk() {
    this.resumeState = this.state === 'talk' ? this.resumeState : this.state;
    this.state = 'talk';
  }

  endTalk() {
    if (this.state !== 'talk') return;
    if (this.resumeState === 'walk' && this.path) this.state = 'walk';
    else {
      this.state = this.def.answersBell ? 'attend' : 'idle';
      this.timer = 4;
    }
  }

  /** Simple poke (pat the dog, startle a child). */
  poked() {
    if (this.def.interact?.flee) {
      this.speedNow = this.def.speed * 1.4;
      this.pickWander();
    } else if (this.state !== 'walk') {
      this.timer = Math.max(this.timer, 3);
    }
  }

  private findPath(x: number, y: number): NavPath | null {
    const nav = this.ctx.nav;
    nav.avoid = this.blocked;
    try {
      return nav.find(this.pos.x, this.pos.z, x, y);
    } finally {
      nav.avoid = null;
    }
  }

  private goTo(x: number, y: number, goal: 'wander' | 'post'): boolean {
    const p = this.findPath(x, y);
    if (!p) return false;
    this.path = p;
    this.pathI = 0;
    this.goal = goal;
    this.state = 'walk';
    this.stuckT = 0;
    return true;
  }

  private pickWander() {
    const zones = this.def.wanderZones
      .map((n) => this.ctx.zones.find((z) => z.name === n && (z.floor === this.entity.floor || z.floor === -1)))
      .filter((z): z is Zone => !!z);
    if (!zones.length) {
      // None of this character's usual haunts exist in this map: wander the area round their post
      const px = this.entity.x, py = this.entity.y;
      const home = this.ctx.zones
        .filter((z) => (z.floor === this.entity.floor || z.floor === -1) && px >= z.x && px < z.x + z.w && py >= z.y && py < z.y + z.h)
        .sort((a, b) => a.w * a.h - b.w * b.h)[0];
      if (home) zones.push(home);
    }
    const W = this.ctx.nav.w;
    for (let tries = 0; tries < 8 && zones.length; tries++) {
      const z = pick(zones);
      const c = this.ctx.nav.randomCellIn(z.x, z.y, z.w, z.h, (x, y) => !this.blocked.has(y * W + x));
      if (c && this.goTo(c.x, c.y, 'wander')) return;
    }
    this.state = 'idle';
    this.timer = 3;
  }

  private turnTowards(target: number, dt: number, rate = 3.5) {
    let d = target - this.yaw;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    const step = rate * dt;
    this.yaw += Math.max(-step, Math.min(step, d));
    return Math.abs(d) < 0.08;
  }

  update(dt: number) {
    const ctx = this.ctx;
    const toPlayer = Math.atan2(ctx.player.x - this.pos.x, ctx.player.z - this.pos.z);
    const playerDist = Math.hypot(ctx.player.x - this.pos.x, ctx.player.z - this.pos.z);
    const sameFloor = Math.abs(ctx.player.y - this.pos.y) < 2;
    let walking = false;
    this.barkCooldown -= dt;

    switch (this.state) {
      case 'talk':
        this.turnTowards(toPlayer, dt);
        break;
      case 'idle':
        this.timer -= dt;
        if (this.timer <= 0) this.pickWander();
        break;
      case 'attend':
        this.turnTowards(playerDist < 5 && sameFloor ? toPlayer : this.postYaw(), dt, 2);
        this.timer -= dt;
        if (this.timer <= 0 && playerDist > 3) {
          this.state = 'idle';
          this.timer = 0;
        }
        break;
      case 'walk': {
        const path = this.path!;
        const target = path.points[this.pathI];
        const dx = target.x - this.pos.x, dz = target.z - this.pos.z;
        const dist = Math.hypot(dx, dz);
        const ahead = Math.atan2(dx, dz);
        let blockedByPlayer = false;
        if (sameFloor && playerDist < this.radius + 0.7) {
          let rel = toPlayer - ahead;
          while (rel > Math.PI) rel -= Math.PI * 2;
          while (rel < -Math.PI) rel += Math.PI * 2;
          blockedByPlayer = Math.abs(rel) < 1.1;
        }
        if (blockedByPlayer) {
          this.stuckT += dt;
          if (this.def.kind !== 'dog') this.turnTowards(toPlayer, dt);
          if (this.stuckT > 1.5 && this.barkCooldown <= 0 && this.def.barks?.excuse) {
            ctx.say(this.name, pick(this.def.barks.excuse));
            this.barkCooldown = 12;
          }
          // Give up waiting and walk around the player
          if (this.stuckT > 3) this.detourAroundPlayer();
          break;
        }
        this.stuckT = 0;
        const facing = this.turnTowards(ahead, dt, this.def.vehicle ? 1.6 : 3.5);
        const speed = this.speedNow * (facing ? 1 : 0.35);
        if (dist < 0.1) {
          this.pathI++;
          if (this.pathI >= path.points.length) this.arrive();
        } else {
          const step = Math.min(dist, speed * dt);
          this.pos.x += (dx / dist) * step;
          this.pos.z += (dz / dist) * step;
          walking = true;
        }
        this.handleDoors();
        if (sameFloor && playerDist < 2.5 && this.barkCooldown <= 0 && this.def.barks?.passing && Math.random() < dt * 0.3) {
          ctx.say(this.name, pick(this.def.barks.passing));
          this.barkCooldown = 45;
        }
        break;
      }
    }

    // Close doors we opened once we are clear of them
    if (this.openedDoors.size) {
      for (const d of [...this.openedDoors]) {
        const far = Math.hypot(this.pos.x - (d.x + 0.5), this.pos.z - (d.y + 0.5)) > 1.6;
        const stillOnRoute = this.state === 'walk' && this.routeAhead(d);
        if (far && !stillOnRoute && ctx.closeDoor(d)) this.openedDoors.delete(d);
      }
    }

    // Occasional sounds (laughs, barks)
    if (this.def.randomSfx) {
      this.sfxT -= dt;
      if (this.sfxT <= 0) {
        const [a, b] = this.def.randomSfx.every;
        this.sfxT = a + Math.random() * (b - a);
        if (playerDist < 40) ctx.sfx(pick(this.def.randomSfx.names), new THREE.Vector3(this.pos.x, this.pos.y + 1, this.pos.z));
      }
    }

    this.animate(dt, walking);
    this.sync();
    if (this.emitterId) ctx.emitter('move', this.emitterId, undefined, new THREE.Vector3(this.pos.x, this.pos.y + 0.6, this.pos.z));
    this.lightT -= dt;
    if (this.lightT <= 0) {
      this.lightT = 0.2;
      ctx.light(new THREE.Vector3(this.pos.x, this.pos.y + 1.2, this.pos.z), this.tint);
      this.mat.color.setRGB(Math.min(1.2, this.tint.r * 1.6), Math.min(1.2, this.tint.g * 1.6), Math.min(1.2, this.tint.b * 1.6));
    }
  }

  private detourAroundPlayer() {
    const nav = this.ctx.nav;
    const p = this.ctx.player;
    const extra = new Set(this.blocked);
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++)
        if (Math.abs(dx) + Math.abs(dy) <= 1) extra.add((Math.floor(p.z) + dy) * nav.w + Math.floor(p.x) + dx);
    // don't block our own cell
    extra.delete(Math.floor(this.pos.z) * nav.w + Math.floor(this.pos.x));
    const last = this.path?.points[this.path.points.length - 1];
    this.stuckT = 0;
    if (!last) return;
    nav.avoid = extra;
    let np: NavPath | null = null;
    try {
      np = nav.find(this.pos.x, this.pos.z, Math.floor(last.x), Math.floor(last.z));
    } finally {
      nav.avoid = null;
    }
    if (np) {
      this.path = np;
      this.pathI = 0;
    } else {
      // No way round: go somewhere else instead
      this.pickWander();
    }
  }

  private routeAhead(d: DoorEntity): boolean {
    if (!this.path) return false;
    const W = this.ctx.nav.w;
    if (!this.path.cells.has(d.y * W + d.x)) return false;
    for (let i = this.pathI; i < this.path.points.length; i++) {
      const p = this.path.points[i];
      if (Math.floor(p.x) === d.x && Math.floor(p.z) === d.y) return true;
    }
    return false;
  }

  private handleDoors() {
    if (!this.path) return;
    for (let i = this.pathI; i < Math.min(this.path.points.length, this.pathI + 2); i++) {
      const p = this.path.points[i];
      const cell = Math.floor(p.z) * this.ctx.nav.w + Math.floor(p.x);
      const d = this.ctx.nav.doorCell(cell);
      if (!d || this.ctx.isDoorOpen(d)) continue;
      if (Math.hypot(this.pos.x - p.x, this.pos.z - p.z) < 1.4) {
        this.ctx.openDoor(d, { x: this.pos.x, z: this.pos.z });
        this.openedDoors.add(d);
      }
    }
  }

  private arrive() {
    this.path = null;
    this.speedNow = this.def.speed;
    if (this.goal === 'post') {
      this.state = 'attend';
      this.timer = 25;
      if (this.def.barks?.summoned) this.ctx.say(this.name, pick(this.def.barks.summoned));
    } else {
      this.state = 'idle';
      const [a, b] = this.def.idle;
      this.timer = a + Math.random() * (b - a);
    }
  }

  private animate(dt: number, walking: boolean) {
    this.moving += ((walking ? 1 : 0) - this.moving) * Math.min(1, dt * 6);
    const gait = this.def.kind === 'dog' ? 9 : this.speedNow > 2 ? 3.6 : 5.2;
    this.phase += dt * this.speedNow * gait * this.moving;
    const s = Math.sin(this.phase) * this.moving;
    const r = this.rig;
    const swing = this.speedNow > 2 ? 0.8 : 0.5;
    if (r.legs.length === 2) {
      r.legs[0].rotation.x = s * swing;
      r.legs[1].rotation.x = -s * swing;
    } else if (r.legs.length === 4) {
      r.legs[0].rotation.x = s * 0.6;
      r.legs[2].rotation.x = s * 0.6;
      r.legs[1].rotation.x = -s * 0.6;
      r.legs[3].rotation.x = -s * 0.6;
    }
    if (this.def.accessory !== 'trolley' && r.arms.length === 2) {
      r.arms[0].rotation.x = s * swing * 0.7;
      r.arms[1].rotation.x = -s * swing * 0.7;
    }
    if (r.wheels) for (const w of r.wheels) w.rotation.x += dt * this.speedNow * 4 * this.moving;
    const t = performance.now() / 1000;
    if (this.def.vehicle === 'mower') r.root.position.y = Math.sin(t * 30) * 0.008; // engine shake
    else r.root.position.y = Math.abs(Math.cos(this.phase)) * (this.speedNow > 2 ? 0.06 : 0.025) * this.moving;
    if (r.tail) r.tail.rotation.y = Math.sin(t * (this.state === 'talk' ? 14 : 6)) * 0.6;
    if (r.torso) r.torso.scale.y = 1 + Math.sin(t * 1.6) * 0.006;
    if (r.head) {
      r.head.rotation.y = this.state === 'idle' ? Math.sin(t * 0.4 + this.pos.x) * 0.5 : 0;
      r.head.rotation.x = this.state === 'talk' && this.def.kind !== 'dog' ? -0.05 : 0;
    }
  }

  private sync() {
    this.group.position.copy(this.pos);
    this.group.rotation.y = this.yaw;
    // Trolley / mower: centre the collision box a little ahead of the character
    const ahead = this.def.accessory === 'trolley' ? 0.45 : this.def.vehicle === 'mower' ? 0.2 : 0;
    const cx = this.pos.x + Math.sin(this.yaw) * ahead;
    const cz = this.pos.z + Math.cos(this.yaw) * ahead;
    const r = this.radius;
    const h = this.def.kind === 'dog' ? 0.7 : 1.8 * (this.def.scale ?? 1);
    Object.assign(this.box, { minX: cx - r, maxX: cx + r, minZ: cz - r, maxZ: cz + r, minY: this.pos.y, maxY: this.pos.y + h });
  }
}
