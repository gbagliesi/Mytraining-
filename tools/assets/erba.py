"""Disegna il ciuffo d'erba (nostro, nessuna fonte esterna): python3 tools/assets/erba.py uscita.webp"""
import math, random, sys
from PIL import Image, ImageDraw
random.seed(11); S = 2048
im = Image.new('RGBA', (S, S), (120, 120, 120, 0)); d = ImageDraw.Draw(im)
for i in range(96):
    back = i / 96; x = S * (0.5 + random.gauss(0, 0.13)); lean = (x / S - 0.5) * 1.5 + random.gauss(0, 0.34)
    h = S * random.uniform(0.2, 0.68) * (1 - min(0.5, abs(lean) * 0.35)); w = S * random.uniform(0.0045, 0.009); curl = random.uniform(0.6, 1.5); tone = random.uniform(0.55, 1) * (0.6 + 0.4 * back)
    pts = [(x + lean * h * 0.62 * (t ** (1 + curl)), S - h * (t - 0.22 * abs(lean) * t ** 3)) for t in [k / 26 for k in range(27)]]
    for k in range(26):
        t = k / 26; (x0, y0), (x1, y1) = pts[k], pts[k + 1]; a = math.atan2(y1 - y0, x1 - x0) + math.pi / 2
        wa, wb = [w * (1 - q ** 2.2) + 1.2 for q in (t, t + 1 / 26)]; ca, sa = math.cos(a), math.sin(a)
        for side, light in ((1, 1.0), (-1, 0.78)):  # a crease down the middle of every blade
            g = int(255 * min(1, tone * light * (0.42 + 0.58 * t)))
            d.polygon([(x0, y0), (x0 + side * ca * wa, y0 + side * sa * wa), (x1 + side * ca * wb, y1 + side * sa * wb), (x1, y1)], fill=(g, g, g, 255))
im.resize((512, 512), Image.LANCZOS).save(sys.argv[1], quality=88)
