#!/usr/bin/env node
// Screen previews without the emulator: the reference renderer of VIEW (dbe view.js) drawn into the HUD picture.
// Usage: node tools/preview.js LEVEL OUT.png  x,y,dir[,set@x,y[,phase]]...  (dir N/E/S/W; objects after '+')
//   e.g. node tools/preview.js crypt shot.png 1,14,E 4,6,S+0@4,7 12,5,N
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { lib } from './dbe.js';
import { ROOT, PALETTE } from './pal.js';

const V = await lib('core/view.js');
const { decodeImage } = await lib('core/io/image.js');
const { encodePng } = await lib('core/io/png.js');

const [level, out, ...shots] = process.argv.slice(2);
const B = join(ROOT, 'build');
const scenePath = join(B, level, 'scene.toml');
const sc0 = V.loadScene(readFileSync(scenePath), (n) => new Uint8Array(readFileSync(join(B, level, n))), scenePath);
const hud = decodeImage(new Uint8Array(readFileSync(join(B, 'gen', 'hud.png'))));
const DIRS = 'NESW';
const Z = 2, SW = 320 * Z, SH = 240 * Z, GAP = 6;                 // HUD picture is logical 320 x 240
const img = { width: SW, height: shots.length * (SH + GAP), rgba: new Uint8Array(SW * shots.length * (SH + GAP) * 4) };
shots.forEach((shot, k) => {
  const [view, ...objs] = shot.split('+');
  const [x, y, d] = view.split(',');
  const sc = sc0.copy(); sc.dmp = sc0.dmp.clone();
  const w = sc.dmp.width;
  sc.pos = +y * w + +x; sc.dir = DIRS.indexOf(d);
  sc.objects = objs.map((o) => {
    const [set, at] = o.split('@'); const [ox, oy, ph = 0] = at.split(',').map(Number);
    return new V.Obj(oy * w + ox, +set, 0xFF, ph, 4);
  });
  const [vram] = V.renderView(sc, null);
  const g = sc.dvg, gw = g.vw * 4, gh = g.vh * 2, ox = 4, oy = 4;  // view at logical (4, 4), chunky pixel = 2 x 2
  for (let yy = 0; yy < 240; yy++) for (let xx = 0; xx < 320; xx++) {
    let c = hud.rgba.subarray(4 * (yy * 320 + xx), 4 * (yy * 320 + xx) + 4);
    if (xx >= ox && xx < ox + gw && yy >= oy && yy < oy + gh) {
      const cx = (xx - ox) >> 1, cy = (yy - oy) >> 1;
      const b = vram[(sc.ap + g.origin + cy * g.stride + (cx >> 1)) & 0xFFFF];
      c = [...PALETTE[cx & 1 ? b & 15 : b >> 4], 255];
    }
    for (let j = 0; j < Z; j++) for (let i = 0; i < Z; i++) img.rgba.set(c, 4 * ((k * (SH + GAP) + yy * Z + j) * SW + xx * Z + i));
  }
});
writeFileSync(out, encodePng(img));
