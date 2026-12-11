// Procedural texture generation (Canvas 2D) with optional image overrides.
// Override any texture by dropping public/textures/<key>.png into the project.

import * as THREE from 'three';

const SIZE = 256;

// ---------- small helpers ----------------------------------------------------

function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 100000) / 100000;
  };
}

function hashSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Tileable value noise, returns 0..1. */
function makeNoise(seed: number, period: number) {
  const r = rng(seed);
  const grid: number[] = [];
  for (let i = 0; i < period * period; i++) grid.push(r());
  const at = (x: number, y: number) => grid[((y % period) + period) % period * period + (((x % period) + period) % period)];
  return (x: number, y: number) => {
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = x - xi, yf = y - yi;
    const sx = xf * xf * (3 - 2 * xf), sy = yf * yf * (3 - 2 * yf);
    const a = at(xi, yi), b = at(xi + 1, yi), c = at(xi, yi + 1), d = at(xi + 1, yi + 1);
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
  };
}

/** Fractal noise tileable on a SIZE canvas. */
function fbm(seed: number, baseFreq: number, octaves = 4) {
  const layers = Array.from({ length: octaves }, (_, i) => makeNoise(seed + i * 101, baseFreq << i));
  return (px: number, py: number) => {
    let v = 0, amp = 0.5, tot = 0;
    for (let i = 0; i < octaves; i++) {
      const f = (baseFreq << i) / SIZE;
      v += layers[i](px * f, py * f) * amp;
      tot += amp;
      amp *= 0.5;
    }
    return v / tot;
  };
}

function canvas(w = SIZE, h = SIZE) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return { c, g: c.getContext('2d', { willReadFrequently: true })! };
}

/** Apply per-pixel noise modulation to whatever is drawn. */
function grain(g: CanvasRenderingContext2D, amount: number, seed: number, freq = 32, w = SIZE, h = SIZE) {
  const n = fbm(seed, freq / 4 > 1 ? freq / 4 : 2, 3);
  const img = g.getImageData(0, 0, w, h);
  const d = img.data;
  const r = rng(seed + 7);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const m = 1 + (n(x, y) - 0.5) * amount + (r() - 0.5) * amount * 0.35;
      d[i] = Math.min(255, d[i] * m);
      d[i + 1] = Math.min(255, d[i + 1] * m);
      d[i + 2] = Math.min(255, d[i + 2] * m);
    }
  g.putImageData(img, 0, 0);
}

function fill(g: CanvasRenderingContext2D, color: string, w = SIZE, h = SIZE) {
  g.fillStyle = color;
  g.fillRect(0, 0, w, h);
}

// ---------- generators ---------------------------------------------------------

type Gen = (g: CanvasRenderingContext2D, seed: number) => void;

const GENERATORS: Record<string, Gen> = {
  plaster(g, s) {
    fill(g, '#d6ccb4');
    grain(g, 0.18, s, 16);
  },
  wallpaper(g, s) {
    // 1970s ogee/damask in mustard and brown, with a dado-ish stripe feel.
    fill(g, '#b07a3a');
    g.fillStyle = '#8a5424';
    for (let i = 0; i < 4; i++) g.fillRect(i * 64 + 26, 0, 12, SIZE);
    g.strokeStyle = '#e0b060';
    g.lineWidth = 5;
    for (let ty = -1; ty < 3; ty++)
      for (let tx = 0; tx < 3; tx++) {
        const cx = tx * 128 + (ty % 2 ? 64 : 0);
        const cy = ty * 128 + 64;
        g.beginPath();
        g.ellipse(cx, cy, 34, 54, 0, 0, Math.PI * 2);
        g.stroke();
        g.beginPath();
        g.ellipse(cx, cy, 14, 24, 0, 0, Math.PI * 2);
        g.fillStyle = '#6a3a18';
        g.fill();
      }
    grain(g, 0.14, s, 32);
  },
  panelling(g, s) {
    const r = rng(s);
    const planks = 6;
    const pw = SIZE / planks;
    for (let i = 0; i < planks; i++) {
      const base = 70 + r() * 25;
      g.fillStyle = `rgb(${base + 40},${base},${base * 0.5})`;
      g.fillRect(i * pw, 0, pw, SIZE);
      g.strokeStyle = 'rgba(40,20,5,0.35)';
      for (let k = 0; k < 14; k++) {
        g.lineWidth = 1 + r() * 1.5;
        g.beginPath();
        const x0 = i * pw + r() * pw;
        g.moveTo(x0, 0);
        g.bezierCurveTo(x0 + (r() - 0.5) * 10, SIZE / 3, x0 + (r() - 0.5) * 10, (SIZE * 2) / 3, x0, SIZE);
        g.stroke();
      }
      g.fillStyle = 'rgba(20,10,2,0.8)';
      g.fillRect(i * pw, 0, 2, SIZE);
    }
    grain(g, 0.12, s, 32);
  },
  walltile(g, s) {
    tiles(g, s, 8, '#d8ecea', '#9ab8b4', 3);
  },
  kitchenwall(g, s) {
    tiles(g, s, 6, '#efece0', '#b8b4a4', 3);
  },
  facade(g, s) {
    // Rendered stone blocks
    fill(g, '#a89a84');
    const r = rng(s);
    const rows = 4;
    const rh = SIZE / rows;
    for (let y = 0; y < rows; y++) {
      const off = y % 2 ? SIZE / 4 : 0;
      for (let x = -1; x < 2; x++) {
        const v = 150 + r() * 25;
        g.fillStyle = `rgb(${v},${v * 0.92},${v * 0.8})`;
        g.fillRect(x * (SIZE / 2) + off + 2, y * rh + 2, SIZE / 2 - 4, rh - 4);
      }
    }
    grain(g, 0.22, s, 32);
  },
  window(g, s) {
    // One window per wall cell; mapped 0..1 across a full storey face.
    fill(g, '#8c7e6a');
    grain(g, 0.2, s, 16);
    const x0 = 40, x1 = 216, y0 = 40, y1 = 190;
    const grad = g.createLinearGradient(0, y0, 0, y1);
    grad.addColorStop(0, '#2a3a50');
    grad.addColorStop(0.5, '#141c2a');
    grad.addColorStop(1, '#0c1018');
    g.fillStyle = grad;
    g.fillRect(x0, y0, x1 - x0, y1 - y0);
    g.fillStyle = 'rgba(180,200,230,0.12)';
    g.beginPath();
    g.moveTo(x0 + 20, y0);
    g.lineTo(x0 + 70, y0);
    g.lineTo(x0, y0 + 100);
    g.lineTo(x0, y0 + 40);
    g.fill();
    g.strokeStyle = '#e8e0d0';
    g.lineWidth = 8;
    g.strokeRect(x0, y0, x1 - x0, y1 - y0);
    g.lineWidth = 5;
    g.beginPath();
    g.moveTo((x0 + x1) / 2, y0);
    g.lineTo((x0 + x1) / 2, y1);
    g.moveTo(x0, (y0 + y1) / 2 - 10);
    g.lineTo(x1, (y0 + y1) / 2 - 10);
    g.stroke();
    g.fillStyle = '#d8d0c0';
    g.fillRect(x0 - 10, y1, x1 - x0 + 20, 10);
  },
  brick(g, s) {
    fill(g, '#7a6a5a');
    const r = rng(s);
    const rows = 16;
    const bh = SIZE / rows;
    const bw = SIZE / 4;
    for (let y = 0; y < rows; y++) {
      const off = y % 2 ? bw / 2 : 0;
      for (let x = -1; x < 5; x++) {
        const v = r();
        const red = 120 + v * 50;
        g.fillStyle = `rgb(${red},${red * 0.42 + r() * 10},${red * 0.3})`;
        g.fillRect(x * bw + off + 1.5, y * bh + 1.5, bw - 3, bh - 3);
      }
    }
    grain(g, 0.3, s, 64);
  },
  hedge(g, s) {
    fill(g, '#1e3a16');
    const r = rng(s);
    for (let i = 0; i < 2600; i++) {
      const x = r() * SIZE, y = r() * SIZE;
      const v = r();
      g.fillStyle = `rgb(${30 + v * 50},${60 + v * 70},${20 + v * 30})`;
      g.beginPath();
      g.ellipse(x, y, 3 + r() * 4, 2 + r() * 3, r() * Math.PI, 0, Math.PI * 2);
      g.fill();
    }
    wrapEdges(g);
    grain(g, 0.25, s, 32);
  },
  lowwall(g, s) {
    stones(g, s, '#9a9484');
  },
  carpet(g, s) {
    // Bold interlocking hexagon motif in orange, red and brown (70s hotel carpet).
    fill(g, '#5a1e10');
    const R = 32;
    const hx = R * Math.sqrt(3);
    const hy = R * 1.5;
    const drawHex = (cx: number, cy: number, rad: number, color: string, lw: number) => {
      g.strokeStyle = color;
      g.lineWidth = lw;
      g.beginPath();
      for (let k = 0; k < 6; k++) {
        const a = (Math.PI / 3) * k + Math.PI / 6;
        const px = cx + rad * Math.cos(a), py = cy + rad * Math.sin(a);
        k ? g.lineTo(px, py) : g.moveTo(px, py);
      }
      g.closePath();
      g.stroke();
    };
    // grid chosen to tile on 256: hx≈55.4 doesn't tile exactly, so use scaled geometry
    const cols = 4, rows = 6;
    const sx = SIZE / cols, sy = SIZE / rows;
    for (let r = -1; r <= rows; r++)
      for (let c = -1; c <= cols; c++) {
        const cx = c * sx + (r % 2 ? sx / 2 : 0);
        const cy = r * sy;
        drawHex(cx, cy, R * 0.95, '#c8641e', 7);
        drawHex(cx, cy, R * 0.55, '#8a2a14', 5);
        g.fillStyle = '#d88a2a';
        g.beginPath();
        g.arc(cx, cy, 5, 0, Math.PI * 2);
        g.fill();
      }
    void hx;
    void hy;
    grain(g, 0.22, s, 128);
  },
  carpetred(g, s) {
    fill(g, '#6a1414');
    g.strokeStyle = 'rgba(200,150,60,0.35)';
    g.lineWidth = 2;
    for (let i = 0; i < 4; i++) {
      g.beginPath();
      g.arc(i * 64 + 32, 128, 18, 0, Math.PI * 2);
      g.stroke();
    }
    grain(g, 0.2, s, 128);
  },
  marble(g, s) {
    const n = fbm(s, 4, 5);
    const img = g.createImageData(SIZE, SIZE);
    for (let y = 0; y < SIZE; y++)
      for (let x = 0; x < SIZE; x++) {
        const checker = (Math.floor(x / 128) + Math.floor(y / 128)) % 2;
        const v = Math.abs(Math.sin((x + y) * 0.02 + n(x, y) * 12));
        const vein = Math.pow(v, 0.25);
        const base = checker ? 225 : 55;
        const c = checker ? base * (0.8 + 0.2 * vein) : base * (0.7 + 0.5 * (1 - vein));
        const i = (y * SIZE + x) * 4;
        img.data[i] = c;
        img.data[i + 1] = c * 0.97;
        img.data[i + 2] = c * 0.92;
        img.data[i + 3] = 255;
      }
    g.putImageData(img, 0, 0);
    g.strokeStyle = 'rgba(0,0,0,0.3)';
    g.lineWidth = 2;
    g.strokeRect(0, 0, 128, 128);
    g.strokeRect(128, 128, 128, 128);
    g.strokeRect(128, 0, 128, 128);
    g.strokeRect(0, 128, 128, 128);
  },
  floortile(g, s) {
    tiles(g, s, 10, '#c4d0cc', '#7a8a88', 2);
  },
  parquet(g, s) {
    // Herringbone
    fill(g, '#5a3414');
    const r = rng(s);
    const L = 64, W = 16;
    for (let y = -2; y < 20; y++)
      for (let x = -2; x < 10; x++) {
        const v = 110 + r() * 40;
        g.fillStyle = `rgb(${v},${v * 0.66},${v * 0.36})`;
        const ox = x * 32, oy = y * 32 - x * 0;
        g.save();
        g.translate(ox, oy);
        if ((x + y) % 2) {
          g.fillRect(0, 0, L - 2, W - 2);
        } else {
          g.fillRect(0, 0, W - 2, L - 2);
        }
        g.restore();
      }
    grain(g, 0.2, s, 64);
  },
  grass(g, s) {
    const n = fbm(s, 4, 4);
    const img = g.createImageData(SIZE, SIZE);
    const r = rng(s);
    for (let y = 0; y < SIZE; y++)
      for (let x = 0; x < SIZE; x++) {
        const v = n(x, y) * 0.6 + r() * 0.4;
        const i = (y * SIZE + x) * 4;
        img.data[i] = 50 + v * 40;
        img.data[i + 1] = 85 + v * 70;
        img.data[i + 2] = 30 + v * 25;
        img.data[i + 3] = 255;
      }
    g.putImageData(img, 0, 0);
  },
  gravel(g, s) {
    fill(g, '#a09478');
    const r = rng(s);
    for (let i = 0; i < 3500; i++) {
      const v = 120 + r() * 100;
      g.fillStyle = `rgb(${v},${v * 0.93},${v * 0.8})`;
      g.beginPath();
      g.arc(r() * SIZE, r() * SIZE, 1 + r() * 2.2, 0, Math.PI * 2);
      g.fill();
    }
    wrapEdges(g);
  },
  tarmac(g, s) {
    fill(g, '#3e3e3c');
    grain(g, 0.45, s, 128);
  },
  paving(g, s) {
    fill(g, '#5a5650');
    const r = rng(s);
    for (let y = 0; y < 2; y++)
      for (let x = 0; x < 2; x++) {
        const v = 130 + r() * 30;
        g.fillStyle = `rgb(${v},${v * 0.97},${v * 0.9})`;
        g.fillRect(x * 128 + 3, y * 128 + 3, 122, 122);
      }
    grain(g, 0.28, s, 32);
  },
  lino(g, s) {
    fill(g, '#c8b860');
    g.fillStyle = '#6a7040';
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) if ((x + y) % 2) g.fillRect(x * 64, y * 64, 64, 64);
    grain(g, 0.1, s, 64);
  },
  flatroof(g, s) {
    fill(g, '#5a564e');
    grain(g, 0.5, s, 128);
  },
  ceilplaster(g, s) {
    fill(g, '#e8e2d0');
    grain(g, 0.1, s, 16);
  },
  ceiltile(g, s) {
    fill(g, '#d4cfc0');
    grain(g, 0.2, s, 128);
    g.strokeStyle = '#8a8478';
    g.lineWidth = 4;
    for (let i = 0; i <= 2; i++) {
      g.beginPath();
      g.moveTo(i * 128, 0);
      g.lineTo(i * 128, SIZE);
      g.moveTo(0, i * 128);
      g.lineTo(SIZE, i * 128);
      g.stroke();
    }
  },
  ceilornate(g, s) {
    fill(g, '#dccca0');
    g.strokeStyle = '#a88a40';
    g.lineWidth = 6;
    g.strokeRect(12, 12, SIZE - 24, SIZE - 24);
    g.lineWidth = 3;
    g.beginPath();
    g.arc(128, 128, 50, 0, Math.PI * 2);
    g.stroke();
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      g.beginPath();
      g.ellipse(128 + Math.cos(a) * 32, 128 + Math.sin(a) * 32, 14, 6, a, 0, Math.PI * 2);
      g.stroke();
    }
    grain(g, 0.1, s, 32);
  },
  ceilwood(g, s) {
    GENERATORS.panelling(g, s + 3);
  },
  // ---- non-map textures used by props and fixtures ----
  wood(g, s) {
    fill(g, '#6a3e1c');
    const r = rng(s);
    g.strokeStyle = 'rgba(30,14,4,0.35)';
    for (let k = 0; k < 60; k++) {
      g.lineWidth = 1 + r() * 2;
      g.beginPath();
      const y0 = r() * SIZE;
      g.moveTo(0, y0);
      g.bezierCurveTo(SIZE / 3, y0 + (r() - 0.5) * 14, (SIZE * 2) / 3, y0 + (r() - 0.5) * 14, SIZE, y0);
      g.stroke();
    }
    grain(g, 0.15, s, 32);
  },
  door(g, s) {
    GENERATORS.wood(g, s);
    g.strokeStyle = 'rgba(25,10,0,0.7)';
    g.lineWidth = 6;
    g.strokeRect(28, 20, 200, 90);
    g.strokeRect(28, 136, 200, 100);
    g.fillStyle = '#d8b040';
    g.beginPath();
    g.arc(210, 128, 8, 0, Math.PI * 2);
    g.fill();
  },
  gate(g, s) {
    g.clearRect(0, 0, SIZE, SIZE);
    g.fillStyle = '#16150f';
    for (let i = 0; i < 8; i++) g.fillRect(i * 32 + 12, 0, 8, SIZE);
    g.fillRect(0, 20, SIZE, 10);
    g.fillRect(0, 226, SIZE, 10);
    for (let i = 0; i < 8; i++) {
      g.beginPath();
      g.moveTo(i * 32 + 8, 20);
      g.lineTo(i * 32 + 16, 0);
      g.lineTo(i * 32 + 24, 20);
      g.fill();
    }
    void s;
  },
  stone(g, s) {
    stones(g, s, '#b0aa9a');
  },
  cloth(g, s) {
    fill(g, '#7a1c1c');
    grain(g, 0.25, s, 128);
  },
  bedsheet(g, s) {
    fill(g, '#e4dccb');
    g.fillStyle = '#b89a6a';
    g.fillRect(0, 0, SIZE, 40);
    grain(g, 0.08, s, 64);
  },
  metal(g, s) {
    fill(g, '#8a8c8e');
    grain(g, 0.2, s, 128);
  },
  ceramic(g, s) {
    fill(g, '#f2f2ee');
    grain(g, 0.05, s, 16);
  },
  paper(g, s) {
    fill(g, '#ece4cc');
    g.fillStyle = 'rgba(40,40,60,0.55)';
    for (let i = 0; i < 18; i++) g.fillRect(30, 40 + i * 11, 120 + ((i * 37) % 70), 3);
    grain(g, 0.1, s, 32);
  },
  leaves(g, s) {
    GENERATORS.hedge(g, s + 9);
  },
  bark(g, s) {
    fill(g, '#4a3a2a');
    g.strokeStyle = 'rgba(20,12,6,0.6)';
    const r = rng(s);
    for (let i = 0; i < 40; i++) {
      g.lineWidth = 2 + r() * 3;
      const x = r() * SIZE;
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x + (r() - 0.5) * 20, SIZE);
      g.stroke();
    }
    grain(g, 0.25, s, 64);
  },
  water(g, s) {
    fill(g, '#2a4a5a');
    grain(g, 0.35, s, 32);
  },
  stairstone(g, s) {
    stones(g, s, '#c0b8a8');
  },
  keyrack(g, s) {
    GENERATORS.wood(g, s);
    g.fillStyle = '#c8a040';
    for (let y = 0; y < 5; y++)
      for (let x = 0; x < 6; x++) {
        g.beginPath();
        g.arc(28 + x * 40, 34 + y * 46, 5, 0, Math.PI * 2);
        g.fill();
        if ((x * 7 + y * 3) % 4) g.fillRect(25 + x * 40, 40 + y * 46, 6, 18);
      }
  },
};

function tiles(g: CanvasRenderingContext2D, s: number, n: number, tile: string, grout: string, gw: number) {
  fill(g, grout);
  const r = rng(s);
  const t = SIZE / n;
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      g.fillStyle = tile;
      g.globalAlpha = 0.85 + r() * 0.15;
      g.fillRect(x * t + gw / 2, y * t + gw / 2, t - gw, t - gw);
    }
  g.globalAlpha = 1;
  grain(g, 0.1, s, 64);
}

function stones(g: CanvasRenderingContext2D, s: number, base: string) {
  fill(g, '#4a4640');
  const r = rng(s);
  const rows = 4;
  const rh = SIZE / rows;
  for (let y = 0; y < rows; y++) {
    let x = -(r() * 40);
    while (x < SIZE) {
      const w = 40 + r() * 50;
      g.fillStyle = base;
      g.globalAlpha = 0.7 + r() * 0.3;
      g.fillRect(x + 3, y * rh + 3, w - 6, rh - 6);
      x += w;
    }
  }
  g.globalAlpha = 1;
  grain(g, 0.3, s, 32);
}

/** Crude seam fix: copy each edge strip so features don't cut off hard. */
function wrapEdges(g: CanvasRenderingContext2D) {
  const strip = 6;
  const left = g.getImageData(0, 0, strip, SIZE);
  const top = g.getImageData(0, 0, SIZE, strip);
  g.globalAlpha = 0.5;
  g.putImageData(left, SIZE - strip, 0);
  g.putImageData(top, 0, SIZE - strip);
  g.globalAlpha = 1;
}

// ---------- paintings ------------------------------------------------------------
// Ten procedural oil paintings ('painting0'..'painting9'), drawn edge to edge
// (frames are modelled). Brushy texture comes from grain + dabs.

function dabs(g: CanvasRenderingContext2D, s: number, n: number, x0: number, y0: number, w: number, h: number, cols: string[], size = 6) {
  const r = rng(s);
  for (let i = 0; i < n; i++) {
    g.fillStyle = cols[Math.floor(r() * cols.length)];
    g.globalAlpha = 0.25 + r() * 0.4;
    g.beginPath();
    g.ellipse(x0 + r() * w, y0 + r() * h, size * (0.5 + r()), size * (0.3 + r() * 0.5), r() * Math.PI, 0, Math.PI * 2);
    g.fill();
  }
  g.globalAlpha = 1;
}

function vgrad(g: CanvasRenderingContext2D, y0: number, y1: number, stops: string[]) {
  const gr = g.createLinearGradient(0, y0, 0, y1);
  stops.forEach((c, i) => gr.addColorStop(i / (stops.length - 1), c));
  g.fillStyle = gr;
  g.fillRect(0, y0, SIZE, y1 - y0);
}

function varnish(g: CanvasRenderingContext2D, s: number) {
  // yellowed varnish + dark vignette, like an old oil painting
  const gr = g.createRadialGradient(128, 118, 40, 128, 128, 190);
  gr.addColorStop(0, 'rgba(255,220,140,0.05)');
  gr.addColorStop(1, 'rgba(30,15,0,0.55)');
  g.fillStyle = gr;
  g.fillRect(0, 0, SIZE, SIZE);
  grain(g, 0.22, s, 64);
}

function portrait(g: CanvasRenderingContext2D, s: number, o: { bg: string; coat: string; skin: string; hair: string; moustache?: boolean; woman?: boolean }) {
  vgrad(g, 0, SIZE, [o.bg, '#0c0806']);
  dabs(g, s, 60, 0, 0, SIZE, SIZE, [o.bg, '#1a120a'], 18);
  // shoulders
  g.fillStyle = o.coat;
  g.beginPath();
  g.moveTo(30, 256); g.quadraticCurveTo(50, 170, 128, 165); g.quadraticCurveTo(206, 170, 226, 256); g.fill();
  g.fillStyle = '#e8e0d0';
  g.beginPath(); g.moveTo(108, 175); g.lineTo(128, 215); g.lineTo(148, 175); g.fill();
  // neck + head
  g.fillStyle = o.skin;
  g.fillRect(114, 140, 28, 34);
  g.beginPath(); g.ellipse(128, 112, 34, 44, 0, 0, Math.PI * 2); g.fill();
  // hair
  g.fillStyle = o.hair;
  g.beginPath();
  if (o.woman) { g.ellipse(128, 100, 42, 48, 0, Math.PI, Math.PI * 2); g.fill(); g.fillRect(86, 96, 14, 70); g.fillRect(156, 96, 14, 70); }
  else { g.ellipse(128, 84, 35, 20, 0, Math.PI, Math.PI * 2); g.fill(); }
  // face
  g.fillStyle = '#20140c';
  g.fillRect(112, 106, 9, 4); g.fillRect(135, 106, 9, 4);
  g.fillStyle = 'rgba(80,30,20,0.6)';
  g.fillRect(120, 136, 16, 3);
  if (o.moustache) { g.fillStyle = o.hair; g.fillRect(112, 128, 32, 6); }
  g.fillStyle = 'rgba(255,230,200,0.25)';
  g.beginPath(); g.ellipse(116, 104, 10, 22, 0, 0, Math.PI * 2); g.fill();
}

Object.assign(GENERATORS, {
  // 0: Portrait of the founder
  painting0(g: CanvasRenderingContext2D, s: number) {
    portrait(g, s, { bg: '#3a2a18', coat: '#1a1a1e', skin: '#d8a888', hair: '#3a3a38', moustache: true });
    varnish(g, s);
  },
  // 1: Lady in green
  painting1(g: CanvasRenderingContext2D, s: number) {
    portrait(g, s, { bg: '#2a3a2a', coat: '#2a5a3a', skin: '#ecc8a8', hair: '#6a3a18', woman: true });
    g.fillStyle = '#e8e0f0';
    for (let i = 0; i < 7; i++) { g.beginPath(); g.arc(108 + i * 7, 178 + Math.sin(i / 6 * Math.PI) * 10, 3, 0, 7); g.fill(); }
    varnish(g, s);
  },
  // 2: Landscape with hills
  painting2(g: CanvasRenderingContext2D, s: number) {
    vgrad(g, 0, 150, ['#6a8ab0', '#d8c8a0']);
    dabs(g, s, 40, 0, 10, SIZE, 90, ['#ffffff', '#c8d0d8'], 16);
    g.fillStyle = '#4a6a3a';
    g.beginPath(); g.moveTo(0, 150); g.quadraticCurveTo(80, 100, 160, 140); g.quadraticCurveTo(210, 120, 256, 135); g.lineTo(256, 256); g.lineTo(0, 256); g.fill();
    g.fillStyle = '#6a7a3a';
    g.beginPath(); g.moveTo(0, 190); g.quadraticCurveTo(120, 150, 256, 200); g.lineTo(256, 256); g.lineTo(0, 256); g.fill();
    dabs(g, s + 1, 80, 0, 140, SIZE, 116, ['#3a5a2a', '#7a8a4a', '#2a3a1a'], 8);
    for (const [x, y] of [[40, 160], [190, 150], [215, 158]]) {
      g.fillStyle = '#3a2a1a'; g.fillRect(x - 2, y, 4, 22);
      g.fillStyle = '#2a4a22'; g.beginPath(); g.arc(x, y - 4, 13, 0, 7); g.fill();
    }
    varnish(g, s);
  },
  // 3: Stormy seascape with a ship
  painting3(g: CanvasRenderingContext2D, s: number) {
    vgrad(g, 0, 140, ['#2a3038', '#8a8070']);
    dabs(g, s, 70, 0, 0, SIZE, 130, ['#4a4a50', '#a09880', '#202428'], 20);
    vgrad(g, 140, 256, ['#3a5058', '#102028']);
    dabs(g, s + 2, 120, 0, 140, SIZE, 116, ['#e0e8e8', '#2a4048', '#5a7078'], 7);
    g.fillStyle = '#2a1a10';
    g.beginPath(); g.moveTo(90, 150); g.lineTo(170, 150); g.lineTo(158, 166); g.lineTo(100, 166); g.fill();
    g.fillRect(128, 80, 3, 72);
    g.fillStyle = '#d8d0b8';
    g.beginPath(); g.moveTo(131, 84); g.lineTo(160, 140); g.lineTo(131, 140); g.fill();
    g.beginPath(); g.moveTo(127, 90); g.lineTo(104, 140); g.lineTo(127, 140); g.fill();
    varnish(g, s);
  },
  // 4: The Ashgrove Hotel itself
  painting4(g: CanvasRenderingContext2D, s: number) {
    vgrad(g, 0, 160, ['#3a3050', '#c08060']);
    g.fillStyle = '#4a6a3a'; g.fillRect(0, 170, SIZE, 86);
    dabs(g, s, 60, 0, 170, SIZE, 86, ['#3a5a2a', '#5a7a3a'], 8);
    g.fillStyle = '#8a7a68'; g.fillRect(40, 90, 176, 84);
    g.fillStyle = '#5a3a30'; g.beginPath(); g.moveTo(32, 92); g.lineTo(128, 60); g.lineTo(224, 92); g.fill();
    for (let r = 0; r < 2; r++) for (let c = 0; c < 8; c++) {
      g.fillStyle = (r + c) % 5 === 3 ? '#f0c060' : '#202830';
      g.fillRect(52 + c * 20, 104 + r * 34, 10, 18);
    }
    g.fillStyle = '#2a1a10'; g.fillRect(120, 150, 16, 24);
    g.fillStyle = '#c0a888'; g.fillRect(122, 174, 12, 82);
    varnish(g, s);
  },
  // 5: The hedge maze from above
  painting5(g: CanvasRenderingContext2D, s: number) {
    fill(g, '#b8a878');
    const r = rng(s), n = 11, cs = SIZE / n;
    g.fillStyle = '#2a4a22';
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const edge = x === 0 || y === 0 || x === n - 1 || y === n - 1;
      const pillar = x % 2 === 0 && y % 2 === 0;
      if ((edge && !(x === 5 && y === n - 1)) || pillar || ((x % 2 === 0) !== (y % 2 === 0) && r() < 0.55))
        g.fillRect(x * cs + 1, y * cs + 1, cs - 2, cs - 2);
    }
    g.fillStyle = '#d8d0c0'; g.beginPath(); g.arc(128, 128, 8, 0, 7); g.fill();
    dabs(g, s, 100, 0, 0, SIZE, SIZE, ['#3a5a2a', '#1a3a1a'], 4);
    varnish(g, s);
  },
  // 6: Still life with fruit
  painting6(g: CanvasRenderingContext2D, s: number) {
    vgrad(g, 0, 170, ['#2a1a10', '#4a3018']);
    g.fillStyle = '#6a3a1a'; g.fillRect(0, 170, SIZE, 86);
    g.fillStyle = '#c8c0b0'; g.beginPath(); g.ellipse(128, 176, 70, 16, 0, 0, 7); g.fill();
    const fruit: [number, number, number, string][] = [[100, 158, 20, '#b02020'], [140, 152, 24, '#d0a020'], [168, 164, 16, '#6a1a40'], [120, 140, 17, '#5a8a2a'], [150, 132, 14, '#d06a1a']];
    for (const [x, y, rr, c] of fruit) {
      g.fillStyle = c; g.beginPath(); g.arc(x, y, rr, 0, 7); g.fill();
      g.fillStyle = 'rgba(255,255,255,0.3)'; g.beginPath(); g.arc(x - rr / 3, y - rr / 3, rr / 4, 0, 7); g.fill();
    }
    dabs(g, s, 40, 0, 0, SIZE, 160, ['#3a2410', '#1a1008'], 18);
    varnish(g, s);
  },
  // 7: 1970s abstract (orange and brown circles)
  painting7(g: CanvasRenderingContext2D, s: number) {
    fill(g, '#e8dcc0');
    const cols = ['#d86a1a', '#8a4a1a', '#e8a830', '#5a3a1a', '#b84a20'];
    for (let i = 0; i < 6; i++) {
      const x = 40 + (i % 3) * 88, y = 70 + Math.floor(i / 3) * 116;
      for (let k = 4; k > 0; k--) {
        g.fillStyle = cols[(i + k) % cols.length];
        g.beginPath(); g.arc(x, y, k * 11, 0, 7); g.fill();
      }
    }
    g.fillStyle = '#5a3a1a'; g.fillRect(0, 124, SIZE, 8);
    grain(g, 0.1, s, 64);
  },
  // 8: Stag in the glen
  painting8(g: CanvasRenderingContext2D, s: number) {
    vgrad(g, 0, 140, ['#8a98a8', '#e0c898']);
    g.fillStyle = '#5a6a78'; g.beginPath(); g.moveTo(0, 130); g.lineTo(70, 60); g.lineTo(140, 125); g.lineTo(200, 80); g.lineTo(256, 130); g.fill();
    g.fillStyle = '#6a5a3a'; g.fillRect(0, 130, SIZE, 126);
    dabs(g, s, 90, 0, 130, SIZE, 126, ['#8a6a3a', '#4a3a22', '#9a8a5a'], 9);
    g.fillStyle = '#4a2a14';
    g.fillRect(100, 150, 60, 26);
    for (const x of [104, 116, 144, 154]) g.fillRect(x, 174, 5, 32);
    g.fillRect(150, 124, 10, 30); g.fillRect(150, 118, 22, 14);
    g.strokeStyle = '#3a2210'; g.lineWidth = 3;
    g.beginPath(); g.moveTo(154, 118); g.lineTo(144, 92); g.moveTo(147, 100); g.lineTo(136, 98); g.moveTo(162, 118); g.lineTo(172, 92); g.moveTo(169, 100); g.lineTo(182, 96); g.stroke();
    varnish(g, s);
  },
  // 9: A distinguished pigeon (Wilbur would not approve)
  painting9(g: CanvasRenderingContext2D, s: number) {
    vgrad(g, 0, SIZE, ['#5a4a3a', '#1a120a']);
    g.fillStyle = '#7a7a84'; g.beginPath(); g.ellipse(128, 160, 62, 48, -0.2, 0, 7); g.fill();
    g.fillStyle = '#5a5a66'; g.beginPath(); g.ellipse(150, 168, 50, 28, -0.3, 0, 7); g.fill();
    g.fillStyle = '#6a8a7a'; g.beginPath(); g.ellipse(100, 120, 26, 30, 0, 0, 7); g.fill();
    g.fillStyle = '#8a8a94'; g.beginPath(); g.arc(96, 86, 24, 0, 7); g.fill();
    g.fillStyle = '#e8a020'; g.beginPath(); g.arc(88, 82, 5, 0, 7); g.fill();
    g.fillStyle = '#000'; g.beginPath(); g.arc(88, 82, 2, 0, 7); g.fill();
    g.fillStyle = '#d0c0b0'; g.beginPath(); g.moveTo(74, 90); g.lineTo(60, 96); g.lineTo(74, 96); g.fill();
    g.fillStyle = '#c05050'; g.fillRect(108, 205, 4, 22); g.fillRect(140, 205, 4, 22);
    g.fillStyle = '#1a1a1a'; g.fillRect(70, 52, 52, 8); g.fillRect(80, 24, 32, 30); // top hat
    varnish(g, s);
  },
});

// ---------- registry -------------------------------------------------------------

/** Metres covered by one texture repeat. 'cell' = mapped 0..1 per cell face (windows). */
export const TEXTURE_SCALE: Record<string, number | 'cell'> = {
  plaster: 2,
  wallpaper: 1.5,
  panelling: 2,
  walltile: 1.2,
  kitchenwall: 1.2,
  facade: 2.5,
  window: 'cell',
  brick: 2,
  hedge: 1.6,
  lowwall: 1.5,
  carpet: 2,
  carpetred: 2,
  marble: 1.2,
  floortile: 1,
  parquet: 1.5,
  grass: 3,
  gravel: 2,
  tarmac: 3,
  paving: 1.5,
  lino: 1.2,
  flatroof: 3,
  ceilplaster: 2,
  ceiltile: 1.2,
  ceilornate: 2,
  ceilwood: 2,
};

const cache = new Map<string, THREE.Texture>();
let overrideList: Set<string> | null = null;

/**
 * Optional manifest of image overrides: public/textures/overrides.json = ["brick", "carpet", ...].
 * Listing them avoids 404 probing for every texture.
 */
export async function loadOverrideManifest(): Promise<void> {
  try {
    const res = await fetch('textures/overrides.json');
    if (res.ok && (res.headers.get('content-type') ?? '').includes('json')) {
      overrideList = new Set(await res.json());
    } else overrideList = new Set();
  } catch {
    overrideList = new Set();
  }
}

export function getTexture(key: string): THREE.Texture {
  let tex = cache.get(key);
  if (tex) return tex;
  const { c, g } = canvas();
  const gen = GENERATORS[key] ?? GENERATORS.plaster;
  gen(g, hashSeed(key));
  tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.anisotropy = 1;
  cache.set(key, tex);

  if (overrideList?.has(key)) {
    const loaded = tex;
    new THREE.TextureLoader().load(`textures/${key}.png`, (img) => {
      loaded.image = img.image;
      loaded.needsUpdate = true;
    });
  }
  return tex;
}

/** Gradient sky texture used on the sky dome. */
export function skyTexture(kind: 'afternoon' | 'dusk' | 'night'): THREE.Texture {
  const { c, g } = canvas(512, 256);
  const grad = g.createLinearGradient(0, 0, 0, 256);
  if (kind === 'afternoon') {
    grad.addColorStop(0, '#3a6aa8');
    grad.addColorStop(0.55, '#9ab8d0');
    grad.addColorStop(0.7, '#d8d0b8');
    grad.addColorStop(1, '#8a8a7a');
  } else if (kind === 'dusk') {
    grad.addColorStop(0, '#1c2244');
    grad.addColorStop(0.35, '#4a3a5a');
    grad.addColorStop(0.58, '#c8704a');
    grad.addColorStop(0.68, '#e8a860');
    grad.addColorStop(1, '#3a2a28');
  } else {
    grad.addColorStop(0, '#04060e');
    grad.addColorStop(0.6, '#101828');
    grad.addColorStop(1, '#080808');
  }
  g.fillStyle = grad;
  g.fillRect(0, 0, 512, 256);
  // Clouds
  const n = fbm(1234, 4, 5);
  const img = g.getImageData(0, 0, 512, 256);
  for (let y = 0; y < 150; y++)
    for (let x = 0; x < 512; x++) {
      const v = n((x * SIZE) / 512, (y * 2 * SIZE) / 256 / 1.5);
      const cloud = Math.max(0, v - 0.52) * 3 * (1 - y / 150);
      const i = (y * 512 + x) * 4;
      const tint = kind === 'dusk' ? [240, 170, 140] : kind === 'night' ? [40, 44, 60] : [240, 240, 245];
      for (let k = 0; k < 3; k++) img.data[i + k] = img.data[i + k] * (1 - cloud) + tint[k] * cloud;
    }
  if (kind === 'night') {
    const r = rng(77);
    for (let i = 0; i < 300; i++) {
      const x = Math.floor(r() * 512), y = Math.floor(r() * 140);
      const k = (y * 512 + x) * 4;
      img.data[k] = img.data[k + 1] = img.data[k + 2] = 180 + r() * 75;
    }
  }
  g.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  return tex;
}
