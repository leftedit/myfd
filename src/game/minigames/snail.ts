// ESCARGOT ESCAPE — an 8-bit maze mini-game, an affectionate homage to the little maze
// games that hid inside 1980s consoles. Boots like a console with no cartridge in it, then
// drops you into the built-in game. Original mazes (fixed seeds), art, sounds and music.
//
// Guide the green snail through the maze to the flag before the time runs out.
// Five rounds, less time each round. Arrows / WASD to crawl, Esc to quit.

const W = 256, H = 192;
const CS = 8; // cell size in pixels
const MCW = 30, MCH = 15; // maze size in cells (fills the screen, like the old built-in games)
const MX = 8, MY = 56; // maze origin on screen
const SPEED = 7; // cells per second

interface Round {
  slack: number; // time allowed = shortest path / speed * slack
  seed: number;
}

const ROUNDS: Round[] = [
  { slack: 2.5, seed: 11 },
  { slack: 2.1, seed: 23 },
  { slack: 1.85, seed: 37 },
  { slack: 1.65, seed: 41 },
  { slack: 1.5, seed: 59 },
];

// Harsh 8-bit palette
const C = {
  screen: '#000000',
  maze: '#0028e8',
  line: '#ffffff',
  text: '#fcfcfc',
  yellow: '#fcfc00',
  red: '#fc2000',
  slime: '#4c70ff',
  body: '#00d000',
  bodyDark: '#006c00',
  shell: '#fc00c8',
  shell2: '#fcfc00',
  shell3: '#00fcfc',
  logo: '#0030ff',
  logoHi: '#4c80ff',
};

// ------------------------------------------------------------------ 5x7 pixel font
const FONT: Record<string, string> = {
  A: '01110100011000111111100011000110001', B: '11110100011000111110100011000111110',
  C: '01110100011000010000100001000101110', D: '11110100011000110001100011000111110',
  E: '11111100001000011110100001000011111', F: '11111100001000011110100001000010000',
  G: '01110100011000010111100011000101111', H: '10001100011000111111100011000110001',
  I: '01110001000010000100001000010001110', J: '00111000100001000010000101001001100',
  K: '10001100101010011000101001001010001', L: '10000100001000010000100001000011111',
  M: '10001110111010110101100011000110001', N: '10001100011100110101100111000110001',
  O: '01110100011000110001100011000101110', P: '11110100011000111110100001000010000',
  Q: '01110100011000110001101011001001101', R: '11110100011000111110101001001010001',
  S: '01111100001000001110000010000111110', T: '11111001000010000100001000010000100',
  U: '10001100011000110001100011000101110', V: '10001100011000110001100010101000100',
  W: '10001100011000110101101011010101010', X: '10001100010101000100010101000110001',
  Y: '10001100010101000100001000010000100', Z: '11111000010001000100010001000011111',
  '0': '01110100011001110101110011000101110', '1': '00100011000010000100001000010001110',
  '2': '01110100010000100010001000100011111', '3': '11111000100010000010000011000101110',
  '4': '00010001100101010010111110001000010', '5': '11111100001111000001000011000101110',
  '6': '00110010001000011110100011000101110', '7': '11111000010001000100010000100001000',
  '8': '01110100011000101110100011000101110', '9': '01110100011000101111000010001001100',
  '!': '00100001000010000100001000000000100', '?': '01110100010000100010001000000000100',
  '.': '00000000000000000000000000110001100', ':': '00000011000110000000011000110000000',
  '-': '00000000000000011111000000000000000', "'": '00100001000100000000000000000000000',
  '/': '00001000100001000100010000100010000', ',': '00000000000000000000011000010001000',
  '>': '01000001000001000001000100010001000', ' ': '00000000000000000000000000000000000',
};

function text(g: CanvasRenderingContext2D, s: string, x: number, y: number, col: string, scale = 1, center = false) {
  s = s.toUpperCase();
  if (center) x = Math.round(x - (s.length * 6 * scale - scale) / 2);
  g.fillStyle = col;
  for (let i = 0; i < s.length; i++) {
    const f = FONT[s[i]] ?? FONT['?'];
    for (let r = 0; r < 7; r++)
      for (let c = 0; c < 5; c++) if (f[r * 5 + c] === '1') g.fillRect(x + (i * 6 + c) * scale, y + r * scale, scale, scale);
  }
}


// ------------------------------------------------------------------ maze (cells with thin walls)
function rng(seed: number) {
  let s = seed * 9301 + 49297;
  return () => {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    return s / 0x7fffffff;
  };
}

interface Maze {
  right: Uint8Array; // wall between (x,y) and (x+1,y)
  down: Uint8Array; // wall between (x,y) and (x,y+1)
  sx: number;
  sy: number;
  gx: number;
  gy: number;
}

/** A perfect maze (recursive backtracker). Start bottom-left, goal somewhere on the right edge. */
function makeMaze(seed: number): Maze {
  const rand = rng(seed);
  const right = new Uint8Array(MCW * MCH).fill(1);
  const down = new Uint8Array(MCW * MCH).fill(1);
  const seen = new Uint8Array(MCW * MCH);
  const sx = 0, sy = MCH - 1;
  const stack: [number, number][] = [[sx, sy]];
  seen[sy * MCW + sx] = 1;
  while (stack.length) {
    const [cx, cy] = stack[stack.length - 1];
    const opts = ([[1, 0], [-1, 0], [0, 1], [0, -1]] as const).filter(([dx, dy]) => {
      const nx = cx + dx, ny = cy + dy;
      return nx >= 0 && ny >= 0 && nx < MCW && ny < MCH && !seen[ny * MCW + nx];
    });
    if (!opts.length) {
      stack.pop();
      continue;
    }
    const [dx, dy] = opts[Math.floor(rand() * opts.length)];
    const nx = cx + dx, ny = cy + dy;
    if (dx === 1) right[cy * MCW + cx] = 0;
    else if (dx === -1) right[cy * MCW + nx] = 0;
    else if (dy === 1) down[cy * MCW + cx] = 0;
    else down[ny * MCW + cx] = 0;
    seen[ny * MCW + nx] = 1;
    stack.push([nx, ny]);
  }
  const gy = Math.floor(rand() * Math.ceil(MCH / 2)); // upper half of the right edge
  return { right, down, sx, sy, gx: MCW - 1, gy };
}

function canMove(m: Maze, x: number, y: number, dx: number, dy: number): boolean {
  const nx = x + dx, ny = y + dy;
  if (nx < 0 || ny < 0 || nx >= MCW || ny >= MCH) return false;
  if (dx === 1) return !m.right[y * MCW + x];
  if (dx === -1) return !m.right[y * MCW + nx];
  if (dy === 1) return !m.down[y * MCW + x];
  return !m.down[ny * MCW + x];
}

function shortestPath(m: Maze): number {
  const dist = new Int16Array(MCW * MCH).fill(-1);
  dist[m.sy * MCW + m.sx] = 0;
  const q = [[m.sx, m.sy]];
  while (q.length) {
    const [x, y] = q.shift()!;
    const d = dist[y * MCW + x];
    if (x === m.gx && y === m.gy) return d;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      if (!canMove(m, x, y, dx, dy)) continue;
      const k = (y + dy) * MCW + x + dx;
      if (dist[k] >= 0) continue;
      dist[k] = d + 1;
      q.push([x + dx, y + dy]);
    }
  }
  return MCW * MCH;
}

// ------------------------------------------------------------------ sound (original chip tunes)
class Chip {
  constructor(private ctx: BaseAudioContext | null, private dest: AudioNode | null) {}
  tone(f: number, start: number, dur: number, type: OscillatorType = 'square', vol = 0.06) {
    const ctx = this.ctx, dest = this.dest;
    if (!ctx || !dest || f <= 0) return;
    const t = ctx.currentTime + start;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.value = f;
    g.gain.setValueAtTime(vol, t);
    g.gain.setValueAtTime(vol, t + dur * 0.7);
    g.gain.linearRampToValueAtTime(0, t + dur);
    o.connect(g).connect(dest);
    o.start(t);
    o.stop(t + dur + 0.02);
  }
  seq(notes: [number, number][], step: number, type: OscillatorType = 'square', vol = 0.06) {
    let t = 0;
    for (const [n, len] of notes) {
      if (n) this.tone(440 * Math.pow(2, (n - 69) / 12), t, step * len * 0.95, type, vol);
      t += step * len;
    }
    return t;
  }
  get now() {
    return this.ctx?.currentTime ?? performance.now() / 1000;
  }
}

const JINGLE_START: [number, number][] = [[72, 1], [76, 1], [79, 1], [84, 2], [79, 1], [84, 3]];
const JINGLE_CLEAR: [number, number][] = [[79, 1], [83, 1], [86, 1], [91, 1], [0, 1], [86, 1], [91, 4]];
const JINGLE_TIMEUP: [number, number][] = [[72, 2], [71, 2], [70, 2], [69, 2], [68, 6]];
const JINGLE_WIN: [number, number][] = [[72, 1], [72, 1], [72, 1], [76, 3], [74, 1], [76, 1], [79, 1], [84, 6], [0, 1], [79, 1], [84, 8]];
// Looping crawl music: an original bouncy bass + lead in C
const LOOP_BASS = [48, 0, 55, 0, 52, 0, 55, 0, 53, 0, 57, 0, 55, 0, 59, 0];
const LOOP_LEAD = [72, 0, 74, 76, 0, 79, 76, 74, 72, 0, 77, 76, 74, 0, 71, 0, 72, 0, 74, 76, 0, 79, 81, 79, 77, 76, 74, 0, 72, 0, 0, 0];

const JINGLE_BOOT: [number, number][] = [[64, 1], [71, 1], [76, 1], [83, 5]];

// Snail sprite, facing right. m/y/c shell, k eye, g/G body, D shadow.
const SNAIL = [
  '..mmm..k.',
  '.myyym.g.',
  '.mycym.g.',
  '.myyym.g.',
  '..mmm.ggg',
  'GGGGGGGGG',
  '.DDDDDDD.',
];
const SNAIL_COL: Record<string, string> = { m: C.shell, y: C.shell2, c: C.shell3, k: '#000000', g: C.body, G: C.body, D: C.bodyDark };

// ------------------------------------------------------------------ the game
type State = 'boot' | 'ready' | 'intro' | 'play' | 'clear' | 'timeup' | 'win';

export interface SnailOptions {
  audio: { ctx: BaseAudioContext; dest: AudioNode } | null;
  /** Called when the player leaves. completed = all five rounds were cleared at least once this session. */
  onExit(result: { completed: boolean }): void;
  /** Called the moment round 5 is cleared; return true if this awarded a new golden ticket. */
  onComplete(): boolean;
}

export class SnailGame {
  private root: HTMLDivElement;
  private cv: HTMLCanvasElement;
  private g: CanvasRenderingContext2D;
  private chip: Chip;
  private state: State = 'boot';
  private stateT = 0;
  private round = 0;
  private maze!: Maze;
  private sx = 0; // snail cell position (float while moving)
  private sy = 0;
  private tx = 0; // target cell
  private ty = 0;
  private dir: [number, number] = [1, 0];
  private facing = 1;
  private want: [number, number] | null = null;
  private held = new Set<string>();
  private slime = new Set<number>();
  private timeLeft = 0;
  private timeMax = 1;
  private score = 0;
  private menu = 0;
  private completed = false;
  private wonTicket = false;
  private raf = 0;
  private last = performance.now();
  private crawl = 0;
  private loopT = 0;
  private loopStep = 0;
  private lastTick = -1;
  private booted = false;
  private onKeyDown = (e: KeyboardEvent) => this.keyDown(e);
  private onKeyUp = (e: KeyboardEvent) => this.held.delete(e.code);

  constructor(host: HTMLElement, private opts: SnailOptions) {
    this.chip = new Chip(opts.audio?.ctx ?? null, opts.audio?.dest ?? null);
    this.root = document.createElement('div');
    this.root.className = 'minigame snail';
    this.root.innerHTML = `<div class="mg-bezel"><canvas width="${W}" height="${H}"></canvas>
      <div class="mg-label">ARROWS / WASD crawl &nbsp;·&nbsp; ENTER start &nbsp;·&nbsp; ESC quit</div></div>`;
    host.appendChild(this.root);
    this.cv = this.root.querySelector('canvas')!;
    this.g = this.cv.getContext('2d')!;
    this.fit();
    this.setupRound(0);
    this.setState('boot');
    window.addEventListener('resize', this.fitBound);
    window.addEventListener('keydown', this.onKeyDown, true);
    window.addEventListener('keyup', this.onKeyUp, true);
    this.raf = requestAnimationFrame(this.frame);
  }

  private fitBound = () => this.fit();
  private fit() {
    const s = Math.max(1, Math.floor(Math.min((window.innerWidth - 60) / W, (window.innerHeight - 110) / H)));
    this.cv.style.width = `${W * s}px`;
    this.cv.style.height = `${H * s}px`;
  }

  close() {
    cancelAnimationFrame(this.raf);
    window.removeEventListener('keydown', this.onKeyDown, true);
    window.removeEventListener('keyup', this.onKeyUp, true);
    window.removeEventListener('resize', this.fitBound);
    this.root.remove();
  }

  private exit() {
    this.close();
    this.opts.onExit({ completed: this.completed });
  }

  // ---------------------------------------------------------------- input
  private keyDown(e: KeyboardEvent) {
    e.stopPropagation();
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Tab'].includes(e.code)) e.preventDefault();
    this.held.add(e.code);
    if (e.repeat) return;
    if (e.code === 'Escape') return this.exit();
    const ok = e.code === 'Enter' || e.code === 'Space' || e.code === 'KeyE';
    const up = e.code === 'ArrowUp' || e.code === 'KeyW', down = e.code === 'ArrowDown' || e.code === 'KeyS';
    switch (this.state) {
      case 'boot':
        if (ok) this.setState('ready');
        break;
      case 'ready':
        if (ok) this.beginRound();
        break;
      case 'timeup':
      case 'win':
        if (up || down) {
          this.menu = 1 - this.menu;
          this.chip.tone(880, 0, 0.04);
        } else if (ok || e.code === 'Digit1' || e.code === 'Digit2') {
          const choice = e.code === 'Digit1' ? 0 : e.code === 'Digit2' ? 1 : this.menu;
          if (choice === 1) return this.exit();
          this.setupRound(this.state === 'win' ? 0 : this.round);
          this.beginRound();
        }
        break;
      case 'intro':
      case 'play': {
        const d = this.dirFor(e.code);
        if (d) this.want = d;
        break;
      }
    }
  }

  private dirFor(code: string): [number, number] | null {
    if (code === 'ArrowUp' || code === 'KeyW') return [0, -1];
    if (code === 'ArrowDown' || code === 'KeyS') return [0, 1];
    if (code === 'ArrowLeft' || code === 'KeyA') return [-1, 0];
    if (code === 'ArrowRight' || code === 'KeyD') return [1, 0];
    return null;
  }

  private heldDir(): [number, number] | null {
    for (const code of [...this.held].reverse()) {
      const d = this.dirFor(code);
      if (d) return d;
    }
    return null;
  }

  // ---------------------------------------------------------------- flow
  private setupRound(i: number) {
    this.round = i;
    if (i === 0) this.score = 0;
    this.maze = makeMaze(ROUNDS[i].seed);
    this.sx = this.tx = this.maze.sx;
    this.sy = this.ty = this.maze.sy;
    this.dir = [1, 0];
    this.facing = 1;
    this.want = null;
    this.slime.clear();
    this.timeMax = this.timeLeft = Math.ceil((shortestPath(this.maze) / SPEED) * ROUNDS[i].slack) + 3;
    this.lastTick = -1;
  }

  private beginRound() {
    this.setState('intro');
    this.chip.seq(JINGLE_START, 0.11);
  }

  private setState(s: State) {
    this.state = s;
    this.stateT = 0;
    this.menu = 0;
  }

  // ---------------------------------------------------------------- update
  private frame = (now: number) => {
    this.raf = requestAnimationFrame(this.frame);
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    this.stateT += dt;
    this.update(dt);
    this.draw();
  };

  private update(dt: number) {
    if (this.state === 'boot') {
      if (!this.booted && this.stateT > 0.35) {
        this.booted = true;
        this.chip.seq(JINGLE_BOOT, 0.12, 'triangle', 0.12);
      }
      if (this.stateT > 3.4) this.setState('ready');
      return;
    }
    if (this.state === 'intro' && this.stateT > 1.4) this.setState('play');
    if (this.state === 'clear' && this.stateT > 2.6) {
      if (this.round + 1 < ROUNDS.length) {
        this.setupRound(this.round + 1);
        this.beginRound();
      } else {
        this.completed = true;
        this.wonTicket = this.opts.onComplete();
        this.setState('win');
        this.chip.seq(JINGLE_WIN, 0.1);
      }
    }
    if (this.state !== 'play') return;

    // music loop
    this.loopT -= dt;
    if (this.loopT <= 0) {
      const step = 0.14;
      const b = LOOP_BASS[this.loopStep % LOOP_BASS.length];
      const l = LOOP_LEAD[this.loopStep % LOOP_LEAD.length];
      if (b) this.chip.tone(440 * Math.pow(2, (b - 69) / 12), 0, step * 0.9, 'triangle', 0.09);
      if (l) this.chip.tone(440 * Math.pow(2, (l - 69) / 12), 0, step * 0.8, 'square', 0.025);
      this.loopStep++;
      this.loopT += step;
    }

    // timer
    this.timeLeft -= dt;
    const secs = Math.ceil(this.timeLeft);
    if (secs <= 8 && secs !== this.lastTick && secs >= 0) {
      this.lastTick = secs;
      this.chip.tone(1760, 0, 0.03, 'square', 0.04);
    }
    if (this.timeLeft <= 0) {
      this.timeLeft = 0;
      this.setState('timeup');
      this.chip.seq(JINGLE_TIMEUP, 0.12);
      return;
    }

    // crawl between cell centres; pick a new direction at each centre
    const m = this.maze;
    if (this.sx === this.tx && this.sy === this.ty) {
      const held = this.heldDir();
      const want = held ?? this.want;
      let go: [number, number] | null = null;
      if (want && canMove(m, this.tx, this.ty, want[0], want[1])) go = want;
      else if (held && canMove(m, this.tx, this.ty, this.dir[0], this.dir[1])) go = this.dir;
      if (go) {
        this.dir = go;
        if (go[0]) this.facing = go[0];
        this.tx += go[0];
        this.ty += go[1];
        this.want = null;
      }
    }
    if (this.sx !== this.tx || this.sy !== this.ty) {
      const step = SPEED * dt;
      const dx = this.tx - this.sx, dy = this.ty - this.sy;
      const d = Math.hypot(dx, dy);
      if (d <= step) {
        this.sx = this.tx;
        this.sy = this.ty;
        this.slime.add(this.ty * MCW + this.tx);
        this.chip.tone(this.crawl++ % 2 ? 196 : 220, 0, 0.025, 'triangle', 0.05);
        if (this.tx === m.gx && this.ty === m.gy) {
          const bonus = Math.ceil(this.timeLeft) * 10 * (this.round + 1);
          this.score += 100 * (this.round + 1) + bonus;
          this.setState('clear');
          this.chip.seq(JINGLE_CLEAR, 0.09);
        }
      } else {
        this.sx += (dx / d) * step;
        this.sy += (dy / d) * step;
      }
    }
  }

  // ---------------------------------------------------------------- drawing
  private draw() {
    const g = this.g;
    g.imageSmoothingEnabled = false;
    g.fillStyle = C.screen;
    g.fillRect(0, 0, W, H);
    if (this.state === 'boot') return this.drawBoot();
    this.drawTop();
    this.drawMaze();
    const cx = W / 2;
    if (this.state === 'clear') {
      this.panel(cx - 74, 86, 148, 40);
      text(g, 'ROUND CLEAR!', cx, 92, C.yellow, 2, true);
      text(g, `TIME BONUS ${Math.ceil(this.timeLeft) * 10 * (this.round + 1)}`, cx, 112, C.text, 1, true);
    } else if (this.state === 'timeup') {
      this.panel(cx - 74, 76, 148, 60);
      text(g, 'TIME UP!', cx, 82, C.red, 2, true);
      text(g, 'THE SNAIL HAS GIVEN UP.', cx, 100, C.text, 1, true);
      this.menuItems(cx, 114, [`RETRY ROUND ${this.round + 1}`, 'QUIT']);
    } else if (this.state === 'win') {
      this.panel(cx - 100, 62, 200, 108);
      text(g, 'ALL 5 ROUNDS', cx, 68, C.yellow, 2, true);
      text(g, 'CLEARED!', cx, 86, C.yellow, 2, true);
      text(g, `SCORE ${this.score}`, cx, 104, C.text, 1, true);
      if (this.wonTicket) {
        const blink = Math.floor(this.stateT * 3) % 2 === 0;
        this.drawTicket(cx - 18, 114, blink);
        text(g, 'YOU WIN ONE GOLDEN TICKET!', cx, 134, blink ? C.yellow : C.text, 1, true);
      } else text(g, 'A TRUE SNAIL MASTER.', cx, 124, C.text, 1, true);
      this.menuItems(cx, 148, ['PLAY AGAIN', 'QUIT']);
    }
  }

  /** The black area above the maze: console messages, round and time. */
  private drawTop() {
    const g = this.g;
    text(g, 'NO CARTRIDGE INSERTED.', 8, 8, C.text);
    text(g, 'SNAIL SYSTEM BUILT-IN GAME', 8, 18, C.text);
    text(g, 'ESCARGOT ESCAPE', 8, 28, C.text);
    const blink = Math.floor(this.stateT * 2.5) % 2 === 0;
    if (this.state === 'ready' && blink) text(g, 'PRESS ENTER', 248 - 66, 28, C.yellow);
    if (this.state === 'intro') text(g, `ROUND ${this.round + 1}. GO!`, 248 - 72, 28, C.yellow);
    // round and time
    text(g, 'ROUND', 96, 42, C.text);
    text(g, String(this.round + 1), 132, 42, C.yellow);
    const secs = Math.ceil(this.timeLeft);
    const low = secs <= 8 && this.state === 'play' && Math.floor(this.stateT * 6) % 2 === 0;
    text(g, 'TIME', 168, 42, C.text);
    text(g, String(secs).padStart(3, ' '), 198, 42, low ? C.red : C.yellow);
  }

  private drawMaze() {
    const g = this.g, m = this.maze;
    const w = MCW * CS, h = MCH * CS;
    g.fillStyle = C.maze;
    g.fillRect(0, MY - 2, W, h + 4); // blue band, edge to edge
    // slime trail
    g.fillStyle = C.slime;
    for (const k of this.slime) {
      const x = k % MCW, y = Math.floor(k / MCW);
      g.fillRect(MX + x * CS + 3, MY + y * CS + 3, 2, 2);
    }
    // thin walls
    g.fillStyle = C.line;
    g.fillRect(MX, MY, w + 1, 1);
    g.fillRect(MX, MY + h, w + 1, 1);
    g.fillRect(MX, MY, 1, h + 1);
    g.fillRect(MX + w, MY, 1, h + 1);
    for (let y = 0; y < MCH; y++)
      for (let x = 0; x < MCW; x++) {
        const px = MX + x * CS, py = MY + y * CS;
        if (x < MCW - 1 && m.right[y * MCW + x]) g.fillRect(px + CS, py, 1, CS + 1);
        if (y < MCH - 1 && m.down[y * MCW + x]) g.fillRect(px, py + CS, CS + 1, 1);
      }
    // goal: a little chequered flag
    const fx = MX + m.gx * CS, fy = MY + m.gy * CS;
    const flash = Math.floor(this.stateT * 4) % 2 === 0;
    g.fillStyle = C.text;
    g.fillRect(fx + 2, fy + 1, 1, 6);
    for (let i = 0; i < 4; i++)
      for (let j = 0; j < 3; j++) {
        g.fillStyle = (i + j) % 2 ? (flash ? C.red : C.yellow) : flash ? C.yellow : C.red;
        g.fillRect(fx + 3 + i, fy + 1 + j, 1, 1);
      }
    // the snail
    this.drawSnail(MX + this.sx * CS + CS / 2, MY + this.sy * CS + CS / 2, this.facing, 1);
  }

  /** Pixel snail centred at (cx, cy). */
  private drawSnail(cx: number, cy: number, facing: number, scale: number) {
    const g = this.g;
    const wiggle = (this.state === 'play' || this.state === 'boot') && Math.floor(this.stateT * 8) % 2 === 1;
    const x0 = Math.round(cx - 4.5 * scale), y0 = Math.round(cy - 4 * scale);
    SNAIL.forEach((row, r) => {
      for (let c = 0; c < row.length; c++) {
        const ch = row[c];
        if (ch === '.') continue;
        if (wiggle && r === 5 && c === 8) continue; // foot stretches and squeezes
        g.fillStyle = SNAIL_COL[ch];
        const cc = facing > 0 ? c : row.length - 1 - c;
        g.fillRect(x0 + cc * scale, y0 + r * scale, scale, scale);
      }
    });
  }

  /** Console start-up screen: chunky outlined logo lettering, a serif subtitle. */
  private drawBoot() {
    const g = this.g, t = this.stateT;
    if (t < 0.3 || t > 3.1) return; // black before and after, like a real power-on
    const word = 'SNAIL', sc = 6;
    const wpx = word.length * 6 * sc - sc;
    const x0 = Math.round((W - wpx) / 2) + 4, y0 = 44;
    const cells: [number, number][] = [];
    for (let i = 0; i < word.length; i++) {
      const f = FONT[word[i]];
      for (let r = 0; r < 7; r++)
        for (let c = 0; c < 5; c++) if (f[r * 5 + c] === '1') cells.push([x0 + (i * 6 + c) * sc + Math.round((6 - r) * 1.4), y0 + r * sc]);
    }
    // white outline, then blue fill, then a lighter top edge on each block
    g.fillStyle = C.text;
    for (const [x, y] of cells) g.fillRect(x - 2, y - 2, sc + 4, sc + 4);
    g.fillStyle = C.logo;
    for (const [x, y] of cells) g.fillRect(x, y, sc, sc);
    g.fillStyle = C.logoHi;
    for (const [x, y] of cells) g.fillRect(x, y, sc, 1);
    // subtitle
    g.save();
    g.fillStyle = C.text;
    g.font = 'bold 24px Georgia, "Times New Roman", serif';
    g.textAlign = 'center';
    g.textBaseline = 'alphabetic';
    (g as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = '4px';
    g.fillText('SYSTEM', W / 2 + 2, 122);
    g.restore();
    // a snail creeps along underneath
    this.drawSnail(40 + t * 50, 150, 1, 2);
  }

  private panel(x: number, y: number, w: number, h: number) {
    const g = this.g;
    g.fillStyle = C.text;
    g.fillRect(x - 1, y - 1, w + 2, h + 2);
    g.fillStyle = C.screen;
    g.fillRect(x, y, w, h);
  }

  private menuItems(cx: number, y: number, items: string[]) {
    items.forEach((s, i) => {
      const sel = i === this.menu;
      text(this.g, `${sel ? '>' : ' '} ${i + 1}. ${s}`, cx - 48, y + i * 10, sel ? C.yellow : C.text);
    });
  }

  private drawTicket(x: number, y: number, shine: boolean) {
    const g = this.g;
    g.fillStyle = '#c89000';
    g.fillRect(x, y, 36, 16);
    g.fillStyle = shine ? '#fce060' : '#e8c030';
    g.fillRect(x + 1, y + 1, 34, 14);
    g.fillStyle = '#c89000';
    g.fillRect(x + 8, y + 1, 1, 14);
    text(g, 'GOLD', x + 11, y + 5, '#805000');
  }
}
