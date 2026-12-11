// Undo/redo as transactions. Grid changes are stored as sparse cell diffs
// (key, before, after); entity/zone/meta changes as before/after snapshots of
// those (small) arrays, only when a transaction actually touched them.

import type { Entity, Level, MusicSpec, Zone } from '../shared/level';

export type Layer = 0 | 1 | 2; // walls, floors, ceilings
export const LAYER_KEYS = ['walls', 'floors', 'ceilings'] as const;

export interface Meta {
  name: string;
  sky: Level['sky'];
  defaultMusic?: MusicSpec;
}

interface PendingTx {
  label: string;
  cells: Map<number, number>; // key -> value before
  entsBefore?: Entity[];
  zonesBefore?: Zone[];
  metaBefore?: Meta;
}

export interface Tx {
  label: string;
  keys: Int32Array;
  before: Int32Array;
  after: Int32Array;
  entsBefore?: Entity[];
  entsAfter?: Entity[];
  zonesBefore?: Zone[];
  zonesAfter?: Zone[];
  metaBefore?: Meta;
  metaAfter?: Meta;
}

const clone = <T>(v: T): T => structuredClone(v);

function getMeta(l: Level): Meta {
  const m: Meta = { name: l.name, sky: l.sky };
  if (l.defaultMusic) m.defaultMusic = clone(l.defaultMusic);
  return m;
}
function setMeta(l: Level, m: Meta): void {
  l.name = m.name;
  l.sky = m.sky;
  if (m.defaultMusic) l.defaultMusic = clone(m.defaultMusic);
  else delete l.defaultMusic;
}

export class History {
  undoStack: Tx[] = [];
  redoStack: Tx[] = [];
  limit = 250;
  private cur: PendingTx | null = null;

  constructor(
    private getLevel: () => Level,
    private onCell: (f: number, idx: number) => void,
  ) {}

  get active(): boolean {
    return this.cur !== null;
  }

  clear(): void {
    this.undoStack = [];
    this.redoStack = [];
    this.cur = null;
  }

  begin(label: string): void {
    if (this.cur) this.commit();
    this.cur = { label, cells: new Map() };
  }

  private cellCount(): number {
    const l = this.getLevel();
    return l.width * l.height;
  }

  recordCell(f: number, layer: Layer, idx: number, before: number): void {
    if (!this.cur) return;
    const k = (f * 3 + layer) * this.cellCount() + idx;
    if (!this.cur.cells.has(k)) this.cur.cells.set(k, before);
  }

  touchEntities(): void {
    if (this.cur && !this.cur.entsBefore) this.cur.entsBefore = clone(this.getLevel().entities);
  }
  touchZones(): void {
    if (this.cur && !this.cur.zonesBefore) this.cur.zonesBefore = clone(this.getLevel().zones);
  }
  touchMeta(): void {
    if (this.cur && !this.cur.metaBefore) this.cur.metaBefore = getMeta(this.getLevel());
  }

  private read(k: number): number {
    const n = this.cellCount();
    const fl = Math.floor(k / n);
    const idx = k - fl * n;
    return this.getLevel().floors[Math.floor(fl / 3)][LAYER_KEYS[fl % 3]][idx];
  }
  private write(k: number, v: number): void {
    const n = this.cellCount();
    const fl = Math.floor(k / n);
    const idx = k - fl * n;
    const f = Math.floor(fl / 3);
    this.getLevel().floors[f][LAYER_KEYS[fl % 3]][idx] = v;
    this.onCell(f, idx);
  }

  /** Finish the current transaction. Returns it, or null if nothing changed. */
  commit(): Tx | null {
    const p = this.cur;
    if (!p) return null;
    this.cur = null;
    const level = this.getLevel();
    const keys: number[] = [];
    const before: number[] = [];
    const after: number[] = [];
    for (const [k, b] of p.cells) {
      const a = this.read(k);
      if (a !== b) {
        keys.push(k);
        before.push(b);
        after.push(a);
      }
    }
    const tx: Tx = { label: p.label, keys: Int32Array.from(keys), before: Int32Array.from(before), after: Int32Array.from(after) };
    let changed = keys.length > 0;
    if (p.entsBefore) {
      const now = clone(level.entities);
      if (JSON.stringify(now) !== JSON.stringify(p.entsBefore)) {
        tx.entsBefore = p.entsBefore;
        tx.entsAfter = now;
        changed = true;
      }
    }
    if (p.zonesBefore) {
      const now = clone(level.zones);
      if (JSON.stringify(now) !== JSON.stringify(p.zonesBefore)) {
        tx.zonesBefore = p.zonesBefore;
        tx.zonesAfter = now;
        changed = true;
      }
    }
    if (p.metaBefore) {
      const now = getMeta(level);
      if (JSON.stringify(now) !== JSON.stringify(p.metaBefore)) {
        tx.metaBefore = p.metaBefore;
        tx.metaAfter = now;
        changed = true;
      }
    }
    if (!changed) return null;
    this.undoStack.push(tx);
    if (this.undoStack.length > this.limit) this.undoStack.splice(0, this.undoStack.length - this.limit);
    this.redoStack = [];
    return tx;
  }

  /** Abort the current transaction, reverting what it changed. */
  cancel(): void {
    const p = this.cur;
    if (!p) return;
    this.cur = null;
    const level = this.getLevel();
    for (const [k, b] of p.cells) this.write(k, b);
    if (p.entsBefore) level.entities = p.entsBefore;
    if (p.zonesBefore) level.zones = p.zonesBefore;
    if (p.metaBefore) setMeta(level, p.metaBefore);
  }

  undo(): Tx | null {
    if (this.cur) this.commit();
    const tx = this.undoStack.pop();
    if (!tx) return null;
    this.apply(tx, false);
    this.redoStack.push(tx);
    return tx;
  }

  redo(): Tx | null {
    if (this.cur) this.commit();
    const tx = this.redoStack.pop();
    if (!tx) return null;
    this.apply(tx, true);
    this.undoStack.push(tx);
    return tx;
  }

  private apply(tx: Tx, forward: boolean): void {
    const level = this.getLevel();
    const vals = forward ? tx.after : tx.before;
    for (let i = 0; i < tx.keys.length; i++) this.write(tx.keys[i], vals[i]);
    const ents = forward ? tx.entsAfter : tx.entsBefore;
    if (ents) level.entities = clone(ents);
    const zones = forward ? tx.zonesAfter : tx.zonesBefore;
    if (zones) level.zones = clone(zones);
    const meta = forward ? tx.metaAfter : tx.metaBefore;
    if (meta) setMeta(level, meta);
  }
}
