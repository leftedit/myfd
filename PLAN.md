# Hotel Exploration Game — Design & Build Plan

A first-person exploration game in the spirit of late-90s adventure titles (Myst/Riven mood, FPS movement).
Runs entirely in the browser on desktop. No combat — the player explores.

## Agreed decisions

| Area | Decision |
|---|---|
| Look | Late-90s polished ("Riven-ish"): low-poly geometry, filtered textures, baked/vertex lighting, fog, moody palette |
| Controls | WASD + mouselook (pointer lock), walk/run, crouch, click to interact |
| Music | General MIDI synth playing authored `.mid` files **and** a generative ambient composer, from day one |
| Map tool | Top-down grid tile editor, one grid per floor, with a maze generator |
| Textures | Procedural by default; every material has an optional image override slot |
| Setting | 1970s grand hotel, off-season, empty. Unsettling, not gory |
| Interaction (phase 1) | Doors (open/locked/keys), readable notes & inspectable objects, light switches & lighting, inventory |
| Goal | Pure exploration for now. Puzzles and story come later, once the map exists |
| Platform | Desktop browsers. Not optimised for mobile |

## Tech stack

- **TypeScript + Vite**: two pages from one codebase, `index.html` (game) and `editor.html` (map tool).
- **Three.js** for WebGL rendering, deliberately constrained to a period look.
- **Web Audio** for all sound. Music plays through a built-in General MIDI-style synth (oscillators, filters and envelopes, no downloaded soundfont). SF2 support can be added later if we want sampled instruments.
- **No backend.** Maps are JSON files. The editor autosaves to localStorage and can import/export files.

```
src/
  shared/     map format, schema, validation, material definitions
  engine/     renderer, map→mesh builder, player controller, collision, interaction
  audio/      MIDI parser, GM synth wrapper, generative composer, SFX
  game/       game state, inventory, HUD/cursor, notes overlay, boot
  editor/     grid editor UI, tools, maze generator, play-test launcher
public/
  maps/       level JSON files
  music/      .mid files
  textures/   optional image overrides
  soundfont/  GM .sf2
```

## Level format (shared by engine and editor)

- **Grid unit: 1 m.** A level is a set of floors (Ground, First). Each floor has the same width × height covering the **whole grounds**, so stairs and outdoor areas line up.
- **Per cell:** `wall` type (none, brick, plaster, panelling, hedge, perimeter-wall, glass…), `floor` material (carpet, tile, marble, gravel, grass, tarmac…), `ceiling` (none = open sky), optional `stairs` with a direction.
- **Entities**, placed on cells: `door` (material, locked, keyId), `light` (colour, intensity, switch group), `switch`, `note` (title, text), `item` (inventory id), `prop` (furniture, car, lamp-post, statue…), `spawn`, `gate`.
- **Zones** (named rectangles or painted areas): room name, music track or generative mood, ambience, reverb, footstep surface override.
- **Heights:** ground floor at 0 m, first floor at 3.5 m, ceilings 3 m (higher in the conference room and dining hall), perimeter wall 3.66 m (12 ft).

## Engine

**Rendering (late-90s polished)**
- Internal resolution around 640×480, scaled to the window. Bilinear textures, 256×256-ish.
- Lighting: per-vertex (Gouraud-style) plus a baked ambient-occlusion pass on load. Each light switch group toggles a precomputed lighting state. A few dynamic lights only (torch-like lamp, flicker).
- Distance fog. Sky dome with dusk gradient and clouds. Outdoor time of day: afternoon → dusk.
- The map builder merges walls, floors and ceilings into a few meshes per room for speed. Hedges get a leafy texture and slight noise in their silhouette.
- Close-up "inspect" view for objects: a rotating model on a dimmed background.

**Movement & physics (period-appropriate, no physics engine)**
- Quake-style acceleration and friction. Walk about 3 m/s, run about 5.5 m/s, crouch. No jumping, or a very small hop at most.
- Collision: a swept bounding box against grid walls and door colliders. Step-up height 0.4 m, so stairs work as walkable steps. Gravity.
- Head bob, and footstep timing linked to the surface material.

**Interaction**
- Myst-style contextual cursor in the centre of the screen: hand to use, eye to inspect, key when a key fits.
- Doors swing open and closed; a locked door rattles and shows a message. Keys come from the inventory.
- Notes show as a paper overlay with period typewriter or handwritten styling.
- Inventory opens on Tab: a grid of items, each with an inspect view.
- The main gate is always locked in level 1. Interacting with it gives flavour text.

## Audio

- **MIDI engine:** our own small `.mid` parser and sequencer, driving the SF2 synth. Supports tempo changes, looping and crossfading between tracks.
- **Generative composer:** emits MIDI events into the same synth from per-zone mood presets, for example:
  - lobby: sparse piano and strings
  - maze: low drones and celesta
  - toilets: near-silence and dripping
  - conference room: distant ballroom swing
- **Zone system:** entering a zone crossfades music and ambience and changes reverb (dry toilets, big hall, open air).
- **Sound effects:** synthesised or GM-percussion based to start — footsteps per surface, doors, switches, paper, the gate rattle, wind, birds. Sampled sounds can replace them later.

## Map tool

- Canvas-based top-down view with pan and zoom, a floor selector (Ground / First), and the other floor shown ghosted for alignment.
- Tools: paint wall, paint floor, paint ceiling, rectangle and line fill, room tool (walls plus floor in one drag), stairs, eyedropper, erase.
- Entity placement with a properties panel: door lock and key, note text, light group, item id.
- Zone painter with name, music/mood, ambience and reverb.
- Maze generator for a selected rectangle: recursive backtracker with extra loops, a central feature, and an adjustable corridor width.
- Template stamps for common rooms: toilet block (cubicles and sinks), corridor with guest rooms, stair core.
- Validation: unreachable areas, doors not in walls, keys without locks.
- Save and load: localStorage autosave plus JSON import and export.
- **Play-test button** opens the game on the current map at a chosen spawn point.

## Level 1: The Hotel (layout draft, to be refined in the map tool)

Grounds about 160 m × 200 m inside a 12 ft brick perimeter wall. One main gate on the south side, locked.

- **South:** main gate → tree-lined drive → **car park** (a few abandoned 70s cars).
- **Centre:** the **hotel**, about 60 m × 30 m, two floors.
  - **Ground floor:** grand entrance and **reception** (desk, key board, guest book), lounge, **dining hall**, kitchen, **conference/ballroom** (double height), staff corridor, several **toilet blocks**.
  - **First floor:** guest-room corridors (a selection of rooms open), more **toilets**, a balcony overlooking the ballroom, linen rooms.
  - Grand staircase plus a service stair.
- **North and east:** **gardens**: lawns, a fountain, rose beds, topiary, a greenhouse, a gazebo.
- **West:** a large, complex **hedge maze**, about 50 m × 50 m, with a feature in the middle (statue or bench, to be decided).
- Perimeter: 3.66 m brick wall with piers and coping, ivy in places.

## Build phases

1. **Foundation:** Vite + TypeScript project, map format and validation, a small hand-made test map.
2. **Engine core:** renderer and period post-processing, map→mesh builder, procedural materials, player controller with collision and stairs, sky and fog.
3. **Interaction:** cursor, doors and keys, notes, inspect view, switches and lighting states, inventory, locked gate.
4. **Audio:** MIDI parser and sequencer, SF2 synth, music zones and crossfades, generative composer, footsteps and SFX, reverb zones.
5. **Map tool:** grid editor, floors, tools, entities, zones, maze generator, templates, save/load, play-test.
6. **Demo slice (end of phase 1):** reception, a corridor, the grand stairs to a first-floor corridor, one toilet block, the front drive and car park, part of the garden, a small maze, the locked gate. All four interaction types and both music modes are on show.

**Later:** build the full Level 1 layout in the map tool, then lighting and atmosphere polish, then puzzles and story.

## Open questions (can wait)

- Hotel name and branding (signage, guest book, notepaper).
- Exact number of toilets and guest rooms, and which rooms open.
- What sits at the centre of the maze.
- Whether a soundtrack of your own `.mid` files is coming, and roughly when.
