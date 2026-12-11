// Entity defaults and per-type field schemas for the properties panel.

import { DIRS, NPC_IDS, newId, type Entity, type EntityType } from '../shared/level';
import { PROPS } from '../shared/props';
import type { Editor } from './editor';

export type FieldKind = 'text' | 'textarea' | 'number' | 'bool' | 'select' | 'color';

export interface FieldDef {
  key: string;
  label: string;
  kind: FieldKind;
  options?: (string | number)[] | (() => (string | number)[]);
  optional?: boolean; // empty -> key removed
  step?: number;
  datalist?: (ed: Editor) => string[]; // suggestions for text fields
  numeric?: boolean; // select whose values are numbers
}

export const ENTITY_TYPES: EntityType[] = ['door', 'light', 'switch', 'note', 'item', 'prop', 'spawn', 'stairs', 'sound', 'npc'];

export const ENTITY_LABEL: Record<EntityType, string> = {
  door: 'Door',
  light: 'Light',
  switch: 'Switch',
  note: 'Note',
  item: 'Item',
  prop: 'Prop',
  spawn: 'Spawn',
  stairs: 'Stairs',
  sound: 'Sound',
  npc: 'Character',
};

const common: FieldDef[] = [
  { key: 'x', label: 'x', kind: 'number' },
  { key: 'y', label: 'y', kind: 'number' },
  { key: 'floor', label: 'floor', kind: 'select', options: [0, 1], numeric: true },
];

export const ENTITY_FIELDS: Record<EntityType, FieldDef[]> = {
  door: [
    { key: 'axis', label: 'axis', kind: 'select', options: ['x', 'y'] },
    { key: 'style', label: 'style', kind: 'select', options: ['wood', 'panel', 'glass', 'metal', 'gate', 'cubicle'] },
    { key: 'locked', label: 'locked', kind: 'bool' },
    { key: 'keyId', label: 'keyId', kind: 'text', optional: true, datalist: (ed) => ed.itemIds() },
    { key: 'message', label: 'message', kind: 'text', optional: true },
    { key: 'open', label: 'starts open', kind: 'bool' },
  ],
  light: [
    { key: 'color', label: 'color', kind: 'color' },
    { key: 'intensity', label: 'intensity', kind: 'number', step: 0.1 },
    { key: 'radius', label: 'radius (m)', kind: 'number', step: 0.5 },
    { key: 'group', label: 'group', kind: 'text', datalist: (ed) => ed.lightGroups() },
    { key: 'style', label: 'style', kind: 'select', options: ['ceiling', 'wall', 'lamp', 'chandelier', 'lamppost', 'hidden'] },
    { key: 'on', label: 'on', kind: 'bool' },
    { key: 'flicker', label: 'flicker', kind: 'bool' },
  ],
  switch: [
    { key: 'group', label: 'group', kind: 'text', datalist: (ed) => ed.lightGroups() },
    { key: 'facing', label: 'facing', kind: 'select', options: DIRS },
  ],
  note: [
    { key: 'title', label: 'title', kind: 'text' },
    { key: 'style', label: 'style', kind: 'select', options: ['typed', 'hand', 'card'] },
    { key: 'height', label: 'height (m)', kind: 'number', step: 0.01, optional: true },
    { key: 'text', label: 'text', kind: 'textarea' },
  ],
  item: [
    { key: 'itemId', label: 'itemId', kind: 'text' },
    { key: 'name', label: 'name', kind: 'text' },
    { key: 'model', label: 'model', kind: 'select', options: ['key', 'book', 'photo', 'lighter', 'flyer', 'ticket', 'generic'] },
    { key: 'height', label: 'height (m)', kind: 'number', step: 0.01, optional: true },
    { key: 'description', label: 'description', kind: 'textarea' },
  ],
  prop: [
    { key: 'model', label: 'model', kind: 'select', options: () => PROPS.map((p) => p.key) },
    { key: 'rot', label: 'rot (¼ cw)', kind: 'select', options: [0, 1, 2, 3], numeric: true },
    { key: 'inspect', label: 'inspect text', kind: 'textarea', optional: true },
  ],
  spawn: [{ key: 'facing', label: 'facing', kind: 'select', options: DIRS }],
  stairs: [
    { key: 'w', label: 'width', kind: 'number' },
    { key: 'len', label: 'length', kind: 'number' },
    { key: 'dir', label: 'up dir', kind: 'select', options: DIRS },
    { key: 'style', label: 'style', kind: 'select', options: ['carpet', 'stone', 'wood'] },
  ],
  sound: [
    { key: 'sound', label: 'sound', kind: 'select', options: ['drip', 'clock', 'hum', 'fountain', 'radio', 'wind'] },
    { key: 'radius', label: 'radius (m)', kind: 'number', step: 0.5 },
  ],
  npc: [
    { key: 'npcId', label: 'character', kind: 'select', options: NPC_IDS },
    { key: 'facing', label: 'facing at post', kind: 'select', options: DIRS },
  ],
};

export function fieldsFor(type: EntityType): FieldDef[] {
  return [...common, ...ENTITY_FIELDS[type]];
}

export function makeEntity(ed: Editor, type: EntityType, x: number, y: number): Entity {
  const floor = ed.floor;
  const id = newId(type);
  switch (type) {
    case 'door':
      return { id, type, x, y, floor, axis: ed.autoDoorAxis(x, y), style: 'wood', locked: false };
    case 'light':
      return { id, type, x, y, floor, color: '#ffe2b0', intensity: 1, radius: 6, group: '', style: 'ceiling', on: true };
    case 'switch': {
      const groups = ed.lightGroups();
      return { id, type, x, y, floor, group: groups[groups.length - 1] ?? 'lights1', facing: ed.autoFacing(x, y) };
    }
    case 'note':
      return { id, type, x, y, floor, title: 'Note', text: '', style: 'typed', height: 0.76 };
    case 'item': {
      let n = 1;
      const ids = new Set(ed.itemIds());
      while (ids.has(`key_${n}`)) n++;
      return { id, type, x, y, floor, itemId: `key_${n}`, name: 'Key', description: 'A brass key.', model: 'key', height: 0.76 };
    }
    case 'prop':
      return { id, type, x, y, floor, model: ed.propModel, rot: 0 };
    case 'spawn':
      return { id, type, x, y, floor, facing: 'N' };
    case 'stairs':
      return { id, type, x, y, floor, w: 2, len: 5, dir: 'N', style: 'carpet' };
    case 'sound':
      return { id, type, x, y, floor, sound: 'drip', radius: 6 };
    case 'npc':
      return { id, type, x, y, floor, npcId: NPC_IDS[0], facing: 'S' };
  }
}
