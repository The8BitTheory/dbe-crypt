#!/usr/bin/env python3
"""Visual test in Z64K (exact VDC): plays prefixes of a key sequence and compares the screen the VDC shows with the
expected picture of the VICE run at the same key (vice_play.js --shots, picture from the VRAM with the bitmap).

  node tools/build.js --blitz --test && node tools/build.js --blitz --keyhook
  node tools/vice_play.js --bot levels/walkthrough.json --disk build/crypt-blitz.d81 --shots build/shots \\
       --save-keys build/gen/bot-keys.txt
  tools/z64k_visual.py [--keys build/gen/bot-keys.txt] [--shots build/shots] [--at 0,40,...] [--jobs 3]

Default checkpoints: start, every 25 keys and the end prompt. Exit code 0 when every checkpoint matches.
"""
import argparse, concurrent.futures, os, subprocess, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def one(keys, n, shots, out):
    ref = os.path.join(shots, f'p{n:03d}.png')
    png = os.path.join(out, f'z{n:03d}.png')
    kf = os.path.join(out, f'keys{n:03d}.txt')
    open(kf, 'w').write(keys[:n])
    for attempt in range(2):        # 124/125: guard or Java launcher crash with parallel starts: repeat once
        r = subprocess.run([sys.executable, '-B', os.path.join(ROOT, 'tools', 'z64k_play.py'), '@' + kf, png, '--ref', ref],
                           capture_output=True, text=True)
        if r.returncode not in (124, 125):
            break
    lines = [l for l in r.stdout.splitlines() if l.startswith(('z64k:', 'compare:'))]
    return n, r.returncode, lines


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--keys', default=os.path.join(ROOT, 'build', 'gen', 'bot-keys.txt'))
    ap.add_argument('--shots', default=os.path.join(ROOT, 'build', 'shots'))
    ap.add_argument('--at')
    ap.add_argument('--jobs', type=int, default=3)
    a = ap.parse_args()
    keys = open(a.keys).read().strip()
    at = [int(x) for x in a.at.split(',')] if a.at else sorted({0, *range(25, len(keys), 25), len(keys)})
    out = os.path.join(ROOT, 'build', 'z64k', 'visual')
    os.makedirs(out, exist_ok=True)
    fails = 0
    with concurrent.futures.ThreadPoolExecutor(a.jobs) as ex:
        for n, rc, lines in ex.map(lambda n: one(keys, n, a.shots, out), at):
            ok = rc in (0, 101, 102)
            fails += not ok
            print(f'key {n:3d}: {"ok " if ok else "FAIL"} rc {rc}  ' + ' | '.join(lines))
    print(f'{len(at) - fails} of {len(at)} checkpoints match')
    return 1 if fails else 0


if __name__ == '__main__':
    sys.exit(main())
