// Map tool entry point (editor.html).

import './editor.css';
import { Editor } from './editor';
import { Renderer } from './render';
import { Input } from './tools';
import { UI, autosave, restoreAutosave } from './ui';

const canvas = document.getElementById('map') as HTMLCanvasElement;
const restored = restoreAutosave();
const ed = new Editor(restored ?? undefined);
const renderer = new Renderer(canvas, ed);
let ui: UI | null = null;
const input = new Input(ed, renderer, canvas, {
  contextMenu: (cell, x, y) => ui?.contextMenu(cell, x, y),
  status: (cell) => ui?.status(cell),
});
ui = new UI(ed, renderer, input);

ed.loadLevel(ed.level); // initialises caches/dirty state
ed.dirty = false;
requestAnimationFrame(() => renderer.fit());
ed.say(restored ? `Restored autosave "${restored.name}".` : 'New 200×220 map. Autosaves to this browser.');

setInterval(() => {
  if (ed.dirty) autosave(ed);
}, 3000);
window.addEventListener('beforeunload', () => {
  if (ed.dirty) autosave(ed);
});

// Handy for debugging from the console.
Object.assign(window as unknown as Record<string, unknown>, { editor: ed, renderer });
