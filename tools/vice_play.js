#!/usr/bin/env node
// Plays build/crypt.d81 (or --disk) in x128 with a key sequence and writes a picture of the screen (from the VRAM
// dump: chunky 160 x 120 at VRAM 0) at every prompt. Event-driven (DBE test library test/lib/vice.js): breakpoints on
// GETIN ($FFE4; prompt = empty key buffer and crypt.bas marker $0BFF = 1 or 2), on the BASIC error vector and on CHRIN
// (direct mode after the end); the timeout is only a guard.
// Usage: node tools/vice_play.js KEYS [--disk D81] [--shots DIR] [--port N] [--timeout S]
//   KEYS: characters as typed (lower case), '_' = space; the harness appends 'x' (quit).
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
const keys = (process.argv[2] || '').replace(/_/g, ' ');
const disk = arg('--disk', join(ROOT, 'build', 'crypt.d81'));
const shots = arg('--shots', null);
const tmo = parseInt(arg('--timeout', '300'), 10);
const port = await vs.choosePort(arg('--port', null) ? parseInt(arg('--port'), 10) : null);

export function screenPng(vram, Z = 3) {
  const W = 160, H = 120, img = { width: W * Z, height: H * Z, rgba: new Uint8Array(W * H * Z * Z * 4) };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const b = vram[y * 80 + (x >> 1)], c = [...PALETTE[x & 1 ? b & 15 : b >> 4], 255];
    for (let j = 0; j < Z; j++) for (let i = 0; i < Z; i++) img.rgba.set(c, 4 * ((y * Z + j) * W * Z + x * Z + i));
  }
  return encodePng(img);
}

async function script(m, res) {
  let errAt = -1;                         // BASIC error vector ($0300), read at the first prompt (set late by the system)
  await m.bp(GETIN);
  const bv = await m.mem(0x316, 2);
  const brkAt = bv[0] | (bv[1] << 8);
  await m.bp(brkAt);
  const bpChrin = await m.bp(CHRIN);
  // CHRIN stays enabled: before the end it means the program stopped (TRAP 9000/9100 print and END)
  const send = [...keys, 'x'];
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
      if (i === 0 && !(await m.mem(MARK))[0]) continue;      // boot phase (direct mode before RUN)
      await m.cmd('bank ram00');
      const el = await m.mem(0x3B, 2);
      const r = await m.cmd('r');
      const rl = r.split('\n').filter((l) => l.includes(';'));
      const sp = parseInt(/\.;[0-9a-f]{4} [0-9a-f]{2} [0-9a-f]{2} [0-9a-f]{2} ([0-9a-f]{2})/.exec(r)[1], 16);
      const stk = await m.mem(0x100 + sp + 1, Math.min(16, 0xff - sp));
      res.errors.push(`  regs ${rl.join(' ')}  stack ${stk.map((b) => b.toString(16).padStart(2, '0')).join(' ')}`);
      res.errors.push(`  ${(await m.cmd('chis 30')).split('\n').slice(-32).join('\n  ')}`);
      res.errors.push(`program stopped after key ${i} (${JSON.stringify(send[i - 1] || '')}), line ${el[0] | (el[1] << 8)}`);
      await m.cmd('bank vdc');
      if (existsSync(vf)) rmSync(vf);
      await m.cmd(`bsave "${vf}" 0 0000 07cf`);
      const t = new Uint8Array(readFileSync(vf));
      const txt = Array.from(t, (c) => (c < 32 ? String.fromCharCode(c + 64) : c < 64 ? String.fromCharCode(c) : ' ')).join('');
      for (let r = 0; r < 25; r++) { const l = txt.slice(80 * r, 80 * r + 80).trimEnd(); if (/[A-Z0-9?]/.test(l)) res.errors.push('  | ' + l); }
      m.send('quit\n'); return;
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
      writeFileSync(join(shots, `p${String(i).padStart(3, '0')}.png`), screenPng(new Uint8Array(readFileSync(vf))));
    }
    const cyc = await vs.stopwatch(m);
    if (errAt < 0) { const ev = await m.mem(0x300, 2); errAt = ev[0] | (ev[1] << 8); await m.bp(errAt); }
    res.prompts.push({ i, mark, key: send[i - 1] || '', cyc });
    if (process.argv.includes('--cycles')) console.log(`prompt ${i} key ${JSON.stringify(send[i - 1] || '')} cycles ${cyc}`);
    if (mark === 2 || i >= send.length) final = true;
    if (i >= send.length) { m.send('quit\n'); return; }
    const k = send[i++];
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
console.log(`prompts ${res.prompts.length} of ${keys.length + 1}, ended ${res.ended}, ${((Date.now() - t0) / 1000).toFixed(1)} s`);
for (const e of res.errors) console.log(e);
process.exitCode = res.errors.length || res.prompts.length < keys.length + 1 ? 1 : 0;
