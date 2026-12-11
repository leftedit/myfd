import { Level, deserializeLevel, validateLevel } from '../shared/level';
import { loadOverrideManifest } from '../engine/textures';
import { buildDemoLevel } from './demoLevel';
import { Game } from './game';
import { UI } from './ui';

async function loadLevel(): Promise<Level> {
  const params = new URLSearchParams(location.search);
  const map = params.get('map') ?? 'demo';
  if (map === 'playtest') {
    const s = localStorage.getItem('hotel.playtest');
    if (s) return deserializeLevel(s);
  }
  if (map === 'builtin') return buildDemoLevel();
  try {
    const res = await fetch(`maps/${encodeURIComponent(map)}.json`);
    if (res.ok && (res.headers.get('content-type') ?? '').includes('json')) return deserializeLevel(await res.text());
  } catch {
    /* fall through */
  }
  console.info('[level] using the built-in demo level');
  return buildDemoLevel();
}

function parseSpawn(): { x: number; y: number; floor: number } | undefined {
  const s = new URLSearchParams(location.search).get('spawn');
  if (!s) return undefined;
  const [x, y, floor] = s.split(',').map(Number);
  if ([x, y].some((v) => Number.isNaN(v))) return undefined;
  return { x, y, floor: floor || 0 };
}

async function boot() {
  const ui = new UI();
  ui.setLoading('Loading the map…');
  await loadOverrideManifest();
  const level = await loadLevel();
  for (const issue of validateLevel(level)) console[issue.severity === 'error' ? 'error' : 'warn']('[level]', issue.message, issue);
  ui.setLoading('Lighting the rooms…');
  await new Promise((r) => setTimeout(r, 30)); // let the text paint before the bake blocks
  const game = new Game(level, ui, parseSpawn());
  game.frame();
  ui.setReady();
  ui.setTitleSaves(Game.readSlots(), (i) => {
    game.start();
    game.loadFrom(i);
  });
  document.addEventListener(
    'click',
    () => {
      game.start();
    },
    { once: true },
  );
  (window as unknown as { game: Game }).game = game; // handy in the console
}

boot().catch((e) => {
  console.error(e);
  const ui = document.getElementById('ui');
  if (ui) ui.innerHTML = `<div style="padding:40px;color:#f88;font-family:monospace">Failed to start: ${String(e)}</div>`;
});
