#!/usr/bin/env python3
"""Ikona (PNG/ICO), 4 klatki animacji okna i instalatora oraz nagłówek instalatora. Rysunek własny: z kosza wysuwa się dokument, a zielona strzałka prowadzi go w górę.
Własna grafika: python3 tools/make-assets.py --from-png klatka1.png [klatka2.png klatka3.png klatka4.png]  (512×512, przezroczyste tło)
Wymaga: cairocffi, Pillow."""
import math, os, sys
import cairocffi as cairo
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
BUILD, INST, REND = (os.path.join(ROOT, 'desktop', *p) for p in (('build',), ('installer',), ('renderer', 'frames')))
FONT_B, FONT = ('/usr/share/fonts/truetype/dejavu/DejaVuSans%s.ttf' % s for s in ('-Bold', ''))


def draw_icon(t, s=512):
    """t = 0..1: jak wysoko wysunął się dokument."""
    surf = cairo.ImageSurface(cairo.FORMAT_ARGB32, s, s); c = cairo.Context(surf); c.scale(s / 512, s / 512); c.set_line_join(cairo.LINE_JOIN_ROUND); c.set_line_cap(cairo.LINE_CAP_ROUND)

    def lin(x0, y0, x1, y1, a, b):
        g = cairo.LinearGradient(x0, y0, x1, y1); g.add_color_stop_rgb(0, *a); g.add_color_stop_rgb(1, *b); return g

    def rr(x, y, w, h, r):
        c.new_sub_path(); c.arc(x + w - r, y + r, r, -math.pi / 2, 0); c.arc(x + w - r, y + h - r, r, 0, math.pi / 2); c.arc(x + r, y + h - r, r, math.pi / 2, math.pi); c.arc(x + r, y + r, r, math.pi, 1.5 * math.pi); c.close_path()

    edge = (0.10, 0.27, 0.42)
    # wnętrze kosza (tylna ścianka)
    c.save(); c.translate(230, 262); c.scale(1, 0.2); c.arc(0, 0, 168, 0, 2 * math.pi); c.restore(); c.set_source_rgb(0.24, 0.42, 0.56); c.fill_preserve(); c.set_source_rgb(*edge); c.set_line_width(12); c.stroke()
    # dokument
    c.save(); c.rectangle(0, 0, 512, 300); c.clip_preserve(); c.new_path()
    y = 150 - 128 * t; c.translate(230, y); c.rotate(-0.05); x0, w, h, k = -92, 184, 300, 50
    c.move_to(x0 + 12, 0); c.line_to(x0 + w - k, 0); c.line_to(x0 + w, k); c.line_to(x0 + w, h); c.line_to(x0, h); c.line_to(x0, 12); c.curve_to(x0, 4, x0 + 4, 0, x0 + 12, 0); c.close_path()
    c.set_source(lin(0, 0, 0, 240, (1, 1, 1), (0.87, 0.94, 0.99))); c.fill_preserve(); c.set_source_rgb(*edge); c.set_line_width(11); c.stroke()
    c.move_to(x0 + w - k, 0); c.line_to(x0 + w - k, k); c.line_to(x0 + w, k); c.close_path(); c.set_source_rgb(0.62, 0.80, 0.93); c.fill_preserve(); c.set_source_rgb(*edge); c.set_line_width(9); c.stroke()
    for i, l in enumerate((62, 124, 124, 100)):
        c.move_to(x0 + 30, 50 + i * 34); c.line_to(x0 + 30 + l, 50 + i * 34); c.set_source_rgb(0.18, 0.56, 0.86); c.set_line_width(12); c.stroke()
    c.restore()
    # kosz (przód)
    c.move_to(62, 262); c.line_to(100, 462); c.curve_to(106, 500, 354, 500, 360, 462); c.line_to(398, 262); c.curve_to(380, 306, 80, 306, 62, 262); c.close_path()
    c.set_source(lin(62, 0, 398, 0, (0.55, 0.80, 0.96), (0.20, 0.55, 0.84))); c.fill_preserve(); c.set_source_rgb(*edge); c.set_line_width(12); c.stroke()
    for a, b in ((140, 160), (230, 230), (320, 300)):
        c.move_to(a, 330); c.line_to(b, 452); c.set_source_rgba(1, 1, 1, 0.75); c.set_line_width(16); c.stroke()
    # zielona strzałka w górę
    ax, ay = 392, 372 - 46 * t; c.new_path(); c.move_to(ax, ay - 104); c.line_to(ax + 96, ay); c.line_to(ax + 44, ay); c.line_to(ax + 44, ay + 100); c.line_to(ax - 44, ay + 100); c.line_to(ax - 44, ay); c.line_to(ax - 96, ay); c.close_path()
    c.set_source_rgb(1, 1, 1); c.set_line_width(40); c.stroke_preserve(); c.set_source(lin(0, ay - 104, 0, ay + 100, (0.36, 0.86, 0.40), (0.06, 0.60, 0.24))); c.fill_preserve(); c.set_source_rgb(0.03, 0.38, 0.16); c.set_line_width(12); c.stroke()
    return Image.frombuffer('RGBA', (s, s), bytes(surf.get_data()), 'raw', 'BGRa', 0, 1)


def welcome(icon, name):
    W, H = 328, 628; top, bot = (232, 243, 252), (150, 200, 236); bg = Image.new('RGB', (W, H)); d = ImageDraw.Draw(bg)
    for y in range(H): d.line([(0, y), (W, y)], fill=tuple(int(a + (b - a) * y / H) for a, b in zip(top, bot)))
    ic = icon.resize((290, 290), Image.LANCZOS); bg.paste(ic, (19, 50), ic)
    for txt, y, f, n in (('File Recovery', 390, FONT_B, 36), ('by Paker', 440, FONT, 26)):
        fo = ImageFont.truetype(f, n); d.text(((W - d.textlength(txt, font=fo)) / 2, y), txt, font=fo, fill=(18, 52, 82))
    bg.save(os.path.join(INST, name))


def main():
    for p in (BUILD, INST, REND): os.makedirs(p, exist_ok=True)
    if '--from-png' in sys.argv:
        l = [Image.open(p).convert('RGBA').resize((512, 512), Image.LANCZOS) for p in sys.argv[sys.argv.index('--from-png') + 1:]]; frames = l if len(l) == 4 else [l[0]] * 4
    else: frames = [draw_icon(t) for t in (0.0, 0.4, 0.75, 1.0)]
    base = frames[3]; base.save(os.path.join(BUILD, 'icon.png'))
    for p, sizes in ((BUILD, (16, 24, 32, 48, 64, 128, 256)), (INST, (16, 32, 48, 256))): base.save(os.path.join(p, 'icon.ico'), sizes=[(n, n) for n in sizes])
    for i, f in enumerate(frames): f.resize((256, 256), Image.LANCZOS).save(os.path.join(REND, f'f{i}.png'), optimize=True); welcome(f, f'welcome-{i + 1}.bmp')
    welcome(base, 'welcome.bmp'); hdr = Image.new('RGB', (300, 114), 'white'); ic = base.resize((104, 104), Image.LANCZOS); hdr.paste(ic, (186, 5), ic); hdr.save(os.path.join(INST, 'header.bmp')); print('OK')


if __name__ == '__main__': main()
