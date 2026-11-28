#!/usr/bin/env node
// Project build of Crystal Crypt (project.toml): geometry, art, per level textures/sprites/map, VRAM and bank 1
// layout, generated BASIC DATA lines, program (interpreted or Blitz!), boot loader, disk.
//
// Usage: node tools/build.js [--no-disk] [--blitz] [--budget] [--test] [--keyhook] [-q]
//   --test: without TRAP (vice_play.js); --keyhook: also keys from the file testkeys, end via $D7FF (z64k_play.py)
//   build/files/      everything that goes onto the disk (CBM names)
//   build/<level>/    tool outputs per level, scene.toml for `dbe view render` and the editors
//   build/gen/        crypt-full.bas (program + generated DATA), layout.json, report.md
//   build/crypt.d81   disk (interpreted), build/crypt-blitz.d81 with --blitz
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync, statSync, readdirSync } from 'node:fs';
import { join, dirname, relative } from 'node:path';
import { spawnSync } from 'node:child_process';
import { homedir } from 'node:os';
import { lib, DBE, VDC } from './dbe.js';
import { ROOT } from './pal.js';
import * as art from './mkart.js';
import * as hud from './mkhud.js';

const G = await lib('core/geom.js');
const T = await lib('core/tex.js');
const S = await lib('core/spr.js');
const V = await lib('core/view.js');
const M = await lib('core/map.js');
const VRL = await lib('core/vrl.js');
const { parseToml } = await lib('core/io/toml.js');
const { encodePng } = await lib('core/io/png.js');
const { decodeImage } = await lib('core/io/image.js');

const B = join(ROOT, 'build');
const F = join(B, 'files');
const GEN = join(B, 'gen');
const VERSION = readFileSync(join(DBE, 'VERSION'), 'utf8').trim();
const h4 = (v) => '$' + v.toString(16).toUpperCase().padStart(4, '0');
const rd = (p) => new Uint8Array(readFileSync(p));
const fsResolve = (p) => { try { return rd(p); } catch (e) { if (e.code === 'ENOENT') return null; throw e; } };

export class BuildError extends Error {}

function wr(p, data) { mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, data); }

function sh(cmd, { quiet = false } = {}) {
  const r = spawnSync(cmd[0], cmd.slice(1), { stdio: ['inherit', quiet ? 'ignore' : 'inherit', 'inherit'], encoding: 'utf8' });
  if (r.error || r.status) throw new BuildError(`failed (${r.status}): ${cmd.join(' ')}`);
  return r;
}

// bank 1 load addresses (DBE memory map); S2 sets are packed from $6000
export const ADDR = { dbg: 0xFB80, dmp: 0x4000, work: 0x5000, s2: 0x6000, s2_end: 0x8000, wall: 0x8000, dvg: 0xE800, floor: 0xEE00, ceil: 0xF600 };

// ------------------------------------------------------------------ tool steps

function buildGeom(P, log) {
  const path = join(ROOT, P.project.geom);
  const conf = G.parseConfig(parseToml(readFileSync(path)));
  const outdir = join(dirname(path), conf.dir);
  const res = G.generate(conf, conf.name);
  for (const [rel, data] of Object.entries(res.files)) wr(join(outdir, rel), data);
  log(`geometry ${conf.name}: ${res.geo.elements.length} elements -> ${relative(ROOT, outdir)}`);
  const gj = JSON.parse(readFileSync(join(outdir, `${conf.name}.geom.json`), "utf8"));
  return { json: join(outdir, `${conf.name}.geom.json`), dvg: join(outdir, `${conf.name}.dvg`), name: conf.name,
    vw: gj.viewport.width_px / 2, vh: gj.viewport.height, stride: gj.viewport.stride };
}

function buildTex(path, outdir, log, warn) {
  const src = rd(path);
  const r = T.buildTex(src, { path, resolve: fsResolve, out: outdir });
  for (const [name, data] of Object.entries(r.files)) wr(join(outdir, name), data);
  for (const p of r.previews) wr(join(outdir, p.name), encodePng(p.image));
  r.warnings.forEach(warn);
  log(`  ${r.conf.name}: ${r.ts.styles.length} styles, VRAM ${r.report.vram}, VRL ${r.report.vrl_bytes}, VMS bound ${r.report.vms_bound}/${T.VMS_BUFFER}`);
  return { dts: r.files[`${r.conf.name}.dts`], vrl: r.files[`${r.conf.name}.vrl`], vram: r.report.vram };
}

/** sprite set from the generated sheet (build/art/spr_<name>.png/.json); TOML written for the record */
function buildSprite(name, load, geom, outdir, log, warn) {
  const boxes = JSON.parse(readFileSync(join(B, 'art', `spr_${name}.json`), 'utf8'));
  const phases = boxes.length;
  const toml = [
    'format  = "dbespr"', 'version = 1', '', '[sprite]', `name      = "${name}"`,
    `geom      = "${geom.json}"`, `dvg       = "${geom.dvg}"`, `out       = "${outdir}"`,
    `load      = 0x${load.toString(16)}`, 'vrl_load  = 0x9000', 'angles    = 1', `phases    = ${phases}`,
    'max_cores = 4', 'core_min  = 16', 'derive    = "nearest"', '',
    '[source]', `png = "${join(B, 'art', `spr_${name}.png`)}"`, '',
    ...boxes.flatMap((b) => ['[[image]]', `box   = [${b.box.join(', ')}]`, `foot  = [${b.foot.join(', ')}]`,
      `phase = ${b.phase}`, 'angle = 0', 'depth = 1', '']),
  ].join('\n');
  const path = join(outdir, `${name}.spr.toml`);
  wr(path, toml);
  const r = S.buildSpr(new TextEncoder().encode(toml), { path, resolve: fsResolve, out: outdir });
  for (const [n, v] of Object.entries(r.files)) wr(join(outdir, n), v);
  r.report.warnings.forEach(warn);
  const s2 = r.files[`${name}.s2`];
  log(`  sprite ${name}: ${phases} phases, S2 ${s2.length - 2} bytes at ${h4(load)}, VRAM ${r.ss.u}`);
  return { s2, vrl: r.files[`${name}.vrl`], vram: r.ss.u };
}

/** split a VRL file into chunks of at most max bytes (whole tokens); -> [{file, offset}] offsets in VRAM */
export function splitVrl(file, max, load) {
  const { stream } = VRL.unpackFile(file);
  const toks = VRL.decodeTokens(stream).filter((t) => t.kind !== 'end');
  const chunks = [];
  let cur = [], size = 1, off = 0, start = 0;
  const flush = () => {
    const parts = cur.map((t) => stream.slice(t.offset, t.offset + (t.kind === 'lit' ? 1 + t.length : t.kind === 'run' ? 2 : t.kind === 'skip' ? 3 : 4)));
    const s = new Uint8Array(parts.reduce((a, p) => a + p.length, 0) + 1);
    let p = 0;
    for (const x of parts) { s.set(x, p); p += x.length; }
    chunks.push({ file: VRL.packFile(s, load), offset: start });
    cur = []; size = 1; start = off;
  };
  for (const t of toks) {
    const tl = t.kind === 'lit' ? 1 + t.length : t.kind === 'run' ? 2 : t.kind === 'skip' ? 3 : 4;
    if (size + tl + 7 > max && cur.length) flush();
    cur.push(t); size += tl; off += t.length;
  }
  if (cur.length) flush();
  return chunks;
}

// ------------------------------------------------------------------ overlays (decals drawn by the game)

const VIEWDIR = { S: 0, W: 1, N: 2, E: 3 };          // face -> viewing direction that sees it head-on

/** Patches of one overlay: for depth 1-3 the bytes of the straight-ahead front (s = 0) where the atlas wall.<art>
 *  differs from wall.<base>, as an opaque rectangle; dst = offset in the view buffer (stride = VW). */
export function overlayPatches(geomJson, ov) {
  const g = JSON.parse(readFileSync(geomJson, 'utf8'));
  const img = (n) => decodeImage(rd(join(B, 'art', `wall_${n}.png`)));
  const A = img(ov.art), Bs = img(ov.base);
  const idx = (im, x, y) => { const o = 4 * (y * im.width + x); return T.nearest([im.rgba[o], im.rgba[o + 1], im.rgba[o + 2]])[0]; };
  const out = [];
  for (let d = 1; d <= 3; d++) {
    const e = g.elements.find((x) => x.name === `front_d${d}_s+0`);
    const [ax, ay] = e.atlas, [rx, ry, rw, rh] = e.rect;
    let x0 = 1e9, x1 = -1, y0 = 1e9, y1 = -1;
    for (let r = 0; r < rh; r++) for (let px = 0; px < 2 * rw; px++) {
      const o = 4 * ((ay + r) * A.width + ax + px);
      if (A.rgba[o] !== Bs.rgba[o] || A.rgba[o + 1] !== Bs.rgba[o + 1] || A.rgba[o + 2] !== Bs.rgba[o + 2]) {
        x0 = Math.min(x0, px); x1 = Math.max(x1, px); y0 = Math.min(y0, r); y1 = Math.max(y1, r);
      }
    }
    if (x1 < 0) { out.push({ w: 0, h: 0, dst: 0, data: [] }); continue; }
    const b0 = x0 >> 1, b1 = x1 >> 1, data = [];
    for (let r = y0; r <= y1; r++) for (let b = b0; b <= b1; b++) {
      data.push((idx(A, ax + 2 * b, ay + r) << 4) | idx(A, ax + 2 * b + 1, ay + r));
    }
    out.push({ w: b1 - b0 + 1, h: y1 - y0 + 1, dst: (ry + y0) * g.viewport.stride + rx + b0, data });
  }
  return out;
}

// ------------------------------------------------------------------ levels

function buildLevel(P, li, lv, geom, poolStart, log, warn) {
  const dir = join(ROOT, lv.dir), out = join(B, lv.name);
  rmSync(out, { recursive: true, force: true });
  log(`level ${li} ${lv.name}:`);
  const tex = {};
  for (const k of ['walls', 'floor', 'ceil']) tex[k] = buildTex(join(dir, `${k}.toml`), out, log, warn);
  let bg = null;
  if (lv.background) {
    const path = join(dir, lv.background), src = rd(path);
    const r = T.buildBg(src, { path, resolve: fsResolve, out });
    for (const [n, data] of Object.entries(r.files)) wr(join(out, n), data);
    r.warnings.forEach(warn);
    bg = { dbg: r.files[`${r.conf.name}.dbg`], vrl: r.files[`${r.conf.name}.vrl`], vram: r.vram.length, name: r.conf.name };
    log(`  wallpaper ${r.conf.name}: VRAM ${bg.vram}, VRL ${r.stream.length}`);
  }
  const spr = {};
  let s2a = ADDR.s2;
  for (const n of lv.sprites) {
    spr[n] = buildSprite(n, s2a, geom, out, log, warn);
    s2a += spr[n].s2.length - 2;
    if (s2a > ADDR.s2_end) throw new BuildError(`level ${lv.name}: sprite sets end at ${h4(s2a)} > ${h4(ADDR.s2_end)}`);
  }
  const mt = readFileSync(join(dir, 'map.toml'));
  const m = M.loadsToml(mt, join(dir, 'map.toml'));
  M.warningsFor(m).forEach(warn);
  const dmp = M.toDmp(m, ADDR.dmp);
  M.checkBank1(ADDR.dmp, dmp.length - 2);
  if (ADDR.work < ADDR.dmp + dmp.length - 2) throw new BuildError(`level ${lv.name}: DMP overlaps the working copy`);
  if (ADDR.work + 2 * m.width * m.height > ADDR.s2) throw new BuildError(`level ${lv.name}: working copy too big`);

  // disk files (CBM names: level digit + kind)
  const files = {}, bank1 = [], vrls = [];
  const name = (k) => `${li}${k}`;
  files[name('.dmp')] = dmp; bank1.push(name('.dmp'));
  for (const k of ['walls', 'floor', 'ceil']) { files[name(`${k}.dts`)] = tex[k].dts; bank1.push(name(`${k}.dts`)); }
  for (const n of lv.sprites) { files[name(`${n}.s2`)] = spr[n].s2; bank1.push(name(`${n}.s2`)); }
  if (bg) { files[name('bg.dbg')] = bg.dbg; bank1.push(name('bg.dbg')); }
  let base = poolStart;
  const bases = {};
  const addVrl = (key, file, u) => {
    bases[key] = base;
    const chunks = splitVrl(file, P.project.vrl_max, P.project.vrl_buf);
    chunks.forEach((c, i) => {
      const fn = name(`${key}${i ? '.' + (i + 1) : ''}.vrl`);
      files[fn] = c.file;
      vrls.push([fn, base + c.offset]);
    });
    base += u;
  };
  for (const k of ['walls', 'floor', 'ceil']) addVrl(k, tex[k].vrl, tex[k].vram);
  for (const n of lv.sprites) addVrl(n, spr[n].vrl, spr[n].vram);
  if (bg) addVrl('bg', bg.vrl, bg.vram);
  // overlays: all patches in one VRL; table entries [cell, viewing direction, 3 x (src, dst, w, h)]
  const ovs = [];
  if ((lv.overlays || []).length) {
    if (!P.project.view_buffer) throw new BuildError(`level ${lv.name}: overlays need view_buffer`);
    const bytes = [];
    for (const ov of lv.overlays) {
      const ps = overlayPatches(geom.json, ov);
      const ent = { cell: ov.cell[1] * m.width + ov.cell[0], dir: VIEWDIR[ov.face], p: [] };
      for (const p of ps) { ent.p.push({ off: bytes.length, dst: p.dst, w: p.w, h: p.h }); bytes.push(...p.data); }
      ovs.push(ent);
      log(`  overlay ${ov.name}: ${ps.map((p) => `${p.w}x${p.h}`).join(', ')} (bytes x rows, depth 1-3)`);
    }
    const st = VRL.encode(Uint8Array.from(bytes));
    const obase = base;
    addVrl('ovl', VRL.packFile(st, P.project.vrl_buf), bytes.length);
    for (const e of ovs) for (const p of e.p) p.src = obase + p.off;
  }
  if (base > P.project.pool[1]) throw new BuildError(`level ${lv.name}: VRAM pool end ${base} > ${P.project.pool[1]}`);
  // setter calls F, X, Y, P0, P1, P2
  const calls = [
    [13, 0, 0, ADDR.wall, bases.walls, 0], [13, 1, 0, ADDR.floor, bases.floor, 0], [13, 2, 0, ADDR.ceil, bases.ceil, 0],
    bg ? [14, 0, 1, ADDR.dbg, bases.bg, P.project.far_fill] : [14, 0, 0, 0, 0, 0],      // BGSET: wallpaper + far view
  ];
  const s2addr = {};
  let a = ADDR.s2;
  for (const n of lv.sprites) { s2addr[n] = a; a += spr[n].s2.length - 2; }
  for (let set = 0; set < 8; set++) {               // by number: names may share a number across levels
    const n = lv.sprites.find((x) => P.sets[x] === set);
    calls.push(n ? [9, set, 0, s2addr[n], bases[n], 0] : [9, set, 0, 0, 0, 0]);
  }
  const dup = lv.sprites.filter((x, i) => lv.sprites.some((y, j) => j < i && P.sets[y] === P.sets[x]));
  if (dup.length) throw new BuildError(`level ${lv.name}: sprite sets share a number: ${dup.join(', ')}`);
  calls.push([1, 1, 0, ADDR.dmp, ADDR.work, 0]);          // MAPINIT with automap, working copy
  for (const [n, f] of Object.entries(files)) wr(join(F, n), f);

  // scene for dbe view and the editors (built files, map TOML editable)
  const sc = ['format  = "dbeview"', 'version = 1', '', '[scene]', `dvg     = "${relative(out, geom.dvg)}"`,
    `map     = "${relative(out, join(dir, 'map.toml'))}"`, 'bgfill  = 0', `buf     = [${P.project.buffer.join(', ')}]`, `farfill = ${P.project.far_fill}`, ''];
  for (const k of ['walls', 'floor', 'ceil']) sc.push(`[${k}]`, `dts = "${k}.dts"`, `vrl = "${k}.vrl"`, `base = ${bases[k]}`, '');
  if (bg) sc.push('[background]', `dbg = "${bg.name}.dbg"`, `vrl = "${bg.name}.vrl"`, `base = ${bases.bg}`, '');
  for (const n of lv.sprites) sc.push('[[sprites]]', `set = ${P.sets[n]}`, `s2  = "${n}.s2"`, `vrl = "${n}.vrl"`, `base = ${bases[n]}`, '');
  sc.push('[items]');
  for (const [it, n] of Object.entries(P.items)) sc.push(`"${it}" = ${P.sets[n]}`);
  wr(join(out, 'scene.toml'), sc.join('\n') + '\n');

  return { name: lv.name, files, bank1, vrls, calls, ovs, pool_end: base, map: { w: m.width, h: m.height } };
}

// ------------------------------------------------------------------ BASIC

/** Level table levels.tab (bank 0 at P.project.tab, read by crypt.bas with PEEK; replaces DATA lines, which cost
 *  2 KB in the compiled program). Layout: nl, font base (word), HUD rows, number of fixed calls, VIEW list buffer
 *  start (word, VCL address VB), off-screen view buffer (word, 0 = none), VW, VH, screen address of the view (word);
 *  then nl words offset of the level blocks, fixed calls (BUFSET first); level block: nb, nv, nc, nb names
 *  (length + PETSCII), nv (name, VRAM base word), nc calls, then the overlays (count; per overlay cell word,
 *  viewing direction, 3 x (VRAM source word, buffer offset word, width, height)). A call is 9 bytes: F, X, Y, P0, P1, P2 (words). */
export function levelTable(P, fixed, levels) {
  const out = [];
  const w = (v) => out.push(v & 255, (v >> 8) & 255);
  const nm = (s) => { out.push(s.length); for (const ch of s.toUpperCase()) out.push(ch.charCodeAt(0)); };
  const call = (c) => { out.push(c[0], c[1], c[2]); w(c[3]); w(c[4]); w(c[5]); };
  out.push(levels.length); w(fixed.font_base); out.push(fixed.hud_rows, fixed.calls.length); w(P.project.buffer[0]);
  w(fixed.ob); out.push(fixed.vw, fixed.vh); w(fixed.dest);            // off-screen view buffer (0 = none), its size, screen address
  const ofs = out.length;
  levels.forEach(() => w(0));
  fixed.calls.forEach(call);
  levels.forEach((lv, i) => {
    out[ofs + 2 * i] = out.length & 255; out[ofs + 2 * i + 1] = out.length >> 8;
    out.push(lv.bank1.length, lv.vrls.length, lv.calls.length);
    lv.bank1.forEach(nm);
    for (const [f, a] of lv.vrls) { nm(f); w(a); }
    lv.calls.forEach(call);
    out.push(lv.ovs.length);                           // overlays: cell, viewing direction, 3 x (src, dst, w, h)
    for (const e of lv.ovs) { w(e.cell); out.push(e.dir); for (const p of e.p) { w(p.src || 0); w(p.dst); out.push(p.w, p.h); } }
  });
  const load = P.project.tab;
  const end = load + out.length, vb = P.project.vrl_buf, ve = vb + P.project.vrl_max;
  if (end > 0xD000 || (load < ve && end > vb) || load < P.project.prog_end) throw new BuildError(`levels.tab ${h4(load)}-${h4(end)} overlaps the program, the VRL buffer ${h4(vb)}-${h4(ve)} or $D000`);
  return Uint8Array.from([load & 255, load >> 8, ...out]);
}

function tok(bas, prg, start = null) {
  sh(['python3', '-B', join(VDC, 'test', 'bastok.py'), ...(start ? ['--start', start] : []), bas, prg]);
}

function findBlitzc() {
  const p = process.env.BLITZC || join(homedir(), 'git', 'blitz-compiler', 'blitz128', 'blitzc', 'js', 'cli.js');
  return existsSync(p) ? p : null;
}

function program(P, full, { compiled = false } = {}) {
  const end = P.project.prog_end;
  if (!compiled) {
    const prg = join(GEN, 'crypt.prg');
    tok(full, prg, '0x4001');
    const size = statSync(prg).size - 2;
    if (0x4001 + size > end) throw new BuildError(`program ends at ${h4(0x4001 + size)}, limit ${h4(end)}`);
    return { prg, size };
  }
  const blitzc = findBlitzc();
  if (!blitzc) throw new BuildError('Blitz! compiler not found (BLITZC)');
  const prep = join(GEN, 'crypt-b.bas'), src = join(GEN, 'crypt-src.prg'), cdir = join(GEN, 'blitz');
  sh(['python3', '-B', join(VDC, 'test', 'blitzprep.py'), full, prep]);
  tok(prep, src);
  rmSync(cdir, { recursive: true, force: true });
  const vdcsys = process.env.CRYPT_VDCSYS !== undefined ? process.env.CRYPT_VDCSYS === '1' : !!P.project.blitz_vdcsys;
  const c = spawnSync(process.execPath, [blitzc, src, cdir, '--name', 'CRYPT', '--runtime', process.env.BLITZ_RUNTIME || P.project.blitz_runtime || 'improved',
    ...(vdcsys ? ['--vdcsys'] : [])], { encoding: 'utf8' });
  const prg = join(cdir, 'c.prg');
  if (c.status || !existsSync(prg)) throw new BuildError(`Blitz! rc ${c.status}: ${(c.stdout || '') + (c.stderr || '')}`);
  const size = statSync(prg).size - 2;
  if (0x4001 + size > end) throw new BuildError(`compiled program ends at ${h4(0x4001 + size)}, limit ${h4(end)}`);
  return { prg, size, vdcsys: vdcsys ? join(cdir, 'vdcsys.prg') : null };
}

function bootPrg(run) {
  const text = readFileSync(join(VDC, 'boot', 'boot.bas'), 'utf8');
  const bas = join(GEN, 'boot.bas');
  writeFileSync(bas, text.split(/(?<=\n)/).map((l) => (l.startsWith('50 ') ? `50 RUN"${run}"\n` : l)).join(''));
  const prg = join(GEN, 'boot.prg');
  tok(bas, prg);
  return prg;
}

function engineBuild() {
  const [stub, lib_] = ['stub', 'lib'].map((e) => join(DBE, 'build', `dbe${VERSION}.${e}`));
  const srcs = readdirSync(join(DBE, 'engine')).map((n) => join(DBE, 'engine', n));
  const mt = (p) => statSync(p).mtimeMs;
  if (![stub, lib_].every(existsSync) || Math.min(mt(stub), mt(lib_)) < Math.max(...srcs.map(mt))) {
    sh(['sh', join(DBE, 'engine', 'build.sh')], { quiet: true });
  }
  return [stub, lib_];
}

function makeDisk(path, prog, boot, files, P, extra = []) {
  if (existsSync(path)) rmSync(path);
  const kind = path.slice(path.lastIndexOf('.') + 1);
  const [stub, lib_] = engineBuild();
  const cmd = ['c1541', '-format', `${P.project.disk},cc`, kind, path,
    '-write', boot, 'boot', '-write', join(VDC, 'vdcbasic3.bin'), 'vdcbasic3',
    '-write', stub, `dbe${VERSION}.stub`, '-write', lib_, `dbe${VERSION}.lib`, '-write', prog, 'crypt'];
  for (const n of Object.keys(files)) cmd.push('-write', join(F, n), n);
  for (const [src, n] of extra) cmd.push('-write', src, n);
  sh(cmd, { quiet: true });
}

// ------------------------------------------------------------------ budget (all views of every level)

function budget(levels, log) {
  let bad = 0;
  for (const lv of levels) {
    const sc0 = (V.loadScene(readFileSync(join(B, lv.name, 'scene.toml')), (n) => rd(join(B, lv.name, n)), join(B, lv.name, 'scene.toml')));
    const m = sc0.dmp;
    let views = 0, max = 0;
    for (let c = 0; c < m.width * m.height; c++) {
      if (m.tiles[m.cells[c]].flags & M.FLAGS.solid) continue;
      for (let d = 0; d < 4; d++) {
        const sc = sc0.copy(); sc.dmp = m.clone(); sc.pos = c; sc.dir = d;
        const r = V.view(sc);
        views++; max = Math.max(max, r.vcllen + r.vmslen);
        if (r.a) { bad++; if (bad < 10) log(`  ${lv.name}: A=${r.a} at cell ${c % m.width},${Math.floor(c / m.width)} dir ${d}`); }
      }
    }
    log(`budget ${lv.name}: ${views} views, list max ${max} bytes`);
  }
  return bad;
}

// ------------------------------------------------------------------ main

// Key hook for Z64K (no monitor there): keys come from the file "testkeys" (bank 0 $C000, 0-terminated, written by
// tools/z64k_play.py into a copy of the disk) instead of GETKEY; when they run out the game writes $D7FF (debug
// cartridge: the emulator ends with that exit code): 0 at a prompt, 100 + result at the end prompt (101 victory).
// Before that it waits for 25 VDC frames (status bit 5 of $D600 = vertical blank): the frame dump of Z64K shows the
// last rendered frame, and in warp mode Z64K does not render every frame (2 frames were not always enough).
const KEYHOOK = `
9900 if kz=0 then kz=1:ki=49152:bload"testkeys",b0,u8
9910 k=peek(ki):ki=ki+1:if k=0 then bank 15:for j=1 to 25:gosub 9930:next:poke 55295,ex
9920 k$=chr$(k):return
9930 wait 54784,32,32:wait 54784,32:return
`;

export function build({ disk = true, blitz = false, doBudget = false, quiet = false, test = false, keyhook = false } = {}) {
  const log = quiet ? () => {} : (s) => console.log(s);
  const quietW = { 'without image': 0, 'derived from depth': 0 };
  const warn = (w) => {
    const k = Object.keys(quietW).find((x) => w.includes(x));
    if (k) quietW[k]++; else process.stderr.write(`warning: ${w}\n`);
  };
  const P = parseToml(readFileSync(join(ROOT, 'project.toml')));
  rmSync(F, { recursive: true, force: true });
  mkdirSync(F, { recursive: true }); mkdirSync(GEN, { recursive: true });
  const geom = buildGeom(P, log);
  art.main([geom.json]);
  // fixed part: HUD (screen) and font (start of the pool); GEOMSET, POOLSET, ITEMSET, BUFSET
  const H = hud.build(P);
  for (const [n, f] of Object.entries(H.files)) wr(join(F, n), f);
  wr(join(GEN, 'hud.png'), H.preview);
  wr(join(F, 'view.dvg'), rd(geom.dvg));
  // off-screen view buffer (VW x VH bytes, stride must equal VW) right after font and stash
  const ob = P.project.view_buffer ? P.project.pool[0] + H.font_bytes : 0;
  if (P.project.view_buffer && geom.stride !== geom.vw) throw new BuildError(`view_buffer needs stride = ${geom.vw} in the geometry (is ${geom.stride})`);
  const poolStart = P.project.pool[0] + H.font_bytes + (P.project.view_buffer ? geom.vw * geom.vh : 0);
  const fixed = {
    font_base: P.project.pool[0], hud_rows: H.rows, ob, vw: geom.vw, vh: geom.vh, dest: P.project.view_dest ?? 161, files: { ...H.files, 'view.dvg': rd(geom.dvg) },
    calls: [[15, 1, 0, P.project.buffer[0], P.project.buffer[1], 0],
      [11, 0, 0, P.project.pool[0], P.project.pool[1], 0], [12, 0, 0, ADDR.dvg, 65535, 0],
      ...Object.entries(P.items).map(([it, n]) => [10, +it, P.sets[n] + 1, 0, 0, 0])],
  };
  if (process.env.CRYPT_LEVELS) P.level = P.level.filter((l) => process.env.CRYPT_LEVELS.split(',').includes(l.name));   // experiments
  const levels = P.level.map((lv, i) => buildLevel(P, i + 1, lv, geom, poolStart, log, warn));
  log(`(intended: ${quietW['without image']} empty images, ${quietW['derived from depth']} derived sprite depths)`);
  const layout = { pool: P.project.pool, font: [P.project.pool[0], H.font_bytes], levels: levels.map((l) => ({ name: l.name, pool_end: l.pool_end, vrls: l.vrls, calls: l.calls, map: l.map })) };
  wr(join(GEN, 'layout.json'), JSON.stringify(layout, null, 1));
  for (const l of levels) log(`VRAM ${l.name}: pool ${poolStart}..${l.pool_end} of ${P.project.pool[1]} (free ${P.project.pool[1] - l.pool_end})`);
  if (doBudget && budget(levels, log)) throw new BuildError('budget: views with A != 0');
  let src = readFileSync(join(ROOT, P.project.program), 'utf8');
  if (test) src = src.replace(':trap 9000', '');      // errors reach the BASIC error vector (tools/vice_play.js)
  if (keyhook) {
    const a = src.length;
    src = src.replace('2000 poke 208,0:poke 3071,1:getkey k$', '2000 poke 208,0:poke 3071,1:ex=0:gosub 9900')
      .replace('8900 poke 208,0:poke 3071,2:getkey k$', '8900 poke 208,0:poke 3071,2:ex=100+peek(3066):gosub 9900') + KEYHOOK;
    if (!src.includes('ex=0:gosub 9900') || !src.includes('ex=100+')) throw new BuildError('keyhook: GETKEY lines 2000/8900 not found');
  }
  if (process.env.CRYPT_FS !== undefined) src = src.replace('6 fs=1:', `6 fs=${process.env.CRYPT_FS}:`);   // measurements
  const full = join(GEN, 'crypt-full.bas');
  writeFileSync(full, src);
  const tab = levelTable(P, fixed, levels);
  wr(join(F, 'levels.tab'), tab);
  fixed.files['levels.tab'] = tab;
  log(`levels.tab: ${tab.length - 2} bytes at ${h4(P.project.tab)}`);
  if (disk) {
    const all = { ...fixed.files };
    for (const l of levels) Object.assign(all, l.files);
    const boot = bootPrg('CRYPT');
    const p = program(P, full);
    const sfx = keyhook ? '-keys' : '';                 // key hook builds never overwrite the release disks
    makeDisk(join(B, `crypt${sfx}.d81`), p.prg, boot, all, P);
    log(`build/crypt${sfx}.d81: program ${p.size} bytes (ends ${h4(0x4001 + p.size)}), ${Object.keys(all).length} data files`);
    if (blitz) {
      const c = program(P, full, { compiled: true });
      makeDisk(join(B, `crypt${sfx}-blitz.d81`), c.prg, boot, all, P, c.vdcsys ? [[c.vdcsys, 'vdcsys']] : []);
      log(`build/crypt${sfx}-blitz.d81: compiled ${c.size} bytes (ends ${h4(0x4001 + c.size)})${c.vdcsys ? ', with VDCSYS' : ''}`);
    }
  }
  return { P, levels, fixed };
}

if (process.argv[1] && process.argv[1].endsWith('build.js')) {
  const a = process.argv.slice(2);
  try {
    build({ disk: !a.includes('--no-disk'), blitz: a.includes('--blitz'), doBudget: a.includes('--budget'), quiet: a.includes('-q'), test: a.includes('--test') || a.includes('--keyhook'), keyhook: a.includes('--keyhook') });
  } catch (e) {
    if (e instanceof BuildError) { console.error(e.message); process.exitCode = 1; } else throw e;
  }
}
