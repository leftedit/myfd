// Canvas 2D renderer. The grid layers of each floor are cached at 1 px per cell
// in small offscreen canvases (updated per dirty rectangle) and blitted with
// nearest-neighbour scaling; outlines, hatching, grid lines and entities are
// drawn as vectors only for the visible range.

import { DIR_VEC, stairRect, type Dir, type Entity, type Zone } from '../shared/level';
import { CEILINGS, FLOORS, WALLS } from '../shared/materials';
import { PROP_MAP } from '../shared/props';
import { entityRect, type Editor } from './editor';

type RGBA = [number, number, number, number];

function parseColor(c: string): RGBA {
  if (!c || c === 'transparent' || c[0] !== '#') return [0, 0, 0, 0];
  let h = c.slice(1);
  if (h.length === 3) h = h.split('').map((ch) => ch + ch).join('');
  const n = parseInt(h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 255];
}

const WALL_RGB = WALLS.map((m) => parseColor(m.editorColor));
const FLOOR_RGB = FLOORS.map((m) => parseColor(m.editorColor));
const CEIL_RGB = CEILINGS.map((m) => parseColor(m.editorColor));
const UNKNOWN: RGBA = [255, 0, 255, 255];

interface FloorCache {
  full: HTMLCanvasElement;
  walls: HTMLCanvasElement;
  ceil: HTMLCanvasElement;
}

export function zoneColor(z: Zone): string {
  let h = 0;
  for (const ch of z.name + z.id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return `hsl(${h % 360}, 70%, 55%)`;
}

export type OverlayFn = (ctx: CanvasRenderingContext2D) => void;

export class Renderer {
  ctx: CanvasRenderingContext2D;
  caches: FloorCache[] = [];
  overlay: OverlayFn | null = null;
  onDraw: (() => void) | null = null;
  hover: { x: number; y: number } | null = null;
  private raf = 0;
  cssW = 0;
  cssH = 0;

  constructor(
    public canvas: HTMLCanvasElement,
    public ed: Editor,
  ) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('No 2D canvas');
    this.ctx = ctx;
    ed.on('redraw', () => this.request());
    ed.on('level', () => {
      this.caches = [];
      this.request();
    });
    new ResizeObserver(() => this.resize()).observe(canvas);
    this.resize();
  }

  resize(): void {
    const dpr = window.devicePixelRatio || 1;
    const r = this.canvas.getBoundingClientRect();
    this.cssW = r.width;
    this.cssH = r.height;
    this.canvas.width = Math.max(1, Math.round(r.width * dpr));
    this.canvas.height = Math.max(1, Math.round(r.height * dpr));
    this.request();
  }

  request(): void {
    if (this.raf) return;
    this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      this.draw();
      this.onDraw?.();
    });
  }

  // ---- view helpers
  cellAt(sx: number, sy: number): { x: number; y: number } {
    const v = this.ed.view;
    return { x: Math.floor((sx - v.ox) / v.scale), y: Math.floor((sy - v.oy) / v.scale) };
  }
  fit(): void {
    const l = this.ed.level;
    const s = Math.max(0.5, Math.min((this.cssW - 40) / l.width, (this.cssH - 40) / l.height));
    this.ed.view.scale = s;
    this.ed.view.ox = (this.cssW - l.width * s) / 2;
    this.ed.view.oy = (this.cssH - l.height * s) / 2;
    this.request();
  }
  centreOn(x: number, y: number, minScale = 12): void {
    const v = this.ed.view;
    v.scale = Math.max(v.scale, minScale);
    v.ox = this.cssW / 2 - (x + 0.5) * v.scale;
    v.oy = this.cssH / 2 - (y + 0.5) * v.scale;
    this.request();
  }
  zoomAt(sx: number, sy: number, factor: number): void {
    const v = this.ed.view;
    const ns = Math.max(0.5, Math.min(80, v.scale * factor));
    const k = ns / v.scale;
    v.ox = sx - (sx - v.ox) * k;
    v.oy = sy - (sy - v.oy) * k;
    v.scale = ns;
    this.request();
  }

  // ---- caches
  private ensureCaches(): void {
    const l = this.ed.level;
    if (this.caches.length === l.floors.length && this.caches[0]?.full.width === l.width && this.caches[0]?.full.height === l.height) return;
    const mk = () => {
      const c = document.createElement('canvas');
      c.width = l.width;
      c.height = l.height;
      return c;
    };
    this.caches = l.floors.map(() => ({ full: mk(), walls: mk(), ceil: mk() }));
    this.ed.dirtyRects = l.floors.map(() => ({ x0: 0, y0: 0, x1: l.width - 1, y1: l.height - 1 }));
  }

  private updateCaches(): void {
    this.ensureCaches();
    const l = this.ed.level;
    for (let f = 0; f < l.floors.length; f++) {
      const r = this.ed.dirtyRects[f];
      if (!r) continue;
      this.ed.dirtyRects[f] = null;
      const x0 = Math.max(0, r.x0);
      const y0 = Math.max(0, r.y0);
      const x1 = Math.min(l.width - 1, r.x1);
      const y1 = Math.min(l.height - 1, r.y1);
      if (x1 < x0 || y1 < y0) continue;
      const w = x1 - x0 + 1;
      const h = y1 - y0 + 1;
      const full = new ImageData(w, h);
      const walls = new ImageData(w, h);
      const ceil = new ImageData(w, h);
      const fd = l.floors[f];
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const idx = (y0 + y) * l.width + (x0 + x);
          const o = (y * w + x) * 4;
          const wid = fd.walls[idx];
          const c = wid ? WALL_RGB[wid] ?? UNKNOWN : FLOOR_RGB[fd.floors[idx]] ?? UNKNOWN;
          full.data[o] = c[0];
          full.data[o + 1] = c[1];
          full.data[o + 2] = c[2];
          full.data[o + 3] = c[3];
          if (wid) {
            const wc = WALL_RGB[wid] ?? UNKNOWN;
            walls.data[o] = wc[0];
            walls.data[o + 1] = wc[1];
            walls.data[o + 2] = wc[2];
            walls.data[o + 3] = wc[3];
          }
          const cid = fd.ceilings[idx];
          if (cid) {
            const cc = CEIL_RGB[cid] ?? UNKNOWN;
            ceil.data[o] = cc[0];
            ceil.data[o + 1] = cc[1];
            ceil.data[o + 2] = cc[2];
            ceil.data[o + 3] = cc[3];
          }
        }
      const c = this.caches[f];
      c.full.getContext('2d')!.putImageData(full, x0, y0);
      c.walls.getContext('2d')!.putImageData(walls, x0, y0);
      c.ceil.getContext('2d')!.putImageData(ceil, x0, y0);
    }
  }

  // ---- drawing
  draw(): void {
    const ed = this.ed;
    const l = ed.level;
    const ctx = this.ctx;
    const dpr = window.devicePixelRatio || 1;
    this.updateCaches();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#1b1b1b';
    ctx.fillRect(0, 0, this.cssW, this.cssH);

    const { scale: s, ox, oy } = ed.view;
    const W = l.width * s;
    const H = l.height * s;
    ctx.fillStyle = '#0c0c0c';
    ctx.fillRect(ox, oy, W, H);

    ctx.imageSmoothingEnabled = false;
    const other = ed.floor === 0 ? 1 : ed.floor - 1;
    const hasOther = ed.showGhost && other < l.floors.length && other !== ed.floor;
    if (hasOther) {
      ctx.globalAlpha = 0.28;
      ctx.drawImage(this.caches[other].full, ox, oy, W, H);
      ctx.globalAlpha = 1;
    }
    ctx.drawImage(this.caches[ed.floor].full, ox, oy, W, H);

    const vx0 = Math.max(0, Math.floor(-ox / s));
    const vy0 = Math.max(0, Math.floor(-oy / s));
    const vx1 = Math.min(l.width - 1, Math.floor((this.cssW - ox) / s));
    const vy1 = Math.min(l.height - 1, Math.floor((this.cssH - oy) / s));

    // Wall outlines (darker edge where a wall meets non-wall).
    if (s >= 5) {
      const walls = l.floors[ed.floor].walls;
      const lw = l.width;
      ctx.beginPath();
      for (let y = vy0; y <= vy1; y++)
        for (let x = vx0; x <= vx1; x++) {
          if (!walls[y * lw + x]) continue;
          const px = ox + x * s;
          const py = oy + y * s;
          if (y === 0 || !walls[(y - 1) * lw + x]) {
            ctx.moveTo(px, py);
            ctx.lineTo(px + s, py);
          }
          if (y === l.height - 1 || !walls[(y + 1) * lw + x]) {
            ctx.moveTo(px, py + s);
            ctx.lineTo(px + s, py + s);
          }
          if (x === 0 || !walls[y * lw + x - 1]) {
            ctx.moveTo(px, py);
            ctx.lineTo(px, py + s);
          }
          if (x === lw - 1 || !walls[y * lw + x + 1]) {
            ctx.moveTo(px + s, py);
            ctx.lineTo(px + s, py + s);
          }
        }
      ctx.strokeStyle = 'rgba(0,0,0,0.7)';
      ctx.lineWidth = Math.max(1, s / 10);
      ctx.stroke();
    }

    // Ceiling hatch overlay.
    if (ed.showCeil) {
      if (s < 5) {
        ctx.globalAlpha = 0.35;
        ctx.drawImage(this.caches[ed.floor].ceil, ox, oy, W, H);
        ctx.globalAlpha = 1;
      } else {
        const ceil = l.floors[ed.floor].ceilings;
        const paths = new Map<number, Path2D>();
        for (let y = vy0; y <= vy1; y++)
          for (let x = vx0; x <= vx1; x++) {
            const c = ceil[y * l.width + x];
            if (!c) continue;
            let p = paths.get(c);
            if (!p) paths.set(c, (p = new Path2D()));
            const px = ox + x * s;
            const py = oy + y * s;
            p.moveTo(px, py + s);
            p.lineTo(px + s, py);
            if (s >= 14) {
              p.moveTo(px, py + s / 2);
              p.lineTo(px + s / 2, py);
              p.moveTo(px + s / 2, py + s);
              p.lineTo(px + s, py + s / 2);
            }
          }
        ctx.lineWidth = 1;
        for (const [c, p] of paths) {
          ctx.strokeStyle = CEILINGS[c]?.editorColor ?? '#f0f';
          ctx.globalAlpha = 0.75;
          ctx.stroke(p);
        }
        ctx.globalAlpha = 1;
      }
    }

    // Ghost walls of the other floor on top.
    if (hasOther) {
      ctx.globalAlpha = 0.3;
      ctx.drawImage(this.caches[other].walls, ox, oy, W, H);
      ctx.globalAlpha = 1;
    }

    // Grid.
    if (ed.showGrid && s >= 3) {
      const minor = new Path2D();
      const major = new Path2D();
      for (let x = vx0; x <= vx1 + 1; x++) {
        const p = x % 10 === 0 ? major : s >= 8 ? minor : null;
        if (!p) continue;
        const px = Math.round(ox + x * s) + 0.5;
        p.moveTo(px, Math.max(oy, 0));
        p.lineTo(px, Math.min(oy + H, this.cssH));
      }
      for (let y = vy0; y <= vy1 + 1; y++) {
        const p = y % 10 === 0 ? major : s >= 8 ? minor : null;
        if (!p) continue;
        const py = Math.round(oy + y * s) + 0.5;
        p.moveTo(Math.max(ox, 0), py);
        p.lineTo(Math.min(ox + W, this.cssW), py);
      }
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(255,255,255,0.07)';
      ctx.stroke(minor);
      ctx.strokeStyle = 'rgba(255,255,255,0.18)';
      ctx.stroke(major);
    }
    ctx.strokeStyle = '#555';
    ctx.lineWidth = 1;
    ctx.strokeRect(ox - 0.5, oy - 0.5, W + 1, H + 1);

    // Zones.
    if (ed.showZones) {
      for (const z of l.zones) {
        if (z.floor !== ed.floor && z.floor !== -1) continue;
        this.drawZone(z, ed.selection?.kind === 'zone' && ed.selection.id === z.id);
      }
    }

    // Stairs arriving from the floor below (outline only).
    if (ed.floor > 0) {
      for (const e of l.entities)
        if (e.type === 'stairs' && e.floor === ed.floor - 1) {
          const r = stairRect(e);
          ctx.setLineDash([4, 3]);
          ctx.strokeStyle = 'rgba(220,200,150,0.7)';
          ctx.strokeRect(ox + r.x * s + 0.5, oy + r.y * s + 0.5, r.w * s - 1, r.h * s - 1);
          ctx.setLineDash([]);
        }
    }

    // Entities: big ones first.
    const ents = l.entities.filter((e) => e.floor === ed.floor);
    const pad = 4;
    for (const pass of [0, 1]) {
      for (const e of ents) {
        const isBig = e.type === 'prop' || e.type === 'stairs';
        if ((pass === 0) !== isBig) continue;
        const r = entityRect(e);
        if (r.x + r.w < vx0 - pad || r.y + r.h < vy0 - pad || r.x > vx1 + pad || r.y > vy1 + pad) {
          if (!(e.type === 'light' || e.type === 'sound')) continue;
        }
        const sel = ed.selection?.kind === 'entity' && ed.selection.id === e.id;
        drawEntity(ctx, e, ox, oy, s, sel);
      }
    }

    // Maze selection rectangle.
    if (ed.tool === 'maze' && ed.mazeRect) {
      const r = ed.mazeRect;
      ctx.setLineDash([6, 4]);
      ctx.strokeStyle = '#8f8';
      ctx.lineWidth = 2;
      ctx.strokeRect(ox + r.x * s, oy + r.y * s, r.w * s, r.h * s);
      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(120,255,120,0.08)';
      ctx.fillRect(ox + r.x * s, oy + r.y * s, r.w * s, r.h * s);
    }

    this.overlay?.(ctx);

    // Hover cell.
    if (this.hover && s >= 3) {
      ctx.strokeStyle = 'rgba(255,255,255,0.8)';
      ctx.lineWidth = 1;
      ctx.strokeRect(ox + this.hover.x * s + 0.5, oy + this.hover.y * s + 0.5, s - 1, s - 1);
    }

    // Focus marker (from validation click).
    const fm = ed.focusMark;
    if (fm) {
      const t = performance.now();
      if (t > fm.until) ed.focusMark = null;
      else {
        const pulse = 1 + 0.4 * Math.sin(t / 90);
        ctx.strokeStyle = '#ff4040';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(ox + (fm.x + 0.5) * s, oy + (fm.y + 0.5) * s, Math.max(10, s) * pulse, 0, Math.PI * 2);
        ctx.stroke();
        this.request();
      }
    }
  }

  private drawZone(z: Zone, sel: boolean): void {
    const ctx = this.ctx;
    const { scale: s, ox, oy } = this.ed.view;
    const col = zoneColor(z);
    const x = ox + z.x * s;
    const y = oy + z.y * s;
    ctx.fillStyle = col;
    ctx.globalAlpha = sel ? 0.22 : 0.12;
    ctx.fillRect(x, y, z.w * s, z.h * s);
    ctx.globalAlpha = sel ? 1 : 0.7;
    ctx.strokeStyle = col;
    ctx.lineWidth = sel ? 2 : 1;
    if (!sel) ctx.setLineDash([5, 3]);
    ctx.strokeRect(x + 0.5, y + 0.5, z.w * s - 1, z.h * s - 1);
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
    if (s * z.w > 30) {
      ctx.font = '11px monospace';
      ctx.fillStyle = col;
      const label = z.name + (z.floor === -1 ? ' (all floors)' : '');
      ctx.fillText(label, x + 3, y + 12, z.w * s - 6);
    }
  }
}

// ---------------------------------------------------------------------------
// Entity glyphs

const ARROW: Record<Dir, number> = { N: -Math.PI / 2, E: 0, S: Math.PI / 2, W: Math.PI };

export function drawEntity(ctx: CanvasRenderingContext2D, e: Entity, ox: number, oy: number, s: number, sel: boolean, alpha = 1): void {
  const px = ox + e.x * s;
  const py = oy + e.y * s;
  const cx = px + s / 2;
  const cy = py + s / 2;
  const g = Math.max(s, 4); // glyph size (keeps tiny glyphs visible when zoomed out)
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.lineWidth = 1;
  switch (e.type) {
    case 'door': {
      ctx.strokeStyle = '#000';
      ctx.lineWidth = Math.max(2, s * 0.3) + 2;
      ctx.beginPath();
      if (e.axis === 'x') {
        ctx.moveTo(px, cy);
        ctx.lineTo(px + s, cy);
      } else {
        ctx.moveTo(cx, py);
        ctx.lineTo(cx, py + s);
      }
      ctx.stroke();
      ctx.strokeStyle = e.locked ? (e.keyId ? '#e07a20' : '#e03030') : e.style === 'gate' ? '#a0a0a0' : '#e8c860';
      ctx.lineWidth = Math.max(2, s * 0.3);
      if (e.open) ctx.setLineDash([Math.max(2, s / 5), Math.max(2, s / 6)]);
      ctx.stroke();
      ctx.setLineDash([]);
      break;
    }
    case 'light': {
      const r = Math.max(2.5, g * 0.28);
      if (sel) {
        ctx.strokeStyle = e.color;
        ctx.globalAlpha = 0.6 * alpha;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.arc(cx, cy, e.radius * s, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.globalAlpha = alpha;
      }
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fillStyle = e.color;
      if (e.on) ctx.fill();
      ctx.strokeStyle = e.on ? '#000' : e.color;
      ctx.lineWidth = e.on ? 1 : 2;
      ctx.stroke();
      if (e.group && s >= 14) {
        ctx.font = '9px monospace';
        ctx.fillStyle = '#fff';
        ctx.fillText(e.group, px + 1, py + s - 2, s * 2);
      }
      break;
    }
    case 'switch': {
      const [dx, dy] = DIR_VEC[e.facing];
      const sz = Math.max(3, s * 0.28);
      const sx = cx + dx * (s / 2 - sz / 2) - sz / 2;
      const sy = cy + dy * (s / 2 - sz / 2) - sz / 2;
      ctx.fillStyle = '#ffd84a';
      ctx.fillRect(sx, sy, sz, sz);
      ctx.strokeStyle = '#000';
      ctx.strokeRect(sx + 0.5, sy + 0.5, sz - 1, sz - 1);
      break;
    }
    case 'note': {
      const w = g * 0.45;
      const h = g * 0.58;
      ctx.fillStyle = '#f4efdc';
      ctx.strokeStyle = '#000';
      ctx.fillRect(cx - w / 2, cy - h / 2, w, h);
      ctx.strokeRect(cx - w / 2, cy - h / 2, w, h);
      if (s >= 10) {
        ctx.strokeStyle = '#6a6a8a';
        ctx.beginPath();
        for (let i = 1; i <= 3; i++) {
          const ly = cy - h / 2 + (h * i) / 4.5;
          ctx.moveTo(cx - w / 2 + 2, ly);
          ctx.lineTo(cx + w / 2 - 2, ly);
        }
        ctx.stroke();
      }
      break;
    }
    case 'item': {
      const r = g * 0.14;
      ctx.strokeStyle = '#000';
      ctx.fillStyle = '#e8c040';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(cx - g * 0.18, cy, r + 1, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillRect(cx - g * 0.08, cy - g * 0.05, g * 0.36, g * 0.1);
      ctx.fillRect(cx + g * 0.16, cy, g * 0.06, g * 0.14);
      ctx.fillRect(cx + g * 0.06, cy, g * 0.05, g * 0.11);
      break;
    }
    case 'prop': {
      const def = PROP_MAP[e.model];
      const r = entityRect(e);
      const x = ox + r.x * s;
      const y = oy + r.y * s;
      ctx.fillStyle = def?.editorColor ?? '#f0f';
      ctx.globalAlpha = 0.85 * alpha;
      ctx.fillRect(x + 1, y + 1, r.w * s - 2, r.h * s - 2);
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = '#000';
      ctx.strokeRect(x + 1.5, y + 1.5, r.w * s - 3, r.h * s - 3);
      // Front notch: rot 0 faces south; turns clockwise (S -> W -> N -> E).
      if (s >= 6) {
        const front: Dir = (['S', 'W', 'N', 'E'] as Dir[])[e.rot % 4];
        const [dx, dy] = DIR_VEC[front];
        const mx = x + (r.w * s) / 2 + (dx * (r.w * s)) / 2;
        const my = y + (r.h * s) / 2 + (dy * (r.h * s)) / 2;
        ctx.fillStyle = '#fff';
        ctx.beginPath();
        ctx.arc(mx - dx * 3, my - dy * 3, Math.max(1.5, s * 0.08), 0, Math.PI * 2);
        ctx.fill();
      }
      if (s >= 12) {
        const lum = luminance(def?.editorColor ?? '#888');
        ctx.fillStyle = lum > 0.5 ? '#000' : '#fff';
        ctx.font = `${Math.min(11, Math.max(8, s * 0.35))}px monospace`;
        ctx.fillText(shortLabel(e.model), x + 3, y + Math.min(r.h * s - 3, 12), r.w * s - 5);
      }
      break;
    }
    case 'spawn': {
      ctx.translate(cx, cy);
      ctx.rotate(ARROW[e.facing]);
      ctx.beginPath();
      ctx.moveTo(g * 0.42, 0);
      ctx.lineTo(-g * 0.3, -g * 0.3);
      ctx.lineTo(-g * 0.15, 0);
      ctx.lineTo(-g * 0.3, g * 0.3);
      ctx.closePath();
      ctx.fillStyle = '#40e060';
      ctx.fill();
      ctx.strokeStyle = '#000';
      ctx.stroke();
      break;
    }
    case 'stairs': {
      const r = stairRect(e);
      const x = ox + r.x * s;
      const y = oy + r.y * s;
      ctx.fillStyle = '#6e6250';
      ctx.globalAlpha = 0.85 * alpha;
      ctx.fillRect(x, y, r.w * s, r.h * s);
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = '#000';
      ctx.strokeRect(x + 0.5, y + 0.5, r.w * s - 1, r.h * s - 1);
      // Treads + chevrons pointing up-direction.
      const [dx, dy] = DIR_VEC[e.dir];
      ctx.strokeStyle = '#e8d8a8';
      ctx.lineWidth = Math.max(1, s / 12);
      ctx.beginPath();
      const along = e.len;
      for (let i = 0; i < along; i++) {
        // centre of step i (from bottom to top)
        const t = (i + 0.5) / along;
        let mx: number;
        let my: number;
        if (dx !== 0) {
          mx = dx > 0 ? x + t * r.w * s : x + (1 - t) * r.w * s;
          my = y + (r.h * s) / 2;
        } else {
          mx = x + (r.w * s) / 2;
          my = dy > 0 ? y + t * r.h * s : y + (1 - t) * r.h * s;
        }
        const half = (e.w * s) / 2 - s * 0.2;
        const depth = Math.min(s * 0.3, half);
        // perpendicular vector
        const qx = -dy;
        const qy = dx;
        ctx.moveTo(mx - dx * depth + qx * half, my - dy * depth + qy * half);
        ctx.lineTo(mx, my);
        ctx.lineTo(mx - dx * depth - qx * half, my - dy * depth - qy * half);
      }
      ctx.stroke();
      break;
    }
    case 'npc': {
      // Person glyph: head + body, with a facing tick
      const u = g / 10;
      ctx.fillStyle = '#ff9a50';
      ctx.strokeStyle = '#000';
      ctx.beginPath();
      ctx.arc(cx, cy - 2.2 * u, 1.6 * u, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx - 2.6 * u, cy + 3.8 * u);
      ctx.lineTo(cx - 1.8 * u, cy - 0.2 * u);
      ctx.lineTo(cx + 1.8 * u, cy - 0.2 * u);
      ctx.lineTo(cx + 2.6 * u, cy + 3.8 * u);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      const [fx, fy] = DIR_VEC[e.facing];
      ctx.strokeStyle = '#ff9a50';
      ctx.lineWidth = Math.max(1.5, s / 10);
      ctx.beginPath();
      ctx.moveTo(cx + fx * 3 * u, cy + fy * 3 * u);
      ctx.lineTo(cx + fx * 4.8 * u, cy + fy * 4.8 * u);
      ctx.stroke();
      break;
    }
    case 'sound': {
      if (sel) {
        ctx.strokeStyle = '#60d0e0';
        ctx.globalAlpha = 0.6 * alpha;
        ctx.setLineDash([2, 4]);
        ctx.beginPath();
        ctx.arc(cx, cy, e.radius * s, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.globalAlpha = alpha;
      }
      const u = g / 10;
      ctx.fillStyle = '#60d0e0';
      ctx.strokeStyle = '#000';
      ctx.beginPath();
      ctx.moveTo(cx - 3.5 * u, cy - 1.5 * u);
      ctx.lineTo(cx - 1.5 * u, cy - 1.5 * u);
      ctx.lineTo(cx + 1 * u, cy - 3.5 * u);
      ctx.lineTo(cx + 1 * u, cy + 3.5 * u);
      ctx.lineTo(cx - 1.5 * u, cy + 1.5 * u);
      ctx.lineTo(cx - 3.5 * u, cy + 1.5 * u);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = '#60d0e0';
      ctx.beginPath();
      ctx.arc(cx + 1 * u, cy, 2.2 * u, -0.8, 0.8);
      ctx.moveTo(cx + 1 * u + 3.5 * u * Math.cos(-0.8), cy + 3.5 * u * Math.sin(-0.8));
      ctx.arc(cx + 1 * u, cy, 3.5 * u, -0.8, 0.8);
      ctx.stroke();
      break;
    }
  }
  ctx.restore();
  if (sel) {
    const r = entityRect(e);
    ctx.save();
    ctx.strokeStyle = '#40c0ff';
    ctx.lineWidth = 2;
    ctx.setLineDash([3, 2]);
    ctx.strokeRect(ox + r.x * s - 2, oy + r.y * s - 2, r.w * s + 4, r.h * s + 4);
    ctx.restore();
  }
}

function luminance(hex: string): number {
  const [r, g, b] = parseColor(hex);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

function shortLabel(key: string): string {
  const parts = key.split('_');
  return parts.length > 1 ? parts.map((p) => p.slice(0, 3)).join('.') : key.slice(0, 6);
}

export { parseColor };
