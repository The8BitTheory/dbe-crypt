# Measurements

Stopwatch cycles of the VICE monitor (1 MHz cycles, also at FAST), per key from feeding the key to the next prompt,
`tools/vice_play.js --profile` (breakpoints: SYS 3331 .. call_rts = engine calls, `vcl` .. `.vcl_done` = VCL).
x128 3.10, PAL, 64 KB VDC. FAST during VIEW and VCL (fs = 1) unless noted.

## 2026-11-28, working tree after 15716dc (bot walkthrough, 188 keys, levels/walkthrough.json)

| Build | Key class | Total | Engine calls | VCL | Rest (BASIC, VDC-BASIC statements) |
|---|---|---|---|---|---|
| interpreted | step (n 114) | 2 286 708 | 17 604 | 63 774 | 2 205 330 |
| interpreted | turn (n 50) | 970 674 | 18 582 | 72 335 | 879 757 |
| Blitz!, fixed runtime | step | 557 459 | – | – | – |
| Blitz!, fixed runtime | turn | 249 628 | – | – | – |
| Blitz!, improved runtime | step (n 114) | 533 842 | 17 649 | 63 963 | 452 230 |
| Blitz!, improved runtime | turn (n 50) | 231 690 | 18 611 | 71 839 | 141 240 |

Short runs (keys "eeeeww", level 1 start, Blitz! improved):

| Variant | Turn total | Rest | Rest before 1st engine call | Rest after VCL |
|---|---|---|---|---|
| as shipped | 215 383 | 152 277 | 9 466 | 55 732 |
| fs = 0 (no FAST) | 260 782 | 154 879 | 9 327 | 56 541 |
| compass VMP removed | 192 179 | 129 766 | 9 026 | 33 207 |

Conclusions: the engine (MOVE + VIEW, ~18 k) and VCL (~64-72 k) are not the problem. A VDC-BASIC statement in
the compiled program costs ~20 k (Blitz! hands it to the interpreter: the compass VMP 23 k). Monster AI and the
object list in floating point make the rest. Comparison: Crawl 128 1.1 compiled, 2 MHz: 3.46 s for 39 keys
(~88 k cycles per key, dungeonboringengine docs/specs/P7-crawl.md 12.4).
Not done yet (candidates, to be measured first): integer variables, compass only on a change of direction, HUD
updates collected into one VCL list.

## 2026-11-28, view buffer + overlay (branch view-buffer after 84d1728), bot walkthrough (187 keys)

Blitz! improved runtime, VICE, per key. With VDCSYS the VCL time is part of "rest" (it no longer runs through the
VDC-BASIC entry the profile breaks on).

| Build | Turn total | Step total | Turn engine | Turn VCL | Turn rest | Turn rest after VCL |
|---|---|---|---|---|---|---|
| without VDCSYS | 273 536 | 577 681 | 19 393 | 72 384 | 181 758 | 95 603 |
| with VDCSYS (blitzc 6fa00ac) | 269 613 (-1.4 %) | 561 913 (-2.7 %) | 19 461 | (in rest) | 250 152 | 91 565 |

Compared with the version without buffer (turn 231 690, rest after VCL 55 732): the vertical blank wait, the VMC of
the 56 x 76 buffer and the overlay check cost about 40 000 cycles per picture.
