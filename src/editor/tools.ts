// Mouse/keyboard interaction on the map canvas: pan/zoom and all the tools.

import { inBounds, newId, stairCells, type Entity, type StairsEntity, type Zone } from '../shared/level';
import { CEILINGS, FLOORS, WALLS } from '../shared/materials';
import { rectFromPoints, type Editor, type Rect } from './editor';
import { ENTITY_LABEL, makeEntity } from './fields';
import { drawEntity, type Renderer } from './render';
import { applyStamp, makeStamp, rotateStamp, STAMPS, type Stamp } from './templates';
import type { Layer } from './history';

type Pt = { x: number; y: number };

export function lineCells(a: Pt, b: Pt): Pt[] {
  const out: Pt[] = [];
  let x0 = a.x;
  let y0 = a.y;
  const dx = Math.abs(b.x - x0);
  const dy = -Math.abs(b.y - y0);
  const sx = x0 < b.x ? 1 : -1;
  const sy = y0 < b.y ? 1 : -1;
  let err = dx + dy;
  for (;;) {
    out.push({ x: x0, y: y0 });
    if (x0 === b.x && y0 === b.y) break;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      x0 += sx;
    }
    if (e2 <= dx) {
      err += dx;
      y0 += sy;
    }
  }
  return out;
}

function rectCells(r: Rect, outline: boolean): Pt[] {
  const out: Pt[] = [];
  for (let y = r.y; y < r.y + r.h; y++)
    for (let x = r.x; x < r.x + r.w; x++) if (!outline || x === r.x || y === r.y || x === r.x + r.w - 1 || y === r.y + r.h - 1) out.push({ x, y });
  return out;
}

export interface ToolHooks {
  contextMenu(cell: Pt, clientX: number, clientY: number): void;
  status(cell: Pt | null): void;
}

export class Input {
  private spaceDown = false;
  private pan: { sx: number; sy: number; ox: number; oy: number } | null = null;
  private drag: { start: Pt; cur: Pt; last: Pt; button: number } | null = null;
  private move: { kind: 'entity' | 'zone'; id: string; grab: Pt; orig: Pt; moved: boolean } | null = null;
  hover: Pt | null = null;
  stamp: Stamp | null = null;
  private stampFor = '';

  constructor(
    private ed: Editor,
    private r: Renderer,
    private canvas: HTMLCanvasElement,
    private hooks: ToolHooks,
  ) {
    canvas.addEventListener('pointerdown', (e) => this.down(e));
    canvas.addEventListener('pointermove', (e) => this.moveEv(e));
    canvas.addEventListener('pointerup', (e) => this.up(e));
    canvas.addEventListener('pointercancel', () => this.abort());
    canvas.addEventListener('pointerleave', () => {
      this.hover = null;
      this.r.hover = null;
      this.hooks.status(null);
      this.r.request();
    });
    canvas.addEventListener('wheel', (e) => this.wheel(e), { passive: false });
    canvas.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      const c = this.cellOf(e);
      if (inBounds(this.ed.level, c.x, c.y)) this.hooks.contextMenu(c, e.clientX, e.clientY);
    });
    canvas.addEventListener('auxclick', (e) => e.preventDefault());
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Space' && !isTyping(e)) {
        if (!this.spaceDown) {
          this.spaceDown = true;
          canvas.classList.add('pan');
        }
        e.preventDefault();
      }
    });
    window.addEventListener('keyup', (e) => {
      if (e.code === 'Space') {
        this.spaceDown = false;
        canvas.classList.remove('pan');
      }
    });
    r.overlay = (ctx) => this.drawOverlay(ctx);
    let lastTool = ed.tool;
    ed.on('tool', () => {
      if (ed.tool !== lastTool) {
        lastTool = ed.tool;
        this.abort();
      }
    });
  }

  private cellOf(e: MouseEvent): Pt {
    const b = this.canvas.getBoundingClientRect();
    return this.r.cellAt(e.clientX - b.left, e.clientY - b.top);
  }

  private clampCell(p: Pt): Pt {
    const l = this.ed.level;
    return { x: Math.max(0, Math.min(l.width - 1, p.x)), y: Math.max(0, Math.min(l.height - 1, p.y)) };
  }

  abort(): void {
    if (this.drag && this.ed.history.active) this.ed.cancel();
    if (this.move && this.ed.history.active) this.ed.cancel();
    this.drag = null;
    this.move = null;
    this.r.request();
  }

  getStamp(): Stamp {
    const key = `${this.ed.stampKey}:${this.ed.stampRot}`;
    if (!this.stamp || this.stampFor !== key) {
      this.stamp = rotateStamp(makeStamp(this.ed.stampKey), this.ed.stampRot);
      this.stampFor = key;
    }
    return this.stamp;
  }

  // ---- events
  private down(e: PointerEvent): void {
    this.canvas.focus();
    if (e.button === 1 || (e.button === 0 && this.spaceDown)) {
      e.preventDefault();
      this.pan = { sx: e.clientX, sy: e.clientY, ox: this.ed.view.ox, oy: this.ed.view.oy };
      this.canvas.setPointerCapture(e.pointerId);
      this.canvas.classList.add('panning');
      return;
    }
    if (e.button !== 0) return;
    const ed = this.ed;
    const raw = this.cellOf(e);
    const c = this.clampCell(raw);
    const inside = inBounds(ed.level, raw.x, raw.y);
    this.canvas.setPointerCapture(e.pointerId);

    switch (ed.tool) {
      case 'wall':
      case 'floor':
      case 'ceiling':
      case 'erase':
        if (!inside) return;
        this.drag = { start: c, cur: c, last: c, button: 0 };
        if (ed.brush === 'free') {
          ed.begin(`Paint ${ed.tool}`);
          this.paintBrush(c);
          ed.redraw();
        }
        break;
      case 'room':
      case 'zone':
      case 'maze':
        if (!inside) return;
        this.drag = { start: c, cur: c, last: c, button: 0 };
        if (ed.tool === 'maze') {
          ed.mazeRect = rectFromPoints(c.x, c.y, c.x, c.y);
          ed.emit('tool');
        }
        break;
      case 'eyedrop':
        if (inside) this.eyedrop(c);
        break;
      case 'fill':
        if (inside) this.fill(c);
        break;
      case 'entity':
        if (inside) this.placeEntity(c);
        break;
      case 'stamp':
        if (inside) {
          const st = this.getStamp();
          applyStamp(ed, st, c.x, c.y, STAMPS.find((s) => s.key === ed.stampKey)?.name ?? ed.stampKey);
          this.stamp = null; // regenerate (fresh light group names etc.)
          ed.say(`Placed ${ed.stampKey} at ${c.x},${c.y}`);
        }
        break;
      case 'select':
        this.selectDown(raw);
        break;
    }
  }

  private moveEv(e: PointerEvent): void {
    const ed = this.ed;
    if (this.pan) {
      ed.view.ox = this.pan.ox + (e.clientX - this.pan.sx);
      ed.view.oy = this.pan.oy + (e.clientY - this.pan.sy);
      this.r.request();
      return;
    }
    const raw = this.cellOf(e);
    const inside = inBounds(ed.level, raw.x, raw.y);
    const h = inside ? raw : null;
    if (h?.x !== this.hover?.x || h?.y !== this.hover?.y) {
      this.hover = h;
      this.r.hover = h;
      this.hooks.status(h);
      this.r.request();
    }
    const c = this.clampCell(raw);
    if (this.drag) {
      if (c.x === this.drag.cur.x && c.y === this.drag.cur.y) return;
      this.drag.cur = c;
      if (this.isPaintTool() && ed.brush === 'free') {
        for (const p of lineCells(this.drag.last, c)) this.paintBrush(p);
        this.drag.last = c;
      }
      if (ed.tool === 'maze') {
        ed.mazeRect = rectFromPoints(this.drag.start.x, this.drag.start.y, c.x, c.y);
        ed.emit('tool');
      }
      ed.redraw();
    } else if (this.move) {
      this.dragMove(c);
    } else if (ed.tool === 'stamp' || ed.tool === 'entity') {
      this.r.request();
    }
  }

  private up(e: PointerEvent): void {
    const ed = this.ed;
    if (this.pan) {
      this.pan = null;
      this.canvas.classList.remove('panning');
      return;
    }
    if (e.button !== 0) return;
    if (this.move) {
      const m = this.move;
      this.move = null;
      if (m.moved) ed.commit();
      else ed.cancel();
      ed.emit('selection');
      return;
    }
    const d = this.drag;
    if (!d) return;
    this.drag = null;
    const r = rectFromPoints(d.start.x, d.start.y, d.cur.x, d.cur.y);
    switch (ed.tool) {
      case 'wall':
      case 'floor':
      case 'ceiling':
      case 'erase':
        if (ed.brush === 'free') ed.commit();
        else {
          ed.begin(`${ed.brush} ${ed.tool}`);
          for (const p of this.shapeCells(d.start, d.cur)) this.paintCell(p);
          ed.commit();
        }
        break;
      case 'room':
        this.room(r);
        break;
      case 'zone':
        this.createZone(r);
        break;
      case 'maze':
        ed.mazeRect = r;
        ed.emit('tool');
        ed.say(`Maze area ${r.w}×${r.h} at ${r.x},${r.y}. Press "Generate maze" in the right panel.`);
        break;
    }
    ed.redraw();
  }

  private wheel(e: WheelEvent): void {
    e.preventDefault();
    const b = this.canvas.getBoundingClientRect();
    const factor = Math.pow(1.0018, -e.deltaY * (e.deltaMode === 1 ? 20 : 1));
    this.r.zoomAt(e.clientX - b.left, e.clientY - b.top, factor);
  }

  // ---- painting
  private isPaintTool(): boolean {
    const t = this.ed.tool;
    return t === 'wall' || t === 'floor' || t === 'ceiling' || t === 'erase';
  }

  private shapeCells(a: Pt, b: Pt): Pt[] {
    const ed = this.ed;
    if (ed.brush === 'line') return lineCells(a, b);
    return rectCells(rectFromPoints(a.x, a.y, b.x, b.y), ed.brush === 'outline');
  }

  private paintBrush(c: Pt): void {
    const n = this.ed.brushSize;
    const o = Math.floor((n - 1) / 2);
    for (let dy = 0; dy < n; dy++) for (let dx = 0; dx < n; dx++) this.paintCell({ x: c.x - o + dx, y: c.y - o + dy });
  }

  private paintCell(p: Pt): void {
    const ed = this.ed;
    const f = ed.floor;
    switch (ed.tool) {
      case 'wall':
        ed.set(f, 0, p.x, p.y, ed.wallMat);
        break;
      case 'floor':
        ed.set(f, 1, p.x, p.y, ed.floorMat);
        break;
      case 'ceiling':
        ed.set(f, 2, p.x, p.y, ed.ceilMat);
        break;
      case 'erase': {
        const layers: Layer[] = ed.eraseLayer === 'all' ? [0, 1, 2] : [ed.eraseLayer === 'wall' ? 0 : ed.eraseLayer === 'floor' ? 1 : 2];
        for (const L of layers) ed.set(f, L, p.x, p.y, 0);
        break;
      }
      default:
        break;
    }
  }

  private room(r: Rect): void {
    const ed = this.ed;
    const f = ed.floor;
    ed.transact('Room', () => {
      for (const p of rectCells(r, false)) {
        const edge = p.x === r.x || p.y === r.y || p.x === r.x + r.w - 1 || p.y === r.y + r.h - 1;
        ed.set(f, 0, p.x, p.y, edge && r.w > 1 && r.h > 1 ? ed.wallMat : 0);
        ed.set(f, 1, p.x, p.y, ed.floorMat);
        ed.set(f, 2, p.x, p.y, ed.ceilMat);
      }
    });
    ed.say(`Room ${r.w}×${r.h} (interior ${Math.max(0, r.w - 2)}×${Math.max(0, r.h - 2)})`);
  }

  private eyedrop(c: Pt): void {
    const ed = this.ed;
    const f = ed.floor;
    const w = ed.get(f, 0, c.x, c.y);
    const fl = ed.get(f, 1, c.x, c.y);
    const ce = ed.get(f, 2, c.x, c.y);
    if (w) ed.wallMat = w;
    if (fl) ed.floorMat = fl;
    if (ce) ed.ceilMat = ce;
    ed.say(`Picked wall ${WALLS[w]?.name ?? w}, floor ${FLOORS[fl]?.name ?? fl}, ceiling ${CEILINGS[ce]?.name ?? ce}`);
    let back = ed.prevTool === 'eyedrop' ? 'wall' : ed.prevTool;
    ed.setTool(back);
  }

  private fill(c: Pt): void {
    const ed = this.ed;
    const l = ed.level;
    const f = ed.floor;
    const fd = l.floors[f];
    const W = l.width;
    const start = c.y * W + c.x;
    if (fd.walls[start]) {
      ed.say('Fill: start cell is a wall.', true);
      return;
    }
    const target = fd.floors[start];
    if (target === ed.floorMat && (!ed.fillCeiling || fd.ceilings[start] === ed.ceilMat)) {
      ed.say('Fill: region already has that material.');
      return;
    }
    const seen = new Uint8Array(W * l.height);
    const stack = [start];
    seen[start] = 1;
    const cells: number[] = [];
    while (stack.length) {
      const i = stack.pop()!;
      cells.push(i);
      const x = i % W;
      const y = (i - x) / W;
      const nb = [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, y > 0 ? i - W : -1, y < l.height - 1 ? i + W : -1];
      for (const n of nb) {
        if (n < 0 || seen[n]) continue;
        seen[n] = 1;
        if (fd.walls[n] || fd.floors[n] !== target) continue;
        stack.push(n);
      }
    }
    ed.transact('Fill', () => {
      for (const i of cells) {
        const x = i % W;
        const y = (i - x) / W;
        ed.set(f, 1, x, y, ed.floorMat);
        if (ed.fillCeiling) ed.set(f, 2, x, y, ed.ceilMat);
      }
    });
    ed.say(`Filled ${cells.length} cells.`);
  }

  private placeEntity(c: Pt): void {
    const ed = this.ed;
    const type = ed.entityType;
    const f = ed.floor;
    ed.transact(`Place ${type}`, () => {
      if (type === 'door' && ed.get(f, 0, c.x, c.y)) ed.set(f, 0, c.x, c.y, 0); // doors go in a gap
      const e = makeEntity(ed, type, c.x, c.y);
      if (type === 'door' && e.type === 'door') e.axis = ed.autoDoorAxis(c.x, c.y);
      if (type === 'switch' && e.type === 'switch') e.facing = ed.autoFacing(c.x, c.y);
      if (e.type === 'spawn' && ed.level.entities.some((o) => o.type === 'spawn')) {
        ed.say('Note: there is already a spawn; the first one is used.');
      }
      ed.addEntity(e);
      if (e.type === 'stairs' && ed.carveStairwell) carveStairwell(ed, e);
      ed.selection = { kind: 'entity', id: e.id };
    });
    ed.emit('selection');
  }

  private selectDown(raw: Pt): void {
    const ed = this.ed;
    if (!inBounds(ed.level, raw.x, raw.y)) {
      ed.select(null);
      return;
    }
    const e = ed.entityAt(raw.x, raw.y);
    if (e) {
      ed.select({ kind: 'entity', id: e.id });
      ed.begin(`Move ${e.type}`);
      ed.touchEntities();
      this.move = { kind: 'entity', id: e.id, grab: raw, orig: { x: e.x, y: e.y }, moved: false };
      return;
    }
    const z = ed.showZones ? ed.zoneAt(raw.x, raw.y) : undefined;
    if (z) {
      ed.select({ kind: 'zone', id: z.id });
      ed.begin('Move zone');
      ed.touchZones();
      this.move = { kind: 'zone', id: z.id, grab: raw, orig: { x: z.x, y: z.y }, moved: false };
      return;
    }
    ed.select(null);
  }

  private dragMove(c: Pt): void {
    const m = this.move!;
    const ed = this.ed;
    const nx = m.orig.x + (c.x - m.grab.x);
    const ny = m.orig.y + (c.y - m.grab.y);
    const obj: Entity | Zone | undefined = m.kind === 'entity' ? ed.entityById(m.id) : ed.zoneById(m.id);
    if (!obj || (obj.x === nx && obj.y === ny)) return;
    obj.x = nx;
    obj.y = ny;
    m.moved = true;
    ed.redraw();
  }

  private createZone(r: Rect): void {
    const ed = this.ed;
    if (r.w < 1 || r.h < 1) return;
    const z: Zone = { id: newId('zone'), name: `Zone ${ed.level.zones.length + 1}`, floor: ed.floor, x: r.x, y: r.y, w: r.w, h: r.h };
    ed.transact('Create zone', () => {
      ed.touchZones();
      ed.level.zones.push(z);
    });
    ed.select({ kind: 'zone', id: z.id });
  }

  // ---- overlay (previews)
  private drawOverlay(ctx: CanvasRenderingContext2D): void {
    const ed = this.ed;
    const { scale: s, ox, oy } = ed.view;
    const d = this.drag;
    const fillCells = (cells: Pt[], col: string) => {
      ctx.fillStyle = col;
      for (const p of cells) ctx.fillRect(ox + p.x * s, oy + p.y * s, s, s);
    };
    const matColor = () =>
      ed.tool === 'wall'
        ? WALLS[ed.wallMat]?.editorColor
        : ed.tool === 'floor'
          ? FLOORS[ed.floorMat]?.editorColor
          : ed.tool === 'ceiling'
            ? CEILINGS[ed.ceilMat]?.editorColor
            : '#ff3030';
    if (d && this.isPaintTool() && ed.brush !== 'free') {
      ctx.globalAlpha = 0.6;
      fillCells(this.shapeCells(d.start, d.cur), matColor() ?? '#fff');
      ctx.globalAlpha = 1;
    }
    if (d && (ed.tool === 'room' || ed.tool === 'zone')) {
      const r = rectFromPoints(d.start.x, d.start.y, d.cur.x, d.cur.y);
      if (ed.tool === 'room') {
        ctx.globalAlpha = 0.55;
        fillCells(rectCells(r, false), FLOORS[ed.floorMat]?.editorColor ?? '#888');
        ctx.globalAlpha = 0.9;
        fillCells(rectCells(r, true), WALLS[ed.wallMat]?.editorColor ?? '#ccc');
        ctx.globalAlpha = 1;
      } else {
        ctx.fillStyle = 'rgba(80,180,255,0.2)';
        ctx.fillRect(ox + r.x * s, oy + r.y * s, r.w * s, r.h * s);
      }
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 1;
      ctx.strokeRect(ox + r.x * s + 0.5, oy + r.y * s + 0.5, r.w * s - 1, r.h * s - 1);
      ctx.font = '11px monospace';
      ctx.fillStyle = '#fff';
      ctx.fillText(`${r.w}×${r.h}`, ox + (r.x + r.w) * s + 4, oy + (r.y + r.h) * s + 12);
    }
    const h = this.hover;
    if (!h) return;
    if (!d && this.isPaintTool() && ed.brush === 'free' && ed.brushSize > 1) {
      const n = ed.brushSize;
      const o = Math.floor((n - 1) / 2);
      ctx.strokeStyle = 'rgba(255,255,255,0.6)';
      ctx.strokeRect(ox + (h.x - o) * s, oy + (h.y - o) * s, n * s, n * s);
    }
    if (ed.tool === 'stamp') {
      const st = this.getStamp();
      const g = st.grids[0];
      ctx.globalAlpha = 0.55;
      for (let y = 0; y < st.h; y++)
        for (let x = 0; x < st.w; x++) {
          const i = y * st.w + x;
          const col = g.walls[i] > 0 ? WALLS[g.walls[i]]?.editorColor : g.floors[i] > 0 ? FLOORS[g.floors[i]]?.editorColor : null;
          if (!col) continue;
          ctx.fillStyle = col;
          ctx.fillRect(ox + (h.x + x) * s, oy + (h.y + y) * s, s, s);
        }
      ctx.globalAlpha = 1;
      for (const e of st.entities) if (e.floor === 0) drawEntity(ctx, { ...e, x: e.x + h.x, y: e.y + h.y }, ox, oy, s, false, 0.75);
      ctx.strokeStyle = '#40c0ff';
      ctx.setLineDash([4, 3]);
      ctx.strokeRect(ox + h.x * s, oy + h.y * s, st.w * s, st.h * s);
      ctx.setLineDash([]);
    }
    if (ed.tool === 'entity' && s >= 4) {
      const e = makeEntityPreview(ed, h);
      if (e) drawEntity(ctx, e, ox, oy, s, false, 0.5);
      ctx.font = '10px monospace';
      ctx.fillStyle = '#fff';
      ctx.fillText(ENTITY_LABEL[ed.entityType], ox + (h.x + 1) * s + 3, oy + h.y * s + 10);
    }
  }
}

function makeEntityPreview(ed: Editor, h: Pt): Entity | null {
  try {
    return makeEntity(ed, ed.entityType, h.x, h.y);
  } catch {
    return null;
  }
}

/** Open the stairwell: no ceiling over the flight on its floor, no floor above it. */
export function carveStairwell(ed: Editor, s: StairsEntity): void {
  if (s.floor + 1 >= ed.level.floors.length) return;
  for (const c of stairCells(s)) {
    ed.set(s.floor, 2, c.x, c.y, 0);
    ed.set(s.floor + 1, 1, c.x, c.y, 0);
    ed.set(s.floor + 1, 0, c.x, c.y, 0);
  }
}

export function isTyping(e: KeyboardEvent): boolean {
  const t = e.target as HTMLElement | null;
  if (!t) return false;
  const tag = t.tagName;
  if (tag === 'INPUT') {
    const type = (t as HTMLInputElement).type;
    return type !== 'checkbox' && type !== 'radio' && type !== 'button' && type !== 'color' && type !== 'file';
  }
  return tag === 'TEXTAREA' || t.isContentEditable;
}
