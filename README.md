# Crystal Crypt (work in progress)

EotB-like demo for the C128 (VDC, 64 KB VRAM) on the Dungeon Boring Engine 0.2 and VDC-BASIC v3, built to find
missing tooling (see GAPS.md). Graphics: Dungeon Crawler Limited Jam 2025 asset pack by captaincoder (CC0,
art/pack/LICENSE); font from Crawl 128 (MIT).

Build: `node tools/build.js [--no-disk] [--budget] [--blitz]` (needs ~/git/dungeonboringengine, ~/git/vdc-basic).
Preview of a level: `node ~/git/dungeonboringengine/tools/js/cli/dbe.js view render build/crypt/scene.toml --out x.png`.
