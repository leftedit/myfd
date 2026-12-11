import * as THREE from 'three';
import {
  Level,
  DoorEntity,
  LightEntity,
  SwitchEntity,
  NoteEntity,
  ItemEntity,
  PropEntity,
  SpawnEntity,
  SoundEntity,
  Zone,
  floorBase,
  getWall,
  getCeiling,
  DIR_VEC,
  Dir,
} from '../shared/level';
import { PROP_MAP } from '../shared/props';
import { World, Box } from '../engine/world';
import { LightBaker, BakeLight } from '../engine/lighting';
import { buildLevel } from '../engine/builder';
import { buildProp, buildDoorPanel, buildLightFixture, buildSwitchPlate, buildNote, buildItem } from '../engine/models';
import { skyTexture } from '../engine/textures';
import { Player, InputState } from '../engine/player';
import { UI, InvItem, CursorKind } from './ui';
import { AudioSystem } from '../audio/index';

type Interact =
  | { kind: 'door'; door: DoorRT }
  | { kind: 'switch'; e: SwitchEntity }
  | { kind: 'note'; e: NoteEntity; obj: THREE.Object3D }
  | { kind: 'item'; e: ItemEntity; obj: THREE.Object3D }
  | { kind: 'prop'; e: PropEntity };

interface DoorRT {
  e: DoorEntity;
  pivot: THREE.Group;
  box: Box;
  baseRot: number;
  angle: number; // current offset
  target: number;
  locked: boolean;
  hinge: THREE.Vector3;
}

interface LightRT {
  bl: BakeLight;
  glow?: THREE.MeshBasicMaterial;
  glowColor: THREE.Color;
  flickerT: number;
}

const FOG = {
  afternoon: { out: new THREE.Color('#a8a898'), near: 40, far: 170 },
  dusk: { out: new THREE.Color('#5a4048'), near: 25, far: 130 },
  night: { out: new THREE.Color('#06080e'), near: 8, far: 60 },
};
const FOG_IN = { col: new THREE.Color('#070605'), near: 5, far: 40 };

export class Game {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(70, 4 / 3, 0.05, 600);
  world: World;
  baker: LightBaker;
  player: Player;
  audio = new AudioSystem();
  ui: UI;

  private sky!: THREE.Mesh;
  private doors: DoorRT[] = [];
  private lights: LightRT[] = [];
  private targets: THREE.Object3D[] = [];
  private inventory: InvItem[] = [];
  private keys = new Set<string>();
  private input: InputState = { forward: 0, strafe: 0, run: false, crouch: false };
  private down = new Set<string>();
  private raycaster = new THREE.Raycaster();
  private hover: Interact | null = null;
  private zone: Zone | null | undefined = undefined;
  private indoorMix = 0;
  private resolution = '480';
  private sensitivity = 1.6;
  private last = performance.now();
  private fpsAcc = 0;
  private fpsN = 0;
  private fps = 0;
  private showDebug = false;
  private expectUnlock = false;
  private started = false;

  constructor(private level: Level, ui: UI, spawnOverride?: { x: number; y: number; floor: number }) {
    this.ui = ui;
    const canvas = document.getElementById('view') as HTMLCanvasElement;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(1);
    this.world = new World(level);
    this.baker = new LightBaker(level);
    this.player = new Player(this.world);
    this.scene.fog = new THREE.Fog(FOG[level.sky].out, FOG[level.sky].near, FOG[level.sky].far);
    this.scene.background = FOG[level.sky].out.clone();

    this.buildSky();
    this.buildStatic();
    this.buildEntities();
    this.placeSpawn(spawnOverride);
    this.bindInput();
    this.resize();
    window.addEventListener('resize', () => this.resize());

    this.player.onFootstep = (running) => {
      const p = this.player.pos;
      this.audio.footstep(this.world.surfaceType(p.x, p.z, p.y), running);
    };
    ui.onResume = () => this.lock();
    ui.onSettings = (s) => {
      if (s.resolution) { this.resolution = s.resolution; this.resize(); }
      if (s.sensitivity !== undefined) this.sensitivity = s.sensitivity;
      if (s.volume !== undefined) this.audio.setVolumes({ master: s.volume });
      if (s.music !== undefined) this.audio.setVolumes({ music: s.music });
    };
    ui.bindOverlayClicks(() => this.closeOverlay());
  }

  // ---------------------------------------------------------------- building
  private buildSky() {
    const geo = new THREE.SphereGeometry(500, 24, 12);
    const mat = new THREE.MeshBasicMaterial({ map: skyTexture(this.level.sky), side: THREE.BackSide, fog: false, depthWrite: false });
    this.sky = new THREE.Mesh(geo, mat);
    this.sky.renderOrder = -1;
    this.scene.add(this.sky);
  }

  private buildStatic() {
    const t0 = performance.now();
    const built = buildLevel(this.level);
    this.scene.add(built.group);
    for (const m of built.meshes) this.baker.register(m);
    console.info(`[level] ${built.meshes.length} meshes built+baked in ${(performance.now() - t0).toFixed(0)}ms`);
  }

  private bake(obj: THREE.Object3D) {
    obj.updateMatrixWorld(true);
    obj.traverse((o) => {
      if ((o as THREE.Mesh).isMesh && (o as THREE.Mesh).material instanceof THREE.MeshBasicMaterial) {
        const mesh = o as THREE.Mesh;
        if ((mesh.material as THREE.MeshBasicMaterial).vertexColors) this.baker.register(mesh);
      }
    });
  }

  private markInteract(obj: THREE.Object3D, data: Interact) {
    obj.userData.interact = data;
    this.targets.push(obj);
  }

  private buildEntities() {
    const L = this.level;
    const emitters: { id: string; sound: SoundEntity['sound']; x: number; y: number; z: number; radius: number }[] = [];
    for (const e of L.entities) {
      const base = floorBase(e.floor);
      switch (e.type) {
        case 'prop': {
          const built = buildProp(e.model, e.x, e.y, base, e.rot);
          if (!built) break;
          this.scene.add(built.group);
          this.bake(built.group);
          for (const c of built.colliders)
            this.world.addBox({ minX: c.min.x, maxX: c.max.x, minY: c.min.y, maxY: c.max.y, minZ: c.min.z, maxZ: c.max.z, enabled: true });
          if (e.inspect || e.model === 'bell' || e.model === 'piano') this.markInteract(built.group, { kind: 'prop', e });
          break;
        }
        case 'door':
          this.buildDoor(e, base);
          break;
        case 'light':
          this.buildLight(e, base);
          break;
        case 'switch': {
          const plate = buildSwitchPlate();
          const [dx, dz] = DIR_VEC[e.facing];
          plate.position.set(e.x + 0.5 + dx * 0.48, base + 1.3, e.y + 0.5 + dz * 0.48);
          plate.rotation.y = { N: 0, S: Math.PI, E: -Math.PI / 2, W: Math.PI / 2 }[e.facing];
          this.scene.add(plate);
          this.bake(plate);
          this.markInteract(plate, { kind: 'switch', e });
          break;
        }
        case 'note': {
          const n = buildNote();
          n.position.set(e.x + 0.5, base + (e.height ?? 0.0), e.y + 0.5);
          n.rotation.y = ((e.x * 7 + e.y * 13) % 10) / 10 - 0.5;
          this.scene.add(n);
          this.bake(n);
          const nhit = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.12, 0.45), new THREE.MeshBasicMaterial({ visible: false }));
          n.add(nhit);
          this.markInteract(n, { kind: 'note', e, obj: n });
          break;
        }
        case 'item': {
          const it = buildItem(e.model);
          it.position.set(e.x + 0.5, base + (e.height ?? 0.0), e.y + 0.5);
          it.rotation.y = ((e.x * 3 + e.y * 5) % 10) / 3;
          this.scene.add(it);
          this.bake(it);
          // Larger invisible pick box so tiny keys are easy to click
          const hit = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.2, 0.35), new THREE.MeshBasicMaterial({ visible: false }));
          it.add(hit);
          this.markInteract(it, { kind: 'item', e, obj: it });
          break;
        }
        case 'sound':
          emitters.push({ id: e.id, sound: e.sound, x: e.x + 0.5, y: base + 1, z: e.y + 0.5, radius: e.radius });
          break;
      }
    }
    this.emitters = emitters;
  }
  private emitters: { id: string; sound: SoundEntity['sound']; x: number; y: number; z: number; radius: number }[] = [];

  private buildDoor(e: DoorEntity, base: number) {
    const { mesh, height } = buildDoorPanel(e.style);
    const pivot = new THREE.Group();
    const hinge =
      e.axis === 'x' ? new THREE.Vector3(e.x + 0.01, base, e.y + 0.5) : new THREE.Vector3(e.x + 0.5, base, e.y + 0.01);
    pivot.position.copy(hinge);
    const baseRot = e.axis === 'x' ? 0 : -Math.PI / 2;
    pivot.rotation.y = baseRot;
    pivot.add(mesh);
    this.scene.add(pivot);
    this.bake(pivot);
    const box: Box =
      e.axis === 'x'
        ? { minX: e.x, maxX: e.x + 1, minZ: e.y + 0.44, maxZ: e.y + 0.56, minY: base, maxY: base + height, enabled: true }
        : { minX: e.x + 0.44, maxX: e.x + 0.56, minZ: e.y, maxZ: e.y + 1, minY: base, maxY: base + height, enabled: true };
    this.world.addBox(box);
    const rt: DoorRT = { e, pivot, box, baseRot, angle: 0, target: 0, locked: e.locked, hinge };
    if (e.open) {
      rt.angle = rt.target = -Math.PI / 2 * 0.92;
      box.enabled = false;
    }
    this.doors.push(rt);
    this.markInteract(pivot, { kind: 'door', door: rt });
  }

  private buildLight(e: LightEntity, base: number) {
    const bl = this.baker.lights.find((l) => l.id === e.id)!;
    const rt: LightRT = { bl, glowColor: new THREE.Color(e.color).lerp(new THREE.Color('#ffffff'), 0.4), flickerT: 0 };
    if (e.style !== 'hidden') {
      const { group, glow } = buildLightFixture(e.style, e.color);
      group.position.set(e.x + 0.5, base, e.y + 0.5);
      if (e.style === 'wall') {
        // Snap to the nearest wall
        for (const d of ['N', 'E', 'S', 'W'] as Dir[]) {
          const [dx, dz] = DIR_VEC[d];
          if (getWall(this.level, e.floor, e.x + dx, e.y + dz)) {
            group.position.x += dx * 0.44;
            group.position.z += dz * 0.44;
            break;
          }
        }
      }
      if (e.style === 'chandelier' && !getCeiling(this.level, e.floor, e.x, e.y)) group.position.y += 2.4;
      this.scene.add(group);
      this.bake(group);
      rt.glow = glow;
    }
    this.lights.push(rt);
    this.updateGlow(rt);
  }

  private updateGlow(rt: LightRT) {
    if (!rt.glow) return;
    const k = rt.bl.level;
    rt.glow.color.copy(rt.glowColor).multiplyScalar(0.15 + 0.85 * k);
  }

  private placeSpawn(override?: { x: number; y: number; floor: number }) {
    const sp = this.level.entities.find((e): e is SpawnEntity => e.type === 'spawn');
    const yawOf = (d: Dir) => ({ N: 0, W: Math.PI / 2, S: Math.PI, E: -Math.PI / 2 })[d];
    if (override) {
      this.player.pos.set(override.x + 0.5, floorBase(override.floor), override.y + 0.5);
      this.player.yaw = sp ? yawOf(sp.facing) : 0;
    } else if (sp) {
      this.player.pos.set(sp.x + 0.5, floorBase(sp.floor), sp.y + 0.5);
      this.player.yaw = yawOf(sp.facing);
    } else {
      this.player.pos.set(this.level.width / 2, 0, this.level.height / 2);
    }
  }

  // ---------------------------------------------------------------- input
  private lock() {
    this.ui.showPause(false);
    this.renderer.domElement.requestPointerLock()?.catch?.(() => {});
  }

  private get locked() {
    return document.pointerLockElement === this.renderer.domElement;
  }

  private bindInput() {
    const canvas = this.renderer.domElement;
    document.addEventListener('mousemove', (e) => {
      if (!this.locked || this.ui.openOverlay) return;
      this.player.setLook(e.movementX, e.movementY, this.sensitivity * 0.0017);
    });
    canvas.addEventListener('mousedown', () => {
      if (!this.started) return;
      if (!this.locked) {
        if (!this.ui.openOverlay || this.ui.openOverlay === 'pause') this.lock();
        return;
      }
      if (this.ui.openOverlay === 'note') this.closeOverlay();
      else if (!this.ui.openOverlay) this.interact();
    });
    document.addEventListener('pointerlockchange', () => {
      if (this.locked) {
        this.ui.showPause(false);
        return;
      }
      if (this.expectUnlock) {
        this.expectUnlock = false;
        return;
      }
      if (!this.started) return;
      if (this.ui.openOverlay === 'note') this.ui.closeOverlay();
      if (!this.ui.openOverlay) this.ui.showPause(true);
    });
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Tab' || e.code === 'F2' || e.code === 'F3') e.preventDefault();
      if (!this.started) return;
      this.down.add(e.code);
      if (e.repeat) return;
      const ov = this.ui.openOverlay;
      if (e.code === 'Tab') {
        if (ov === 'inventory' || ov === 'inspect') this.closeOverlay();
        else if (!ov) this.openInventory();
      } else if (e.code === 'KeyE') {
        if (ov === 'note' || ov === 'inspect') this.closeOverlay();
        else if (!ov) this.interact();
      } else if (e.code === 'F2') {
        const order = ['240', '480', '768', 'native'];
        this.resolution = order[(order.indexOf(this.resolution) + 1) % order.length];
        this.resize();
        this.ui.message(`Resolution: ${this.resolution === 'native' ? 'native' : this.resolution + 'p'}`);
      } else if (e.code === 'F3') {
        this.showDebug = !this.showDebug;
        this.ui.debug.textContent = '';
      } else if (e.code === 'Backquote') {
        this.player.noclip = !this.player.noclip;
        this.ui.message(this.player.noclip ? 'Noclip on (debug)' : 'Noclip off');
      } else if (e.code === 'Escape' && (ov === 'inventory' || ov === 'inspect')) {
        this.closeOverlay();
      }
    });
    window.addEventListener('keyup', (e) => this.down.delete(e.code));
    window.addEventListener('blur', () => this.down.clear());
  }

  private readInput() {
    const d = this.down;
    const blocked = !!this.ui.openOverlay;
    const k = (...codes: string[]) => !blocked && codes.some((c) => d.has(c));
    this.input.forward = (k('KeyW', 'ArrowUp') ? 1 : 0) - (k('KeyS', 'ArrowDown') ? 1 : 0);
    this.input.strafe = (k('KeyD', 'ArrowRight') ? 1 : 0) - (k('KeyA', 'ArrowLeft') ? 1 : 0);
    this.input.run = k('ShiftLeft', 'ShiftRight');
    this.input.crouch = k('KeyC', 'ControlLeft');
  }

  // ---------------------------------------------------------------- interaction
  private findHover(): Interact | null {
    this.raycaster.setFromCamera(new THREE.Vector2(0, 0), this.camera);
    this.raycaster.far = 2.6;
    const hits = this.raycaster.intersectObjects(this.targets, true);
    for (const h of hits) {
      let o: THREE.Object3D | null = h.object;
      while (o && !o.userData.interact) o = o.parent;
      if (!o) continue;
      if (!this.lineClear(this.camera.position, h.point)) return null;
      return o.userData.interact as Interact;
    }
    return null;
  }

  /** No wall cell between the eye and a point (keeps you clicking through walls). */
  private lineClear(a: THREE.Vector3, b: THREE.Vector3): boolean {
    const steps = Math.ceil(a.distanceTo(b) / 0.1);
    for (let i = 1; i < steps - 1; i++) {
      const t = i / steps;
      const x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t, z = a.z + (b.z - a.z) * t;
      const f = this.world.floorIndexAt(y);
      if (getWall(this.level, f, Math.floor(x), Math.floor(z))) return false;
    }
    return true;
  }

  private describe(it: Interact | null): { cursor: CursorKind; text: string } {
    if (!it) return { cursor: 'dot', text: '' };
    switch (it.kind) {
      case 'door': {
        const d = it.door;
        const name = d.e.style === 'gate' ? 'Main gate' : d.e.style === 'cubicle' ? 'Cubicle door' : 'Door';
        if (d.locked) {
          if (d.e.keyId && this.keys.has(d.e.keyId)) return { cursor: 'key', text: `${name} — unlock` };
          return { cursor: 'locked', text: `${name} — locked` };
        }
        return { cursor: 'hand', text: d.target ? `${name} — close` : `${name} — open` };
      }
      case 'switch':
        return { cursor: 'hand', text: 'Light switch' };
      case 'note':
        return { cursor: 'eye', text: `Read: ${it.e.title}` };
      case 'item':
        return { cursor: 'grab', text: `Take: ${it.e.name}` };
      case 'prop': {
        if (it.e.model === 'bell') return { cursor: 'hand', text: 'Ring the bell' };
        if (it.e.model === 'piano' && !it.e.inspect) return { cursor: 'hand', text: 'Grand piano' };
        return { cursor: 'eye', text: `Examine: ${PROP_MAP[it.e.model]?.name ?? 'object'}` };
      }
    }
  }

  private interact() {
    const it = this.hover;
    if (!it) return;
    switch (it.kind) {
      case 'door':
        return this.useDoor(it.door);
      case 'switch':
        return this.toggleGroup(it.e.group, new THREE.Vector3(it.e.x + 0.5, floorBase(it.e.floor) + 1.3, it.e.y + 0.5));
      case 'note':
        this.audio.sfx('paper');
        this.ui.showNote(it.e.title, it.e.text, it.e.style);
        return;
      case 'item': {
        const e = it.e;
        this.scene.remove(it.obj);
        this.targets = this.targets.filter((t) => t !== it.obj);
        this.inventory.push({ id: e.itemId, name: e.name, description: e.description, model: e.model });
        this.keys.add(e.itemId);
        this.audio.sfx('pickup');
        this.ui.message(`You take the ${e.name}.`);
        return;
      }
      case 'prop': {
        const e = it.e;
        const pos = new THREE.Vector3(e.x + 0.5, floorBase(e.floor) + 1, e.y + 0.5);
        if (e.model === 'bell') {
          this.audio.sfx('bell', pos);
          if (!e.inspect) { this.ui.message('Ding. Nobody comes.'); return; }
        }
        if (e.model === 'piano' && !e.inspect) {
          this.ui.message('A single key sticks. The piano is badly out of tune.');
          return;
        }
        const built = buildProp(e.model, 0, 0, 0, 0);
        if (built) {
          this.exitLockForUI();
          this.ui.showInspect(built.group, PROP_MAP[e.model]?.name ?? 'Object', e.inspect ?? '');
        }
        return;
      }
    }
  }

  private useDoor(d: DoorRT) {
    const pos = d.hinge.clone().add(new THREE.Vector3(0.5, 1.2, 0.5));
    if (d.locked) {
      if (d.e.keyId && this.keys.has(d.e.keyId)) {
        d.locked = false;
        this.audio.sfx('unlock', pos);
        const key = this.inventory.find((i) => i.id === d.e.keyId);
        this.ui.message(`You unlock the door with the ${key?.name ?? "key"}.`);
        return;
      }
      this.audio.sfx(d.e.style === 'gate' ? 'gate_rattle' : 'door_locked', pos);
      this.ui.message(d.e.message || (d.e.style === 'gate' ? 'The gate is chained shut.' : 'It\'s locked.'));
      return;
    }
    if (d.target === 0) {
      // Swing away from the player
      const p = this.player.pos;
      const sign = d.e.axis === 'x' ? (p.z < d.e.y + 0.5 ? -1 : 1) : (p.x < d.e.x + 0.5 ? 1 : -1);
      d.target = sign * (Math.PI / 2) * 0.92;
      d.box.enabled = false;
      this.audio.sfx('door_open', pos);
    } else {
      // Don't close on the player
      d.box.enabled = true;
      const p = this.player.pos;
      if (this.world.blocked(p.x, p.z, 0.28, p.y + 0.1, p.y + 1.7)) {
        d.box.enabled = false;
        return;
      }
      d.target = 0;
      this.audio.sfx('door_close', pos);
    }
  }

  private toggleGroup(group: string, pos: THREE.Vector3) {
    this.audio.sfx('switch', pos);
    const rts = this.lights.filter((l) => l.bl.group === group);
    if (!rts.length) return;
    const on = !rts[0].bl.on;
    for (const rt of rts) {
      rt.bl.on = on;
      this.baker.setLightLevel(rt.bl, on ? 1 : 0);
      this.updateGlow(rt);
    }
  }

  private openInventory() {
    this.exitLockForUI();
    this.audio.sfx('inventory');
    this.ui.showInventory(this.inventory, (it) => {
      this.ui.showInspect(buildItem(it.model), it.name, it.description);
    });
  }

  private exitLockForUI() {
    if (this.locked) {
      this.expectUnlock = true;
      document.exitPointerLock();
    }
  }

  private closeOverlay() {
    const wasUI = this.ui.openOverlay === 'inventory' || this.ui.openOverlay === 'inspect';
    this.ui.closeOverlay();
    if (wasUI || !this.locked) this.lock();
  }

  // ---------------------------------------------------------------- zones
  private currentZone(): Zone | null {
    const p = this.player.pos;
    const f = this.world.floorIndexAt(p.y);
    let best: Zone | null = null;
    for (const z of this.level.zones) {
      if (z.floor !== -1 && z.floor !== f) continue;
      if (p.x >= z.x && p.x < z.x + z.w && p.z >= z.y && p.z < z.y + z.h) {
        if (!best || z.w * z.h < best.w * best.h) best = z;
      }
    }
    return best;
  }

  private updateZone() {
    const z = this.currentZone();
    if (z === this.zone) return;
    const prev = this.zone;
    this.zone = z;
    const p = this.player.pos;
    const indoor = this.world.isIndoor(p.x, p.z, p.y);
    this.audio.setZone({
      music: z?.music ?? (prev === undefined ? this.level.defaultMusic : undefined),
      reverb: z?.reverb ?? (indoor ? 'room' : 'outdoor'),
      ambience: z?.ambience ?? (indoor ? 'indoor' : 'wind'),
    });
    if (z && z.name && prev !== undefined) this.ui.showZone(z.name);
  }

  // ---------------------------------------------------------------- loop
  start() {
    this.started = true;
    this.ui.hideTitle();
    this.audio.init().then(() => {
      this.audio.setEmitters(this.emitters);
      this.zone = undefined;
      this.updateZone();
      const z = this.currentZone();
      if (z?.name) this.ui.showZone(z.name);
    });
    this.lock();
    this.last = performance.now();
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    const aspect = w / h;
    let ih = this.resolution === 'native' ? Math.round(h * Math.min(2, devicePixelRatio)) : Number(this.resolution);
    const iw = Math.round(ih * aspect);
    this.renderer.setSize(iw, ih, false);
    this.renderer.domElement.classList.toggle('pixelated', this.resolution === '240');
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  frame = () => {
    requestAnimationFrame(this.frame);
    const now = performance.now();
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;

    if (this.started) {
      this.readInput();
      if (!this.ui.openOverlay) this.player.update(dt, this.input);
    }
    this.player.applyCamera(this.camera);
    this.sky.position.copy(this.camera.position);

    // Doors swing
    for (const d of this.doors) {
      if (Math.abs(d.angle - d.target) > 0.001) {
        const step = dt * 2.4;
        d.angle += Math.max(-step, Math.min(step, d.target - d.angle));
        d.pivot.rotation.y = d.baseRot + d.angle;
      }
    }

    // Flickering lights
    for (const rt of this.lights) {
      if (!rt.bl.flicker || !rt.bl.on) continue;
      rt.flickerT -= dt;
      if (rt.flickerT <= 0) {
        const r = Math.random();
        const lvl = r < 0.12 ? 0.05 : r < 0.3 ? 0.55 : 1;
        rt.flickerT = lvl < 1 ? 0.05 + Math.random() * 0.12 : 0.3 + Math.random() * 2.5;
        this.baker.setLightLevel(rt.bl, lvl);
        this.updateGlow(rt);
      }
    }

    // Fog blends between indoor gloom and outdoor haze
    const p = this.player.pos;
    const indoor = this.world.isIndoor(p.x, p.z, p.y) ? 1 : 0;
    this.indoorMix += (indoor - this.indoorMix) * Math.min(1, dt * 2.5);
    const fog = this.scene.fog as THREE.Fog;
    const out = FOG[this.level.sky];
    fog.color.copy(out.out).lerp(FOG_IN.col, this.indoorMix);
    fog.near = out.near + (FOG_IN.near - out.near) * this.indoorMix;
    fog.far = out.far + (FOG_IN.far - out.far) * this.indoorMix;
    (this.scene.background as THREE.Color).copy(fog.color);

    if (this.started && !this.ui.openOverlay) {
      this.hover = this.findHover();
      const d = this.describe(this.hover);
      this.ui.setCursor(d.cursor);
      this.ui.setPrompt(d.text);
      this.updateZone();
    } else {
      this.ui.setPrompt('');
    }
    if (this.audio.ready) this.audio.updateListener(this.camera.position.x, this.camera.position.y, this.camera.position.z, this.player.yaw);

    this.renderer.render(this.scene, this.camera);
    this.ui.tickInspect(dt);

    this.fpsAcc += dt;
    this.fpsN++;
    if (this.fpsAcc > 0.5) {
      this.fps = this.fpsN / this.fpsAcc;
      this.fpsAcc = 0;
      this.fpsN = 0;
      if (this.showDebug) {
        const info = this.renderer.info.render;
        this.ui.debug.textContent =
          `fps ${this.fps.toFixed(0)}  calls ${info.calls}  tris ${info.triangles}\n` +
          `pos ${p.x.toFixed(1)}, ${p.y.toFixed(2)}, ${p.z.toFixed(1)}  floor ${this.world.floorIndexAt(p.y)}\n` +
          `zone ${this.zone?.name ?? '-'}  surface ${this.world.surfaceType(p.x, p.z, p.y)}`;
      }
    }
  };
}
