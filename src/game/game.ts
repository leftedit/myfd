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
  NpcEntity,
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
import { buildStairRails, buildProp, propVariant, PropDoorSpec, buildDoorPanel, buildLightFixture, buildSwitchPlate, buildNote, buildItem } from '../engine/models';
import { skyTexture } from '../engine/textures';
import { Player, InputState } from '../engine/player';
import { UI, InvItem, CursorKind, SaveSlotInfo, slotLabel } from './ui';
import { SnailGame } from './minigames/snail';
import { PoolGame } from './minigames/pool';
import { GolfGame } from './minigames/golf';
import { AudioSystem } from '../audio/index';
import { NavGrid } from '../engine/nav';
import { Npc } from './npc';
import { CHARACTERS, CharacterDef } from './characters';

const pickOne = <T>(a: T[]) => a[Math.floor(Math.random() * a.length)];

type Interact =
  | { kind: 'door'; door: DoorRT }
  | { kind: 'switch'; e: SwitchEntity }
  | { kind: 'note'; e: NoteEntity; obj: THREE.Object3D }
  | { kind: 'item'; e: ItemEntity; obj: THREE.Object3D }
  | { kind: 'prop'; e: PropEntity }
  | { kind: 'flush'; e: PropEntity; pos: THREE.Vector3 }
  | { kind: 'npc'; npc: Npc };

interface DoorRT {
  e: DoorEntity;
  pivot: THREE.Group;
  box: Box;
  baseRot: number;
  angle: number; // current offset
  target: number;
  locked: boolean;
  hinge: THREE.Vector3;
  width: number;
  inward?: THREE.Vector3; // prop doors (cubicles) always swing this way
  partner?: DoorRT; // the other leaf of a pair of double doors
}

interface LightRT {
  bl: BakeLight;
  glow?: THREE.MeshBasicMaterial;
  glowColor: THREE.Color;
  flickerT: number;
  bad: boolean; // outdoor lamps flicker badly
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
  private doorRT = new Map<DoorEntity, DoorRT>();
  private npcs: Npc[] = [];
  private talk: { npc: Npc; def: CharacterDef } | null = null;
  private lights: LightRT[] = [];
  private targets: THREE.Object3D[] = [];
  private inventory: InvItem[] = [];
  private itemObjs = new Map<string, THREE.Object3D>();
  private taken = new Set<string>(); // item entity ids picked up
  private tickets = 0;
  private ticketsWon = new Set<string>(); // which games have paid out
  private minigame: { close(): void } | null = null;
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
  private drunk = 0;
  private time = 0;
  private flushReady = new Map<PropEntity, number>();
  private ufo: { group: THREE.Group; from: THREE.Vector3; to: THREE.Vector3; t: number; dur: number; lights: THREE.MeshBasicMaterial[] } | null = null;
  private ufoT = 25 + Math.random() * 20;
  private babyT = 60 + Math.random() * 60;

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
    this.buildNpcs();
    this.placeSpawn(spawnOverride);
    this.bindInput();
    this.resize();
    window.addEventListener('resize', () => this.resize());

    this.player.onFootstep = (running) => {
      const p = this.player.pos;
      this.audio.footstep(this.world.surfaceType(p.x, p.z, p.y), running);
    };
    ui.onResume = () => this.lock();
    ui.onSaveMenu = (mode) => this.openSlots(mode);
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
          for (const d of built.doors) this.buildPropDoor(d, e);
          if (built.hotspot) {
            const pos = new THREE.Vector3();
            built.hotspot.updateMatrixWorld(true);
            built.hotspot.children[0].getWorldPosition(pos);
            this.markInteract(built.hotspot, { kind: 'flush', e, pos });
          } else if (e.inspect || ['bell', 'piano', 'bar', 'painting', 'painting_large'].includes(e.model)) {
            this.markInteract(built.group, { kind: 'prop', e });
          }
          break;
        }
        case 'door':
          this.buildDoor(e, base);
          break;
        case 'stairs': {
          const rails = buildStairRails(e);
          this.scene.add(rails.group);
          this.bake(rails.group);
          for (const c of rails.colliders) this.world.addBox({ ...c, enabled: true });
          break;
        }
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
          this.itemObjs.set(e.id, it);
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

  private buildNpcs() {
    const ents = this.level.entities.filter((e): e is NpcEntity => e.type === 'npc');
    if (!ents.length) return;
    const navs = new Map<number, NavGrid>();
    const doorBoxes = new Set(this.doors.map((d) => d.box));
    const doorEnts = this.doors.filter((d) => !d.inward).map((d) => d.e);
    for (const e of ents) {
      const def = CHARACTERS[e.npcId];
      if (!def) {
        console.warn(`[npc] unknown character "${e.npcId}"`);
        continue;
      }
      let nav = navs.get(e.floor);
      if (!nav) {
        nav = new NavGrid(this.level, this.world, e.floor, doorEnts, doorBoxes, (d) => this.doorRT.get(d)?.locked ?? true);
        navs.set(e.floor, nav);
      }
      const npc = new Npc(def, e, {
        nav,
        zones: this.level.zones,
        player: this.player.pos,
        isDoorOpen: (d) => (this.doorRT.get(d)?.target ?? 0) !== 0,
        openDoor: (d, from) => {
          const rt = this.doorRT.get(d);
          if (rt && !rt.locked && rt.target === 0) this.openDoors(rt, from);
        },
        closeDoor: (d) => {
          const rt = this.doorRT.get(d);
          if (!rt || (rt.target === 0 && (!rt.partner || rt.partner.target === 0))) return true;
          return this.shutDoors(rt);
        },
        say: (name, line) => {
          if (!this.talk) this.ui.say(name, line);
        },
        isIndoorCell: (x, y) => this.world.isIndoor(x + 0.5, y + 0.5, floorBase(e.floor)),
        sfx: (name, pos) => this.playSfx(name, pos),
        emitter: (op, id, sound, pos, radius) => {
          const a = this.audio as unknown as Record<string, ((...args: unknown[]) => void) | undefined>;
          if (op === 'add' && pos) a.addEmitter?.call(this.audio, { id, sound, x: pos.x, y: pos.y, z: pos.z, radius });
          else if (op === 'move' && pos) a.moveEmitter?.call(this.audio, id, pos.x, pos.y, pos.z);
          else if (op === 'remove') a.removeEmitter?.call(this.audio, id);
        },
        light: (p, out) => this.baker.sampleAt(p, out),
      });
      this.scene.add(npc.group);
      this.world.dynamic.push(npc.box);
      this.markInteract(npc.group, { kind: 'npc', npc });
      this.npcs.push(npc);
    }
  }

  /** Two doors side by side (same floor, axis and style) make a pair of double doors. */
  private doorAt(f: number, x: number, y: number, axis: DoorEntity['axis'], style: DoorEntity['style']): DoorEntity | undefined {
    return this.level.entities.find(
      (o): o is DoorEntity => o.type === 'door' && o.floor === f && o.x === x && o.y === y && o.axis === axis && o.style === style,
    );
  }

  private buildDoor(e: DoorEntity, base: number) {
    const { mesh, height } = buildDoorPanel(e.style);
    const pivot = new THREE.Group();
    // The second leaf of a pair hinges on its far edge and is mirrored, so the two meet in the middle.
    const left = e.style !== 'cubicle' && (e.axis === 'x' ? this.doorAt(e.floor, e.x - 1, e.y, 'x', e.style) : this.doorAt(e.floor, e.x, e.y - 1, 'y', e.style));
    const mirrored = !!left;
    const hinge =
      e.axis === 'x'
        ? new THREE.Vector3(e.x + (mirrored ? 0.99 : 0.01), base, e.y + 0.5)
        : new THREE.Vector3(e.x + 0.5, base, e.y + (mirrored ? 0.99 : 0.01));
    pivot.position.copy(hinge);
    const baseRot = (e.axis === 'x' ? 0 : -Math.PI / 2) + (mirrored ? Math.PI : 0);
    pivot.rotation.y = baseRot;
    pivot.add(mesh);
    this.scene.add(pivot);
    this.bake(pivot);
    const box: Box =
      e.axis === 'x'
        ? { minX: e.x, maxX: e.x + 1, minZ: e.y + 0.44, maxZ: e.y + 0.56, minY: base, maxY: base + height, enabled: true }
        : { minX: e.x + 0.44, maxX: e.x + 0.56, minZ: e.y, maxZ: e.y + 1, minY: base, maxY: base + height, enabled: true };
    this.world.addBox(box);
    const rt: DoorRT = { e, pivot, box, baseRot, angle: 0, target: 0, locked: e.locked, hinge, width: 1 };
    if (e.open) {
      rt.angle = rt.target = (mirrored ? 1 : -1) * (Math.PI / 2) * 0.92; // both leaves open to the same side
      box.enabled = false;
      pivot.rotation.y = baseRot + rt.angle;
    }
    this.doors.push(rt);
    this.doorRT.set(e, rt);
    // Link the pair whichever leaf was built first
    const right = e.style !== 'cubicle' && (e.axis === 'x' ? this.doorAt(e.floor, e.x + 1, e.y, 'x', e.style) : this.doorAt(e.floor, e.x, e.y + 1, 'y', e.style));
    const other = (left && this.doorRT.get(left)) || (right && this.doorRT.get(right));
    if (other) {
      rt.partner = other;
      other.partner = rt;
    }
    this.markInteract(pivot, { kind: 'door', door: rt });
  }

  /** A door that belongs to a prop (toilet cubicles). */
  private buildPropDoor(spec: PropDoorSpec, owner: PropEntity) {
    const { mesh, height } = buildDoorPanel(spec.style, spec.width);
    const pivot = new THREE.Group();
    pivot.position.copy(spec.hinge);
    pivot.rotation.y = spec.baseRot;
    pivot.add(mesh);
    this.scene.add(pivot);
    this.bake(pivot);
    const d = new THREE.Vector3(Math.cos(spec.baseRot), 0, -Math.sin(spec.baseRot));
    const tip = spec.hinge.clone().addScaledVector(d, spec.width);
    const t = 0.03;
    const box: Box = {
      minX: Math.min(spec.hinge.x, tip.x) - t, maxX: Math.max(spec.hinge.x, tip.x) + t,
      minZ: Math.min(spec.hinge.z, tip.z) - t, maxZ: Math.max(spec.hinge.z, tip.z) + t,
      minY: spec.hinge.y, maxY: spec.hinge.y + height + 0.15, enabled: true,
    };
    this.world.addBox(box);
    const e: DoorEntity = {
      id: `${owner.id}_door`, type: 'door', floor: owner.floor, x: Math.floor(spec.hinge.x), y: Math.floor(spec.hinge.z),
      axis: 'x', style: 'cubicle', locked: false,
    };
    const rt: DoorRT = { e, pivot, box, baseRot: spec.baseRot, angle: 0, target: 0, locked: false, hinge: spec.hinge.clone(), width: spec.width, inward: spec.inward };
    if (spec.open > 0) {
      rt.angle = rt.target = this.swingSign(rt, spec.inward, true) * (Math.PI / 2) * spec.open;
      box.enabled = false;
      pivot.rotation.y = rt.baseRot + rt.angle;
    }
    this.doors.push(rt);
    this.doorRT.set(e, rt);
    this.markInteract(pivot, { kind: 'door', door: rt });
  }

  private buildLight(e: LightEntity, base: number) {
    const bl = this.baker.lights.find((l) => l.id === e.id)!;
    const rt: LightRT = { bl, glowColor: new THREE.Color(e.color).lerp(new THREE.Color('#ffffff'), 0.4), flickerT: 0, bad: e.style === 'lamppost' };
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
    this.renderer.domElement.requestPointerLock()?.catch?.(() => {
      // e.g. no user gesture (leaving a mini-game with Esc): fall back to the pause menu
      if (this.started && !this.ui.openOverlay) this.ui.showPause(true);
    });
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
      if (this.ui.openOverlay === 'dialogue') {
        this.ui.lower.finishTyping();
        return;
      }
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
      if (e.target instanceof HTMLInputElement) return; // typing a save name
      if (e.code === 'Tab' || e.code === 'F2' || e.code === 'F3') e.preventDefault();
      if (!this.started || this.minigame) return;
      this.down.add(e.code);
      if (e.repeat) return;
      const ov = this.ui.openOverlay;
      if (ov === 'dialogue') {
        if (e.code === 'KeyF') this.fart();
        else if (this.dialogueKey(e.code)) e.preventDefault();
        return;
      }
      if (e.code === 'Tab') {
        if (ov === 'inventory' || ov === 'inspect') this.closeOverlay();
        else if (!ov) this.openInventory();
      } else if (e.code === 'KeyE') {
        if (ov === 'note' || ov === 'inspect') this.closeOverlay();
        else if (!ov) this.interact();
      } else if (e.code === 'KeyF' && !ov) {
        this.fart();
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
    // Talking reaches a little further than touching (e.g. across the reception desk)
    this.raycaster.far = 3.3;
    const hits = this.raycaster.intersectObjects(this.targets, true);
    for (const h of hits) {
      let o: THREE.Object3D | null = h.object;
      while (o && !o.userData.interact) o = o.parent;
      if (!o) continue;
      if (h.distance > 2.6 && (o.userData.interact as Interact).kind !== 'npc') return null;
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
        const name = d.e.style === 'gate' ? 'Main gate' : d.e.style === 'cubicle' ? 'Cubicle door' : d.e.style === 'glass' ? 'Glass door' : 'Door';
        if (d.locked) {
          if (d.e.keyId && this.keys.has(d.e.keyId)) return { cursor: 'key', text: `${name} — unlock` };
          return { cursor: 'locked', text: `${name} — locked` };
        }
        return { cursor: 'hand', text: d.target ? `${name} — close` : `${name} — open` };
      }
      case 'switch':
        return { cursor: 'hand', text: 'Light switch' };
      case 'flush':
        if (it.e.model === 'billiards') return { cursor: 'hand', text: 'Cue ball: play SUPER BILLIARDZ!' };
        if (it.e.model === 'fountain') return { cursor: 'hand', text: 'A golf ball in the fountain: play AMAZEBALLS GOLF' };
        return { cursor: 'hand', text: it.e.model === 'urinal' ? 'Flush the urinal' : 'Flush the toilet' };
      case 'npc':
        return it.npc.talks
          ? { cursor: 'talk', text: `Speak to ${it.npc.name}` }
          : { cursor: 'hand', text: it.npc.def.interact?.verb ?? it.npc.name };
      case 'note':
        return { cursor: 'eye', text: `Read: ${it.e.title}` };
      case 'item':
        return { cursor: 'grab', text: `Take: ${it.e.name}` };
      case 'prop': {
        if (it.e.model === 'bell') return { cursor: 'hand', text: 'Ring the bell' };
        if (it.e.model === 'piano') return { cursor: 'hand', text: this.pianoAt === it.e ? 'Stop playing' : 'Play the piano' };
        if (it.e.model === 'bar') return { cursor: 'grab', text: 'Grab a drink' };
        if (it.e.model.startsWith('painting')) return { cursor: 'eye', text: `Look at: ${paintingTitle(it.e)}` };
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
      case 'npc': {
        const n = it.npc;
        if (n.talks) return this.startDialogue(n);
        const act = n.def.interact;
        if (act) {
          this.ui.message(pickOne(act.lines));
          if (act.sfx) this.playSfx(act.sfx, n.pos.clone().setY(n.pos.y + 0.6));
        }
        n.poked();
        return;
      }
      case 'flush':
        if (it.e.model === 'billiards') return this.launchPool();
        if (it.e.model === 'fountain') return this.launchGolf();
        return this.flush(it.e, it.pos);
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
        this.taken.add(e.id);
        this.inventory.push({ id: e.itemId, name: e.name, description: e.description, model: e.model });
        this.keys.add(e.itemId);
        this.audio.sfx('pickup');
        if (e.model === 'flyer') {
          this.ui.message(`You pick up the ${e.name}. It smells faintly of cartridge dust...`);
          setTimeout(() => this.launchSnail(), 900);
          return;
        }
        this.ui.message(`You take the ${e.name}.`);
        return;
      }
      case 'prop': {
        const e = it.e;
        const pos = new THREE.Vector3(e.x + 0.5, floorBase(e.floor) + 1, e.y + 0.5);
        if (e.model === 'bell') {
          this.audio.sfx('bell', pos);
          const clerk = this.npcs.find((n) => n.def.answersBell);
          if (clerk) {
            if (clerk.summon()) this.ui.say(clerk.name, pickOne(clerk.def.barks?.bellAgain ?? ["Yes?"]));
            else this.ui.message('Ding. Somewhere in the building, unhurried footsteps.');
          } else this.ui.message('Ding. Nobody comes.');
          if (!e.inspect) return;
        }
        if (e.model === 'bar') return this.haveDrink(pos);
        if (e.model.startsWith('painting') && !e.inspect) {
          const built = buildProp(e.model, 0, 0, 0, 0, propVariant(e.x, e.y));
          if (built) {
            this.exitLockForUI();
            this.ui.showInspect(built.group, paintingTitle(e), PAINTINGS[propVariant(e.x, e.y)][1]);
          }
          return;
        }
        if (e.model === 'piano') return this.togglePiano(e);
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
        if (d.partner) d.partner.locked = false;
        this.audio.sfx('unlock', pos);
        const key = this.inventory.find((i) => i.id === d.e.keyId);
        this.ui.message(`You unlock the door with the ${key?.name ?? "key"}.`);
        return;
      }
      this.audio.sfx(d.e.style === 'gate' ? 'gate_rattle' : 'door_locked', pos);
      this.ui.message(d.e.message || (d.e.style === 'gate' ? 'The gate is chained shut.' : 'It\'s locked.'));
      return;
    }
    if (d.target === 0) this.openDoors(d, { x: this.player.pos.x, z: this.player.pos.z });
    else this.shutDoors(d);
  }

  /** Open a door, and its twin if it is one of a pair: both swing the same way, away from you. */
  private openDoors(d: DoorRT, from: { x: number; z: number }) {
    this.swingOpen(d, from);
    const p = d.partner;
    if (p && !p.locked) {
      p.target = 0; // re-aim even if it was already open the other way
      this.swingOpen(p, from, true);
    }
  }

  /** Shut a door (and its twin) unless someone is standing in the way of either leaf. */
  private shutDoors(d: DoorRT): boolean {
    const p = d.partner;
    if (!this.doorClear(d) || (p && !this.doorClear(p))) return false;
    if (d.target !== 0) this.swingShut(d);
    if (p && p.target !== 0) this.swingShut(p, true);
    return true;
  }

  private doorClear(d: DoorRT): boolean {
    const b = d.box;
    const hits = (x: number, z: number, r: number) => x + r > b.minX && x - r < b.maxX && z + r > b.minZ && z - r < b.maxZ;
    const p = this.player.pos;
    return !hits(p.x, p.z, 0.3) && !this.npcs.some((n) => hits(n.pos.x, n.pos.z, 0.3));
  }

  /** Open a door away from whoever is opening it. */
  private swingOpen(d: DoorRT, from: { x: number; z: number }, quiet = false) {
    const sign = d.inward ? this.swingSign(d, d.inward, true) : this.swingSign(d, from, false);
    d.target = sign * (Math.PI / 2) * (d.inward ? 0.85 : 0.92);
    d.box.enabled = false;
    if (!quiet) this.audio.sfx('door_open', d.hinge.clone().add(new THREE.Vector3(0.5, 1.2, 0.5)));
  }

  /** Swing direction that moves the door towards (or away from) a point. */
  private swingSign(d: DoorRT, p: { x: number; z: number }, towards: boolean): number {
    // A positive angle moves the free edge towards m = (-sin b, -cos b)
    const mx = -Math.sin(d.baseRot), mz = -Math.cos(d.baseRot);
    const dot = (p.x - d.hinge.x) * mx + (p.z - d.hinge.z) * mz;
    return (dot > 0) === towards ? 1 : -1;
  }

  /** Close a door unless the player or a character is standing in it. */
  private swingShut(d: DoorRT, quiet = false): boolean {
    if (!this.doorClear(d)) return false;
    d.target = 0;
    d.box.enabled = true;
    if (!quiet) this.audio.sfx('door_close', d.hinge.clone().add(new THREE.Vector3(0.5, 1.2, 0.5)));
    return true;
  }

  private flush(e: PropEntity, pos: THREE.Vector3) {
    const now = this.time;
    if ((this.flushReady.get(e) ?? 0) > now) {
      this.ui.message('The cistern is still refilling.');
      return;
    }
    this.flushReady.set(e, now + 4);
    this.playSfx('flush', pos);
    if (Math.random() < 0.35) this.ui.message(pickOne(FLUSH_LINES));
  }

  // ---------------------------------------------------------------- mini-games & golden tickets

  launchSnail() {
    this.launchMinigame((opts) => new SnailGame(this.ui.root, opts), 'snail', 'Escargot Escape', (done) =>
      done ? 'You fold the snail flyer away, feeling smug.' : 'You put the snail flyer back in your pocket.');
  }

  launchPool() {
    this.launchMinigame((opts) => new PoolGame(this.ui.root, opts), 'pool', 'Super Billiardz', (done) =>
      done ? 'You rack the cue with a flourish. Nobody saw. Typical.' : 'You put the cue back in the rack.');
  }

  launchGolf() {
    this.launchMinigame((opts) => new GolfGame(this.ui.root, opts), 'golf', 'Amazeballs Golf', (done) =>
      done ? 'You fish the golf ball out of the fountain. Still damp. Still a legend.' : 'You drop the golf ball back in the fountain. Plop.');
  }

  private launchMinigame(
    make: (opts: { audio: { ctx: AudioContext; dest: AudioNode } | null; onComplete(): boolean; onExit(r: { completed: boolean }): void }) => { close(): void },
    id: string,
    title: string,
    farewell: (completed: boolean) => string,
  ) {
    if (this.minigame) return;
    if (this.talk) this.endDialogue();
    this.pianoAt = null;
    this.exitLockForUI();
    this.ui.openOverlay = 'minigame';
    this.ui.setCursorVisible(false);
    this.down.clear();
    this.minigame = make({
      audio: this.audio.beginMinigame(),
      onComplete: () => this.awardTicket(id, title),
      onExit: ({ completed }) => {
        this.minigame = null;
        this.audio.endMinigame();
        this.ui.openOverlay = null;
        this.ui.setCursorVisible(true);
        this.lock();
        this.ui.message(farewell(completed));
      },
    });
  }

  /** Give one golden ticket the first time a game is beaten. Returns true if it was new. */
  private awardTicket(game: string, from: string): boolean {
    if (this.ticketsWon.has(game)) return false;
    this.ticketsWon.add(game);
    this.tickets++;
    this.inventory.push({
      id: `ticket_${game}`,
      name: 'Golden ticket',
      description: `A golden ticket, won at ${from}. It says ADMIT ONE. Admit one to what, it doesn't say. Yet.`,
      model: 'ticket',
    });
    this.ui.setTickets(this.tickets);
    this.ui.flashTickets();
    return true;
  }

  // ---------------------------------------------------------------- save / load (3 slots)

  private static SLOT_KEY = (i: number) => `myfd.save.${i}`;

  static readSlots(): (SaveSlotInfo | null)[] {
    return [0, 1, 2].map((i) => {
      try {
        const s = localStorage.getItem(Game.SLOT_KEY(i));
        if (!s) return null;
        const d = JSON.parse(s);
        return { name: d.name, savedAt: d.savedAt };
      } catch {
        return null;
      }
    });
  }

  private openSlots(mode: 'save' | 'load') {
    const name = localStorage.getItem('myfd.player') ?? '';
    this.ui.showSlots(mode, Game.readSlots(), name, (i, nm) => {
      if (mode === 'save') {
        const info = this.saveTo(i, nm);
        this.ui.hideSlots();
        this.ui.message(`Game saved: ${slotLabel(info)}`);
      } else {
        this.ui.hideSlots();
        this.loadFrom(i);
        this.lock();
      }
    }, () => {});
  }

  saveTo(i: number, name: string): SaveSlotInfo {
    const p = this.player;
    const info: SaveSlotInfo = { name, savedAt: new Date().toISOString() };
    const data = {
      v: 1,
      ...info,
      level: this.level.name,
      player: { x: p.pos.x, y: p.pos.y, z: p.pos.z, yaw: p.yaw, pitch: p.pitch },
      inventory: this.inventory,
      keys: [...this.keys],
      taken: [...this.taken],
      doors: this.doors.map((d) => [d.locked ? 1 : 0, d.target]),
      lights: this.lights.map((l) => (l.bl.on ? 1 : 0)),
      tickets: this.tickets,
      ticketsWon: [...this.ticketsWon],
      drunk: this.drunk,
    };
    localStorage.setItem(Game.SLOT_KEY(i), JSON.stringify(data));
    localStorage.setItem('myfd.player', name);
    return info;
  }

  loadFrom(i: number): boolean {
    const raw = localStorage.getItem(Game.SLOT_KEY(i));
    if (!raw) return false;
    const d = JSON.parse(raw);
    if (d.level !== this.level.name) {
      this.ui.message(`That save is for a different map ("${d.level}").`);
      return false;
    }
    if (this.talk) this.endDialogue();
    if (this.pianoAt) {
      this.audio.stopPiano();
      this.pianoAt = null;
    }
    const p = this.player;
    p.pos.set(d.player.x, d.player.y, d.player.z);
    p.yaw = d.player.yaw;
    p.pitch = d.player.pitch;
    p.vel.set(0, 0, 0);
    this.inventory = d.inventory;
    this.keys = new Set(d.keys);
    this.taken = new Set(d.taken);
    for (const [id, obj] of this.itemObjs) {
      const gone = this.taken.has(id);
      const inScene = !!obj.parent;
      if (gone && inScene) {
        this.scene.remove(obj);
        this.targets = this.targets.filter((t) => t !== obj);
      } else if (!gone && !inScene) {
        this.scene.add(obj);
        this.targets.push(obj);
      }
    }
    (d.doors as [number, number][]).forEach(([locked, target], k) => {
      const door = this.doors[k];
      if (!door) return;
      door.locked = !!locked;
      door.target = door.angle = target;
      door.pivot.rotation.y = door.baseRot + target;
      door.box.enabled = target === 0;
    });
    (d.lights as number[]).forEach((on, k) => {
      const rt = this.lights[k];
      if (!rt || rt.bl.on === !!on) return;
      rt.bl.on = !!on;
      this.baker.setLightLevel(rt.bl, on ? 1 : 0);
      this.updateGlow(rt);
    });
    this.tickets = d.tickets ?? 0;
    this.ticketsWon = new Set(d.ticketsWon ?? []);
    this.drunk = d.drunk ?? 0;
    this.ui.setTickets(this.tickets);
    this.zone = undefined;
    this.updateZone();
    this.ui.message(`Welcome back, ${d.name}.`);
    return true;
  }

  private pianoAt: PropEntity | null = null;

  private togglePiano(e: PropEntity) {
    if (this.pianoAt) {
      this.audio.stopPiano();
      const was = this.pianoAt;
      this.pianoAt = null;
      if (was === e) {
        this.ui.message('You stop playing. The last note hangs in the air.');
        return;
      }
    }
    const pos = new THREE.Vector3(e.x + 1, floorBase(e.floor) + 1, e.y + 1);
    const dur = this.audio.playPiano(pos, () => {
      if (this.pianoAt !== e) return;
      this.pianoAt = null;
      this.ui.message('The last chord fades away. Somewhere in the hotel, someone claps slowly.');
    });
    if (!dur) return;
    this.pianoAt = e;
    this.ui.message(this.drunk > 0.3
      ? 'You play Bach. Mostly the right notes. Some of them twice.'
      : "You sit at the piano and play Bach's Prelude in C. Rather well, actually.");
    const listener = this.npcs.find((n) => n.talks && !this.talk && n.pos.distanceTo(pos) < 10);
    if (listener) setTimeout(() => this.ui.say(listener.name, pickOne(PIANO_PRAISE[listener.def.name] ?? ['Bravo.'])), 6000);
  }

  private haveDrink(pos: THREE.Vector3) {
    this.playSfx('drink', pos);
    this.drunk = Math.min(2.5, this.drunk + 0.8);
    this.ui.message(this.drunk > 2 ? 'Yummy, you are VERY drunk.' : 'Yummy, you are drunk.');
  }

  private fart() {
    const p = this.player.pos;
    this.playSfx('fart', new THREE.Vector3(p.x, p.y + 0.8, p.z));
    const near = this.npcs
      .filter((n) => n.def.barks?.fart && Math.abs(n.pos.y - p.y) < 2 && Math.hypot(n.pos.x - p.x, n.pos.z - p.z) < 4)
      .sort((a, b) => a.pos.distanceTo(p) - b.pos.distanceTo(p))[0];
    if (near && !this.talk) setTimeout(() => this.ui.say(near.name, pickOne(near.def.barks!.fart!)), 700);
  }

  // ---------------------------------------------------------------- sky & distant things
  private updateEvents(dt: number) {
    const p = this.player.pos;
    const outdoors = !this.world.isIndoor(p.x, p.z, p.y);
    // A baby crying somewhere in the building
    this.babyT -= dt;
    if (this.babyT <= 0) {
      this.babyT = 90 + Math.random() * 150;
      this.playSfx('baby_cry');
    }
    // UFOs
    this.ufoT -= dt;
    if (!this.ufo && this.ufoT <= 0) {
      if (outdoors) this.spawnUfo();
      this.ufoT = outdoors ? 50 + Math.random() * 100 : 10;
    }
    const u = this.ufo;
    if (u) {
      u.t += dt;
      const k = u.t / u.dur;
      u.group.position.lerpVectors(u.from, u.to, k);
      u.group.position.y += Math.sin(u.t * 1.7) * 2;
      u.group.rotation.y += dt * 2.5;
      u.group.rotation.z = Math.sin(u.t * 0.9) * 0.12;
      u.lights.forEach((m, i) => m.color.setHex(Math.floor(u.t * 6 + i) % 4 === 0 ? 0xffffff : [0xff3030, 0x30ff60, 0x40a0ff][i % 3]));
      const a = this.audio as unknown as { moveEmitter?: (id: string, x: number, y: number, z: number) => void; removeEmitter?: (id: string) => void };
      a.moveEmitter?.call(this.audio, 'ufo', u.group.position.x, u.group.position.y, u.group.position.z);
      if (k >= 1) {
        a.removeEmitter?.call(this.audio, 'ufo');
        this.scene.remove(u.group);
        this.ufo = null;
      }
    }
  }

  private spawnUfo() {
    const g = new THREE.Group();
    const hull = new THREE.MeshBasicMaterial({ color: 0x8a9098, fog: false });
    const dark = new THREE.MeshBasicMaterial({ color: 0x3a4048, fog: false });
    const dome = new THREE.MeshBasicMaterial({ color: 0x80e0c0, fog: false, transparent: true, opacity: 0.85 });
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(4.5, 1.6, 1.2, 16), hull);
    const top = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 4.5, 0.6, 16), dark);
    top.position.y = 0.9;
    const cap = new THREE.Mesh(new THREE.SphereGeometry(1.5, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), dome);
    cap.position.y = 1.2;
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 0.8, 0.3, 10), new THREE.MeshBasicMaterial({ color: 0xc0ffe0, fog: false }));
    beam.position.y = -0.7;
    g.add(disc, top, cap, beam);
    const lights: THREE.MeshBasicMaterial[] = [];
    for (let i = 0; i < 8; i++) {
      const m = new THREE.MeshBasicMaterial({ color: 0xff3030, fog: false });
      const b = new THREE.Mesh(new THREE.SphereGeometry(0.28, 6, 4), m);
      const a = (i / 8) * Math.PI * 2;
      b.position.set(Math.cos(a) * 4.3, 0.1, Math.sin(a) * 4.3);
      g.add(b);
      lights.push(m);
    }
    const p = this.player.pos;
    const heading = Math.random() * Math.PI * 2;
    const dir = new THREE.Vector3(Math.cos(heading), 0, Math.sin(heading));
    const side = new THREE.Vector3(-dir.z, 0, dir.x).multiplyScalar((Math.random() - 0.5) * 120);
    const alt = 45 + Math.random() * 35;
    const c = new THREE.Vector3(p.x, alt, p.z).add(side);
    const from = c.clone().addScaledVector(dir, -260);
    const to = c.clone().addScaledVector(dir, 260);
    g.position.copy(from);
    this.scene.add(g);
    const dur = 520 / (30 + Math.random() * 25);
    this.ufo = { group: g, from, to, t: 0, dur, lights };
    const a = this.audio as unknown as { addEmitter?: (e: object) => void };
    a.addEmitter?.call(this.audio, { id: 'ufo', sound: 'ufo', x: from.x, y: from.y, z: from.z, radius: 200 });
  }

  /** Play a one-shot by name; quietly ignores names the audio system doesn't know. */
  playSfx(name: string, pos?: THREE.Vector3) {
    try {
      (this.audio.sfx as (n: string, p?: { x: number; y: number; z: number }) => void).call(this.audio, name, pos);
    } catch (err) {
      console.warn('[sfx]', name, err);
    }
  }

  // ---------------------------------------------------------------- dialogue
  private startDialogue(npc: Npc) {
    this.talk = { npc, def: npc.def };
    this.exitLockForUI();
    this.ui.openOverlay = 'dialogue';
    this.ui.setCursorVisible(false);
    this.ui.setPrompt('');
    this.ui.lower.beginDialogue();
    npc.beginTalk();
    this.runNode(npc.def.dialogue!.start);
  }

  private async runNode(id: string) {
    const t = this.talk;
    if (!t) return;
    const node = t.def.dialogue?.nodes[id];
    if (!node) {
      console.warn(`[dialogue] missing node "${id}"`);
      return this.endDialogue();
    }
    const lines = [...(node.say ?? [])];
    if (node.sayOneOf?.length) {
      // One line per visit, cycling through them all in a shuffled order
      let c = t.npc.cycles.get(id);
      if (!c || c.i >= c.order.length) {
        const order = node.sayOneOf.map((_, i) => i).sort(() => Math.random() - 0.5);
        c = { order, i: 0 };
        t.npc.cycles.set(id, c);
      }
      lines.push(node.sayOneOf[c.order[c.i++]]);
    }
    for (const line of lines) {
      if (this.talk !== t) return;
      await this.ui.say(t.npc.name, line);
    }
    if (this.talk !== t) return;
    if (node.options?.length) {
      const opts = node.options;
      this.ui.lower.showOptions(opts.map((o) => o.ask), (i) => {
        this.ui.lower.say('You', opts[i].ask, false);
        this.runNode(opts[i].goto);
      });
    } else if (node.next) {
      this.runNode(node.next);
    } else {
      await new Promise((r) => setTimeout(r, 900));
      if (this.talk === t) this.endDialogue();
    }
  }

  private endDialogue() {
    if (!this.talk) return;
    this.talk.npc.endTalk();
    this.talk = null;
    this.ui.lower.endDialogue();
    this.ui.setCursorVisible(true);
    if (this.ui.openOverlay === 'dialogue') this.ui.openOverlay = null;
    if (!this.locked) this.lock();
  }

  /** Keys while talking. Returns true if handled. */
  private dialogueKey(code: string): boolean {
    const lt = this.ui.lower;
    if (code === 'Escape') {
      this.endDialogue();
      return true;
    }
    if (lt.isTyping && (code === 'KeyE' || code === 'Enter' || code === 'Space')) {
      lt.finishTyping();
      return true;
    }
    if (!lt.hasOptions) return false;
    if (code === 'ArrowDown' || code === 'KeyS') lt.moveSelection(1);
    else if (code === 'ArrowUp' || code === 'KeyW') lt.moveSelection(-1);
    else if (code === 'Enter' || code === 'KeyE' || code === 'Space') lt.pick();
    else if (/^Digit[1-9]$/.test(code)) lt.pick(Number(code.slice(5)) - 1);
    else if (/^Numpad[1-9]$/.test(code)) lt.pick(Number(code.slice(6)) - 1);
    else return false;
    return true;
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
      if (it.model === 'flyer') {
        this.ui.closeOverlay();
        this.launchSnail();
        return;
      }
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
    if (this.started) return;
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

    this.time += dt;
    if (this.started) {
      this.readInput();
      if (this.drunk > 0.05 && (this.input.forward || this.input.strafe)) {
        // Staggering: drift sideways and lurch
        this.input.strafe = Math.max(-1, Math.min(1, this.input.strafe + Math.sin(this.time * 1.3) * 0.7 * Math.min(1, this.drunk)));
      }
      if (!this.ui.openOverlay) this.player.update(dt, this.input);
      if (!this.minigame) this.updateEvents(dt); // no UFOs or babies while you play
    }
    this.player.applyCamera(this.camera);
    if (this.drunk > 0.01) {
      const d = Math.min(1.5, this.drunk);
      this.camera.rotation.z += Math.sin(this.time * 0.9) * 0.07 * d;
      this.camera.rotation.y += Math.sin(this.time * 0.63) * 0.04 * d;
      this.camera.rotation.x += Math.sin(this.time * 1.1) * 0.025 * d;
      this.camera.fov = 70 + Math.sin(this.time * 0.8) * 6 * d;
      this.camera.updateProjectionMatrix();
      this.drunk = Math.max(0, this.drunk - dt / 60);
      if (this.drunk <= 0.01) {
        this.camera.fov = 70;
        this.camera.updateProjectionMatrix();
        this.ui.message('You feel sober again.');
      }
    }
    this.sky.position.copy(this.camera.position);

    // Characters
    if (this.started && (!this.ui.openOverlay || this.ui.openOverlay === 'dialogue')) for (const n of this.npcs) n.update(dt);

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
        let lvl: number;
        if (rt.bad) {
          // Failing sodium lamp: long dropouts, stuttering, brief full power
          lvl = r < 0.3 ? 0 : r < 0.75 ? 0.1 + Math.random() * 0.6 : 1;
          rt.flickerT = lvl === 0 ? 0.3 + Math.random() * 2.2 : lvl < 1 ? 0.04 + Math.random() * 0.08 : 0.15 + Math.random() * 1.2;
        } else {
          lvl = r < 0.12 ? 0.05 : r < 0.3 ? 0.55 : 1;
          rt.flickerT = lvl < 1 ? 0.05 + Math.random() * 0.12 : 0.3 + Math.random() * 2.5;
        }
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

    if (!this.minigame) this.renderer.render(this.scene, this.camera); // the mini-game covers the screen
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

const FLUSH_LINES = [
  'Whoosh. Very satisfying.',
  'The flush roars like a jet engine, then gurgles to a stop.',
  'It flushes. Somewhere far below, the pipes knock three times.',
  'A thunderous flush. Barrymore would be proud.',
  'Gurgle gurgle.',
];

/** [title, description] for the ten paintings, by variant. */
export const PAINTINGS: [string, string][] = [
  ['Portrait of the Founder', 'Mr. Edmund Ashgrove, 1903. The eyes follow you. They definitely follow you.'],
  ['Lady in Green', 'A brass plate reads "Mrs. Ashgrove, 1908". She looks like she knows where you left your keys.'],
  ['Landscape near the Hotel', 'Rolling hills under a summer sky. The wall around the grounds is not in this picture.'],
  ['Ship in a Storm', 'A small ship in a big sea. Everybody on board is having a bad day.'],
  ['The Ashgrove Hotel, 1921', 'The hotel at sunset. One window on the first floor is lit. It is your room.'],
  ['The Maze', 'The hedge maze from above. Someone has drawn a tiny pencil X in the very centre.'],
  ['Still Life with Fruit', 'A bowl of fruit. The grapes have been painted over twice, as if they kept moving.'],
  ['Composition in Orange, 1974', 'Bought by the management to "modernise the lobby". It did not.'],
  ['Monarch of the Grounds', 'A stag stands proudly in a glen. The plaque says "Gerald".'],
  ['Portrait of a Gentleman Pigeon', 'A pigeon in a top hat. Unsigned. Wilbur says it was painted by a pigeon.'],
];

function paintingTitle(e: PropEntity) {
  return PAINTINGS[propVariant(e.x, e.y)][0];
}

const PIANO_PRAISE: Record<string, string[]> = {
  Bobby: ['Bach, Sir? Very good, Sir. The guests used to dance to that.', 'Lovely, Sir. Mind the sticky key.'],
  Barrymore: ['Lovely. Do you know the Duke Nukem theme?', 'Very nice. Very clean. Like a freshly bleached bowl.'],
  Wilbur: ['The pigeons like that one. That worries me.'],
};
