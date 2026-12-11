// Material registry shared by the engine and the map tool.
// Ids are stored in the level grids; 0 always means "nothing".

export type FootSurface = 'carpet' | 'hard' | 'tile' | 'wood' | 'grass' | 'gravel' | 'tarmac';

export interface MaterialDef {
  id: number;
  key: string; // texture key; also the override filename: public/textures/<key>.png
  name: string;
  editorColor: string; // colour used in the map tool
  height?: number; // walls only (metres). Default = storey height.
  surface?: FootSurface; // floors only
}

export const STOREY_HEIGHT = 3.5; // floor-to-floor
export const CEILING_HEIGHT = 3.3; // underside of ceiling above a floor's base

export const WALLS: MaterialDef[] = [
  { id: 0, key: 'none', name: 'None', editorColor: 'transparent' },
  { id: 1, key: 'plaster', name: 'Plaster', editorColor: '#d8cfb8' },
  { id: 2, key: 'wallpaper', name: 'Wallpaper', editorColor: '#a8763e' },
  { id: 3, key: 'panelling', name: 'Wood panelling', editorColor: '#6b4424' },
  { id: 4, key: 'walltile', name: 'Bathroom tiles', editorColor: '#cfe3e0' },
  { id: 5, key: 'facade', name: 'Hotel facade', editorColor: '#8c7a66' },
  { id: 6, key: 'window', name: 'Window', editorColor: '#5a7fa0' },
  { id: 7, key: 'brick', name: 'Perimeter brick wall (12ft)', editorColor: '#9a4a32', height: 3.66 },
  { id: 8, key: 'hedge', name: 'Hedge', editorColor: '#2f5a26', height: 2.6 },
  { id: 9, key: 'lowwall', name: 'Low stone wall', editorColor: '#a09a8a', height: 0.9 },
  { id: 10, key: 'kitchenwall', name: 'Kitchen tiles', editorColor: '#e8e4d0' },
];

export const FLOORS: MaterialDef[] = [
  { id: 0, key: 'none', name: 'None (void)', editorColor: 'transparent' },
  { id: 1, key: 'carpet', name: 'Patterned carpet', editorColor: '#9a3b1e', surface: 'carpet' },
  { id: 2, key: 'carpetred', name: 'Red carpet', editorColor: '#7a1a1a', surface: 'carpet' },
  { id: 3, key: 'marble', name: 'Marble', editorColor: '#e0dcd0', surface: 'hard' },
  { id: 4, key: 'floortile', name: 'Bathroom tiles', editorColor: '#b8c8c8', surface: 'tile' },
  { id: 5, key: 'parquet', name: 'Parquet', editorColor: '#8a5a2a', surface: 'wood' },
  { id: 6, key: 'grass', name: 'Grass', editorColor: '#4a7a30', surface: 'grass' },
  { id: 7, key: 'gravel', name: 'Gravel', editorColor: '#b0a488', surface: 'gravel' },
  { id: 8, key: 'tarmac', name: 'Tarmac', editorColor: '#454545', surface: 'tarmac' },
  { id: 9, key: 'paving', name: 'Paving stones', editorColor: '#9a9488', surface: 'hard' },
  { id: 10, key: 'lino', name: 'Kitchen lino', editorColor: '#a8a070', surface: 'tile' },
  { id: 11, key: 'flatroof', name: 'Flat roof', editorColor: '#555048', surface: 'gravel' },
];

export const CEILINGS: MaterialDef[] = [
  { id: 0, key: 'none', name: 'None (open)', editorColor: 'transparent' },
  { id: 1, key: 'ceilplaster', name: 'Plaster', editorColor: '#eeeadc' },
  { id: 2, key: 'ceiltile', name: 'Ceiling tiles', editorColor: '#d0ccc0' },
  { id: 3, key: 'ceilornate', name: 'Ornate', editorColor: '#d8c890' },
  { id: 4, key: 'ceilwood', name: 'Wood', editorColor: '#7a5030' },
];

export function wallHeight(id: number): number {
  return WALLS[id]?.height ?? STOREY_HEIGHT;
}

export function isOutdoorWall(id: number): boolean {
  return id === 7 || id === 8 || id === 9;
}
