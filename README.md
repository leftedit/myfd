# myfd — 90s-style exploration engine

A first-person exploration game in the spirit of late-90s adventure games, running entirely in the browser.
See [PLAN.md](PLAN.md) for the design.

## Run it

```bash
npm install
npm run dev
```

- Game: http://localhost:5173/
- Map tool: http://localhost:5173/editor.html

## Controls

| Key | Action |
|---|---|
| WASD / arrows | walk |
| Shift | run |
| C | crouch |
| Mouse | look (click the view to capture the mouse) |
| Click / E | use, open, read, take |
| Tab | inventory (double-click an item to examine it) |
| F | break wind (people nearby will comment) |
| Esc | pause / settings |
| F2 | cycle resolution (320×240 → 640×480 → 1024×768 → native) |
| F3 | debug overlay (fps, position, zone) |
| ` | noclip (debug) |

## Maps

- The game loads `public/maps/<name>.json` from `?map=<name>` (default `demo`).
- `?map=playtest` loads whatever the map tool's Play-test button saved.
- `&spawn=x,y,floor` starts at a cell.
- `?map=builtin` uses the code-built demo directly.
- The demo level is written in code (`src/game/demoLevel.ts`). Running `npm run export:demo` regenerates `public/maps/demo.json`. Once you start editing the demo in the map tool, export from there instead; re-running the script would overwrite your edits.

## Assets

- **Textures** are generated procedurally. To override one:
  1. Put `public/textures/<key>.png` in place, for example `brick.png` or `carpet.png`. The keys are in `src/shared/materials.ts` and `src/engine/textures.ts`.
  2. List the key in `public/textures/overrides.json`, for example `["brick"]`.
- **Music:** MIDI files live in `public/music/`. Zones play either a MIDI file or a generative mood. `npm run gen:assets` regenerates the three original demo tracks.

## Layout

```
src/shared   level format, materials, prop catalogue (shared by game and map tool)
src/engine   textures, level→mesh builder, baked vertex lighting, collision, player, models
src/audio    MIDI parser + sequencer, GM-style synth, generative composer, SFX, reverb
src/game     game loop, interaction, UI overlays, demo level
src/editor   the grid map tool
```

## Conventions

- 1 grid cell = 1 metre.
- x runs east and y runs south (world X/Z).
- Floors are 3.5 m apart.
- A prop at `rot 0` faces south. Each rotation step turns it clockwise: S → W → N → E.

## Playing online (GitHub Pages)

`.github/workflows/pages.yml` builds the game and publishes it to GitHub Pages on every push to `main`.
Turn it on once in the repo: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
The game is then at `https://<user>.github.io/myfd/` and the map tool at `https://<user>.github.io/myfd/editor.html`.
