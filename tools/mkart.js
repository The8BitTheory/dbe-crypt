#!/usr/bin/env node
// Generates the painted inputs of the DBE tools from the 12 x 12 pack tiles (art/art.toml):
//   build/art/wall_<name>.png    wall atlases on the geometry template (dbetex kind wall)
//   build/art/floor_<name>.png   floor atlases, build/art/ceil_<name>.png ceiling atlases
//   build/art/spr_<name>.png     sprite sheets (phases side by side, alpha = transparent) + spr_<name>.json (boxes)
// Usage: node tools/mkart.js [GEOM_JSON]
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { lib } from './dbe.js';
import { ROOT, tile, newImage, put, blit } from './pal.js';

const { parseToml } = await lib('core/io/toml.js');
const { encodePng } = await lib('core/io/png.js');
const { shade } = await lib('core/persp.js');

const OUT = join(ROOT, 'build', 'art');
const frac = (x) => x - Math.floor(x);

/** sampler(fu, fv) over a tile repeated nx x ny times in [0,1)^2; decal pasted centred */
function sampler(spec) {
  const t = tile(spec.tile);
  const n = t.length;
  const nx = spec.nx || 1, ny = spec.ny || 1;
  const dec = spec.decal ? tile(spec.decal) : null;
  const ds = spec.decal_scale || 0.5;
  return (fu, fv) => {
    if (fv < 0 || fv >= 1) return null;
    if (dec) {
      const du = (fu - (0.5 - ds / 2)) / ds, dv = (fv - (0.5 - ds / 2)) / ds;
      if (du >= 0 && du < 1 && dv >= 0 && dv < 1) {
        const c = dec[Math.floor(dv * dec.length)][Math.floor(du * dec.length)];
        if (c !== null) return c;
      }
    }
    const x = Math.floor(frac(fu) * nx * n) % n, y = Math.floor(fv * ny * n) % n;
    return t[y][x];
  };
}

/** (x, y) pixel of the view window -> (fu, fv) normalised in the face/cell of element e */
function cellMap(geom, e) {
  const pl = geom.planes, C = geom.viewport.width_px / 2;
  const d = e.d, a = pl[d], b = pl[d + 1];
  if (e.art === 'front') return (x, y) => [frac((x - C) / a.W + 0.5), (y - a.T) / (a.B - a.T)];
  if (e.art === 'side') {
    const edge = (e.polygon[0][0] - C) / a.W;
    return (x, y) => {
      const W = (x - C) / edge;
      const tl = (a.W - W) / (a.W - b.W);
      const top = a.T + (b.T - a.T) * tl, bot = a.B + (b.B - a.B) * tl;
      const tp = (1 / W - 1 / a.W) / (1 / b.W - 1 / a.W);          // perspective-correct depth in the cell
      return [edge < 0 ? tp : 1 - tp, (y - top) / (bot - top)];
    };
  }
  const key = e.art.startsWith('floor') ? 'B' : 'T';
  return (x, y) => {
    const W = a.W + (b.W - a.W) * (y - a[key]) / (b[key] - a[key]);
    const tp = (1 / W - 1 / a.W) / (1 / b.W - 1 / a.W);
    return [frac((x - C) / W + 0.5), key === 'B' ? 1 - tp : tp];
  };
}

function elements(geom, arts) {
  const res = [];
  for (const e of geom.elements) if (arts.includes(e.art) && e.atlas && e.atlas.length) res.push(e);
  for (const b of geom.band_images) if (arts.includes(b.art)) res.push({ ...b, mask: new Array(b.rect[3]).fill('#'.repeat(b.rect[2])) });
  return res;
}

function paint(im, e, fn) {
  const [ox, oy] = e.atlas;
  e.mask.forEach((line, r) => {
    for (let bx = 0; bx < line.length; bx++) {
      const ch = line[bx];
      for (const side of [0, 1]) {
        if (ch === '#' || (ch === 'L' && side === 0) || (ch === 'R' && side === 1)) put(im, ox + 2 * bx + side, oy + r, fn(2 * bx + side, r));
      }
    }
  });
}

function atlas(geom, parts) {
  const im = newImage(...geom.atlas_size);
  for (const [arts, mkfn] of parts) {
    for (const e of elements(geom, arts)) {
      const fn = mkfn(e);
      if (!fn) continue;
      const mp = cellMap(geom, e), x0 = 2 * e.rect[0], y0 = e.rect[1];
      paint(im, e, (px, r) => shade(mp, fn, x0 + px, y0 + r, 4));
    }
  }
  return im;
}

export function wallAtlas(geom, spec) {
  const fr = spec.front ? sampler(spec.front) : null, sd = spec.side ? sampler(spec.side) : null;
  return atlas(geom, [[['front'], () => fr], [['side'], () => sd]]);
}

export function flatAtlas(geom, spec, kind) {
  if (spec.rows) {                       // solid byte per depth on the bands only (dbetex fill_rows -> ROWS)
    const im = newImage(...geom.atlas_size);
    for (const e of elements(geom, [kind + 'band'])) {
      const b = spec.rows[Math.min(e.d, spec.rows.length - 1)];
      paint(im, e, (px) => (px & 1 ? b & 15 : b >> 4));
    }
    return im;
  }
  const s = sampler({ tile: spec.tile, nx: spec.n, ny: spec.n });
  const dark = spec.dark ?? 99;
  const im = atlas(geom, [[[kind, kind + 'band'], (e) => (e.d < dark ? s : null)]]);
  for (const e of elements(geom, [kind + 'band'])) if (e.d >= dark) paint(im, e, () => 0);
  return im;
}

export function spriteSheet(spec) {
  const sc = spec.scale, w = 12 * sc, h = 12 * sc, gap = 4;
  const im = newImage(spec.tiles.length * (w + gap), h);
  const boxes = spec.tiles.map((name, i) => {
    blit(im, tile(name), i * (w + gap), 0, sc, sc);
    return { box: [i * (w + gap), 0, w, h], foot: [w >> 1, h - 1 + (spec.lift || 0)], phase: i };
  });
  return { im, boxes };
}

export function main(argv) {
  const geomPath = argv[0] || join(ROOT, 'build', 'geom', 'crypt112.geom.json');
  const geom = JSON.parse(readFileSync(geomPath, 'utf8'));
  const art = parseToml(readFileSync(join(ROOT, 'art', 'art.toml')));
  mkdirSync(OUT, { recursive: true });
  const w = (n, im) => writeFileSync(join(OUT, n), encodePng(im));
  for (const [n, s] of Object.entries(art.wall)) w(`wall_${n}.png`, wallAtlas(geom, s));
  for (const [n, s] of Object.entries(art.floor)) w(`floor_${n}.png`, flatAtlas(geom, s, 'floor'));
  for (const [n, s] of Object.entries(art.ceil)) w(`ceil_${n}.png`, flatAtlas(geom, s, 'ceil'));
  for (const [n, s] of Object.entries(art.sprite)) {
    const { im, boxes } = spriteSheet(s);
    w(`spr_${n}.png`, im);
    writeFileSync(join(OUT, `spr_${n}.json`), JSON.stringify(boxes));
  }
  console.log(`mkart: ${Object.keys(art.wall).length} wall, ${Object.keys(art.floor).length} floor, `
    + `${Object.keys(art.ceil).length} ceiling atlases, ${Object.keys(art.sprite).length} sprite sheets -> ${OUT}`);
}

if (process.argv[1] && process.argv[1].endsWith('mkart.js')) main(process.argv.slice(2));
