#!/usr/bin/env python3
"""Plays a key sequence in Z64K (more exact VDC than VICE) and saves the screen at the end.

Needs a key hook build (node tools/build.js --keyhook [--blitz]): the game reads its keys from the file
"testkeys" and ends the emulator through the debug cartridge ($D7FF) when they run out: exit code 0 at a prompt,
101 victory / 102 defeat at the end prompt. The key file goes into a copy of the disk (c1541), the original stays.
Z64K runs under its own Xvfb with its own processes only (vdc-basic test/z64k.py); the end of the process is the
event, -limitcycles and the timeout are guards.

usage: tools/z64k_play.py KEYS OUT.png [--disk build/crypt-keys-blitz.d81] [--limit N] [--timeout S]
  KEYS as for vice_play.js ('_' = space, lower case); '@FILE' reads them from a file.
  OUT.png: -exitscreenshot of Z64K (VDC); with --vicii OUT-vicii.png (-exitscreenshotvicii). Only one of the two
  options works per run.
Exit code: the exit code of Z64K (0, 101, 102; 1 = cycle limit, 124 = guard timeout).
"""
import argparse, os, shutil, subprocess, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(os.environ.get('VDCBASIC_DIR', os.path.expanduser('~/git/vdc-basic')), 'test'))
import z64k  # noqa: E402
z64k.RUNNER = os.path.join(ROOT, 'tools', 'z64k', 'Z64KShot.java')   # VDC frame dump at the end (Z64K_VDCRAW)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('keys')
    ap.add_argument('out')
    ap.add_argument('--disk', default=os.path.join(ROOT, 'build', 'crypt-keys-blitz.d81'))
    ap.add_argument('--limit', type=int, default=1_500_000_000)
    ap.add_argument('--timeout', type=int, default=1800)
    ap.add_argument('--ref', help='expected screen (PNG of vice_play.js --shots, 160 x 100 x 3): compare per chunky pixel')
    ap.add_argument('--vicii', action='store_true', help='screenshot of the VIC-II instead of the VDC (OUT-vicii.png)')
    a = ap.parse_args()
    keys = open(a.keys[1:]).read().strip() if a.keys.startswith('@') else a.keys
    keys = keys.replace('_', ' ')
    out0 = os.path.splitext(os.path.abspath(a.out))[0]       # work files next to OUT: parallel runs stay apart
    os.makedirs(os.path.dirname(out0), exist_ok=True)
    disk = out0 + '-run' + os.path.splitext(a.disk)[1]
    shutil.copyfile(a.disk, disk)
    kf = out0 + '-testkeys.prg'
    with open(kf, 'wb') as f:
        f.write(bytes([0x00, 0xC0]) + bytes(ord(c.upper()) for c in keys) + b'\0')
    subprocess.run(['c1541', '-attach', disk, '-write', kf, 'testkeys'], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    out = os.path.abspath(a.out)
    vic = os.path.splitext(out)[0] + '-vicii.png'
    for p in (out, vic):
        if os.path.exists(p):
            os.remove(p)
    raw = os.path.splitext(out)[0] + '.raw'
    if os.path.exists(raw):
        os.remove(raw)
    os.environ['Z64K_VDCRAW'] = raw
    os.environ['Z64K_VRAM'] = os.path.splitext(out)[0] + '.vram'
    r = z64k.run(os.path.join(ROOT, 'build', 'gen', 'boot.prg'), d64=disk, limit=a.limit, timeout=a.timeout,
                 extra=['-exitscreenshotvicii', vic] if a.vicii else ['-exitscreenshot', out])
    print('\n'.join(l for l in r.log.splitlines() if l.startswith('Z64KShot')))
    print(f'z64k: exit code {r.rc} after {r.secs:.0f} s, {len(keys)} keys, screen {out if os.path.exists(out) else "(none)"}')
    if r.rc not in (0, 101, 102):
        print('\n'.join(r.log.splitlines()[-6:]))
    if os.path.exists(raw):
        img = frame(raw)
        img.save(out)
        if a.ref:
            ok = compare(img, a.ref, os.path.splitext(out)[0] + '-diff.png')
            if not ok and r.rc in (0, 101, 102):
                return 3
    return r.rc


PAL = [(0, 0, 0), (85, 85, 85), (0, 0, 170), (85, 85, 255), (0, 170, 0), (85, 255, 85), (0, 170, 170), (85, 255, 255),
       (170, 0, 0), (255, 85, 85), (170, 0, 170), (255, 85, 255), (170, 85, 0), (255, 255, 85), (170, 170, 170), (255, 255, 255)]
RW, RH = 1024, 320          # raster of MOS8563.pixels: 1024 pixels per line (R0 = 127: 128 characters of 8)


def frame(raw):
    from PIL import Image
    import struct
    d = open(raw, 'rb').read()
    v = struct.unpack('<%di' % (RW * RH), d[:RW * RH * 4])
    im = Image.new('RGB', (RW, RH))
    im.putdata([PAL[x & 15] for x in v])
    return im


def compare(img, ref, diffpath):
    """Chunky pixel (4 x 2 raster pixels) of the Z64K frame against the expected 160 x 100 screen; the position of
    the picture in the raster is searched (best match)."""
    from PIL import Image
    want = Image.open(ref).convert('RGB')
    z = want.width // 160
    exp = [[want.getpixel((x * z + z // 2, y * z + z // 2)) for x in range(160)] for y in range(100)]
    px = img.load()
    def score(x0, y0, step=1):
        return sum(1 for y in range(0, 100, step) for x in range(0, 160, step) if px[x0 + 4 * x + 2, y0 + 2 * y + 1] == exp[y][x])
    best = max(((score(x0, y0, 4), x0, y0) for y0 in range(0, RH - 200) for x0 in range(0, RW - 640, 2)))
    _, x0, y0 = best
    bad = [(x, y) for y in range(100) for x in range(160) if px[x0 + 4 * x + 2, y0 + 2 * y + 1] != exp[y][x]]
    out = Image.new('RGB', (160 * 3, 100), (0, 0, 0))
    for y in range(100):
        for x in range(160):
            g = px[x0 + 4 * x + 2, y0 + 2 * y + 1]
            out.putpixel((x, y), g); out.putpixel((160 + x, y), exp[y][x])
            out.putpixel((320 + x, y), (255, 0, 0) if g != exp[y][x] else (0, 0, 0))
    out.resize((160 * 3 * 3, 100 * 3), Image.NEAREST).save(diffpath)
    print(f'compare: picture at raster ({x0}, {y0}), {len(bad)} of 16000 chunky pixels differ'
          + (f', first at {bad[0]}' if bad else '') + f'; {diffpath} (Z64K | expected | difference)')
    return not bad


if __name__ == '__main__':
    sys.exit(main())
