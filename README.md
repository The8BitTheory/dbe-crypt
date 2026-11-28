# Crystal Crypt

An Eye-of-the-Beholder-like demo for the Commodore 128 (80 columns, VDC with 64 KB VRAM) on the
[Dungeon Boring Engine](https://github.com/The8BitTheory/dungeonboringengine) (DBE) 0.2 and VDC-BASIC v3, compiled
with Blitz! 128. Built to find out what tooling the suite still lacks: see [GAPS.md](GAPS.md).

Graphics: Dungeon Crawler Limited Jam 2025 asset pack by captaincoder (CC0, `art/pack/LICENSE`), font
8px-IBM_BIOS_8x8 from the same pack (CC0, `art/pack/fonts/LICENSE.txt`). Own code and data: Unlicense (`LICENSE`).
Rules for agents working on this repository: [AGENTS.md](AGENTS.md).

## Play

`build/crypt-blitz.d81` (compiled, with VDCSYS, recommended) or `build/crypt.d81` (interpreted, about 4x slower).
Both autoboot: `x128 -80col -VDC64KB -drive8type 1581 -autostart build/crypt-blitz.d81`. Real hardware: C128 with
64 KB VDC RAM and an RGBI monitor; the screen uses 240 raster lines (checked on real hardware, some modern scalers
may not like it).

Party: Bram the knight (melee) and Odo the mage (spark, range 3, 2 MP; MP regenerate every 5 turns).
Keys: **W/S** forward/back, **A/D** sideways, **Q/E** turn (free), **1** Bram attacks, **2** Odo casts,
**SPACE** use (door, lever, locked door with key, shrine door with crystal, stairs), **P** potion (heals the weaker
one), **R** rest, **X** quit. Moving, attacking, using and resting take a turn; then the monsters act (step-based).
Hit feedback: a monster hit is drawn at once in its hurt phase; a hero hit turns the card's name row red with the
damage ("BRAM -3") for one turn.

1. **Sunken Crypt** (skeletons, slimes): the lever on the wall at the end of the alcove raises the gate of the
   ossuary; take the key, unlock the door in front of the stairs.
2. **Crystal Caves** (spiders, wisps): find the vault key in the west half, the teleporter takes you east, the vault
   holds the blue crystal and the stairs.
3. **Sky Shrine** (wisps, demon): a courtyard under the night sky; the crystal opens the shrine; slay the demon.

## How it works

### Screen: one VDC mode, two looks

Bitmap mode with attributes, 80 characters of 8 pixels, 120 character rows of 2 raster lines (registers 0/4/6/7/9 =
127/159/120/133/1, display start R12/13 = 46335, attributes R20/21 = 0, set with `RGW`: `DISP`/`ATTR` of VDC-BASIC
do not take effect in Z64K).

- **3D view** (chunky, 160 x 120 grid): inside the view the bitmap is $0F everywhere, so every attribute byte shows
  two chunky pixels (high nibble left, low nibble right). View 112 x 76 chunky pixels (Westwood geometry
  `geom/view.toml`), rendered by DBE into an **off-screen buffer** in VRAM (stride 56) and copied to the screen with
  one `VMC` at the start of the vertical blank (no half-built pictures).
- **HUD** (optically 320 x 240): everywhere else the bitmap is real; a logical pixel is 2 physical pixels wide and
  1 raster line high. An attribute cell is 4 x 2 logical pixels with 2 colours; every HUD region has a fixed
  background colour and one ink per cell (`tools/mkhud.js`). No transparency outside the view.
- Layout (logical 320 x 240; bitmap byte = 46335 + y * 80 + x / 4, attribute = (y / 2) * 80 + x / 4): view
  X 4-227 Y 4-155; cards X 236-315 (portraits 48 x 48 = pack portraits with Scale2x twice, HP/MP bars 8 x 48);
  log X 4-227 Y 160-235 (9 lines, 27 characters); side box with compass, key/crystal/potion icons, potion count.
- **Overlays** (wall decals): the lever is drawn by the game. mkart paints "wall + lever", the build cuts the
  differing rectangle of the straight-ahead fronts at depth 1-3 into opaque patches (VRAM), the game copies the
  visible one into the view buffer before the screen copy (only when seen straight ahead, nothing in between).

### Memory

VRAM (64 KB):

| Range | Bytes | Content |
|---|---|---|
| 0-9599 ($0000-$257F) | 9 600 | attributes 80 x 120 (view chunky pixels after the copy, HUD colours) |
| 9600-10623 ($2580-$297F) | 1 024 | font: 64 glyphs (codes 32-95), 2 bytes x 8 lines |
| 10624-11271 ($2980-$2C07) | 648 | icon stash: key, crystal, potion (bitmap 6 x 24 + attributes 6 x 12 each) |
| 11272-15527 ($2C08-$3CA7) | 4 256 | off-screen view buffer 56 x 76 |
| 15528-46334 ($3CA8-$B4FE) | 30 807 | level pool (DBE POOLSET 9600-46335): textures, sprites, wallpaper, overlays |
| 46335-65534 ($B4FF-$FFFE) | 19 200 | bitmap, 240 lines x 80 ($0F inside the view, HUD graphics elsewhere) |

Pool per level (start addresses decimal, sizes in bytes; numbers from `build/gen/layout.json`):

| Crypt | | Caves | | Shrine | |
|---|---|---|---|---|---|
| walls (4 styles) 15528 | 18 742 | walls (3 styles) 15528 | 14 828 | walls (2 styles) 15528 | 10 078 |
| floor 34270 | 4 668 | floor 30356 | 4 668 | floor 25606 | 4 668 |
| ceiling 38938 | 2 052 | ceiling 35024 | 1 702 | ceiling 30274 | 2 052 |
| skeleton 40990 | 2 211 | spider 36726 | 3 362 | wisp 32326 | 2 842 |
| slime 43201 | 2 251 | wisp 40088 | 2 842 | demon 35168 | 4 551 |
| key 45452, potion 45610 | 420 | key 42930, potion 43088 | 420 | potion 39719 | 262 |
| lever overlay 45872 | 252 | crystal 43350 | 180 | night sky 39981 | 4 032 |
| **free** | **211** | **free** | **2 805** | **free** | **2 322** |

Bank 0 (CPU): $1300-$16FF VDCSYS (compiled build), $1700-$1BFF DBE VIEW list buffer (BUFSET, fixed list address),
$1C00-$3FFF VDC-BASIC v3, $4001- program (compiled 20 006 bytes up to $8E26, limit $9000; interpreted 8.5 KB),
$9000-$BFFF VRL load buffer (chunks of at most 12 KB, bigger VRLs are split), $C000 test keys (key hook builds),
$C400 `levels.tab` (~1 KB).
Bank 1: $0400-$3FFF BASIC variables (MEMSIZ $4000), $4000 DMP, $5000 map working copy, $6000-$7FFF sprite sets,
$8000 wall DTS, $B000-$E7FF DBE lib, $E800 DVG, $EE00 floor DTS, $F600 ceiling DTS, $FB80 DBG (wallpaper),
$FC00-$FEFF Blitz! runtime.

### Build pipeline (`node tools/build.js`)

1. `geom/view.toml` → DVG + atlas templates (DBE `geom`).
2. `tools/mkart.js`: `art/art.toml` → wall/floor/ceiling atlases painted from the 12 x 12 pack tiles (per-cell
   normalised perspective; `tools/pal.js`: hand palette Endesga 32 → VDC with per-group overrides), sprite sheets,
   night-sky panorama.
3. `tools/mkhud.js`: HUD bitmap + attributes (`huda.vrl` → 0, `hudb.vrl` → 46335), font + stash (`font.vrl`);
   font raster from `tools/mkfont.py` (`art/font8.png`, checked in).
4. Per level (`project.toml` [[level]], `levels/<name>/`): DBE `tex` (walls/floor/ceiling DTS + VRL), sprite sets
   (TOMLs generated from the sheets), optional wallpaper (`bg.toml`), map → DMP, overlay patches; VRAM bases packed
   from the pool start, bank 1 addresses, setter calls (TEXSET, BGSET, SPRITESET by set number, MAPINIT).
5. `levels.tab`: one binary table for the game (fixed calls, per level files, VRAM bases, calls, overlays).
6. Program: `game/crypt.bas` tokenised (interpreted) and Blitz!-compiled (`blitzprep.py` + blitzc, improved
   runtime, `--vdcsys`), boot loader, D81 disks with c1541.

Options: `--blitz` (compiled disk), `--budget` (DBE view budget over all views), `--test` (no TRAP: errors reach
the BASIC error vector), `--keyhook` (keys from a file, end via $D7FF: disks `crypt-keys*.d81`), `--no-disk`, `-q`.
Environment: `CRYPT_VDCSYS=0/1` (override `blitz_vdcsys`), `CRYPT_FS=0` (no FAST during the view, measurements),
`CRYPT_LEVELS=a,b` (build only these levels, experiments), `DBE_DIR`, `VDCBASIC_DIR`, `BLITZC`, `BLITZ_RUNTIME`.

## Tests

| Command | Checks |
|---|---|
| `node tools/build.js --budget --no-disk` | every view of every level fits the VIEW list buffer (A = 0), VRAM pool, bank 1 ranges |
| `node tools/preview.js LEVEL out.png x,y,D[+set@x,y,phase] ...` | screens without emulator (DBE view.js reference + HUD; no overlays) |
| `node tools/vice_play.js --bot levels/walkthrough.json --disk build/crypt-blitz.d81 [--shots DIR] [--save-keys F] [--profile]` | game logic in VICE: a bot plays the whole game from the state probe ($0BF0) and the object list; exit 0 = victory |
| `node tools/vice_play.js KEYS [--shots DIR] [--cycles]` | fixed key sequence (`_` = space); `node tools/route.js LEVEL x,y[,D] ...` plans walks |
| `tools/z64k_visual.py [--at 0,25,...]` | **visual correctness in Z64K** (exact VDC): plays prefixes of the bot's keys, compares the VDC frame per logical pixel with the expected picture of the VICE run |

Visual test, complete sequence (about 10 minutes):

```sh
node tools/build.js --blitz --test && node tools/build.js --blitz --keyhook
node tools/vice_play.js --bot levels/walkthrough.json --disk build/crypt-blitz.d81 --shots build/shots \
     --save-keys build/gen/bot-keys.txt
tools/z64k_visual.py
```

Z64K has no monitor and its `-exitscreenshot` saves only the VIC-II screen of a C128: `tools/z64k/Z64KShot.java`
dumps the VDC frame (MOS8563.pixels, 1024 x 320 RGBI indices) and the VRAM by reflection at the end; the key hook
game waits 25 VDC frames (vblank bit) before it exits through the debug cartridge. Last result (2026-11-28,
`cf6f959`): 10 of 10 checkpoints pixel-identical, victory (exit code 101); VICE bot: victory in 187 keys.

Timing (VICE stopwatch, compiled, per key): turn ~270 000 cycles, step ~560 000 (`docs/measurements.md`).

Requirements: `~/git/dungeonboringengine`, `~/git/vdc-basic`, `~/git/blitz-compiler` (with `--vdcsys`), Node ≥ 24,
Python 3 with PIL, cc65, VICE 3.10 (`x128`, `c1541`), java 21 + Xvfb + `~/.local/share/z64k/Z64K.jar` for Z64K.
VICE tests use the monitor port from `DBE_VICE_PORT` (6631-6649).

## Files

| Path | Content |
|---|---|
| `project.toml` | screen/pool/buffer settings, sprite set numbers, items, levels (sprites, wallpaper, overlays) |
| `geom/view.toml` | view geometry (Westwood 112 x 76, stride 56 for the buffer) |
| `art/art.toml`, `art/pack/`, `art/font8.png` | art sources: wall/floor/ceiling/sprite/sky definitions, pack tiles (CC0), font raster |
| `levels/<name>/` | `map.toml` (DBE map), `walls/floor/ceil.toml` (DBE textures), `bg.toml` (wallpaper); `levels/walkthrough.json` bot plan |
| `game/crypt.bas` | the game (BASIC 7 + VDC-BASIC, Blitz!-compatible) |
| `tools/build.js` | project build; `tools/dbe.js` imports of the DBE library |
| `tools/mkart.js`, `tools/pal.js`, `tools/mkhud.js`, `tools/mkfont.py` | art, palette, HUD, font |
| `tools/vice_play.js`, `tools/route.js`, `tools/preview.js` | VICE harness and bot, route planner, previews |
| `tools/z64k_play.py`, `tools/z64k_visual.py`, `tools/z64k/Z64KShot.java` | Z64K runs and visual test |
| `GAPS.md` | the tooling gaps found (the purpose of the project) |
| `docs/measurements.md` | timing results with date and commit |

## Open points

- Overlays only straight ahead (s = 0); the lever is invisible when its wall is seen from the side.
- VRAM: crypt has 211 bytes left; any new texture costs a wall style or a sprite set.
- Flicker fix (view buffer) still to be judged on real hardware.
- Performance: BASIC is the bottleneck (~180 000 of 270 000 cycles per turn); candidates (integer variables, fewer
  VDC-BASIC statements per frame) are not measured or done yet.
- No automap display, no stairs up, no save game.
