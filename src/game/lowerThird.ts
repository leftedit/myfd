// The lower third: one bordered panel at the bottom of the screen for every line of text:
// narration ("It's locked."), character speech (typed out), and dialogue choices.

function esc(s: string) {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
}

interface Line {
  el: HTMLDivElement;
  expires: number; // ms timestamp; Infinity while a conversation is open
}

export class LowerThird {
  readonly el = document.createElement('div');
  private lines = document.createElement('div');
  private opts = document.createElement('ol');
  private hint = document.createElement('div');
  private items: Line[] = [];
  private typing: { el: HTMLElement; text: string; shown: number; resolve: () => void } | null = null;
  private onPick: ((i: number) => void) | null = null;
  private sel = 0;
  private dialogue = false;
  private static readonly MAX_LINES = 3;
  private static readonly CHARS_PER_SEC = 45;

  constructor(parent: HTMLElement) {
    this.el.className = 'lower-third';
    this.lines.className = 'lt-lines';
    this.opts.className = 'lt-options';
    this.hint.className = 'lt-hint';
    this.el.append(this.lines, this.opts, this.hint);
    parent.append(this.el);
    let last = performance.now();
    const tick = (now: number) => {
      this.update(now, (now - last) / 1000);
      last = now;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  get inDialogue() {
    return this.dialogue;
  }

  get isTyping() {
    return !!this.typing;
  }

  /** Narration / system message. */
  message(text: string) {
    this.push(`<span class="lt-text">${esc(text)}</span>`, 'narration');
  }

  /** A character (or the player, speaker "You") speaks. Resolves when fully typed. */
  say(speaker: string, text: string, typewriter = true): Promise<void> {
    const cls = speaker === 'You' ? 'you' : 'npc';
    const line = this.push(`<span class="lt-speaker">${esc(speaker)}</span><span class="lt-text"></span>`, cls);
    const target = line.querySelector('.lt-text') as HTMLElement;
    if (!typewriter) {
      target.textContent = text;
      return Promise.resolve();
    }
    this.finishTyping();
    return new Promise((resolve) => {
      this.typing = { el: target, text, shown: 0, resolve };
    });
  }

  /** Complete the line being typed (click / E / Enter). */
  finishTyping() {
    if (!this.typing) return;
    this.typing.el.textContent = this.typing.text;
    const r = this.typing.resolve;
    this.typing = null;
    r();
  }

  beginDialogue() {
    this.dialogue = true;
    this.lines.innerHTML = '';
    this.items = [];
    this.el.classList.add('show', 'dialogue');
  }

  endDialogue() {
    this.dialogue = false;
    this.clearOptions();
    this.el.classList.remove('dialogue');
    const now = performance.now();
    for (const l of this.items) l.expires = now + 4000;
  }

  showOptions(options: string[], onPick: (i: number) => void) {
    this.onPick = onPick;
    this.sel = 0;
    this.opts.innerHTML = options
      .map((o, i) => `<li data-i="${i}"><span class="lt-num">${i + 1}.</span> ${esc(o)}</li>`)
      .join('');
    this.opts.querySelectorAll<HTMLLIElement>('li').forEach((li) => {
      li.addEventListener('mouseenter', () => this.select(Number(li.dataset.i)));
      li.addEventListener('click', (e) => {
        e.stopPropagation();
        this.pick(Number(li.dataset.i));
      });
    });
    this.hint.textContent = `1–${options.length} or click to choose  ·  ↑ ↓ and Enter`;
    this.select(0);
  }

  clearOptions() {
    this.onPick = null;
    this.opts.innerHTML = '';
    this.hint.textContent = '';
  }

  get hasOptions() {
    return !!this.onPick;
  }

  moveSelection(delta: number) {
    const n = this.opts.children.length;
    if (n) this.select((this.sel + delta + n) % n);
  }

  pick(i = this.sel) {
    const cb = this.onPick;
    if (!cb || i < 0 || i >= this.opts.children.length) return;
    this.clearOptions();
    cb(i);
  }

  private select(i: number) {
    this.sel = i;
    this.opts.querySelectorAll('li').forEach((li, k) => li.classList.toggle('sel', k === i));
  }

  private push(html: string, cls: string): HTMLDivElement {
    const el = document.createElement('div');
    el.className = `lt-line ${cls}`;
    el.innerHTML = html;
    this.lines.append(el);
    this.items.push({ el, expires: this.dialogue ? Infinity : performance.now() + 6500 });
    while (this.items.length > LowerThird.MAX_LINES) this.items.shift()!.el.remove();
    this.el.classList.add('show');
    return el;
  }

  private update(now: number, dt: number) {
    if (this.typing) {
      const t = this.typing;
      t.shown = Math.min(t.text.length, t.shown + dt * LowerThird.CHARS_PER_SEC);
      t.el.textContent = t.text.slice(0, Math.floor(t.shown));
      if (t.shown >= t.text.length) this.finishTyping();
    }
    if (this.dialogue) return;
    let changed = false;
    for (const l of this.items) {
      if (now > l.expires && !l.el.classList.contains('gone')) {
        l.el.classList.add('gone');
        changed = true;
      }
    }
    if (changed || this.items.length) {
      this.items = this.items.filter((l) => {
        if (now > l.expires + 700) {
          l.el.remove();
          return false;
        }
        return true;
      });
      if (!this.items.length) this.el.classList.remove('show');
    }
  }
}
