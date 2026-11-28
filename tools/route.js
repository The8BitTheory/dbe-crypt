#!/usr/bin/env node
// Key sequences for tests: shortest walk between waypoints of a level (BFS over the map TOML), turning with q/e.
// Usage: node tools/route.js LEVEL WAYPOINT...
//   WAYPOINT: x,y[,D] walk there (D = N/E/S/W: face that way at the end); any other text is passed through as keys
//   (e.g. "_" use, "1" attack). Doors, gates and locked doors count as passable (the test opens them first).
//   Start = map start. Prints the keys.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { lib } from './dbe.js';
import { ROOT } from './pal.js';

const M = await lib('core/map.js');
const P = (await lib('core/io/toml.js')).parseToml(readFileSync(join(ROOT, 'project.toml')));

export function route(levelName, way) {
  const lv = P.level.find((l) => l.name === levelName);
  const path = join(ROOT, lv.dir, 'map.toml');
  const m = M.loadsToml(readFileSync(path), path);
  const W = m.width;
  const passable = (c) => {
    const t = m.cells[c];
    return !(m.tiles[t].flags & M.FLAGS.solid) || [2, 3, 5, 7, 8].includes(t);
  };
  const DX = [0, 1, 0, -1], DY = [-1, 0, 1, 0];
  let pos = m.start, dir = m.direction, keys = '';
  const face = (d) => {
    const t = (d - dir + 4) & 3;
    keys += ['', 'e', 'ee', 'q'][t];
    dir = d;
  };
  for (const wp of way) {
    const mm = /^(\d+),(\d+)(?:,([NESW]))?$/.exec(wp);
    if (!mm) { keys += wp; continue; }
    const goal = +mm[2] * W + +mm[1];
    const prev = new Map([[pos, -1]]), q = [pos];
    while (q.length && !prev.has(goal)) {
      const c = q.shift();
      for (let d = 0; d < 4; d++) {
        const x = (c % W) + DX[d], y = Math.floor(c / W) + DY[d], n = y * W + x;
        if (x < 0 || y < 0 || x >= W || y >= m.height || prev.has(n) || !passable(n)) continue;
        prev.set(n, c); q.push(n);
      }
    }
    if (!prev.has(goal)) throw new Error(`${wp}: not reachable from ${pos % W},${Math.floor(pos / W)}`);
    const steps = [];
    for (let c = goal; c !== pos; c = prev.get(c)) steps.unshift(c);
    let c0 = pos;
    for (const c of steps) {
      const d = c - c0 === -W ? 0 : c - c0 === 1 ? 1 : c - c0 === W ? 2 : 3;
      face(d); keys += 'w'; c0 = c;
    }
    pos = goal;
    if (mm[3]) face('NESW'.indexOf(mm[3]));
  }
  return keys;
}

if (process.argv[1] && process.argv[1].endsWith('route.js')) console.log(route(process.argv[2], process.argv.slice(3)));
