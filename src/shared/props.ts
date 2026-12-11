// Prop catalogue shared by the engine (which builds the models) and the map tool.
// w/h are the footprint in cells when rot = 0 (w along x, h along y).

export interface PropDef {
  key: string;
  name: string;
  w: number;
  h: number;
  solid: boolean; // blocks the player
  height: number; // collision height (m)
  editorColor: string;
  outdoor?: boolean;
}

export const PROPS: PropDef[] = [
  { key: 'reception_desk', name: 'Reception desk', w: 4, h: 1, solid: true, height: 1.1, editorColor: '#6b3a1a' },
  { key: 'keyrack', name: 'Key rack (wall)', w: 1, h: 1, solid: false, height: 0, editorColor: '#8a6a3a' },
  { key: 'bell', name: 'Desk bell', w: 1, h: 1, solid: false, height: 0, editorColor: '#d4b040' },
  { key: 'chair', name: 'Chair', w: 1, h: 1, solid: false, height: 0.9, editorColor: '#7a4a2a' },
  { key: 'armchair', name: 'Armchair', w: 1, h: 1, solid: true, height: 0.9, editorColor: '#8a2a2a' },
  { key: 'sofa', name: 'Sofa', w: 2, h: 1, solid: true, height: 0.9, editorColor: '#8a2a2a' },
  { key: 'table_round', name: 'Round table', w: 1, h: 1, solid: true, height: 0.75, editorColor: '#5a3a1a' },
  { key: 'table_long', name: 'Long dining table', w: 1, h: 3, solid: true, height: 0.75, editorColor: '#5a3a1a' },
  { key: 'bed', name: 'Bed', w: 2, h: 2, solid: true, height: 0.6, editorColor: '#c8b8a0' },
  { key: 'wardrobe', name: 'Wardrobe', w: 1, h: 1, solid: true, height: 2.0, editorColor: '#4a2a12' },
  { key: 'bookshelf', name: 'Bookshelf', w: 1, h: 1, solid: true, height: 2.0, editorColor: '#4a2a12' },
  { key: 'piano', name: 'Grand piano', w: 2, h: 2, solid: true, height: 1.0, editorColor: '#111111' },
  { key: 'bar', name: 'Bar counter', w: 3, h: 1, solid: true, height: 1.1, editorColor: '#5a2a10' },
  { key: 'clock', name: 'Grandfather clock', w: 1, h: 1, solid: true, height: 2.2, editorColor: '#3a2008' },
  { key: 'plant', name: 'Potted plant', w: 1, h: 1, solid: true, height: 1.2, editorColor: '#3a7a2a' },
  { key: 'chandelier', name: 'Chandelier', w: 1, h: 1, solid: false, height: 0, editorColor: '#e8d070' },
  { key: 'lectern', name: 'Lectern', w: 1, h: 1, solid: true, height: 1.2, editorColor: '#6a4020' },
  { key: 'toilet', name: 'Toilet', w: 1, h: 1, solid: true, height: 0.5, editorColor: '#f0f0f0' },
  { key: 'cubicle', name: 'Toilet cubicle (with toilet)', w: 1, h: 2, solid: false, height: 2.0, editorColor: '#9ab0b0' },
  { key: 'urinal', name: 'Urinal', w: 1, h: 1, solid: false, height: 0, editorColor: '#f0f0f0' },
  { key: 'sink', name: 'Sink & mirror', w: 1, h: 1, solid: true, height: 0.9, editorColor: '#e0e8ec' },
  { key: 'painting', name: 'Painting (wall, hangs on the north side)', w: 1, h: 1, solid: false, height: 0, editorColor: '#c89838' },
  { key: 'painting_large', name: 'Painting, large (tall rooms only)', w: 3, h: 1, solid: false, height: 0, editorColor: '#d8a838' },
  { key: 'rug', name: 'Rug', w: 4, h: 3, solid: false, height: 0, editorColor: '#7a2a2a' },
  { key: 'coffee_table', name: 'Coffee table', w: 2, h: 1, solid: true, height: 0.47, editorColor: '#5a3418' },
  { key: 'luggage_trolley', name: 'Luggage trolley', w: 1, h: 1, solid: true, height: 1.75, editorColor: '#c8a040' },
  { key: 'umbrella_stand', name: 'Umbrella stand', w: 1, h: 1, solid: true, height: 0.9, editorColor: '#3a5a6a' },
  { key: 'fireplace', name: 'Fireplace', w: 2, h: 1, solid: true, height: 1.3, editorColor: '#e0d8d0' },
  { key: 'bath', name: 'Bath', w: 1, h: 2, solid: true, height: 0.6, editorColor: '#f0f0f0' },
  { key: 'billiards', name: 'Billiard table', w: 2, h: 3, solid: true, height: 0.9, editorColor: '#2a7a3a' },
  { key: 'tree', name: 'Tree', w: 1, h: 1, solid: true, height: 3, editorColor: '#2a5a1a', outdoor: true },
  { key: 'conifer', name: 'Conifer', w: 1, h: 1, solid: true, height: 3, editorColor: '#1a4a2a', outdoor: true },
  { key: 'topiary', name: 'Topiary', w: 1, h: 1, solid: true, height: 1.8, editorColor: '#2a6a2a', outdoor: true },
  { key: 'lamppost', name: 'Lamp post', w: 1, h: 1, solid: true, height: 3, editorColor: '#222222', outdoor: true },
  { key: 'bench', name: 'Garden bench', w: 2, h: 1, solid: true, height: 0.5, editorColor: '#6a5030', outdoor: true },
  { key: 'car', name: 'Car (1970s saloon)', w: 2, h: 4, solid: true, height: 1.4, editorColor: '#7a6a30', outdoor: true },
  { key: 'fountain', name: 'Fountain', w: 3, h: 3, solid: true, height: 1.0, editorColor: '#7aa0b8', outdoor: true },
  { key: 'statue', name: 'Statue', w: 1, h: 1, solid: true, height: 2.5, editorColor: '#c8c8c0', outdoor: true },
  { key: 'rosebed', name: 'Rose bed', w: 1, h: 1, solid: true, height: 0.6, editorColor: '#a02040', outdoor: true },
  { key: 'pier', name: 'Gate pier', w: 1, h: 1, solid: true, height: 4.2, editorColor: '#7a3a28', outdoor: true },
];

export const PROP_MAP: Record<string, PropDef> = Object.fromEntries(PROPS.map((p) => [p.key, p]));

/** Footprint (w,h) in cells after rotation by rot quarter turns. */
export function propFootprint(def: PropDef, rot: number): { w: number; h: number } {
  return rot % 2 === 0 ? { w: def.w, h: def.h } : { w: def.h, h: def.w };
}
