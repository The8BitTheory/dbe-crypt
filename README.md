# Crystal Crypt

An Eye-of-the-Beholder-like demo for the Commodore 128 (80 columns, VDC with 64 KB VRAM) on the
[Dungeon Boring Engine](../dungeonboringengine) 0.2 and VDC-BASIC v3. Built to find out what tooling the suite still
lacks: see [GAPS.md](GAPS.md). Graphics: Dungeon Crawler Limited Jam 2025 asset pack by captaincoder (CC0,
`art/pack/LICENSE`); font from Crawl 128 (MIT, `art/font.bmp`). Own code and data: Unlicense (`LICENSE`).

## Play

`build/crypt-blitz.d81` (compiled, recommended) or `build/crypt.d81` (interpreted, slow). Both autoboot:
`x128 -80col -VDC64KB -drive8type 1581 -autostart build/crypt-blitz.d81`.

Party: Bram the knight (front, melee) and Odo the mage (sparks, range 3, 2 MP each; MP regenerate).
Keys: **W/S** forward/back, **A/D** sideways, **Q/E** turn (free), **1** Bram attacks, **2** Odo casts,
**SPACE** use (door, lever, locked door with key, shrine door with crystal, stairs), **P** potion, **R** rest,
**X** quit. Moving, attacking, using and resting take a turn; then the monsters act.

1. **Sunken Crypt**: pull the lever to raise the gate of the ossuary, take the key, unlock the door to the stairs.
2. **Crystal Caves**: find the vault key, take the teleporter to the east half, open the vault: blue crystal, stairs.
3. **Sky Shrine**: a courtyard under the night sky; the crystal opens the shrine. Slay the demon.

## Build and test

```sh
node tools/build.js [--blitz] [--budget] [--test]   # build/crypt.d81, build/crypt-blitz.d81 (--test: no TRAP)
node tools/preview.js crypt shot.png 1,14,E 4,12,N+0@4,10    # screen previews without the emulator
node tools/vice_play.js --bot levels/walkthrough.json [--disk build/crypt-blitz.d81] [--shots DIR] [--profile]
```

Visual correctness is checked in **Z64K** (exact VDC), not with VICE screenshots: the VICE bot run gives the key
sequence and the expected pictures (from the VRAM, with the bitmap), Z64K plays prefixes of it and its VDC frame is
compared per chunky pixel:

```sh
node tools/build.js --blitz --test && node tools/build.js --blitz --keyhook      # crypt-keys-blitz.d81: keys from a file
node tools/vice_play.js --bot levels/walkthrough.json --disk build/crypt-blitz.d81 --shots build/shots \
     --save-keys build/gen/bot-keys.txt
tools/z64k_visual.py                    # checkpoints every 25 keys + end; diffs in build/z64k/visual/
```

Needs java 21, Xvfb, `~/.local/share/z64k/Z64K.jar` and vdc-basic `test/z64k.py`. Result 2026-11-28 (3D view chunky, HUD optically 320 x 240, 120 rows): 9 of 9
checkpoints of the walkthrough pixel-identical, victory (exit code 101).

Needs `~/git/dungeonboringengine` (DBE_DIR), `~/git/vdc-basic` (VDCBASIC_DIR), the Blitz! compiler
(`~/git/blitz-compiler`, BLITZC), Node ≥ 24, Python 3, cc65, VICE 3.10. VICE tests use port DBE_VICE_PORT (6631-6649).

| Path | Content |
|---|---|
| `project.toml` | levels, VRAM pool, sprite set numbers, items |
| `art/art.toml`, `tools/mkart.js`, `tools/pal.js` | pack tiles → wall/floor/ceiling atlases, sprite sheets, sky; palette mapping |
| `tools/mkhud.js` | HUD picture, font, icon stash |
| `levels/<name>/` | map and texture TOMLs per level; `levels/walkthrough.json` bot plan |
| `game/crypt.bas` | the game (BASIC 7 + VDC-BASIC, Blitz!-compatible) |
| `tools/build.js` | project build (layout, `levels.tab`, disks) |
| `tools/vice_play.js`, `tools/route.js`, `tools/preview.js` | tests and previews |
| `docs/measurements.md` | timing |
