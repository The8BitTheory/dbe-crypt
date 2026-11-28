# Tooling gaps found while building Crystal Crypt (DBE 0.2 + VDC-BASIC v3)

As of 2026-11-27, work in progress (the game program is not written yet).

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
