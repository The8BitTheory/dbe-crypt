#!/usr/bin/env python3
"""Rasterises the pack font 8px-IBM_BIOS_8x8.ttf (art/pack/fonts) into art/font8.png: characters 32-95 (space to
underscore, PETSCII upper case) in cells of 8 x 8, 16 per row, white on black. tools/mkhud.js reads the PNG.
usage: tools/mkfont.py   (run once; the PNG is checked in)"""
import os
from PIL import Image, ImageDraw, ImageFont
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
font = ImageFont.truetype(os.path.join(ROOT, 'art', 'pack', 'fonts', '8px-IBM_BIOS_8x8.ttf'), 8)
im = Image.new('L', (16 * 8, 4 * 8), 0)
for i, code in enumerate(range(32, 96)):
    g = Image.new('L', (8, 8), 0)
    ImageDraw.Draw(g).text((0, 0), chr(code), fill=255, font=font)
    g = g.point(lambda v: 255 if v >= 128 else 0)
    im.paste(g, ((i % 16) * 8, (i // 16) * 8))
im.convert('RGB').save(os.path.join(ROOT, 'art', 'font8.png'))
print('art/font8.png', im.size)
