// HUD, font and icon stash for the split look: one VDC mode (bitmap with attributes, 80 characters of 8 pixels,
// 120 character rows of 2 raster lines). Inside the 3D view the bitmap is $0F everywhere (each attribute byte = two
// chunky pixels, 160 x 120). Everywhere else the bitmap is real: a logical pixel is 2 physical pixels wide and 1 line
// high, optically 320 x 240. An attribute cell is 4 x 2 logical pixels with 2 colours: every HUD region has a fixed
// background colour and a default ink; a cell takes the most frequent non-background colour of its pixels as ink.
// No transparency outside the view: everything is copied opaque.
//
// VRAM: attributes 0-9599 (80 x 120), bitmap BM = 46335 (80 bytes per raster line, 240 lines, up to $FFFE).
// Logical layout (X 0-319, Y 0-239; bitmap byte = BM + Y * 80 + X / 4, attribute = (Y / 2) * 80 + X / 4).
// crypt.bas uses the same numbers.
//   view        X 4-227, Y 4-155 (chunky 2-113 x 2-77, geometry origin 161), frame 2 px around it
//   cards       k = 0, 1: inner X 236-315, Y 4+76k - 75+76k; portrait 48 x 48 (Scale2x twice) at (240, 8+76k);
//               HP bar X 292-299, MP bar X 304-311 (mage), Y 8+76k - 55+76k; name at (240, 62+76k)
//   side box    inner X 236-315, Y 160-235: compass at (240, 164), icons 24 x 24 key (240, 180),
//               crystal (268, 180), potion (296, 180), potion count at (300, 208)
//   log         inner X 4-227, Y 160-235: 9 lines of 8 at Y 164 + 8i, 27 characters from X 8
//   pool        FONT (64 glyphs 32-95, 2 bytes x 8 lines = 16 bytes each, 1024 bytes), then the stash:
//               key, crystal, potion: bitmap 6 x 24 (144 bytes) + attributes 6 x 12 (72 bytes) each
//               -> offsets FONT + 1024 + 216 * i (bitmap) and + 144 (attributes)
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { lib } from './dbe.js';
import { ROOT, tile, PALETTE } from './pal.js';

const { decodeImage } = await lib('core/io/image.js');
const VRL = await lib('core/vrl.js');
const { encodePng } = await lib('core/io/png.js');

export const W = 320, H = 240, BM = 46335;
export const VIEW = [4, 4, 227, 155];          // logical, inclusive
export const GLYPHS = 64, GLYPH_BYTES = 16;

// regions: [x0, y0, x1, y1, bg, ink] (later entries win)
function regions() {
  const r = [[0, 0, W - 1, H - 1, 1, 14]];                       // stone background
  const box = (x0, y0, x1, y1, bg = 0, ink = 15) => {
    r.push([x0 - 2, y0 - 2, x1 + 2, y1 + 2, 1, 14]);             // frame ring: light grey on stone
    r.push([x0, y0, x1, y1, bg, ink]);
  };
  box(...VIEW);
  for (const k of [0, 1]) {
    box(236, 4 + 76 * k, 315, 75 + 76 * k);
    r.push([292, 8 + 76 * k, 299, 55 + 76 * k, 8, 9]);           // HP bar: dark red / light red
  }
  r.push([304, 84, 311, 131, 2, 3]);                              // MP bar: dark blue / light blue
  box(4, 160, 227, 235);                                          // log
  box(236, 160, 315, 235);                                        // side box
  return r;
}

/** Scale2x (EPX): doubles a pixel-art picture and smooths diagonals instead of copying blocks */
export function scale2x(rows) {
  const h = rows.length, w = rows[0].length, at = (x, y) => rows[Math.min(h - 1, Math.max(0, y))][Math.min(w - 1, Math.max(0, x))];
  const out = Array.from({ length: 2 * h }, () => new Array(2 * w));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const P = at(x, y), A = at(x, y - 1), B = at(x + 1, y), C = at(x - 1, y), D = at(x, y + 1);
    let e0 = P, e1 = P, e2 = P, e3 = P;
    if (C === A && C !== D && A !== B) e0 = A;
    if (A === B && A !== C && B !== D) e1 = B;
    if (D === C && D !== B && C !== A) e2 = C;
    if (B === D && B !== A && D !== C) e3 = D;
    out[2 * y][2 * x] = e0; out[2 * y][2 * x + 1] = e1; out[2 * y + 1][2 * x] = e2; out[2 * y + 1][2 * x + 1] = e3;
  }
  return out;
}

function canvas() {
  const px = Array.from({ length: H }, () => new Array(W).fill(null));
  const bg = Array.from({ length: H }, () => new Array(W).fill(0));
  const ink = Array.from({ length: H }, () => new Array(W).fill(15));
  for (const [x0, y0, x1, y1, b, i] of regions()) {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { bg[y][x] = b; ink[y][x] = i; px[y][x] = b; }
  }
  // frames: the 2-pixel rings in the frame colour
  const ring = (x0, y0, x1, y1) => {
    for (let x = x0 - 2; x <= x1 + 2; x++) for (const y of [y0 - 2, y0 - 1, y1 + 1, y1 + 2]) px[y][x] = 14;
    for (let y = y0 - 2; y <= y1 + 2; y++) for (const x of [x0 - 2, x0 - 1, x1 + 1, x1 + 2]) px[y][x] = 14;
  };
  ring(...VIEW);
  for (const k of [0, 1]) ring(236, 4 + 76 * k, 315, 75 + 76 * k);
  ring(4, 160, 227, 235);
  ring(236, 160, 315, 235);
  const put = (rows, x0, y0, s) => rows.forEach((r, y) => r.forEach((c, x) => {
    if (c === null) return;
    for (let j = 0; j < s; j++) for (let i = 0; i < s; i++) px[y0 + y * s + j][x0 + x * s + i] = c;
  }));
  // portraits: 12 x 12 pack tiles, Scale2x twice -> 48 x 48 in the fine 320 x 240 grid
  put(scale2x(scale2x(tile('portraits-8'))), 240, 8, 1);
  put(scale2x(scale2x(tile('portraits-13'))), 240, 84, 1);
  return { px, bg, ink };
}

/** cells -> attribute bytes (cols x rows) and bitmap bytes (cols x 2 rows); view cells: bitmap $0F, attribute 0 */
function encode(px, bg, ink, x0, y0, w, h) {
  const cols = w / 4, rows = h / 2;
  const attr = new Uint8Array(cols * rows), bmp = new Uint8Array(cols * h);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const X = x0 + 4 * c, Y = y0 + 2 * r;
      const inView = X >= VIEW[0] && X + 3 <= VIEW[2] && Y >= VIEW[1] && Y + 1 <= VIEW[3];
      if (inView) { attr[r * cols + c] = 0; bmp[2 * r * cols + c] = 0x0F; bmp[(2 * r + 1) * cols + c] = 0x0F; continue; }
      const b = bg[Y - y0][X - x0];
      const cnt = new Map();
      for (let j = 0; j < 2; j++) for (let i = 0; i < 4; i++) {
        const v = px[Y - y0 + j][X - x0 + i];
        if (v !== b && v !== null) cnt.set(v, (cnt.get(v) || 0) + 1);
      }
      let k = ink[Y - y0][X - x0], best = 0;
      for (const [v, n] of cnt) if (n > best) { best = n; k = v; }
      attr[r * cols + c] = (b << 4) | k;
      for (let j = 0; j < 2; j++) {
        let byte = 0;
        for (let i = 0; i < 4; i++) {
          const v = px[Y - y0 + j][X - x0 + i];
          if (v !== b && v !== null) byte |= 3 << (6 - 2 * i);    // logical pixel = 2 physical bits
        }
        bmp[(2 * r + j) * cols + c] = byte;
      }
    }
  }
  return { attr, bmp };
}

function font() {
  const im = decodeImage(new Uint8Array(readFileSync(join(ROOT, 'art', 'font8.png'))));
  const out = [];
  for (let g = 0; g < GLYPHS; g++) {
    const gx = (g % 16) * 8, gy = Math.floor(g / 16) * 8;
    for (let y = 0; y < 8; y++) {
      for (let b = 0; b < 2; b++) {
        let byte = 0;
        for (let i = 0; i < 4; i++) if (im.rgba[4 * ((gy + y) * im.width + gx + 4 * b + i)] > 64) byte |= 3 << (6 - 2 * i);
        out.push(byte);
      }
    }
  }
  return out;
}

/** icons 24 x 24 on the black side box: bitmap 6 x 24 + attributes 6 x 12 each */
function stash() {
  const out = [];
  for (const n of ['keys-0', 'trinkets-6', 'potions-1']) {
    const px = Array.from({ length: 24 }, () => new Array(24).fill(0));
    const bg = Array.from({ length: 24 }, () => new Array(24).fill(0));
    const ink = Array.from({ length: 24 }, () => new Array(24).fill(15));
    tile(n).forEach((r, y) => r.forEach((c, x) => {
      if (c !== null) for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) px[2 * y + j][2 * x + i] = c;
    }));
    const e = encode(px, bg, ink, 1000, 0, 24, 24);              // x0 outside the view: no view cells
    out.push(...e.bmp, ...e.attr);
  }
  return out;
}

export function build(P) {
  const { px, bg, ink } = canvas();
  const { attr, bmp } = encode(px, bg, ink, 0, 0, W, H);
  const f = Uint8Array.from([...font(), ...stash()]);
  // preview: what the VDC shows (view black)
  const img = { width: W, height: H, rgba: new Uint8Array(W * H * 4) };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const a = attr[(y >> 1) * 80 + (x >> 2)], on = bmp[y * 80 + (x >> 2)] & (1 << (7 - 2 * (x & 3)));
    img.rgba.set([...PALETTE[on ? a & 15 : a >> 4], 255], 4 * (y * W + x));
  }
  return {
    rows: H / 2, font_bytes: f.length, preview: encodePng(img),
    files: {
      'huda.vrl': VRL.packFile(VRL.encode(attr), P.project.vrl_buf),
      'hudb.vrl': VRL.packFile(VRL.encode(bmp), P.project.vrl_buf),
      'font.vrl': VRL.packFile(VRL.encode(f), P.project.vrl_buf),
    },
  };
}
