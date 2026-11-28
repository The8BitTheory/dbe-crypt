// HUD and font. The chunky screen of the DBE demo setup is 160 x 120 (80 bytes x 120 rows of attributes, register
// 6 = 120), so the HUD is one picture of 9600 bytes, packed as VRL and unpacked to VRAM 0 once. The font (Crawl 128
// font.bmp, 6 x 6, 96 glyphs from the space) and the icon stash go to the start of the VRAM pool (font.vrl).
//
// Screen layout (pixels; byte = x / 2; address = y * 80 + x / 2). crypt.bas uses the same numbers.
//   view        x 2-113, y 2-77 (geometry origin 161)
//   cards       k = 0, 1: inner x 118-157, y 2+38k - 37+38k; portrait 24 x 24 at (120, 4+38k);
//               HP bar x 146-149, MP bar x 152-155 (mage only), y 4+38k - 27+38k; name at (120, 30+38k)
//   side box    inner x 118-157, y 79-117: compass at (120, 81), icons key (120, 89), crystal (134, 89),
//               potion (146, 89), potion count at (148, 103)
//   log         inner x 2-113, y 81-116: 6 lines at y 81 + 6i, 18 characters from x 4
//   stash       in the pool right after the 96 glyphs (FONT + 1728): key, crystal, potion (6 bytes x 12 rows each,
//               packed), dead portrait (12 bytes x 24 rows) -> offsets 0, 72, 144, 216
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { lib } from './dbe.js';
import { ROOT, tile, PALETTE } from './pal.js';

const { decodeImage } = await lib('core/io/image.js');
const VRL = await lib('core/vrl.js');
const { encodePng } = await lib('core/io/png.js');

const W = 160, H = 120;

function screen() {
  const px = Array.from({ length: H }, () => new Array(W).fill(0));
  const rect = (x0, y0, x1, y1, c) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) px[y][x] = c; };
  const bevel = (x0, y0, x1, y1) => {          // inner black box with a stone frame around it
    rect(x0 - 1, y0 - 1, x1 + 1, y0 - 1, 14); rect(x0 - 1, y0 - 1, x0 - 1, y1 + 1, 14);
    rect(x0 - 1, y1 + 1, x1 + 1, y1 + 1, 0); rect(x1 + 1, y0 - 1, x1 + 1, y1 + 1, 0);
    rect(x0, y0, x1, y1, 0);
  };
  const put = (rows, x0, y0, s = 1) => rows.forEach((r, y) => r.forEach((c, x) => {
    if (c === null) return;
    for (let j = 0; j < s; j++) for (let i = 0; i < s; i++) px[y0 + y * s + j][x0 + x * s + i] = c;
  }));
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {        // dark stone with joints
    const row = Math.floor(y / 5), off = row % 2 ? 6 : 0;
    px[y][x] = (y % 5 === 4 || (x + off) % 12 === 11) ? 0 : 1;
  }
  bevel(2, 2, 113, 77);
  for (const k of [0, 1]) {
    bevel(118, 2 + 38 * k, 157, 37 + 38 * k);
    rect(146, 4 + 38 * k, 149, 27 + 38 * k, 8);                   // HP bar background, filled at runtime
  }
  rect(152, 42, 155, 65, 2);                                       // MP bar background (mage)
  put(tile('portraits-8'), 120, 4, 2);
  put(tile('portraits-13'), 120, 42, 2);
  bevel(2, 81, 113, 116);
  bevel(118, 79, 157, 117);
  return px;
}

/** icons for the stash, packed byte rows */
function stash() {
  const out = [];
  const pack = (rows) => { for (const r of rows) for (let b = 0; b < r.length / 2; b++) out.push(((r[2 * b] ?? 0) << 4) | (r[2 * b + 1] ?? 0)); };
  for (const n of ['keys-0', 'trinkets-6', 'potions-1']) pack(tile(n));
  const dead = Array.from({ length: 24 }, () => new Array(24).fill(1));
  tile('monsters2-72').slice(0, 10).forEach((r, y) => r.forEach((c, x) => {
    if (c !== null) for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) dead[2 + 2 * y + j][2 * x + i] = c === 0 || c === 1 ? 0 : 14;
  }));
  pack(dead);
  return out;
}

function font() {
  const im = decodeImage(new Uint8Array(readFileSync(join(ROOT, 'art', 'font.bmp'))));
  const out = [];
  for (let g = 0; g < 96; g++) {
    const gx = (g % 16) * 6, gy = Math.floor(g / 16) * 6;
    for (let y = 0; y < 6; y++) {
      for (let b = 0; b < 3; b++) {
        const on = (x) => im.rgba[4 * ((gy + y) * im.width + gx + x)] > 64;
        out.push(((on(2 * b) ? 15 : 0) << 4) | (on(2 * b + 1) ? 15 : 0));
      }
    }
  }
  return Uint8Array.from(out);
}

export function build(P) {
  const px = screen();
  const bytes = new Uint8Array(80 * H);
  for (let y = 0; y < H; y++) for (let b = 0; b < 80; b++) bytes[y * 80 + b] = (px[y][2 * b] << 4) | px[y][2 * b + 1];
  const f = Uint8Array.from([...font(), ...stash()]);
  const img = { width: W, height: H, rgba: new Uint8Array(W * H * 4) };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) img.rgba.set([...PALETTE[px[y][x]], 255], 4 * (y * W + x));
  return {
    rows: H, font_bytes: f.length, preview: encodePng(img),
    files: { 'hud.vrl': VRL.packFile(VRL.encode(bytes), P.project.vrl_buf), 'font.vrl': VRL.packFile(VRL.encode(f), P.project.vrl_buf) },
  };
}
