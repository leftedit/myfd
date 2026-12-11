// DOM overlays: HUD (contextual cursor, prompt, zone title, messages), title screen,
// pause menu, notes, inventory and the close-up inspect view.

import * as THREE from 'three';
import { LowerThird } from './lowerThird';

export type CursorKind = 'dot' | 'hand' | 'eye' | 'grab' | 'key' | 'locked' | 'talk';

const ICONS: Record<CursorKind, string> = {
  talk: `<svg viewBox="0 0 32 32"><path d="M4 7h24v14H14l-6 6v-6H4z" fill="#e8dcc0" stroke="#3a2a12" stroke-width="1.2"/><circle cx="11" cy="14" r="1.6" fill="#3a2a12"/><circle cx="16" cy="14" r="1.6" fill="#3a2a12"/><circle cx="21" cy="14" r="1.6" fill="#3a2a12"/></svg>`,
  dot: `<svg viewBox="0 0 32 32"><circle cx="16" cy="16" r="2.2" fill="#e8dcc0"/></svg>`,
  hand: `<svg viewBox="0 0 32 32"><path d="M12 28c-3-2-6-7-7-10-.6-1.6 1.6-2.6 2.6-1.2L10 20V6.5a1.6 1.6 0 0 1 3.2 0V15V4.5a1.6 1.6 0 0 1 3.2 0V15V5.5a1.6 1.6 0 0 1 3.2 0V15.5V8a1.6 1.6 0 0 1 3.2 0v12c0 4-2 8-5 8z" fill="#e8dcc0" stroke="#3a2a12" stroke-width="1.2"/></svg>`,
  eye: `<svg viewBox="0 0 32 32"><path d="M2 16s5-8 14-8 14 8 14 8-5 8-14 8S2 16 2 16z" fill="#e8dcc0" stroke="#3a2a12" stroke-width="1.2"/><circle cx="16" cy="16" r="4.5" fill="#3a2a12"/></svg>`,
  grab: `<svg viewBox="0 0 32 32"><path d="M8 14c0-2 3-2 3 0v-2c0-2 3-2 3 0v-1c0-2 3-2 3 0v1c0-2 3-2 3 0v2c0-2 3-2 3 0v7c0 4-3 7-7 7h-2c-3 0-5-2-6-4l-2-5c-.8-2 1.2-3 2-1.5z" fill="#e8dcc0" stroke="#3a2a12" stroke-width="1.2"/></svg>`,
  key: `<svg viewBox="0 0 32 32"><circle cx="9" cy="16" r="5.5" fill="none" stroke="#e8c060" stroke-width="3"/><path d="M14 16h14M24 16v5M28 16v4" stroke="#e8c060" stroke-width="3" fill="none"/></svg>`,
  locked: `<svg viewBox="0 0 32 32"><rect x="8" y="14" width="16" height="13" rx="2" fill="#e8dcc0" stroke="#3a2a12"/><path d="M11 14v-4a5 5 0 0 1 10 0v4" stroke="#e8dcc0" stroke-width="3" fill="none"/></svg>`,
};

export interface SaveSlotInfo {
  name: string;
  savedAt: string; // ISO date
}

const TICKET_SVG = `<svg viewBox="0 0 40 24"><path d="M2 3h36v6a3 3 0 0 0 0 6v6H2v-6a3 3 0 0 0 0-6z" fill="#f2c335" stroke="#8a5a00" stroke-width="1.5"/><path d="M11 4v16" stroke="#8a5a00" stroke-width="1" stroke-dasharray="2 2"/><text x="25" y="15.5" font-size="7" font-family="Georgia,serif" font-weight="bold" fill="#6a4000" text-anchor="middle">GOLD</text></svg>`;

export function slotLabel(s: SaveSlotInfo): string {
  const d = new Date(s.savedAt);
  const when = d.toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  return `${s.name} — ${when}`;
}

export interface InvItem {
  id: string;
  name: string;
  description: string;
  model: string;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, html?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html !== undefined) e.innerHTML = html;
  return e;
}

function esc(s: string) {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
}

export class UI {
  root = document.getElementById('ui')!;
  private hud = el('div', 'hud');
  private cursor = el('div', 'cursor');
  private prompt = el('div', 'prompt');
  private zone = el('div', 'zone-title');
  debug = el('div', 'debug');
  private title = el('div', 'screen');
  private pause = el('div', 'screen hidden');
  private note = el('div', 'screen hidden');
  private inv = el('div', 'screen hidden');
  private insp = el('div', 'screen hidden');
  private saves = el('div', 'screen hidden');
  private tickets = el('div', 'tickets');
  private cursorKind: CursorKind | null = null;
  private zoneTimer = 0;

  /** Set when an overlay that blocks play is open. */
  openOverlay: 'title' | 'pause' | 'note' | 'inventory' | 'inspect' | 'dialogue' | 'minigame' | null = 'title';
  onSaveMenu: (mode: 'save' | 'load') => void = () => {};
  lower!: LowerThird;
  onResume: () => void = () => {};
  onSettings: (s: { resolution?: string; sensitivity?: number; volume?: number; music?: number }) => void = () => {};

  // inspect renderer (lazy)
  private inspRenderer: THREE.WebGLRenderer | null = null;
  private inspScene = new THREE.Scene();
  private inspCam = new THREE.PerspectiveCamera(35, 1, 0.01, 50);
  private inspObj: THREE.Object3D | null = null;

  constructor() {
    this.hud.append(this.cursor, this.prompt, this.zone, this.debug, this.tickets);
    this.root.append(this.hud, this.title, this.pause, this.note, this.inv, this.insp, this.saves);
    this.setTickets(0);
    this.lower = new LowerThird(this.root);
    this.setCursor('dot');
    this.title.innerHTML = `<div class="title-card">
      <h1>MYFD</h1>
      <div class="sub">Off-season. Nobody at the desk.</div>
      <div class="loading">Preparing the rooms…</div>
      <div class="controls">
        WASD / arrows – walk &nbsp; · &nbsp; Shift – run &nbsp; · &nbsp; C – crouch<br/>
        Mouse – look &nbsp; · &nbsp; Click / E – use &nbsp; · &nbsp; Tab – inventory<br/>
        Esc – pause &nbsp; · &nbsp; F2 – resolution
      </div></div>`;
    this.buildPause();
  }

  setLoading(text: string) {
    const l = this.title.querySelector('.loading');
    if (l) l.textContent = text;
  }

  setReady() {
    const l = this.title.querySelector('.loading');
    if (l) {
      l.className = 'begin';
      l.textContent = 'click to enter';
    }
  }

  hideTitle() {
    this.title.classList.add('hidden');
    this.openOverlay = null;
  }

  setCursor(kind: CursorKind) {
    if (kind === this.cursorKind) return;
    this.cursorKind = kind;
    this.cursor.innerHTML = ICONS[kind];
  }

  setPrompt(text: string) {
    if (this.prompt.textContent !== text) this.prompt.textContent = text;
  }

  showZone(name: string) {
    this.zone.textContent = name;
    this.zone.classList.add('show');
    clearTimeout(this.zoneTimer);
    this.zoneTimer = window.setTimeout(() => this.zone.classList.remove('show'), 3200);
  }

  message(text: string) {
    this.lower.message(text);
  }

  /** A character line in the lower third (typed out). */
  say(speaker: string, text: string): Promise<void> {
    return this.lower.say(speaker, text);
  }

  setCursorVisible(v: boolean) {
    this.cursor.style.visibility = v ? 'visible' : 'hidden';
  }

  // ---------------- pause / settings -------------------------------------
  private buildPause() {
    this.pause.innerHTML = `<div class="panel menu">
      <h2>PAUSED</h2>
      <label>Resolution <select data-k="resolution">
        <option value="240">320×240 (chunky)</option>
        <option value="480" selected>640×480 (late 90s)</option>
        <option value="768">1024×768</option>
        <option value="native">Native</option></select></label>
      <label>Mouse sensitivity <input data-k="sensitivity" type="range" min="0.5" max="4" step="0.1" value="1.6"></label>
      <label>Volume <input data-k="volume" type="range" min="0" max="1" step="0.05" value="0.8"></label>
      <label>Music <input data-k="music" type="range" min="0" max="1" step="0.05" value="0.7"></label>
      <div style="text-align:center;margin-top:14px">
        <button data-act="resume">Resume</button>
        <button data-act="save">Save game</button>
        <button data-act="load">Load game</button></div>
      <div class="dismiss">Click Resume or press Esc twice to return</div>
    </div>`;
    this.pause.querySelector('[data-act=resume]')!.addEventListener('click', () => this.onResume());
    this.pause.querySelector('[data-act=save]')!.addEventListener('click', () => this.onSaveMenu('save'));
    this.pause.querySelector('[data-act=load]')!.addEventListener('click', () => this.onSaveMenu('load'));
    this.pause.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-k]').forEach((input) => {
      input.addEventListener('input', () => {
        const k = input.dataset.k!;
        this.onSettings({ [k]: k === 'resolution' ? input.value : Number(input.value) });
      });
    });
  }

  // ---------------- golden tickets -----------------------------------------
  setTickets(n: number) {
    this.tickets.innerHTML = `${TICKET_SVG}<span>× ${n}</span>`;
    this.tickets.title = `${n} golden ticket${n === 1 ? '' : 's'}`;
    this.tickets.classList.toggle('none', n === 0);
  }

  flashTickets() {
    this.tickets.classList.remove('flash');
    void this.tickets.offsetWidth;
    this.tickets.classList.add('flash');
  }

  // ---------------- save slots -----------------------------------------------
  /** Three save slots. In save mode the player types a name, then picks a slot. */
  showSlots(mode: 'save' | 'load', slots: (SaveSlotInfo | null)[], defaultName: string, onPick: (i: number, name: string) => void, onBack: () => void) {
    const rows = slots
      .map((s, i) => `<button class="slot" data-i="${i}" ${mode === 'load' && !s ? 'disabled' : ''}>
        <span class="n">${i + 1}</span><span class="l">${s ? esc(slotLabel(s)) : '— empty slot —'}</span></button>`)
      .join('');
    this.saves.innerHTML = `<div class="panel menu saves">
      <h2>${mode === 'save' ? 'SAVE GAME' : 'LOAD GAME'}</h2>
      ${mode === 'save' ? `<label>Your name <input class="nm" type="text" maxlength="24" value="${esc(defaultName)}" placeholder="Your name"></label>` : ''}
      <div class="slots">${rows}</div>
      <div class="msg"></div>
      <div style="text-align:center;margin-top:10px"><button data-act="back">Back</button></div>
    </div>`;
    const nm = this.saves.querySelector<HTMLInputElement>('.nm');
    const msg = this.saves.querySelector('.msg')!;
    this.saves.querySelectorAll<HTMLButtonElement>('.slot').forEach((b) =>
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        const name = (nm?.value ?? '').trim();
        if (mode === 'save' && !name) {
          msg.textContent = 'Type your name first.';
          nm?.focus();
          return;
        }
        onPick(Number(b.dataset.i), name);
      }),
    );
    this.saves.querySelector('[data-act=back]')!.addEventListener('click', (e) => {
      e.stopPropagation();
      this.hideSlots();
      onBack();
    });
    this.saves.classList.remove('hidden');
    nm?.focus();
    nm?.select();
  }

  hideSlots() {
    this.saves.classList.add('hidden');
  }

  get slotsOpen() {
    return !this.saves.classList.contains('hidden');
  }

  /** Title screen: offer saved games under "click to enter". */
  setTitleSaves(slots: (SaveSlotInfo | null)[], onLoad: (i: number) => void) {
    const card = this.title.querySelector('.title-card')!;
    card.querySelector('.title-saves')?.remove();
    if (!slots.some(Boolean)) return;
    const box = el('div', 'title-saves');
    box.innerHTML = `<div class="hdr">or continue a saved game</div>` + slots
      .map((s, i) => (s ? `<button data-i="${i}">${i + 1}. ${esc(slotLabel(s))}</button>` : ''))
      .join('');
    box.querySelectorAll<HTMLButtonElement>('button').forEach((b) =>
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        onLoad(Number(b.dataset.i));
      }),
    );
    card.insertBefore(box, card.querySelector('.controls'));
  }

  showPause(show: boolean) {
    this.pause.classList.toggle('hidden', !show);
    if (show) this.openOverlay = 'pause';
    else if (this.openOverlay === 'pause') this.openOverlay = null;
  }

  // ---------------- notes ---------------------------------------------------
  showNote(title: string, text: string, style: string) {
    this.note.innerHTML = `<div class="paper ${style}"><h2>${esc(title)}</h2><div class="body">${esc(text)}</div>
      <div class="dismiss">click or press E to put it down</div></div>`;
    this.note.classList.remove('hidden');
    this.openOverlay = 'note';
  }

  // ---------------- inventory -----------------------------------------------
  showInventory(items: InvItem[], onInspect: (it: InvItem) => void) {
    const glyph = (m: string) => ({ key: '🗝', book: '📕', photo: '🖼', lighter: '🔥' })[m] ?? '◆';
    const slots = Array.from({ length: Math.max(10, items.length) }, (_, i) => items[i]);
    this.inv.innerHTML = `<div class="panel"><h2>INVENTORY</h2>
      <div class="inv-grid">${slots
        .map((it, i) => (it ? `<div class="inv-slot" data-i="${i}"><div><span class="glyph">${glyph(it.model)}</span>${esc(it.name)}</div></div>` : `<div class="inv-slot"></div>`))
        .join('')}</div>
      <div class="inv-desc">${items.length ? 'Select an item. Double-click to examine.' : 'Your pockets are empty.'}</div>
      <div class="dismiss">Tab to close</div></div>`;
    const desc = this.inv.querySelector('.inv-desc')!;
    this.inv.querySelectorAll<HTMLElement>('.inv-slot[data-i]').forEach((s) => {
      const it = items[Number(s.dataset.i)];
      s.addEventListener('click', () => {
        this.inv.querySelectorAll('.sel').forEach((x) => x.classList.remove('sel'));
        s.classList.add('sel');
        desc.textContent = it.description;
      });
      s.addEventListener('dblclick', () => onInspect(it));
    });
    this.inv.classList.remove('hidden');
    this.openOverlay = 'inventory';
  }

  // ---------------- inspect --------------------------------------------------
  showInspect(obj: THREE.Object3D, title: string, text: string) {
    this.insp.innerHTML = `<div class="panel"><h2>${esc(title.toUpperCase())}</h2>
      <div class="inspect"><canvas width="320" height="320"></canvas><div class="text">${esc(text)}</div></div>
      <div class="dismiss">drag to turn · click outside or press E to close</div></div>`;
    const canvas = this.insp.querySelector('canvas')!;
    this.inspRenderer?.dispose();
    this.inspRenderer = new THREE.WebGLRenderer({ canvas, antialias: false });
    this.inspRenderer.setPixelRatio(1);
    this.inspScene.clear();
    // Frame the object
    const box = new THREE.Box3().setFromObject(obj);
    const size = box.getSize(new THREE.Vector3()).length() || 1;
    const centre = box.getCenter(new THREE.Vector3());
    const holder = new THREE.Group();
    obj.position.sub(centre);
    holder.add(obj);
    this.inspScene.add(holder);
    this.inspObj = holder;
    this.inspCam.position.set(0, size * 0.35, size * 1.7);
    this.inspCam.lookAt(0, 0, 0);
    let dragging = false, lx = 0, ly = 0;
    canvas.addEventListener('mousedown', (e) => { dragging = true; lx = e.clientX; ly = e.clientY; e.stopPropagation(); });
    window.addEventListener('mouseup', () => (dragging = false));
    canvas.addEventListener('mousemove', (e) => {
      if (!dragging || !this.inspObj) return;
      this.inspObj.rotation.y += (e.clientX - lx) * 0.01;
      this.inspObj.rotation.x += (e.clientY - ly) * 0.01;
      lx = e.clientX;
      ly = e.clientY;
    });
    this.insp.querySelector('.panel')!.addEventListener('click', (e) => e.stopPropagation());
    this.insp.classList.remove('hidden');
    this.inv.classList.add('hidden');
    this.openOverlay = 'inspect';
  }

  tickInspect(dt: number) {
    if (this.openOverlay !== 'inspect' || !this.inspRenderer || !this.inspObj) return;
    this.inspObj.rotation.y += dt * 0.4;
    this.inspRenderer.render(this.inspScene, this.inspCam);
  }

  /** Close whichever content overlay is open (note/inventory/inspect). */
  closeOverlay() {
    for (const s of [this.note, this.inv, this.insp]) s.classList.add('hidden');
    if (this.inspRenderer) {
      this.inspRenderer.dispose();
      this.inspRenderer = null;
    }
    if (this.openOverlay !== 'title' && this.openOverlay !== 'pause') this.openOverlay = null;
  }

  bindOverlayClicks(onClose: () => void) {
    for (const s of [this.note, this.insp]) s.addEventListener('click', onClose);
  }
}
