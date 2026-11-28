// Palette handling: the asset pack uses the 32 colours of art/pack/palette.png (Endesga 32). The VDC has 16 RGBI
// colours. Nearest-RGB (what dbetex does) turns sandstone grey and stone blue, so every pack colour gets a hand-picked
// VDC colour here; groups of assets may override single entries (portraits: skin tones).
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { lib } from './dbe.js';

const { decodeImage } = await lib('core/io/image.js');
const { PALETTE } = await lib('core/tex.js');
export { PALETTE };

export const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
export const PACK = join(ROOT, 'art', 'pack');

// pack index -> VDC index (0 black 1 dgrey 2 dblue 3 lblue 4 dgreen 5 lgreen 6 dcyan 7 lcyan 8 dred 9 lred
// 10 dpurple 11 lpurple 12 brown 13 yellow 14 lgrey 15 white)
export const MAP = [8, 12, 14, 12, 8, 8, 1, 8, 9, 12, 13, 13, 5, 4, 4, 1,
  2, 6, 7, 15, 15, 14, 1, 0, 0, 0, 9, 10, 11, 9, 9, 12];
export const OVERRIDES = {
  portraits: { 3: 9, 4: 12, 30: 15, 31: 12 },
  cave: { 19: 14, 20: 14, 21: 1, 22: 1 },             // the light grey rock would glare white
  monsters: { 22: 14, 23: 1, 24: 2, 25: 1, 30: 15 },   // outlines and dark greys would vanish on the dark floor
  monsters2: { 22: 14, 23: 1, 24: 2, 25: 1, 30: 15 },
};

const packPal = (() => {
  const im = decodeImage(new Uint8Array(readFileSync(join(PACK, 'palette.png'))));
  const m = new Map();
  for (let i = 0; i < 32; i++) m.set((im.rgba[4 * i] << 16) | (im.rgba[4 * i + 1] << 8) | im.rgba[4 * i + 2], i);
  return m;
})();

/** 12 x 12 (or any size) tile of the pack as rows of VDC indices, null = transparent. */
export function tile(name, overrides = null) {
  const group = name.replace(/-\d+$/, '');
  const ov = overrides || OVERRIDES[group] || {};
  const im = decodeImage(new Uint8Array(readFileSync(join(PACK, name + '.png'))));
  const rows = [];
  for (let y = 0; y < im.height; y++) {
    const row = [];
    for (let x = 0; x < im.width; x++) {
      const o = 4 * (y * im.width + x);
      if (im.rgba[o + 3] < 128) { row.push(null); continue; }
      const k = (im.rgba[o] << 16) | (im.rgba[o + 1] << 8) | im.rgba[o + 2];
      const pi = packPal.get(k);
      if (pi === undefined) throw new Error(`${name}: colour ${k.toString(16)} at (${x}, ${y}) not in the pack palette`);
      row.push(ov[pi] !== undefined ? ov[pi] : MAP[pi]);
    }
    rows.push(row);
  }
  return rows;
}

export function newImage(w, h) { return { width: w, height: h, rgba: new Uint8Array(w * h * 4) }; }

export function put(im, x, y, c) {
  if (c === null || c === undefined) return;
  if (x < 0 || y < 0 || x >= im.width || y >= im.height) return;
  im.rgba.set([...PALETTE[c], 255], 4 * (y * im.width + x));
}

/** paste tile rows scaled by sx, sy */
export function blit(im, rows, x0, y0, sx = 1, sy = sx) {
  rows.forEach((row, y) => row.forEach((c, x) => {
    for (let j = 0; j < sy; j++) for (let i = 0; i < sx; i++) put(im, x0 + x * sx + i, y0 + y * sy + j, c);
  }));
}
