# Tooling gaps found while building Crystal Crypt (DBE 0.2 + VDC-BASIC v3)

As of 2026-11-28. The demo is playable: 3 levels, interpreted and compiled (with VDCSYS); the walkthrough bot wins
in VICE and the screens are pixel-identical in Z64K. How the project works around each gap: README.md.

1. **No generic project build.** `demo/build.js` is tailored to the demo (fixed file names, DATA line check).
   A game has to write its own: layout of bank 1 and the VRAM pool, disk, tokenising, Blitz!. Here: `tools/build.js` + `project.toml`.
2. **Flat tiles cannot be used as wall/floor styles directly.** `persp.flatPattern` exists only as a library call;
   `dbetex` expects painted atlases. Here: `tools/mkart.js` paints atlases from `art/art.toml`.
3. **persp.js maps world Z, which is uneven in the Westwood preset** (cell depth 0.4/0.54/0.96/1.5): cell-aligned
   tiles do not meet the cell edges. mkart.js normalises per cell (perspective-correct t between the planes).
4. **No palette remapping.** Nearest RGB turns the Endesga 32 pack grey/red; a hand mapping with per-group overrides
   is needed (`tools/pal.js`).
5. **Sprite TOMLs need explicit boxes per image**; sheets of equal frames have to be generated (build.js writes them).
6. **No HUD/fullscreen picture tool and no font converter** (PNG/BMP grid -> VCS font, screen PNG -> chunky VRL).
   Here: `tools/mkhud.js`.
7. **VRL load buffer is not checked against its end.** The crypt walls VRL is 16.4 KB; the tools only check
   bank 1. build.js splits VRLs into chunks (`vrl_max`).
8. **No zone/level switching support in the build**: per-level VRAM packing, re-issuing TEXSET/SPRITESET,
   deleting unused sets. Generated as DATA lines by build.js.
9. **DBE tools are not a package**: imported by path (`tools/dbe.js`, `DBE_DIR`).
10. **VRAM pool is the binding limit.** Level 1 at 112 x 76: 5 wall styles, textured floor, 4 sprite sets.
    Front-only styles (door, stairs, lever) still cost ~4 KB each; fronts cannot be shared between styles (lever =
    wall + decal duplicates the whole wall front). Taken: open doors become plain corridor (no arch style), ceiling
    as ROWS (0 VRAM), floor only to depth 1 ("light radius"). The tools report VRAM per set but nothing plans a
    level against the pool; build.js does.
13. **Bands are the normal case, not the far view.** The band image of a depth is drawn whenever the whole row has
    the same floor/ceiling style (every corridor). Painting them as a plain colour gives black floors. The manual
    does not say this.
14. **A solid image in colour 1 counts as "not painted"** (`isTemplate`: the template kernel is colour 1), so a
    dark-grey ceiling band silently disappears ("Style 0 without image"). Workaround: dither 0x10.
15. **Monster sprites need their own palette**: the pack relies on dark outlines against a lighter background; on
    the dark floor they vanish. Per-group overrides in pal.js.
16. **No screen preview with HUD**: `dbe view render` gives the window only; `tools/preview.js` composes HUD +
    view + objects for a list of positions.
11. `map.outside` is mandatory but not mentioned in the manual's quick map example (minor).
12. "VMS bound 2421/1300" is reported for the walls without saying whether that is an error.
17. **Sprite foot point must lie inside the picture** (dbespr): floating monsters (wisp) need transparent padding
    rows below the picture to be lifted. Images above the window top only warn.
18. **Tile indices are per map**, but game logic needs stable roles (door, lever, stairs ...). Every map repeats the
    same tile order with placeholder tiles. A shared tile table (or named roles in the DMP) is missing.
19. **The chunky setup of the DBE demo shows 120 rows** (register 6 = 120, sync 133) while its bitmap covers 100;
    nothing documents which is meant. Crystal Crypt uses 100 rows (register 6 = 100, register 7 = 128 as in
    VDC-BASIC chapter 10, bitmap 16000 bytes). A shared, documented screen setup for DBE games is missing.
20. **No game-side test harness.** DBE's VICE tests are tied to the demo. This project needed: a play harness with
    key injection, VRAM screenshots, error/BRK/direct-mode detection (`tools/vice_play.js`), a state probe in the
    game, a route planner and a walkthrough bot. The BASIC error vector must be read after boot, CHRIN is also
    called by DS reads, END reaches the error vector with code 128.
21. **Blitz! compiler limit below the real one**: with the improved runtime the compiler fails with
    `ILLEGAL QUANTITY` as soon as the program end passes $7FFF (16-bit integer arithmetic in the compiler), although
    the memory map allows up to $9000. Generated DATA lines cost 2.1 KB compiled; moved to a binary `levels.tab`.
    Line numbers of RESTORE targets above 32767 are suspect too.
22. **VMF/VMC with reps 0 means 256** (documented for count, not obvious for reps): a full HP bar overwrote the
    font. A guard or a warning in VDC-BASIC would help.
23. **No profiler for the game loop.** Breakdown engine / VCL / BASIC needed custom breakpoints. Result
    (docs/measurements.md): engine + VCL ~90 k cycles per frame, but every VDC-BASIC statement in the compiled program
    costs ~20 k because Blitz! hands it to the interpreter; HUD updates are expensive.
24. **No HUD/UI layer**: bars, icons, log scrolling, text are hand-written VMF/VMC/VMP with hard-coded addresses
    shared between mkhud.js and crypt.bas by convention only.
25. **blitzc --vdcsys (VDC-BASIC as USR/SYS) does not cover what a DBE game uses.** Supported: VDL VMC VMF SYN RGW
    RGO RGA RGD RST DISP ATTR VDM VDR, VMC/VMF only with 3 parameters; anything else is an error. crypt.bas also needs
    per frame VCL (the VIEW list), VMP (compass, log), VMF with reps/step (HP/MP bars), VMC with reps/steps (log
    scroll, icons, dead portrait); at setup/level load VMW, VCS, RXV. VDCSYS loads to $1300, the DBE default VIEW
    buffer: moved to $1700-$1BFF (`project.toml` buffer, passed to BUFSET via levels.tab). Program lines must leave
    room for the init line after line 0. Since blitzc 7f4deb9 (VMW, VCL, VMC/VMF with reps/steps, `::` fallback)
    the game compiles with VDCSYS (`blitz_vdcsys`, `CRYPT_VDCSYS=0/1`); gain measured: -1.4 % per turn, -2.7 % per
    step (docs/measurements.md).
26. **VICE is not good enough for visual checks of the VDC, and VRAM renders hide display errors.** Two display
    bugs were invisible in the VRAM-based pictures: (a) with the 120-row setup of the DBE demo the bitmap ($0F)
    covers only 100 rows; rows 100-119 show the left colour of each attribute byte twice (garbled log text; fixed by
    using 100 rows only); (b) `DISP`/`ATTR` of VDC-BASIC
    do not take effect in Z64K (attribute start stays $0800; `RGW 12/13/20/21` works; the DBE demo uses DISP/ATTR
    too). To be checked in VDC-BASIC/Z64K. Z64K has no monitor and its `-exitscreenshot` only saves the VIC-II screen
    of the C128: `tools/z64k/Z64KShot.java` dumps the VDC frame (MOS8563.pixels, 1024 x 320 RGBI indices) and the
    VRAM by reflection; `tools/z64k_play.py` / `tools/z64k_visual.py` compare it per chunky pixel with the
    expected picture (game key hook instead of a monitor; the game waits two VDC frames before it exits, otherwise the
    frame dump lags one frame behind).
27. **Split look in one mode needs project tooling only**: 3D view chunky (bitmap $0F) and HUD in a real bitmap
    (optically 320 x 240, a logical pixel = 2 physical pixels x 1 line, 2 colours per 4 x 2 cell, fixed background
    per region) work with VDC-BASIC and DBE unchanged. Missing in the suite: a HUD/bitmap converter with attribute
    cells (`tools/mkhud.js`), a font rasteriser for TTF pixel fonts (`tools/mkfont.py`), a reference renderer for
    bitmap + attributes (`vice_play.js` screenPng).
28. **Wall styles are too expensive for small wall details**: a lever as front-only wall style costs 3.9 KB VRAM;
    it became a floor item (sprite, ~0.3 KB). The 8 sprite set numbers are global, so crystal (caves) and lever
    (crypt) share set 7; the build assigns sets per level by number.
29. **Z64K renders not every frame in warp mode**: before its frame dump the game waits 25 VDC frames (vblank bit);
    2 were not always enough.
30. **No double buffer in the engine setup**: VIEW + VCL write into the visible screen; for ~3 frames one sees the far
    parts before the near walls (flicker, "behind the walls"). Fix in the project: the view goes into an
    off-screen buffer in VRAM (geometry stride = VW, 4256 bytes) and one VMC copies it in the vertical blank. Costs
    4.3 KB of the pool per level (paid with: no crystal walls, monsters scale 3, demon scale 4, no skeleton in
    the shrine) and ~40 000 cycles per picture.
31. **No wall decals in DBE**: the lever on the wall is an overlay of the game: mkart paints wall + decal, the build
    cuts the differing rectangle of the straight-ahead fronts (depth 1-3) into opaque patches, the game copies the
    visible one into the buffer before the screen copy. Only straight ahead (s = 0); an engine feature would need
    more than the 282 bytes reserve of the lib.
32. **Non-occluding flags on opaque tiles draw hidden things**: the gate tile lacked `occluding`, so monsters behind
    the closed bars were drawn (and visible while the picture was built). dbemap could warn when all face images of a
    tile are occluding but the tile flag is missing.
