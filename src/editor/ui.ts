import { PRESETS, Preset } from './presets';
// DOM user interface: top bar, tool palette, properties panel, validation list,
// status bar, context menu and modal dialogs.

import {
  DIRS,
  FLOOR_NAMES,
  MOODS,
  createEmptyLevel,
  deserializeLevel,
  serializeLevel,
  type Ambience,
  type Entity,
  type EntityType,
  type MusicSpec,
  type Reverb,
  type Zone,
} from '../shared/level';
import { CEILINGS, FLOORS, WALLS, type MaterialDef } from '../shared/materials';
import { PROPS, PROP_MAP } from '../shared/props';
import { AUTOSAVE_KEY, PLAYTEST_KEY, type BrushMode, type Editor, type EraseLayer, type ToolId } from './editor';
import { ENTITY_LABEL, ENTITY_TYPES, fieldsFor, type FieldDef } from './fields';
import { applyMaze, type MazeOptions } from './maze';
import type { Renderer } from './render';
import { STAMPS } from './templates';
import { carveStairwell, isTyping, type Input } from './tools';
import { runValidation } from './validate';

// ---------------------------------------------------------------------------
// tiny DOM helper

type Child = Node | string | null | undefined | false;
type Attrs = Record<string, unknown>;

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null) continue;
    if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2), v as EventListener);
    else if (k === 'class') n.className = String(v);
    else if (k === 'style') n.setAttribute('style', String(v));
    else if (k.startsWith('data-')) n.setAttribute(k, String(v));
    else if (k in n) (n as unknown as Record<string, unknown>)[k] = v;
    else n.setAttribute(k, String(v));
  }
  for (const c of children) if (c !== null && c !== undefined && c !== false) n.append(c);
  return n;
}

const MIDI_FILES = ['ballroom.mid', 'lobby.mid', 'musicbox.mid'];
const REVERBS: Reverb[] = ['none', 'small', 'room', 'hall', 'tiled', 'outdoor'];
const AMBIENCES: Ambience[] = ['none', 'indoor', 'wind', 'garden', 'night'];

interface ToolInfo {
  id: ToolId;
  label: string;
  key: string;
  tip: string;
}

export const TOOLS: ToolInfo[] = [
  { id: 'select', label: 'Select', key: 'V', tip: 'Select / move entities and zones. Del deletes, R rotates.' },
  { id: 'wall', label: 'Wall', key: 'B', tip: 'Paint walls' },
  { id: 'floor', label: 'Floor', key: 'F', tip: 'Paint floor material' },
  { id: 'ceiling', label: 'Ceiling', key: 'C', tip: 'Paint ceiling material' },
  { id: 'erase', label: 'Erase', key: 'E', tip: 'Erase a layer' },
  { id: 'room', label: 'Room', key: 'O', tip: 'Drag a rectangle: wall outline + floor + ceiling' },
  { id: 'eyedrop', label: 'Pick', key: 'I', tip: 'Eyedropper: pick materials from a cell' },
  { id: 'fill', label: 'Fill', key: 'K', tip: 'Flood-fill a floor region (bounded by walls / other materials)' },
  { id: 'entity', label: 'Entity', key: 'N', tip: 'Place entities (doors, lights, ...)' },
  { id: 'zone', label: 'Zone', key: 'Z', tip: 'Drag a rectangle to create a music/reverb zone' },
  { id: 'maze', label: 'Maze', key: 'M', tip: 'Select a rectangle and generate a hedge maze' },
  { id: 'stamp', label: 'Stamp', key: 'T', tip: 'Place a template (R rotates)' },
];

const BRUSHES: { id: BrushMode; label: string }[] = [
  { id: 'free', label: 'Freehand' },
  { id: 'line', label: 'Line' },
  { id: 'rect', label: 'Rect' },
  { id: 'outline', label: 'Outline' },
];

function download(name: string, text: string): void {
  const blob = new Blob([text], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = el('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function confirmDialog(title: string, text: string, ok = 'OK'): Promise<boolean> {
  return new Promise((resolve) => {
    const close = (v: boolean) => {
      bg.remove();
      window.removeEventListener('keydown', key, true);
      resolve(v);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close(false);
      if (e.key === 'Enter') close(true);
      e.stopPropagation();
    };
    const okBtn = el('button', { onclick: () => close(true) }, ok);
    const bg = el(
      'div',
      { class: 'modal-bg' },
      el('div', { class: 'modal' }, el('div', { class: 'mt' }, title), el('p', {}, text), el('div', { class: 'btns' }, okBtn, el('button', { onclick: () => close(false) }, 'Cancel'))),
    );
    document.body.append(bg);
    window.addEventListener('keydown', key, true);
    okBtn.focus();
  });
}

// ---------------------------------------------------------------------------

export class UI {
  private toolBtns = new Map<ToolId, HTMLButtonElement>();
  private floorBtns: HTMLButtonElement[] = [];
  private toggles: { key: 'showGrid' | 'showGhost' | 'showCeil' | 'showZones'; input: HTMLInputElement }[] = [];
  private undoBtn!: HTMLButtonElement;
  private redoBtn!: HTMLButtonElement;
  private nameInput!: HTMLInputElement;
  private newW!: HTMLInputElement;
  private newH!: HTMLInputElement;
  private toolBox = el('div');
  private selBox = el('div');
  private levelBox = el('div');
  private issuesBox = el('div');
  private st = {
    cell: el('span'),
    info: el('span'),
    zoom: el('span'),
    msg: el('span', { class: 'msg' }),
  };
  private ctxMenu: HTMLDivElement | null = null;
  private msgTimer = 0;

  constructor(
    private ed: Editor,
    private r: Renderer,
    private input: Input,
  ) {
    this.buildTop();
    this.buildPalette();
    this.buildSide();
    this.buildStatus();
    this.bindKeys();

    ed.on('tool', () => {
      this.syncTools();
      this.renderToolOptions();
    });
    ed.on('selection', () => this.renderSelection());
    ed.on('history', () => {
      this.syncHistory();
      this.renderSelection();
      this.renderLevel();
    });
    ed.on('floor', () => this.syncFloor());
    ed.on('level', () => {
      this.syncAll();
    });
    ed.on('meta', () => this.renderLevel());
    ed.on('issues', () => this.renderIssues());
    ed.on('message', () => this.showMessage());
    r.onDraw = () => this.updateZoom();
    window.addEventListener('pointerdown', (e) => {
      if (this.ctxMenu && !this.ctxMenu.contains(e.target as Node)) this.closeContextMenu();
    });
    this.syncAll();
  }

  syncAll(): void {
    this.syncTools();
    this.syncFloor();
    this.syncHistory();
    this.renderToolOptions();
    this.renderSelection();
    this.renderLevel();
    this.renderIssues();
    this.nameInput.value = this.ed.level.name;
    for (const t of this.toggles) t.input.checked = this.ed[t.key];
  }

  // ---- top bar
  private buildTop(): void {
    const ed = this.ed;
    const top = document.getElementById('topbar')!;
    const fileInput = el('input', { type: 'file', accept: '.json,application/json', style: 'display:none' });
    fileInput.addEventListener('change', () => {
      const f = fileInput.files?.[0];
      if (f) void this.openFile(f);
      fileInput.value = '';
    });
    this.newW = el('input', { type: 'number', value: '200', min: '8', max: '1000', title: 'Width for New map (cells)' });
    this.newH = el('input', { type: 'number', value: '220', min: '8', max: '1000', title: 'Height for New map (cells)' });
    this.undoBtn = el('button', { title: 'Undo (Ctrl+Z)', onclick: () => ed.undo() }, '↶ Undo');
    this.redoBtn = el('button', { title: 'Redo (Ctrl+Shift+Z)', onclick: () => ed.redo() }, '↷ Redo');
    this.nameInput = el('input', { type: 'text', title: 'Level name', style: 'width:150px' });
    this.nameInput.addEventListener('change', () => {
      ed.transact('Rename level', () => {
        ed.touchMeta();
        ed.level.name = this.nameInput.value.trim() || 'Untitled';
      });
      this.renderLevel();
    });
    this.floorBtns = FLOOR_NAMES.map((n, i) => el('button', { title: `${n} (${i + 1})`, onclick: () => ed.setFloor(i) }, n.replace(' floor', '')));
    top.append(
      el('span', { class: 'title' }, 'HOTEL·MAP'),
      el(
        'span',
        { class: 'grp' },
        el('button', { title: 'New empty map of the given size', onclick: () => void this.newMap() }, 'New'),
        this.newW,
        el('span', {}, '×'),
        this.newH,
      ),
      el('span', { class: 'sep' }),
      el('button', { title: 'Open a level JSON file', onclick: () => fileInput.click() }, 'Open…'),
      el('button', { title: 'Validate and download <name>.json (Ctrl+S)', onclick: () => this.save() }, 'Save/Export'),
      el('button', { title: 'Load /maps/demo.json', onclick: () => void this.loadDemo() }, 'Load demo'),
      this.presetSelect(),
      fileInput,
      el('span', { class: 'sep' }),
      this.undoBtn,
      this.redoBtn,
      el('span', { class: 'sep' }),
      el('span', { class: 'grp' }, el('label', {}, 'Floor:'), ...this.floorBtns),
      el('span', { class: 'sep' }),
      el('span', { class: 'grp' }, el('label', {}, 'Name:'), this.nameInput),
      el('span', { class: 'sep' }),
      el('button', { title: 'Run validation', onclick: () => this.validate(true) }, 'Validate'),
      el('button', { title: 'Open the game on this map in a new tab', onclick: () => this.playtest(), style: 'color:#8f8' }, '▶ Play-test'),
    );
  }

  private buildPalette(): void {
    const ed = this.ed;
    const pal = document.getElementById('palette')!;
    const tools = el('div', { class: 'tools' });
    for (const t of TOOLS) {
      const b = el('button', { title: `${t.tip} [${t.key}]`, onclick: () => ed.setTool(t.id) }, t.label, el('span', { class: 'k' }, t.key));
      this.toolBtns.set(t.id, b);
      tools.append(b);
    }
    const toggle = (key: 'showGrid' | 'showGhost' | 'showCeil' | 'showZones', label: string, k: string) => {
      const input = el('input', { type: 'checkbox', checked: ed[key] });
      input.addEventListener('change', () => {
        ed[key] = input.checked;
        ed.redraw();
      });
      this.toggles.push({ key, input });
      return el('label', { class: 'chk', title: `[${k}]` }, input, `${label} [${k}]`);
    };
    pal.append(
      el('h3', {}, 'Tools'),
      tools,
      el('h3', {}, 'View'),
      toggle('showGrid', 'Grid', 'G'),
      toggle('showGhost', 'Ghost floor', 'H'),
      toggle('showCeil', 'Ceilings', 'X'),
      toggle('showZones', 'Zones', 'J'),
      el('div', { class: 'row' }, el('button', { title: 'Fit map to view [0]', onclick: () => this.r.fit() }, 'Fit [0]')),
      el('h3', {}, 'Keys'),
      el(
        'div',
        { class: 'hint' },
        'Wheel: zoom', el('br'), 'Middle / Space+drag: pan', el('br'), '1 / 2: floor', el('br'), 'Q: brush mode', el('br'), '[ ]: brush size', el('br'),
        'R: rotate', el('br'), 'Del: delete', el('br'), 'Esc: deselect', el('br'), 'Right-click: menu', el('br'), 'Ctrl+Z / Ctrl+Shift+Z', el('br'), 'Ctrl+S: export',
      ),
    );
  }

  private buildSide(): void {
    const side = document.getElementById('side')!;
    side.append(this.toolBox, this.selBox, this.levelBox, this.issuesBox);
  }

  private buildStatus(): void {
    const s = document.getElementById('status')!;
    s.append(this.st.cell, this.st.info, this.st.zoom, this.st.msg);
    this.st.cell.textContent = '—';
  }

  // ---- sync
  private syncTools(): void {
    for (const [id, b] of this.toolBtns) b.classList.toggle('on', id === this.ed.tool);
  }
  private syncFloor(): void {
    this.floorBtns.forEach((b, i) => b.classList.toggle('on', i === this.ed.floor));
  }
  private syncHistory(): void {
    const h = this.ed.history;
    this.undoBtn.disabled = h.undoStack.length === 0;
    this.redoBtn.disabled = h.redoStack.length === 0;
    const u = h.undoStack[h.undoStack.length - 1];
    const r = h.redoStack[h.redoStack.length - 1];
    this.undoBtn.title = `Undo${u ? ': ' + u.label : ''} (Ctrl+Z) — ${h.undoStack.length} steps`;
    this.redoBtn.title = `Redo${r ? ': ' + r.label : ''} (Ctrl+Shift+Z)`;
    if (document.activeElement !== this.nameInput) this.nameInput.value = this.ed.level.name;
  }
  private updateZoom(): void {
    const v = this.ed.view;
    this.st.zoom.textContent = `zoom ${v.scale.toFixed(1)}px/cell  ${FLOOR_NAMES[this.ed.floor]}`;
  }

  status(cell: { x: number; y: number } | null): void {
    if (!cell) {
      this.st.cell.textContent = '—';
      this.st.info.textContent = '';
      return;
    }
    const ed = this.ed;
    const f = ed.floor;
    const w = ed.get(f, 0, cell.x, cell.y);
    const fl = ed.get(f, 1, cell.x, cell.y);
    const c = ed.get(f, 2, cell.x, cell.y);
    this.st.cell.textContent = `x ${cell.x}  y ${cell.y}`;
    const e = ed.entityAt(cell.x, cell.y);
    const z = ed.zoneAt(cell.x, cell.y);
    this.st.info.textContent =
      `W:${w ? WALLS[w]?.key ?? w : '-'}  F:${fl ? FLOORS[fl]?.key ?? fl : 'void'}  C:${c ? CEILINGS[c]?.key ?? c : 'open'}` +
      (e ? `  [${e.type}${e.type === 'prop' ? ':' + e.model : ''}]` : '') +
      (z ? `  zone:${z.name}` : '');
  }

  private showMessage(): void {
    this.st.msg.textContent = this.ed.message;
    this.st.msg.classList.toggle('err', this.ed.messageIsError);
    clearTimeout(this.msgTimer);
    this.msgTimer = window.setTimeout(() => (this.st.msg.textContent = ''), 8000);
  }

  // ---- tool options
  private swatches(mats: MaterialDef[], cur: number, pick: (id: number) => void, includeNone = false): HTMLElement {
    const box = el('div', { class: 'swatches' });
    for (const m of mats) {
      if (m.id === 0 && !includeNone) continue;
      const sw = el(
        'div',
        { class: 'sw' + (m.id === cur ? ' on' : ''), title: `${m.name} (id ${m.id}, ${m.key})`, onclick: () => pick(m.id) },
        el('i', { class: m.id === 0 ? 'none' : '', style: m.id === 0 ? '' : `background:${m.editorColor}` }),
        m.name,
      );
      box.append(sw);
    }
    return box;
  }

  renderToolOptions(): void {
    const ed = this.ed;
    const box = this.toolBox;
    box.replaceChildren();
    const info = TOOLS.find((t) => t.id === ed.tool)!;
    box.append(el('h3', {}, `${info.label} tool`));
    const rerender = () => this.renderToolOptions();
    const brushRow = () => {
      const row = el('div', { class: 'row' });
      for (const b of BRUSHES)
        row.append(
          el(
            'button',
            {
              class: ed.brush === b.id ? 'on' : '',
              title: 'Brush mode [Q cycles]',
              onclick: () => {
                ed.brush = b.id;
                rerender();
              },
            },
            b.label,
          ),
        );
      const size = el('input', { type: 'number', min: '1', max: '15', value: String(ed.brushSize), title: 'Freehand brush size [ and ]' });
      size.addEventListener('change', () => (ed.brushSize = Math.max(1, Math.min(15, Number(size.value) || 1))));
      return el('div', {}, row, el('div', { class: 'row' }, el('label', {}, 'Brush size'), size));
    };
    switch (ed.tool) {
      case 'select':
        box.append(el('div', { class: 'hint' }, 'Click an entity or zone to select it; drag to move. R rotates props/spawn/stairs/switches (and flips door axis). Delete removes.'));
        break;
      case 'wall':
        box.append(this.swatches(WALLS, ed.wallMat, (id) => ((ed.wallMat = id), rerender())), brushRow());
        break;
      case 'floor':
        box.append(this.swatches(FLOORS, ed.floorMat, (id) => ((ed.floorMat = id), rerender())), brushRow());
        break;
      case 'ceiling':
        box.append(this.swatches(CEILINGS, ed.ceilMat, (id) => ((ed.ceilMat = id), rerender())), brushRow());
        break;
      case 'erase': {
        const row = el('div', { class: 'row' });
        for (const l of ['wall', 'floor', 'ceiling', 'all'] as EraseLayer[])
          row.append(el('button', { class: ed.eraseLayer === l ? 'on' : '', onclick: () => ((ed.eraseLayer = l), rerender()) }, l));
        box.append(el('div', { class: 'hint' }, 'Layer to erase:'), row, brushRow());
        break;
      }
      case 'room':
        box.append(
          el('div', { class: 'hint' }, 'Drag a rectangle. Outline gets walls; interior gets floor + ceiling.'),
          el('label', {}, 'Walls'),
          this.swatches(WALLS, ed.wallMat, (id) => ((ed.wallMat = id), rerender())),
          el('label', {}, 'Floor'),
          this.swatches(FLOORS, ed.floorMat, (id) => ((ed.floorMat = id), rerender())),
          el('label', {}, 'Ceiling'),
          this.swatches(CEILINGS, ed.ceilMat, (id) => ((ed.ceilMat = id), rerender()), true),
        );
        break;
      case 'eyedrop':
        box.append(el('div', { class: 'hint' }, 'Click a cell to pick its wall, floor and ceiling materials. Returns to the previous tool.'));
        break;
      case 'fill': {
        const cb = el('input', { type: 'checkbox', checked: ed.fillCeiling });
        cb.addEventListener('change', () => ((ed.fillCeiling = cb.checked), rerender()));
        box.append(
          el('div', { class: 'hint' }, 'Click to flood-fill the connected region of the same floor material (walls bound it).'),
          this.swatches(FLOORS, ed.floorMat, (id) => ((ed.floorMat = id), rerender())),
          el('label', { class: 'chk' }, cb, 'Also set ceiling'),
          ...(ed.fillCeiling ? [this.swatches(CEILINGS, ed.ceilMat, (id) => ((ed.ceilMat = id), rerender()), true)] : []),
        );
        break;
      }
      case 'entity': {
        const row = el('div', { class: 'tools' });
        for (const t of ENTITY_TYPES)
          row.append(el('button', { class: ed.entityType === t ? 'on' : '', onclick: () => ((ed.entityType = t), rerender()) }, ENTITY_LABEL[t]));
        box.append(row);
        if (ed.entityType === 'prop') {
          const sel = el('select', { size: 12, style: 'width:100%' });
          for (const p of PROPS) sel.append(el('option', { value: p.key, selected: p.key === ed.propModel }, `${p.name} (${p.w}×${p.h})${p.outdoor ? ' ☘' : ''}`));
          sel.addEventListener('change', () => (ed.propModel = sel.value));
          box.append(el('label', {}, 'Model'), sel);
        }
        if (ed.entityType === 'stairs') {
          const cb = el('input', { type: 'checkbox', checked: ed.carveStairwell });
          cb.addEventListener('change', () => (ed.carveStairwell = cb.checked));
          box.append(el('label', { class: 'chk' }, cb, 'Carve stairwell void (no ceiling below / no floor above)'));
        }
        const hints: Partial<Record<EntityType, string>> = {
          door: 'Click a gap between walls (or a wall cell: it is cleared). Axis follows the neighbouring walls.',
          switch: 'Faces the first adjacent wall automatically. Set its group to a light group.',
          stairs: 'Click = top-left of the flight. Walking in "up dir" climbs one storey.',
          light: 'Group "" = always on. Switches toggle a group.',
        };
        box.append(el('div', { class: 'hint' }, hints[ed.entityType] ?? 'Click to place. The new entity is selected for editing.'));
        break;
      }
      case 'zone':
        box.append(el('div', { class: 'hint' }, 'Drag a rectangle to create a zone, then edit its name, music, reverb and ambience below. Use Select to move it.'));
        break;
      case 'maze':
        this.renderMazeOptions(box);
        break;
      case 'stamp': {
        for (const s of STAMPS)
          box.append(
            el(
              'div',
              { class: 'sw' + (s.key === ed.stampKey ? ' on' : ''), onclick: () => ((ed.stampKey = s.key), rerender(), this.r.request()), title: s.desc },
              s.name,
            ),
          );
        const s = STAMPS.find((x) => x.key === ed.stampKey);
        box.append(
          el('div', { class: 'hint' }, s?.desc ?? ''),
          el(
            'div',
            { class: 'row' },
            el('label', {}, `Rotation: ${ed.stampRot * 90}°`),
            el('button', { onclick: () => ((ed.stampRot = (ed.stampRot + 1) % 4), rerender(), this.r.request()) }, 'Rotate [R]'),
          ),
          el('div', { class: 'hint' }, 'Click to place (top-left at cursor). Multi-floor stamps also write the floor above.'),
        );
        break;
      }
    }
  }

  private renderMazeOptions(box: HTMLElement): void {
    const ed = this.ed;
    const o = ed.maze;
    const num = (key: 'seed' | 'loops' | 'chamber', label: string, min: number, max: number) => {
      const i = el('input', { type: 'number', min: String(min), max: String(max), value: String(o[key]) });
      i.addEventListener('change', () => (o[key] = Math.max(min, Math.min(max, Math.floor(Number(i.value) || 0)))));
      return el('div', { class: 'row' }, el('label', {}, label), i);
    };
    const sel = <K extends keyof MazeOptions>(key: K, label: string, opts: string[], conv: (v: string) => MazeOptions[K]) => {
      const s = el('select');
      for (const v of opts) s.append(el('option', { value: v, selected: String(o[key]) === v }, v));
      s.addEventListener('change', () => (o[key] = conv(s.value)));
      return el('div', { class: 'row' }, el('label', {}, label), s);
    };
    const seedRow = num('seed', 'Seed', 0, 2 ** 31 - 1);
    seedRow.append(
      el(
        'button',
        {
          title: 'Random seed',
          onclick: () => {
            o.seed = Math.floor(Math.random() * 1e6);
            this.renderToolOptions();
          },
        },
        '🎲',
      ),
    );
    const r = ed.mazeRect;
    box.append(
      el('div', { class: 'hint' }, 'Drag a rectangle on the map, set options, then Generate. Fills the area with hedge (id 8) on grass, no ceiling.'),
      el('div', { class: 'ro' }, r ? `Area: ${r.w}×${r.h} at ${r.x},${r.y}` : 'Area: (none selected)'),
      seedRow,
      sel('corridor', 'Corridor w', ['1', '2'], (v) => (v === '2' ? 2 : 1)),
      num('loops', 'Loops %', 0, 100),
      num('chamber', 'Chamber', 0, 20),
      sel('entrance', 'Entrance', DIRS, (v) => v as MazeOptions['entrance']),
      sel('exit', 'Exit', ['none', ...DIRS], (v) => v as MazeOptions['exit']),
      sel('feature', 'Centre', ['none', 'statue', 'fountain', 'bench', 'topiary'], (v) => v as MazeOptions['feature']),
      el('div', { class: 'hint' }, 'Chamber = size in maze cells (corridor+wall). Loops = % of remaining inner walls removed.'),
      el(
        'div',
        { class: 'row' },
        el(
          'button',
          {
            disabled: !r,
            onclick: () => {
              if (!ed.mazeRect) return;
              const err = applyMaze(ed, ed.mazeRect, ed.maze);
              if (err) ed.say(err, true);
              else ed.say(`Maze generated (seed ${ed.maze.seed}).`);
            },
          },
          'Generate maze',
        ),
        el(
          'button',
          {
            disabled: !r,
            title: 'New random seed and regenerate (adds an undo step)',
            onclick: () => {
              if (!ed.mazeRect) return;
              ed.maze.seed = Math.floor(Math.random() * 1e6);
              const err = applyMaze(ed, ed.mazeRect, ed.maze);
              if (err) ed.say(err, true);
              this.renderToolOptions();
            },
          },
          'Reroll',
        ),
      ),
    );
  }

  // ---- selection panel
  renderSelection(): void {
    const ed = this.ed;
    const box = this.selBox;
    // Preserve focus across re-render.
    const act = document.activeElement as HTMLElement | null;
    const focusKey = act && box.contains(act) ? act.getAttribute('data-key') : null;
    box.replaceChildren();
    const e = ed.selectedEntity();
    const z = ed.selectedZone();
    if (e) this.renderEntity(box, e);
    else if (z) this.renderZone(box, z);
    else return;
    if (focusKey) {
      const n = box.querySelector<HTMLElement>(`[data-key="${focusKey}"]`);
      n?.focus();
    }
  }

  private fieldInput(def: FieldDef, value: unknown, commit: (v: unknown) => void): HTMLElement {
    const ed = this.ed;
    const opts = typeof def.options === 'function' ? def.options() : def.options ?? [];
    let input: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
    switch (def.kind) {
      case 'bool': {
        const i = el('input', { type: 'checkbox', checked: !!value });
        i.addEventListener('change', () => commit(i.checked));
        input = i;
        break;
      }
      case 'number': {
        const i = el('input', { type: 'number', step: String(def.step ?? 1), value: value === undefined ? '' : String(value) });
        i.addEventListener('change', () => {
          if (i.value.trim() === '') commit(def.optional ? undefined : 0);
          else commit(Number(i.value));
        });
        input = i;
        break;
      }
      case 'select': {
        const s = el('select');
        for (const o of opts) {
          let label = String(o);
          if (def.key === 'floor') label = FLOOR_NAMES[Number(o)] ?? label;
          if (def.key === 'model' && PROP_MAP[String(o)]) label = PROP_MAP[String(o)].name;
          s.append(el('option', { value: String(o), selected: String(o) === String(value) }, label));
        }
        s.addEventListener('change', () => commit(def.numeric ? Number(s.value) : s.value));
        input = s;
        break;
      }
      case 'color': {
        const i = el('input', { type: 'color', value: String(value ?? '#ffffff') });
        i.addEventListener('change', () => commit(i.value));
        input = i;
        break;
      }
      case 'textarea': {
        const t = el('textarea', { value: String(value ?? '') });
        t.addEventListener('change', () => commit(t.value === '' && def.optional ? undefined : t.value));
        input = t;
        break;
      }
      default: {
        const i = el('input', { type: 'text', value: String(value ?? '') });
        if (def.datalist) {
          const id = `dl_${def.key}`;
          const dl = el('datalist', { id });
          for (const v of def.datalist(ed)) dl.append(el('option', { value: v }));
          i.setAttribute('list', id);
          i.addEventListener('change', () => commit(i.value === '' && def.optional ? undefined : i.value));
          input = i;
          return el('div', { class: 'row' }, el('label', {}, def.label), i, dl);
        }
        i.addEventListener('change', () => commit(i.value === '' && def.optional ? undefined : i.value));
        input = i;
      }
    }
    input.setAttribute('data-key', def.key);
    if (def.kind === 'textarea') return el('div', {}, el('label', {}, def.label), input);
    return el('div', { class: 'row' }, el('label', {}, def.label), input);
  }

  private renderEntity(box: HTMLElement, e: Entity): void {
    const ed = this.ed;
    const id = e.id;
    box.append(el('h3', {}, `${ENTITY_LABEL[e.type]} properties`), el('div', { class: 'ro' }, `id ${e.id}`));
    const fields = el('div', { class: 'fields' });
    for (const def of fieldsFor(e.type)) {
      const value = (e as unknown as Record<string, unknown>)[def.key];
      fields.append(
        this.fieldInput(def, value, (v) => {
          ed.transact(`Edit ${e.type}.${def.key}`, () => {
            ed.touchEntities();
            const ent = ed.entityById(id) as unknown as Record<string, unknown> | undefined;
            if (!ent) return;
            if (v === undefined) delete ent[def.key];
            else ent[def.key] = v;
          });
          if (def.key === 'floor') ed.setFloor(Number(v));
        }),
      );
    }
    box.append(fields);
    const actions = el('div', { class: 'row' });
    if (e.type === 'door')
      actions.append(
        el(
          'button',
          {
            onclick: () =>
              ed.transact('Door auto axis', () => {
                ed.touchEntities();
                const d = ed.entityById(id);
                if (d?.type === 'door') d.axis = ed.autoDoorAxis(d.x, d.y, d.floor);
              }),
          },
          'Auto axis',
        ),
      );
    if (e.type === 'switch')
      actions.append(
        el(
          'button',
          {
            onclick: () =>
              ed.transact('Switch auto facing', () => {
                ed.touchEntities();
                const d = ed.entityById(id);
                if (d?.type === 'switch') d.facing = ed.autoFacing(d.x, d.y, d.floor);
              }),
          },
          'Auto facing',
        ),
      );
    if (e.type === 'stairs')
      actions.append(
        el(
          'button',
          {
            title: 'Clear the ceiling over the flight and the floor above it',
            onclick: () =>
              ed.transact('Carve stairwell', () => {
                const d = ed.entityById(id);
                if (d?.type === 'stairs') carveStairwell(ed, d);
              }),
          },
          'Carve stairwell void',
        ),
      );
    if (e.type === 'prop' || e.type === 'spawn' || e.type === 'stairs' || e.type === 'switch')
      actions.append(el('button', { onclick: () => ed.rotateSelection() }, 'Rotate [R]'));
    actions.append(el('button', { onclick: () => ed.deleteSelection(), style: 'color:#f88' }, 'Delete [Del]'));
    box.append(actions);
    if (e.type === 'prop') box.append(el('div', { class: 'hint' }, 'x,y = top-left of footprint. White dot = front (rot 0 faces south).'));
  }

  private musicEditor(cur: MusicSpec | undefined, inheritLabel: string, commit: (m: MusicSpec | undefined) => void): HTMLElement {
    const kind = el('select', { 'data-key': 'music.kind' });
    for (const [v, l] of [
      ['', inheritLabel],
      ['mood', 'Generative mood'],
      ['midi', 'MIDI file'],
      ['silence', 'Silence'],
    ])
      kind.append(el('option', { value: v, selected: (cur?.kind ?? '') === v }, l));
    kind.addEventListener('change', () => {
      const k = kind.value;
      if (k === 'mood') commit({ kind: 'mood', mood: MOODS[0] });
      else if (k === 'midi') commit({ kind: 'midi', file: MIDI_FILES[0] });
      else if (k === 'silence') commit({ kind: 'silence' });
      else commit(undefined);
    });
    const out = el('div', {}, el('div', { class: 'row' }, el('label', {}, 'music'), kind));
    if (cur?.kind === 'mood') {
      const s = el('select', { 'data-key': 'music.mood' });
      const list = MOODS.includes(cur.mood) ? MOODS : [cur.mood, ...MOODS];
      for (const m of list) s.append(el('option', { value: m, selected: m === cur.mood }, m));
      s.addEventListener('change', () => commit({ kind: 'mood', mood: s.value }));
      out.append(el('div', { class: 'row' }, el('label', {}, 'mood'), s));
    } else if (cur?.kind === 'midi') {
      const i = el('input', { type: 'text', value: cur.file, 'data-key': 'music.file' });
      const dl = el('datalist', { id: 'dl_midi' });
      for (const f of MIDI_FILES) dl.append(el('option', { value: f }));
      i.setAttribute('list', 'dl_midi');
      i.addEventListener('change', () => commit({ kind: 'midi', file: i.value.trim() }));
      out.append(el('div', { class: 'row' }, el('label', {}, 'file'), i, dl));
    }
    return out;
  }

  private renderZone(box: HTMLElement, z: Zone): void {
    const ed = this.ed;
    const id = z.id;
    const edit = (label: string, fn: (zz: Zone) => void) => {
      ed.transact(`Edit zone ${label}`, () => {
        ed.touchZones();
        const zz = ed.zoneById(id);
        if (zz) fn(zz);
      });
    };
    box.append(el('h3', {}, 'Zone properties'), el('div', { class: 'ro' }, `id ${z.id}`));
    const f = el('div', { class: 'fields' });
    const name = el('input', { type: 'text', value: z.name, 'data-key': 'name' });
    name.addEventListener('change', () => edit('name', (zz) => (zz.name = name.value)));
    f.append(el('div', { class: 'row' }, el('label', {}, 'name'), name));
    const fl = el('select', { 'data-key': 'floor' });
    for (const [v, l] of [
      ['-1', 'All floors'],
      ...FLOOR_NAMES.map((n, i) => [String(i), n]),
    ])
      fl.append(el('option', { value: v, selected: String(z.floor) === v }, l));
    fl.addEventListener('change', () => edit('floor', (zz) => (zz.floor = Number(fl.value))));
    f.append(el('div', { class: 'row' }, el('label', {}, 'floor'), fl));
    const rectRow = el('div', { class: 'row' });
    for (const k of ['x', 'y', 'w', 'h'] as const) {
      const i = el('input', { type: 'number', value: String(z[k]), style: 'width:44px', 'data-key': k, title: k });
      i.addEventListener('change', () => edit(k, (zz) => (zz[k] = Math.max(k === 'w' || k === 'h' ? 1 : -1e9, Math.floor(Number(i.value) || 0)))));
      rectRow.append(el('label', { style: 'min-width:0' }, k), i);
    }
    f.append(rectRow);
    f.append(
      this.musicEditor(z.music, '(inherit / keep playing)', (m) =>
        edit('music', (zz) => {
          if (m) zz.music = m;
          else delete zz.music;
        }),
      ),
    );
    const enumSel = <T extends string>(key: 'reverb' | 'ambience', vals: T[]) => {
      const s = el('select', { 'data-key': key });
      s.append(el('option', { value: '', selected: !z[key] }, '(inherit)'));
      for (const v of vals) s.append(el('option', { value: v, selected: z[key] === v }, v));
      s.addEventListener('change', () =>
        edit(key, (zz) => {
          if (!s.value) delete zz[key];
          else if (key === 'reverb') zz.reverb = s.value as Reverb;
          else zz.ambience = s.value as Ambience;
        }),
      );
      return el('div', { class: 'row' }, el('label', {}, key), s);
    };
    f.append(enumSel('reverb', REVERBS), enumSel('ambience', AMBIENCES));
    box.append(f, el('div', { class: 'row' }, el('button', { onclick: () => ed.deleteSelection(), style: 'color:#f88' }, 'Delete zone [Del]')));
  }

  // ---- level panel
  renderLevel(): void {
    const ed = this.ed;
    const l = ed.level;
    const box = this.levelBox;
    box.replaceChildren();
    const sky = el('select');
    for (const s of ['afternoon', 'dusk', 'night'] as const) sky.append(el('option', { value: s, selected: l.sky === s }, s));
    sky.addEventListener('change', () =>
      ed.transact('Sky', () => {
        ed.touchMeta();
        ed.level.sky = sky.value as typeof l.sky;
      }),
    );
    const counts = new Map<string, number>();
    for (const e of l.entities) counts.set(e.type, (counts.get(e.type) ?? 0) + 1);
    box.append(
      el('h3', {}, 'Level'),
      el('div', { class: 'ro' }, `${l.width}×${l.height} cells, ${l.floors.length} floors, ${l.zones.length} zones`),
      el('div', { class: 'ro' }, [...counts].map(([k, v]) => `${k}:${v}`).join(' ') || 'no entities'),
      el('div', { class: 'row' }, el('label', {}, 'sky'), sky),
      this.musicEditor(l.defaultMusic, '(none)', (m) => {
        ed.transact('Default music', () => {
          ed.touchMeta();
          if (m) ed.level.defaultMusic = m;
          else delete ed.level.defaultMusic;
        });
        this.renderLevel();
      }),
    );
  }

  // ---- validation
  validate(show: boolean): number {
    const ed = this.ed;
    ed.issues = runValidation(ed.level);
    ed.emit('issues');
    const errs = ed.issues.filter((i) => i.severity === 'error').length;
    if (show) ed.say(`Validation: ${errs} errors, ${ed.issues.length - errs} warnings.`, errs > 0);
    return errs;
  }

  private renderIssues(): void {
    const ed = this.ed;
    const box = this.issuesBox;
    box.replaceChildren(el('h3', {}, 'Validation'));
    const list = el('ul', { class: 'issues' });
    if (!ed.issues.length) list.append(el('li', { class: 'ok' }, 'No issues (press Validate to re-check).'));
    for (const i of ed.issues) {
      const where = i.x !== undefined ? ` @${i.x},${i.y}${i.floor !== undefined ? ' F' + i.floor : ''}` : '';
      list.append(
        el(
          'li',
          {
            class: i.severity,
            title: 'Click to show',
            onclick: () => {
              if (i.x === undefined || i.y === undefined) return;
              if (i.floor !== undefined) ed.setFloor(i.floor);
              this.r.centreOn(i.x, i.y);
              ed.focusMark = { x: i.x, y: i.y, until: performance.now() + 1800 };
              const e = ed.entityAt(i.x, i.y);
              if (e) ed.select({ kind: 'entity', id: e.id });
              ed.redraw();
            },
          },
          `${i.severity === 'error' ? '✖' : '⚠'} ${i.message}${where}`,
        ),
      );
    }
    box.append(el('div', { class: 'row' }, el('button', { onclick: () => this.validate(true) }, 'Validate now')), list);
  }

  // ---- file operations
  private hasWork(): boolean {
    return this.ed.history.undoStack.length > 0;
  }

  private async newMap(): Promise<void> {
    const w = Math.max(8, Math.min(1000, Math.floor(Number(this.newW.value) || 200)));
    const h = Math.max(8, Math.min(1000, Math.floor(Number(this.newH.value) || 220)));
    if (this.hasWork() && !(await confirmDialog('New map', `Discard the current map and start a new ${w}×${h} map? (Export first if you want to keep it.)`, 'Discard'))) return;
    this.ed.loadLevel(createEmptyLevel(w, h, 'Untitled'));
    this.r.fit();
    this.ed.say(`New map ${w}×${h}.`);
  }

  private async openFile(file: File): Promise<void> {
    try {
      const text = await file.text();
      const level = deserializeLevel(text);
      if (!level.width || !level.height) throw new Error('missing width/height');
      if (this.hasWork() && !(await confirmDialog('Open map', `Replace the current map with "${file.name}"?`, 'Open'))) return;
      this.ed.loadLevel(level);
      this.r.fit();
      this.validate(false);
      this.ed.say(`Opened ${file.name}.`);
    } catch (err) {
      this.ed.say(`Could not open ${file.name}: ${(err as Error).message}`, true);
    }
  }

  private presetSelect(): HTMLSelectElement {
    const sel = el('select', { title: 'Start from a preset level' }) as HTMLSelectElement;
    sel.append(el('option', { value: '' }, 'Presets…'));
    PRESETS.forEach((p, i) => sel.append(el('option', { value: String(i), title: p.blurb }, p.name)));
    sel.addEventListener('change', () => {
      const p = PRESETS[Number(sel.value)];
      sel.value = '';
      if (p) void this.loadPreset(p);
    });
    return sel;
  }

  private async loadPreset(p: Preset): Promise<void> {
    if (this.hasWork() && !(await confirmDialog('Load preset', `Replace the current map with "${p.name}"?\n\n${p.blurb}`, 'Load'))) return;
    this.ed.loadLevel(p.build());
    this.r.fit();
    this.validate(false);
    this.ed.say(`Loaded preset: ${p.name}. ${p.blurb}`);
  }

  private async loadDemo(): Promise<void> {
    let res: Response;
    try {
      res = await fetch('maps/demo.json', { cache: 'no-store' });
    } catch {
      this.ed.say('Could not reach /maps/demo.json.', true);
      return;
    }
    const text = res.ok ? await res.text() : '';
    let level;
    try {
      if (!res.ok) throw new Error();
      level = deserializeLevel(text);
      if (!level.width || !level.height) throw new Error();
    } catch {
      this.ed.say('No demo map yet: public/maps/demo.json does not exist (or is not a level file).', true);
      return;
    }
    if (this.hasWork() && !(await confirmDialog('Load demo', 'Replace the current map with the demo map?', 'Load'))) return;
    this.ed.loadLevel(level);
    this.r.fit();
    this.validate(false);
    this.ed.say('Loaded demo map.');
  }

  save(): void {
    const ed = this.ed;
    const errs = this.validate(false);
    const name = (ed.level.name || 'level').replace(/[^\w.-]+/g, '_');
    download(`${name}.json`, serializeLevel(ed.level));
    autosave(ed);
    ed.say(`Exported ${name}.json${errs ? ` (${errs} validation errors, see panel)` : ''}.`, errs > 0);
  }

  playtest(spawn?: { x: number; y: number; floor: number }): void {
    const ed = this.ed;
    const errs = this.validate(false);
    try {
      localStorage.setItem(PLAYTEST_KEY, serializeLevel(ed.level));
    } catch (err) {
      ed.say(`Play-test failed to store map: ${(err as Error).message}`, true);
      return;
    }
    let url = 'index.html?map=playtest';
    if (spawn) url += `&spawn=${spawn.x},${spawn.y},${spawn.floor}`;
    window.open(url, '_blank');
    ed.say(`Play-test opened${spawn ? ` at ${spawn.x},${spawn.y} (floor ${spawn.floor})` : ''}${errs && !spawn ? ` — ${errs} validation errors` : ''}.`, errs > 0 && !spawn);
  }

  // ---- context menu
  contextMenu(cell: { x: number; y: number }, cx: number, cy: number): void {
    const ed = this.ed;
    this.closeContextMenu();
    const f = ed.floor;
    const e = ed.entityAt(cell.x, cell.y);
    const z = ed.zoneAt(cell.x, cell.y);
    const item = (label: string, fn: () => void) =>
      el(
        'div',
        {
          onclick: () => {
            this.closeContextMenu();
            fn();
          },
        },
        label,
      );
    const m = el(
      'div',
      { class: 'ctxmenu' },
      el('div', { class: 'hdr' }, `cell ${cell.x},${cell.y} · ${FLOOR_NAMES[f]}`),
      item('▶ Play from here', () => this.playtest({ x: cell.x, y: cell.y, floor: f })),
      item('Move spawn here', () => {
        ed.transact('Move spawn', () => {
          ed.touchEntities();
          const s = ed.level.entities.find((x) => x.type === 'spawn');
          if (s) {
            s.x = cell.x;
            s.y = cell.y;
            s.floor = f;
          } else ed.addEntity({ id: ed.newEntityId('spawn'), type: 'spawn', x: cell.x, y: cell.y, floor: f, facing: 'N' });
        });
      }),
      item('Pick materials here', () => {
        const w = ed.get(f, 0, cell.x, cell.y);
        const fl = ed.get(f, 1, cell.x, cell.y);
        const c = ed.get(f, 2, cell.x, cell.y);
        if (w) ed.wallMat = w;
        if (fl) ed.floorMat = fl;
        if (c) ed.ceilMat = c;
        ed.emit('tool');
        ed.say('Picked materials.');
      }),
      e ? item(`Select ${e.type}`, () => ed.select({ kind: 'entity', id: e.id })) : null,
      e
        ? item(`Delete ${e.type}`, () => {
            ed.select({ kind: 'entity', id: e.id });
            ed.deleteSelection();
          })
        : null,
      z ? item(`Select zone "${z.name}"`, () => ed.select({ kind: 'zone', id: z.id })) : null,
      item('Centre view here', () => this.r.centreOn(cell.x, cell.y, ed.view.scale)),
    );
    document.body.append(m);
    const b = m.getBoundingClientRect();
    m.style.left = `${Math.min(cx, window.innerWidth - b.width - 4)}px`;
    m.style.top = `${Math.min(cy, window.innerHeight - b.height - 4)}px`;
    this.ctxMenu = m;
  }
  private closeContextMenu(): void {
    this.ctxMenu?.remove();
    this.ctxMenu = null;
  }

  // ---- keyboard
  private bindKeys(): void {
    const ed = this.ed;
    window.addEventListener('keydown', (e) => {
      if (document.querySelector('.modal-bg')) return;
      const mod = e.ctrlKey || e.metaKey;
      if (isTyping(e)) {
        if (e.key === 'Escape') (e.target as HTMLElement).blur();
        return;
      }
      const k = e.key.toLowerCase();
      if (mod && k === 'z') {
        e.preventDefault();
        if (e.shiftKey) ed.redo();
        else ed.undo();
        return;
      }
      if (mod && k === 'y') {
        e.preventDefault();
        ed.redo();
        return;
      }
      if (mod && k === 's') {
        e.preventDefault();
        this.save();
        return;
      }
      if (mod || e.altKey) return;
      const tool = TOOLS.find((t) => t.key.toLowerCase() === k);
      if (tool) {
        ed.setTool(tool.id);
        return;
      }
      switch (e.key) {
        case '1':
        case '2':
          ed.setFloor(Number(e.key) - 1);
          break;
        case '0':
          this.r.fit();
          break;
        case 'g':
        case 'h':
        case 'x':
        case 'j': {
          const key = ({ g: 'showGrid', h: 'showGhost', x: 'showCeil', j: 'showZones' } as const)[e.key];
          ed[key] = !ed[key];
          for (const t of this.toggles) t.input.checked = ed[t.key];
          ed.redraw();
          break;
        }
        case 'q': {
          const i = BRUSHES.findIndex((b) => b.id === ed.brush);
          ed.brush = BRUSHES[(i + 1) % BRUSHES.length].id;
          ed.say(`Brush: ${BRUSHES[(i + 1) % BRUSHES.length].label}`);
          this.renderToolOptions();
          break;
        }
        case '[':
        case ']':
          ed.brushSize = Math.max(1, Math.min(15, ed.brushSize + (e.key === ']' ? 1 : -1)));
          ed.say(`Brush size ${ed.brushSize}`);
          this.renderToolOptions();
          ed.redraw();
          break;
        case 'r':
        case 'R':
          if (ed.tool === 'stamp') {
            ed.stampRot = (ed.stampRot + 1) % 4;
            this.renderToolOptions();
            ed.redraw();
          } else ed.rotateSelection();
          break;
        case 'Delete':
        case 'Backspace':
          e.preventDefault();
          ed.deleteSelection();
          break;
        case 'Escape':
          this.closeContextMenu();
          this.input.abort();
          if (ed.tool === 'maze' && ed.mazeRect) {
            ed.mazeRect = null;
            this.renderToolOptions();
            ed.redraw();
          } else ed.select(null);
          break;
      }
    });
  }
}

// ---------------------------------------------------------------------------
// persistence

export function autosave(ed: Editor): boolean {
  try {
    localStorage.setItem(AUTOSAVE_KEY, serializeLevel(ed.level));
    ed.dirty = false;
    return true;
  } catch (err) {
    ed.say(`Autosave failed: ${(err as Error).message}`, true);
    return false;
  }
}

export function restoreAutosave(): ReturnType<typeof deserializeLevel> | null {
  try {
    const s = localStorage.getItem(AUTOSAVE_KEY);
    if (!s) return null;
    const l = deserializeLevel(s);
    return l.width && l.height ? l : null;
  } catch {
    return null;
  }
}
