# Notes for agents

Crystal Crypt is a test bed for the DBE/VDC-BASIC/Blitz! suite. Its main output is `GAPS.md`: every time something
needs a workaround or a project-local tool, add an entry there.

## Decisions belong to the user

- Ask before any change to game design, visuals, gameplay or what gets cut for VRAM (styles, sprites, textures,
  levels). Do not replace a requested look with a workaround of your own (e.g. the lever must stay a wall overlay).
- Do not change the other repositories (dungeonboringengine, vdc-basic, blitz-compiler): report findings instead.
  The user extends the Blitz! compiler himself.

## Tests

- **Visual correctness only in Z64K** (`tools/z64k_visual.py`), never from VICE screenshots or VRAM renders alone.
  VICE is for logic (bot) and timing.
- Event-driven only: breakpoints, debug cartridge, process end; no sleeps or fixed waits. Timeouts are guards.
- VICE on its own monitor port (`DBE_VICE_PORT`, 6631-6649), never 6510; end only your own processes.
- Run the tests that match the change:

| Changed | Run |
|---|---|
| art (`art/`, `tools/mkart.js`, `tools/pal.js`), maps, textures | `node tools/build.js --budget --no-disk`, previews; then bot + Z64K visual |
| HUD (`tools/mkhud.js`) or screen code in `crypt.bas` | build, bot with `--shots`, `tools/z64k_visual.py` |
| game logic in `crypt.bas` | `node tools/build.js --blitz --test`, bot (`vice_play.js --bot`) on the compiled disk |
| `tools/build.js` layout / `levels.tab` | full build with `--budget`, bot, Z64K visual |
| timing work | measure first (prototype), keep results in `docs/measurements.md` with date and commit, never re-measure old versions |
| docs only | nothing |

## Constraints worth knowing

- VRAM pool is the binding limit (crypt 211 bytes free); every wall style costs ~4-7 KB, front-only ~3.9 KB.
- `crypt.bas` must stay Blitz!-compatible: no VDC-BASIC statement directly after THEN/ELSE (use GOSUB), no variables
  Q0-Q9, YY, Y0-Y9; avoid ST, TI, DS, ER, EL as names; only the first two characters of a name count.
- `VMF`/`VMC` with reps 0 means 256: never pass 0.
- Tile indices have fixed roles in every map (0 wall, 1 corridor, 2/3 door, 4 stairs, 5 gate, 6 lever wall,
  7 locked door, 8 shrine door); unused roles are placeholder tiles.
- Opaque tiles need the `occluding` flag, otherwise DBE draws what is behind them.
- Sprite set numbers are global (`project.toml` [sets]); the build assigns sets per level by number.
- Strings in shell heredocs: quote the delimiter (`<<'EOF'`), backticks in Markdown are otherwise executed.
