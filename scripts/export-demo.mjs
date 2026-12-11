// Writes the code-built demo level to public/maps/demo.json (for the map tool and the game).
// Usage: npm run export:demo
import { createServer } from 'vite';
import { writeFileSync, mkdirSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const server = await createServer({ root, server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' });
try {
  const { buildDemoLevel } = await server.ssrLoadModule('/src/game/demoLevel.ts');
  const { serializeLevel, validateLevel } = await server.ssrLoadModule('/src/shared/level.ts');
  const level = buildDemoLevel();
  for (const i of validateLevel(level)) console.log(`[${i.severity}] ${i.message}${i.x !== undefined ? ` @ ${i.x},${i.y} f${i.floor}` : ''}`);
  mkdirSync(resolve(root, 'public/maps'), { recursive: true });
  const out = resolve(root, 'public/maps/demo.json');
  writeFileSync(out, serializeLevel(level));
  console.log(`Wrote ${out} (${level.width}x${level.height}, ${level.entities.length} entities, ${level.zones.length} zones)`);
} finally {
  await server.close();
}
