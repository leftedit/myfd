// Editor state and the mutation API every tool goes through (so that undo
// and the render cache stay in sync).

import {
  DIR_VEC,
  DIRS,
  createEmptyLevel,
  getWall,
  inBounds,
  newId,
  stairRect,
  type Dir,
  type Entity,
  type EntityType,
  type Level,
  type ValidationIssue,
  type Zone,
} from '../shared/level';
import { PROP_MAP, propFootprint } from '../shared/props';
import { History, LAYER_KEYS, type Layer } from './history';
import type { MazeOptions } from './maze';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type ToolId = 'select' | 'wall' | 'floor' | 'ceiling' | 'erase' | 'room' | 'eyedrop' | 'fill' | 'entity' | 'zone' | 'maze' | 'stamp';
export type BrushMode = 'free' | 'line' | 'rect' | 'outline';
export type EraseLayer = 'wall' | 'floor' | 'ceiling' | 'all';
export type Selection = { kind: 'entity'; id: string } | { kind: 'zone'; id: string } | null;

export interface View {
  scale: number; // CSS px per cell
  ox: number; // CSS px position of cell (0,0) top-left
  oy: number;
}

export type EditorEvent = 'redraw' | 'tool' | 'selection' | 'level' | 'history' | 'floor' | 'issues' | 'message' | 'meta';

export const AUTOSAVE_KEY = 'hotel.editor.autosave';
export const PLAYTEST_KEY = 'hotel.playtest';

export function rotDirCW(d: Dir, times = 1): Dir {
  return DIRS[(DIRS.indexOf(d) + times) % 4];
}

/** Footprint rectangle of any entity, in cells. */
export function entityRect(e: Entity): Rect {
  if (e.type === 'prop') {
    const def = PROP_MAP[e.model];
    const fp = def ? propFootprint(def, e.rot) : { w: 1, h: 1 };
    return { x: e.x, y: e.y, w: fp.w, h: fp.h };
  }
  if (e.type === 'stairs') return stairRect(e);
  return { x: e.x, y: e.y, w: 1, h: 1 };
}

export function rectFromPoints(ax: number, ay: number, bx: number, by: number): Rect {
  const x = Math.min(ax, bx);
  const y = Math.min(ay, by);
  return { x, y, w: Math.abs(bx - ax) + 1, h: Math.abs(by - ay) + 1 };
}

export interface DirtyRect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export class Editor {
  level: Level;
  floor = 0;
  tool: ToolId = 'wall';
  prevTool: ToolId = 'wall';
  brush: BrushMode = 'free';
  brushSize = 1;
  wallMat = 1;
  floorMat = 1;
  ceilMat = 1;
  eraseLayer: EraseLayer = 'all';
  fillCeiling = false;
  entityType: EntityType = 'door';
  propModel = 'chair';
  carveStairwell = true;
  stampKey = 'toilets';
  stampRot = 0;
  maze: MazeOptions = { seed: 1970, corridor: 1, loops: 8, chamber: 3, entrance: 'S', exit: 'none', feature: 'statue' };
  mazeRect: Rect | null = null;
  selection: Selection = null;
  showGrid = true;
  showGhost = true;
  showCeil = false;
  showZones = true;
  view: View = { scale: 4, ox: 20, oy: 20 };
  issues: ValidationIssue[] = [];
  message = '';
  messageIsError = false;
  dirty = false; // changed since last autosave
  dirtyRects: (DirtyRect | null)[] = [];
  focusMark: { x: number; y: number; until: number } | null = null;

  readonly history: History;
  private listeners = new Map<EditorEvent, Set<() => void>>();

  constructor(level?: Level) {
    this.level = level ?? createEmptyLevel(200, 220);
    this.history = new History(
      () => this.level,
      (f, idx) => this.markDirty(f, idx % this.level.width, Math.floor(idx / this.level.width)),
    );
  }

  // ---- events
  on(ev: EditorEvent, fn: () => void): void {
    let s = this.listeners.get(ev);
    if (!s) this.listeners.set(ev, (s = new Set()));
    s.add(fn);
  }
  emit(ev: EditorEvent): void {
    this.listeners.get(ev)?.forEach((fn) => fn());
  }
  redraw(): void {
    this.emit('redraw');
  }
  say(msg: string, isError = false): void {
    this.message = msg;
    this.messageIsError = isError;
    this.emit('message');
  }

  // ---- level lifecycle
  loadLevel(level: Level): void {
    this.level = level;
    this.history.clear();
    this.selection = null;
    this.mazeRect = null;
    this.issues = [];
    if (this.floor >= level.floors.length) this.floor = 0;
    this.dirtyRects = level.floors.map(() => ({ x0: 0, y0: 0, x1: level.width - 1, y1: level.height - 1 }));
    this.dirty = true;
    this.emit('level');
    this.emit('selection');
    this.emit('history');
    this.emit('issues');
    this.redraw();
  }

  setFloor(f: number): void {
    if (f < 0 || f >= this.level.floors.length || f === this.floor) return;
    this.floor = f;
    const sel = this.selectedEntity();
    if (sel && sel.floor !== f) this.select(null);
    this.emit('floor');
    this.redraw();
  }

  setTool(t: ToolId): void {
    if (t !== this.tool) {
      if (t === 'eyedrop') this.prevTool = this.tool;
      this.tool = t;
    }
    this.emit('tool');
    this.redraw();
  }

  // ---- dirty tracking for the render cache
  markDirty(f: number, x: number, y: number): void {
    const r = this.dirtyRects[f];
    if (!r) this.dirtyRects[f] = { x0: x, y0: y, x1: x, y1: y };
    else {
      if (x < r.x0) r.x0 = x;
      if (y < r.y0) r.y0 = y;
      if (x > r.x1) r.x1 = x;
      if (y > r.y1) r.y1 = y;
    }
  }

  // ---- transactions
  begin(label: string): void {
    this.history.begin(label);
  }
  commit(): boolean {
    const tx = this.history.commit();
    if (tx) {
      this.dirty = true;
      this.emit('history');
    }
    this.redraw();
    return !!tx;
  }
  cancel(): void {
    this.history.cancel();
    this.redraw();
  }
  transact(label: string, fn: () => void): boolean {
    this.begin(label);
    fn();
    return this.commit();
  }
  undo(): void {
    const tx = this.history.undo();
    if (tx) this.afterHistoryJump(`Undo: ${tx.label}`);
  }
  redo(): void {
    const tx = this.history.redo();
    if (tx) this.afterHistoryJump(`Redo: ${tx.label}`);
  }
  private afterHistoryJump(msg: string): void {
    this.dirty = true;
    if (this.selection) {
      const s = this.selection;
      const exists = s.kind === 'entity' ? this.level.entities.some((e) => e.id === s.id) : this.level.zones.some((z) => z.id === s.id);
      if (!exists) this.selection = null;
    }
    this.emit('history');
    this.emit('selection');
    this.emit('meta');
    this.say(msg);
    this.redraw();
  }

  // ---- cells
  get(f: number, layer: Layer, x: number, y: number): number {
    if (!inBounds(this.level, x, y) || !this.level.floors[f]) return 0;
    return this.level.floors[f][LAYER_KEYS[layer]][y * this.level.width + x];
  }
  set(f: number, layer: Layer, x: number, y: number, v: number): void {
    if (!inBounds(this.level, x, y) || !this.level.floors[f]) return;
    const arr = this.level.floors[f][LAYER_KEYS[layer]];
    const idx = y * this.level.width + x;
    if (arr[idx] === v) return;
    this.history.recordCell(f, layer, idx, arr[idx]);
    arr[idx] = v;
    this.markDirty(f, x, y);
  }

  // ---- entities
  entityById(id: string): Entity | undefined {
    return this.level.entities.find((e) => e.id === id);
  }
  zoneById(id: string): Zone | undefined {
    return this.level.zones.find((z) => z.id === id);
  }
  selectedEntity(): Entity | undefined {
    const s = this.selection;
    return s && s.kind === 'entity' ? this.entityById(s.id) : undefined;
  }
  selectedZone(): Zone | undefined {
    const s = this.selection;
    return s && s.kind === 'zone' ? this.zoneById(s.id) : undefined;
  }
  select(sel: Selection): void {
    this.selection = sel;
    this.emit('selection');
    this.redraw();
  }

  /** Topmost entity on floor f covering cell (x,y). */
  entityAt(x: number, y: number, f = this.floor): Entity | undefined {
    // Small entities first so they can be picked when standing on a prop/stairs.
    let big: Entity | undefined;
    for (let i = this.level.entities.length - 1; i >= 0; i--) {
      const e = this.level.entities[i];
      if (e.floor !== f) continue;
      const r = entityRect(e);
      if (x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h) {
        if (r.w === 1 && r.h === 1) return e;
        big ??= e;
      }
    }
    return big;
  }

  zoneAt(x: number, y: number, f = this.floor): Zone | undefined {
    let best: Zone | undefined;
    for (const z of this.level.zones) {
      if (z.floor !== f && z.floor !== -1) continue;
      if (x >= z.x && y >= z.y && x < z.x + z.w && y < z.y + z.h) {
        if (!best || z.w * z.h < best.w * best.h) best = z;
      }
    }
    return best;
  }

  addEntity(e: Entity): void {
    this.history.touchEntities();
    this.level.entities.push(e);
  }
  removeEntity(id: string): void {
    this.history.touchEntities();
    this.level.entities = this.level.entities.filter((e) => e.id !== id);
  }
  /** Call before mutating an entity object in place. */
  touchEntities(): void {
    this.history.touchEntities();
  }
  touchZones(): void {
    this.history.touchZones();
  }
  touchMeta(): void {
    this.history.touchMeta();
  }

  deleteSelection(): void {
    const s = this.selection;
    if (!s) return;
    this.transact(`Delete ${s.kind}`, () => {
      if (s.kind === 'entity') this.removeEntity(s.id);
      else {
        this.touchZones();
        this.level.zones = this.level.zones.filter((z) => z.id !== s.id);
      }
    });
    this.select(null);
  }

  rotateSelection(): void {
    const e = this.selectedEntity();
    if (!e) return;
    this.transact(`Rotate ${e.type}`, () => {
      this.touchEntities();
      switch (e.type) {
        case 'prop':
          e.rot = (e.rot + 1) % 4;
          break;
        case 'spawn':
        case 'switch':
          e.facing = rotDirCW(e.facing);
          break;
        case 'stairs':
          e.dir = rotDirCW(e.dir);
          break;
        case 'door':
          e.axis = e.axis === 'x' ? 'y' : 'x';
          break;
        default:
          break;
      }
    });
    this.emit('selection');
  }

  // ---- auto-orientation helpers
  autoDoorAxis(x: number, y: number, f = this.floor): 'x' | 'y' {
    const l = this.level;
    const we = getWall(l, f, x - 1, y) && getWall(l, f, x + 1, y);
    const ns = getWall(l, f, x, y - 1) && getWall(l, f, x, y + 1);
    if (ns && !we) return 'y';
    if (we) return 'x';
    // Fall back to a single neighbour.
    if (getWall(l, f, x, y - 1) || getWall(l, f, x, y + 1)) return 'y';
    return 'x';
  }

  autoFacing(x: number, y: number, f = this.floor): Dir {
    for (const d of DIRS) {
      const [dx, dy] = DIR_VEC[d];
      if (getWall(this.level, f, x + dx, y + dy)) return d;
    }
    return 'N';
  }

  lightGroups(): string[] {
    const s = new Set<string>();
    for (const e of this.level.entities) if ((e.type === 'light' || e.type === 'switch') && e.group) s.add(e.group);
    return [...s].sort();
  }
  itemIds(): string[] {
    const s = new Set<string>();
    for (const e of this.level.entities) if (e.type === 'item') s.add(e.itemId);
    return [...s].sort();
  }

  newEntityId(type: string): string {
    return newId(type);
  }
}
