// Validation: the shared validateLevel plus editor-side checks.

import { getCeiling, getFloor, stairCells, validateLevel, type Level, type ValidationIssue } from '../shared/level';

export function runValidation(level: Level): ValidationIssue[] {
  const issues = validateLevel(level);
  const usedKeys = new Set<string>();
  for (const e of level.entities) if (e.type === 'door' && e.keyId) usedKeys.add(e.keyId);

  for (const e of level.entities) {
    if (e.type === 'stairs' && e.floor + 1 < level.floors.length) {
      const bad = stairCells(e).find((c) => getFloor(level, e.floor + 1, c.x, c.y) !== 0 || getCeiling(level, e.floor, c.x, c.y) !== 0);
      if (bad)
        issues.push({
          severity: 'warning',
          message: 'Stairwell not open: cells over the stairs need no ceiling below and no floor above.',
          x: bad.x,
          y: bad.y,
          floor: e.floor,
        });
    }
    if (e.type === 'door' && e.locked && !e.keyId && !e.message)
      issues.push({ severity: 'warning', message: 'Locked door with no key and no message.', x: e.x, y: e.y, floor: e.floor });
    if (e.type === 'item' && e.model === 'key' && !usedKeys.has(e.itemId))
      issues.push({ severity: 'warning', message: `Key "${e.itemId}" does not open any door.`, x: e.x, y: e.y, floor: e.floor });
  }
  for (const z of level.zones) {
    if (z.w < 1 || z.h < 1) issues.push({ severity: 'warning', message: `Zone "${z.name}" has no area.`, x: z.x, y: z.y, floor: Math.max(0, z.floor) });
  }
  issues.sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'error' ? -1 : 1));
  return issues;
}
