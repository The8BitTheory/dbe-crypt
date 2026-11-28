#!/usr/bin/env node
// Plays build/crypt.d81 (or --disk) in x128 with a key sequence and writes a picture of the screen (from the VRAM
// dump: logical 320 x 240, attributes and bitmap) at every prompt. Event-driven (DBE test library test/lib/vice.js): breakpoints on
// GETIN ($FFE4; prompt = empty key buffer and crypt.bas marker $0BFF = 1 or 2), on the BASIC error vector and on CHRIN
// (direct mode after the end); the timeout is only a guard.
// Usage: node tools/vice_play.js KEYS [--disk D81] [--shots DIR] [--port N] [--timeout S] [--cycles]
//        node tools/vice_play.js --bot levels/walkthrough.json [...] [--save-keys FILE]
//   KEYS: characters as typed (lower case), '_' = space; the harness appends 'x' (quit).
//   --bot: plays the game from the state probe ($0BF0: cell, direction, level, HP, MP, potions) and the object list:
//   fights adjacent monsters, drinks potions, walks (BFS over the map TOMLs) to the waypoints of the plan, opens doors.
//   Success = the end prompt (victory or defeat is printed from the probe).
// Exit code 0 when every key reached a prompt and no BASIC error occurred.
import { readFileSync, writeFileSync, mkdirSync, existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { DBE } from './dbe.js';
import { ROOT, PALETTE } from './pal.js';

const vs = await import(pathToFileURL(join(DBE, 'test', 'lib', 'vice.js')).href);
const { encodePng } = await import(pathToFileURL(join(DBE, 'tools', 'js', 'core', 'io', 'png.js')).href);

const GETIN = 0xFFE4, CHRIN = 0xFFCF, MARK = 0x0BFF;

function arg(name, def) { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : def; }
const botPlan = arg('--bot', null);
const keys = botPlan ? '' : (process.argv[2] || '').replace(/_/g, ' ');
const disk = arg('--disk', join(ROOT, 'build', 'crypt.d81'));
const shots = arg('--shots', null);
const tmo = parseInt(arg('--timeout', '300'), 10);
const port = await vs.choosePort(arg('--port', null) ? parseInt(arg('--port'), 10) : null);

/** Screen as the VDC shows it, logical 320 x 240 (a logical pixel = 2 physical pixels x 1 raster line): attribute
 *  byte at A + (y / 2) * 80 + x / 4 (fg = low, bg = high nibble), bitmap byte at D + y * 80 + x / 4, bit 7 - 2 (x & 3)
 *  = 1: fg. Covers the chunky view (bitmap $0F) and the HUD. D, A: what crypt.bas sets (registers 12/13, 20/21). */
export function screenPng(vram, Z = 2, D = 46335, A = 0) {
  const W = 320, H = 240, img = { width: W * Z, height: H * Z, rgba: new Uint8Array(W * H * Z * Z * 4) };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const a = vram[(A + (y >> 1) * 80 + (x >> 2)) & 0xFFFF], bm = vram[(D + y * 80 + (x >> 2)) & 0xFFFF];
    const c = [...PALETTE[bm & (1 << (7 - 2 * (x & 3))) ? a & 15 : a >> 4], 255];
    for (let j = 0; j < Z; j++) for (let i = 0; i < Z; i++) img.rgba.set(c, 4 * ((y * Z + j) * W * Z + x * Z + i));
  }
  return encodePng(img);
}

// ------------------------------------------------------------------ bot
const { lib } = await import('./dbe.js');
const Mp = await lib('core/map.js');
const PRJ = (await lib('core/io/toml.js')).parseToml(readFileSync(join(ROOT, 'project.toml')));
if (process.env.CRYPT_LEVELS) PRJ.level = PRJ.level.filter((l) => process.env.CRYPT_LEVELS.split(',').includes(l.name));   // build.js experiments
const MAPS = PRJ.level.map((l) => { const p = join(ROOT, l.dir, 'map.toml'); return Mp.loadsToml(readFileSync(p), p); });
const DOORS = [2, 3, 7, 8];

class Bot {
  constructor(plan) { this.plan = plan; this.lv = 0; this.wp = 0; this.queue = []; this.opened = new Set(); this.gate = false; this.n = 0; }
  key(st, mons) {
    const [pc, dr, lv, h0, h1, , po] = st;
    if (lv !== this.lv) { this.lv = lv; this.wp = 0; this.queue = []; this.opened = new Set(); this.gate = false; }
    const m = MAPS[lv - 1], W = m.width, way = this.plan[PRJ.level[lv - 1].name];
    const turn = (d) => (((d - dr + 4) & 3) === 3 ? 'q' : 'e');
    const dirTo = (a, b) => (b - a === -W ? 0 : b - a === 1 ? 1 : b - a === W ? 2 : 3);
    if (this.queue.length) return this.queue.shift();
    if (po > 0 && ((h0 > 0 && h0 < 10) || (h1 > 0 && h1 < 6))) return 'p';
    const adj = mons.find((c) => [-W, 1, W, -1].includes(c - pc));
    if (adj !== undefined) {
      const d = dirTo(pc, adj);
      if (d !== dr) return turn(d);
      this.n++;
      return h1 <= 0 ? '1' : h0 <= 0 ? '2' : this.n & 1 ? '1' : '2';
    }
    if (po > 0 && ((h0 > 0 && h0 < 10) || (h1 > 0 && h1 < 6))) return 'p';
    if (this.wp >= way.length) return 'r';
    const [tx, ty, face, ks] = way[this.wp];
    const goal = ty * W + tx;
    if (pc === goal) {
      if (face && 'NESW'.indexOf(face) !== dr) return turn('NESW'.indexOf(face));
      this.wp++;
      if (ks) {
        this.queue = [...ks];
        if (ks.includes(' ')) {                     // using: a door in front opens, a lever opens the gates
          const fc = pc + [-W, 1, W, -1][dr], t = m.cells[fc];
          if (DOORS.includes(t)) this.opened.add(fc);
          else this.gate = true;                       // not a door: the floor lever (item 4) opens the gates
        }
        return this.queue.shift();
      }
      return this.key(st, mons);
    }
    const pass = (c, avoid) => {
      const t = m.cells[c];
      if (avoid && mons.includes(c)) return false;
      return !(m.tiles[t].flags & Mp.FLAGS.solid) || DOORS.includes(t) || (t === 5 && this.gate) || this.opened.has(c);
    };
    for (const avoid of [true, false]) {
      const prev = new Map([[pc, -1]]), q = [pc];
      while (q.length && !prev.has(goal)) {
        const c = q.shift();
        for (const dd of [-W, 1, W, -1]) {
          const n = c + dd;
          if (n < 0 || n >= W * m.height || prev.has(n) || !(n === goal || pass(n, avoid))) continue;
          prev.set(n, c); q.push(n);
        }
      }
      if (!prev.has(goal)) continue;
      let n = goal;
      while (prev.get(n) !== pc) n = prev.get(n);
      const d = dirTo(pc, n);
      if (d !== dr) return turn(d);
      const t = m.cells[n];
      if (DOORS.includes(t) && !this.opened.has(n)) { this.opened.add(n); return ' '; }
      return 'w';
    }
    return 'r';
  }
}

async function script(m, res) {
  res.prof = null;
  let errAt = -1;                         // BASIC error vector ($0300), read at the first prompt (set late by the system)
  await m.bp(GETIN);
  const bv = await m.mem(0x316, 2);
  const brkAt = bv[0] | (bv[1] << 8);
  await m.bp(brkAt);
  const bpChrin = await m.bp(CHRIN);
  // CHRIN stays enabled: before the end it means the program stopped (TRAP 9000/9100 print and END)
  // --profile: per key the time inside engine calls (SYS 3331 .. call_rts) and inside VCL (vcl .. .vcl_done)
  const prof = process.argv.includes('--profile') ? (() => {
    const syms = vs.symbols(join(vs.VDC, 'build', 'vdcbasic3.sym')), lab = vs.vdcLabels();
    return { at: { 0x0D03: 'se', [vs.stubRts()]: 'sx', [syms.vcl]: 've', [lab['.vcl_done']]: 'vx' }, t0: {}, acc: { s: 0, v: 0 }, keys: [] };
  })() : null;
  if (prof) { for (const a of Object.keys(prof.at)) await m.bp(+a); res.prof = prof.keys; }
  const send = [...keys, 'x'];
  const bot = botPlan ? new Bot(JSON.parse(readFileSync(botPlan, 'utf8'))) : null;
  const maxKeys = 3000;
  const vf = join(ROOT, 'build', 'gen', 'vram.bin');
  let i = 0, final = false;
  for (;;) {
    let pc;
    try { [pc] = await m.go(); } catch (e) { if (e instanceof vs.Exited) return; throw e; }
    if (pc === errAt) {
      const [lo, hi] = await m.mem(0x3B, 2);
      if (final && (await m.regX()) === 128) { res.ended = true; m.send('quit\n'); return; }   // END
      res.errors.push(`BASIC error ${await m.regX()} in line ${lo | (hi << 8)} after key ${i}`);
      m.send('quit\n'); return;
    }
    if (pc === brkAt) {
      const r = await m.cmd('r');
      const sp = parseInt(/\.;[0-9a-f]{4} [0-9a-f]{2} [0-9a-f]{2} [0-9a-f]{2} ([0-9a-f]{2})/.exec(r)[1], 16);
      const stk = await m.mem(0x100 + sp + 1, 8);
      res.errors.push(`BRK after key ${i} (${JSON.stringify(send[i - 1] || '')}): ${r.split('\n').filter((l) => l.includes(';')).join(' ')}`);
      res.errors.push(`  stack ${stk.map((b) => b.toString(16).padStart(2, '0')).join(' ')} (P, PC lo, PC hi of the BRK +2 after the 6 pushed registers)`);
      m.send('quit\n'); return;
    }
    if (pc === CHRIN && final) { res.ended = true; m.send('quit\n'); return; }
    if (pc === CHRIN) {
      await m.cmd('bank ram00');
      const el = await m.mem(0x3B, 2);
      if (el[1] !== 0xFF) continue;                          // program running (e.g. DS reads the drive status)
      if (i === 0) continue;                                 // boot phase (direct mode before RUN)
      const r = await m.cmd('r');
      const rl = r.split('\n').filter((l) => l.includes(';'));
      const sp = parseInt(/\.;[0-9a-f]{4} [0-9a-f]{2} [0-9a-f]{2} [0-9a-f]{2} ([0-9a-f]{2})/.exec(r)[1], 16);
      const stk = await m.mem(0x100 + sp + 1, Math.min(16, 0xff - sp));
      res.errors.push(`  regs ${rl.join(' ')}  stack ${stk.map((b) => b.toString(16).padStart(2, '0')).join(' ')}`);
      res.errors.push(`  ${(await m.cmd('chis 30')).split('\n').slice(-32).join('\n  ')}`);
      const dsa = await m.mem(0x0BF8, 2);
      res.errors.push(`program stopped after key ${i} (${JSON.stringify(send[i - 1] || '')}), line ${el[0] | (el[1] << 8)}, DS ${dsa[0]}, A ${dsa[1]}`);
      await m.cmd('bank vdc');
      if (existsSync(vf)) rmSync(vf);
      await m.cmd(`bsave "${vf}" 0 0000 07cf`);
      const t = new Uint8Array(readFileSync(vf));
      const txt = Array.from(t, (c) => (c < 32 ? String.fromCharCode(c + 64) : c < 64 ? String.fromCharCode(c) : ' ')).join('');
      for (let r = 0; r < 25; r++) { const l = txt.slice(80 * r, 80 * r + 80).trimEnd(); if (/[A-Z0-9?]/.test(l)) res.errors.push('  | ' + l); }
      m.send('quit\n'); return;
    }
    if (prof && prof.at[pc]) {
      const k = prof.at[pc], t = await vs.stopwatch(m);
      if (prof.first === undefined && k === 'se') prof.first = t;
      if (k === 'vx') prof.lastV = t;
      if (k === 'se' || k === 've') prof.t0[k[0]] = t;
      else if (prof.t0[k[0]] !== undefined) { prof.acc[k[0]] += t - prof.t0[k[0]]; prof.t0[k[0]] = undefined; }
      continue;
    }
    if (pc !== GETIN) continue;
    await m.cmd('bank ram00');
    if ((await m.mem(0xD0))[0]) continue;
    const mark = (await m.mem(MARK))[0];
    if (mark !== 1 && mark !== 2) continue;
    if (shots) {
      await m.cmd('bank vdc');
      if (existsSync(vf)) rmSync(vf);
      await m.cmd(`bsave "${vf}" 0 0000 ffff`);
      await m.cmd('bank ram00');
      mkdirSync(shots, { recursive: true });
      // expected picture with the addresses crypt.bas sets (bitmap 46335, attributes 0); whether the VDC really shows
      // them is what tools/z64k_play.py --ref checks
      writeFileSync(join(shots, `p${String(i).padStart(3, '0')}.png`), screenPng(new Uint8Array(readFileSync(vf))));
    }
    const cyc = await vs.stopwatch(m);
    if (prof) {
      prof.keys.push({ key: send[i - 1] || '', cyc, s: prof.acc.s, v: prof.acc.v, pre: prof.first ?? 0, post: prof.lastV !== undefined ? cyc - prof.lastV : 0 });
      prof.acc = { s: 0, v: 0 }; prof.first = undefined; prof.lastV = undefined;
    }
    if (errAt < 0) { const ev = await m.mem(0x300, 2); errAt = ev[0] | (ev[1] << 8); await m.bp(errAt); }
    res.prompts.push({ i, mark, key: send[i - 1] || '', cyc });
    if (process.argv.includes('--cycles')) console.log(`prompt ${i} key ${JSON.stringify(send[i - 1] || '')} cycles ${cyc}`);
    let k;
    if (bot) {
      const st = await m.mem(0x0BF0, 8);
      st.splice(0, 2, st[0] | (st[1] << 8));
      const ob = await m.mem(0x0C50, 1 + 6 * 8);
      const mons = Array.from({ length: ob[0] }, (_, j) => ob[1 + 6 * j] | (ob[2 + 6 * j] << 8));
      res.state = st;
      if (mark === 2) { res.botEnd = st; res.result = (await m.mem(0x0BFA))[0]; k = 'x'; } else if (i >= maxKeys) { res.errors.push('bot: key limit'); k = 'x'; } else k = bot.key(st, mons);
      send[i] = k; send.length = i + 1;
      if (process.argv.includes('--trace')) console.log(`${i} lv ${st[2]} pos ${st[0] % 16},${Math.floor(st[0] / 16)} dir ${'NESW'[st[1]]} hp ${st[3]}/${st[4]} mp ${st[5]} po ${st[6]} mons ${mons.length} -> ${JSON.stringify(k)}`);
      i++;
      if (k === 'x') final = true;
    } else {
      if (mark === 2 || i >= send.length) final = true;
      if (i >= send.length) { m.send('quit\n'); return; }
      k = send[i++];
    }
    if (k === 'x' || mark === 2) final = true;
    await m.cmd(`> 0bff 00`);
    await m.cmd(`> 034a ${(k === ' ' ? 0x20 : k.toUpperCase().charCodeAt(0)).toString(16).padStart(2, '0')}`);
    await m.cmd('> 00d0 01');
    await m.cmd('stopwatch reset');
  }
}

const res = { prompts: [], errors: [], ended: false };
const args = ['-default', '-warp', '-sounddev', 'dummy', '-80col', '-VDC64KB', '-drive8type', '1581',
  '+drive8truedrive', '-trapdevice8', '-8', disk, '-autostartprgmode', '1', '-autostart', join(ROOT, 'build', 'gen', 'boot.prg'),
  '-limitcycles', '3000000000'];
const t0 = Date.now();
await vs.runVice(args, port, tmo, (m) => script(m, res));
if (arg('--save-keys', null)) writeFileSync(arg('--save-keys'), res.prompts.slice(1).map((p) => (p.key === ' ' ? '_' : p.key)).join(''));
console.log(`prompts ${res.prompts.length}${botPlan ? '' : ` of ${keys.length + 1}`}, ended ${res.ended}, ${((Date.now() - t0) / 1000).toFixed(1)} s`);
if (botPlan) console.log(res.botEnd ? `bot: end prompt on level ${res.botEnd[2]}: ${['?', 'VICTORY', 'DEFEAT'][res.result] || '?'} (probe before the last turn: HP ${res.botEnd[3]}/${res.botEnd[4]})` : `bot: no end prompt, last state ${JSON.stringify(res.state)}`);
{
  const cls = { turn: 'qe', step: 'wsad', fight: '12', other: '' };
  const sum = {};
  for (const p of res.prompts.slice(1)) {
    const c = Object.keys(cls).find((k) => cls[k].includes(p.key)) || 'other';
    (sum[c] ||= []).push(p.cyc);
  }
  console.log('cycles per key (stopwatch, 1 MHz): ' + Object.entries(sum).map(([k, v]) => `${k} ${Math.round(v.reduce((a, b) => a + b, 0) / v.length)} (n ${v.length})`).join(', '));
}
if (res.prof) {
  const by = {};
  for (const p of res.prof.slice(1)) {
    const c = 'qe'.includes(p.key) ? 'turn' : 'wsad'.includes(p.key) ? 'step' : 'other';
    const b = (by[c] ||= { n: 0, cyc: 0, s: 0, v: 0, pre: 0, post: 0 });
    b.n++; b.cyc += p.cyc; b.s += p.s; b.v += p.v; b.pre += p.pre; b.post += p.post;
  }
  for (const [c, b] of Object.entries(by)) {
    console.log(`profile ${c}: total ${Math.round(b.cyc / b.n)}, engine calls ${Math.round(b.s / b.n)}, VCL ${Math.round(b.v / b.n)}, rest (BASIC, other VDC-BASIC) ${Math.round((b.cyc - b.s - b.v) / b.n)} [before the first engine call ${Math.round(b.pre / b.n)}, after VCL ${Math.round(b.post / b.n)}] (n ${b.n})`);
  }
}
for (const e of res.errors) console.log(e);
process.exitCode = res.errors.length || (botPlan ? res.result !== 1 : res.prompts.length < keys.length + 1) ? 1 : 0;
