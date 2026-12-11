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

### Saving, golden tickets and mini-games

- **Save / load:** Esc → *Save game* or *Load game*. Type your name and pick one of 3 slots; each slot shows your name and when you saved. Saved games are also offered on the title screen. Saves live in the browser (localStorage), so they belong to that browser on that computer.
- **Golden tickets:** shown top right. Each mini-game pays out one ticket the first time you beat it. They will unlock further games and surprises.
- **Escargot Escape (snail maze):** enter the hedge maze and turn right to find the snail flyer. Five rounds against the clock; arrows/WASD to crawl, Esc to quit. Double-click the flyer in your inventory to play again. Code: `src/game/minigames/snail.ts`.
- **SUPER BILLIARDZ! (pool):** in the Billiard Room, click the white cue ball on the table. Nine-ball, clear the table: always hit the lowest ball first; fouls put the potted balls back. Mouse aims (Shift for fine aim, wheel to zoom); hold the left button, pull the mouse back and push it forward to strike, or hold Space for power. WASD places the cue ball when it's in hand; G guides, V overhead view, R re-rack, Esc quit. A bar jukebox plays original blues and rock (J next song, M music on/off; code in `src/game/minigames/jukebox.ts`). The hotel's own sounds are silenced during mini-games. Clear a rack for a golden ticket. Code: `src/game/minigames/pool.ts`.
- **AMAZEBALLS GOLF:** click the fountain outside the main door (there's a golf ball in the basin). One par-4 hole. A/D or arrows aim (Shift for fine), [ ] or the wheel change club, M hole map, G green grid. Click or Space three times to swing: start, set the power (the pink PIN tick shows roughly what reaches the flag), then stop the marker on the SNAP line; early or late hooks or slices. Wind, trees, bunkers and a pond. Hole out in any number of strokes for a golden ticket. The course is plain real-time 3D; the golfer is rendered once at load with studio lighting and dithered into sprite frames, like the digitised golfers of the era. Code: `src/game/minigames/golf.ts`.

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
