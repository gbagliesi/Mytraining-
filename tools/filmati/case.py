"""Case, masi e chiesa di paese dell'Alto Adige, costruiti pezzo per pezzo."""
import math
import numpy as np
from base import *

def materials(ris):
    def photo(name, folder, k, tint=None, bump=0.02, rough=None, dirt=0.0):
        m = Mat(name); uv = m.new('UVMap').outputs[0]; ph = m.photo(f'{ris}/{folder}', m.scaled(uv, k)); c = ph['diff'] if tint is None else m.mix(1.0, ph['diff'], tint, 'MULTIPLY')
        if dirt: c = m.mix(m.math('MULTIPLY', m.ramp(m.noise(0.7, 7, m.pos()), 0.45, 0.8), dirt), c, (0.32, 0.28, 0.22))
        return m.finish(c, ph.get('rough', 0.8) if rough is None else rough, ph['disp'], bump, 0.8)
    def plaster(name, c):
        m = Mat(name); P = m.pos(); up = m.new('SeparateXYZ', {0: m.new('UVMap').outputs[0]}).outputs[1]; big = m.noise(0.5, 6, P); c = m.mix(big, tuple(q * 0.90 for q in c), c); c = m.mix(m.math('MULTIPLY', m.ramp(m.noise(1.8, 8, m.scaled(P, (1, 1, 0.25))), 0.58, 0.8), 0.22), c, (0.45, 0.42, 0.36)); return m.finish(c, 0.92, m.noise(14, 6, P), 0.008, 0.7)
    glass = Mat('vetro'); g = glass.finish((0.015, 0.02, 0.025), 0.04, Specular_IOR_Level=0.8)
    M = dict(white=plaster('intonaco bianco', (0.74, 0.715, 0.655)), cream=plaster('intonaco crema', (0.70, 0.57, 0.36)), pink=plaster('intonaco rosa', (0.62, 0.41, 0.30)),
             wood=photo('legno scuro', 'weathered_brown_planks', 0.45, (0.42, 0.36, 0.30)), dark=photo('legno bruno', 'dark_wooden_planks', 0.5, (0.62, 0.55, 0.50)), honey=photo('legno chiaro', 'weathered_brown_planks', 0.45, (0.85, 0.72, 0.55)),
             slate=photo('tegole grigie', 'grey_roof_tiles_02', 0.4, (0.42, 0.40, 0.39), 0.05), clay=photo('tegole rosse', 'clay_roof_tiles_02', 0.4, (0.26, 0.31, 0.32), 0.05), stone=photo('pietra', 'medieval_blocks_05', 0.5, (0.62, 0.66, 0.74), 0.08),
             glass=g, frame=flat('infissi', (0.75, 0.73, 0.68), 0.5), green=flat('persiane verdi', (0.035, 0.085, 0.045), 0.55), brown=flat('persiane brune', (0.10, 0.045, 0.02), 0.6), red=flat('persiane rosse', (0.22, 0.035, 0.025), 0.55), soil=flat('fioriere', (0.09, 0.05, 0.03), 0.8), copper=flat('rame', (0.10, 0.17, 0.14), 0.45, 0.3), iron=flat('ferro', (0.03, 0.03, 0.03), 0.45, 0.7), gold=flat('oro', (0.8, 0.55, 0.15), 0.25, 1.0))
    for n, c in (('geranio', (0.62, 0.012, 0.02)), ('petunia', (0.60, 0.06, 0.28)), ('foglia', (0.05, 0.13, 0.025))): m = Mat(n); M[n] = m.finish(m.mix(m.noise(9, 2, m.pos()), tuple(q * 0.55 for q in c), c), 0.6)
    return M
def flowers(s, r, M, x0, x1, y, z, out, kind='geranio'):
    """Fioriera piena da x0 a x1; `out` = +1 o -1: verso cui sporge."""
    s.box(((x0 + x1) / 2, y + out * 0.13, z), (x1 - x0, 0.2, 0.18), M['soil'])
    for _ in range(int((x1 - x0) * 95)):
        k = r.random(); c = np.array([r.uniform(x0, x1), y + out * (0.13 + r.normal(0, 0.09)), z + 0.12 + r.uniform(-0.24, 0.24) - 0.05]); a = r.random((3, 3)) - 0.5; a *= (0.10 if k < 0.6 else 0.13); s.face(c + a, M[kind if k < 0.6 else 'foglia']); s.face(c + a[:, ::-1] * 0.9, M[kind if k < 0.6 else 'foglia'])
def window(s, M, x, y, z, w, h, out, shut, r=None, box=False, side=False):
    """Finestra su un lato: parete parallela a x (side=False) o a y (side=True)."""
    def B(c, d, m): c = (x + c[0], y + out * c[1], z + c[2]); (s.box(c, d, m) if not side else s.box((x + out * (c[1] - y) * out, y + (c[0] - x), c[2]), (d[1], d[0], d[2]), m))
    B((0, 0.015, 0), (w, 0.03, h), M['glass']); f = 0.07
    for c, d in (((0, 0.04, h / 2), (w + 0.16, 0.07, f + 0.04)), ((0, 0.05, -h / 2), (w + 0.2, 0.14, f)), ((-w / 2, 0.04, 0), (f, 0.07, h)), ((w / 2, 0.04, 0), (f, 0.07, h)), ((0, 0.035, 0), (0.05, 0.05, h)), ((0, 0.035, h * 0.18), (w, 0.05, 0.035))): B(c, d, M['frame'])
    if shut:
        for k in (-1, 1):
            B((k * (w * 0.75 + 0.06), 0.035, 0), (w * 0.5, 0.045, h + 0.05), M[shut])
            for q in range(7): B((k * (w * 0.75 + 0.06), 0.065, -h / 2 + (q + 0.5) * h / 7), (w * 0.42, 0.02, 0.03), M[shut])
    if box and not side: flowers(s, r, M, x - w / 2 - 0.1, x + w / 2 + 0.1, y + out * 0.05, z - h / 2 - 0.02, out, r.choice(['geranio', 'geranio', 'petunia']))
def house(name, M, r, w=11.0, d=13.0, floors=3, wall='white', roof='slate', shut='green', timber=1, balcony=True, barn=False):
    """Fronte (timpano) verso -y, colmo lungo y. L'origine è a terra, al centro della fronte."""
    s = Shape(); H = 2.75; h = H * floors; low = H * (floors - timber); pitch = math.radians(24 + r.uniform(-2, 3)); rise = w / 2 * math.tan(pitch); W = M[wall]; T = M[r.choice(['wood', 'dark', 'honey'])]; cy = d / 2
    s.box((0, cy, -1.0), (w + 0.16, d + 0.16, 3.0), M['stone']); s.box((0, cy, low / 2), (w, d, low), W)
    if timber: s.box((0, cy, low + (h - low) / 2), (w + 0.1, d + 0.1, h - low), T)
    top = T if timber else W
    for y, o in ((-0.05, 1), (d + 0.05, -1)): q = [(-w / 2 - 0.05, y, h), (w / 2 + 0.05, y, h), (0, y, h + rise)]; s.face(q if o > 0 else q[::-1], top)
    over, front = 1.15, 1.7; L = (w / 2 + over) / math.cos(pitch); R = M[roof]; yc = cy - 0.15; D = d + front + 1.2
    for k in (-1, 1):
        cx = k * (w / 2 + over) / 2; cz = h + rise - (w / 2 + over) / 2 * math.tan(pitch) + 0.16
        s.box((cx, yc, cz), (L, D, 0.10), M['dark'], tilt=k * pitch); s.box((cx, yc, cz + 0.11), (L + 0.05, D + 0.1, 0.12), R, tilt=k * pitch)
        for y in np.arange(yc - D / 2 + 0.3, yc + D / 2, 0.95): s.box((cx, y, cz - 0.13), (L - 0.05, 0.12, 0.17), M['dark'], tilt=k * pitch)
        s.box((k * (w / 2 + over + 0.03), yc, h + rise - (w / 2 + over) * math.tan(pitch) + 0.12), (0.14, D, 0.12), M['copper'])
        s.box((cx, yc - D / 2, cz + 0.02), (L, 0.06, 0.34), T, tilt=k * pitch)
    for _ in range(1 + (r.random() < 0.5)): x, y = r.uniform(-w * 0.28, w * 0.28), r.uniform(d * 0.3, d * 0.8); s.box((x, y, h + rise + 0.2 - abs(x) * math.tan(pitch) * 0.6), (0.7, 0.7, 2.4), M['white']); s.box((x, y, h + rise + 1.45 - abs(x) * math.tan(pitch) * 0.6), (0.95, 0.95, 0.12), M['stone'])
    if barn:
        s.box((0, -0.08, 1.7), (3.6, 0.12, 3.4), M['dark']); [s.box((x, -0.16, 1.7), (0.14, 0.06, 3.4), M['wood']) for x in (-1.7, 0, 1.7)]; return s.done(name)
    n = 3 if w < 10.5 else 4; xs = (np.arange(n) - (n - 1) / 2) * (w - 1.6) / n
    for f in range(floors):
        z = f * H + 1.55; box = f < floors - timber or not balcony
        for i, x in enumerate(xs):
            if f == 0 and i == n // 2:
                s.box((x, -0.05, 1.08), (1.15, 0.1, 2.16), M['dark']); s.box((x, -0.03, 1.12), (1.5, 0.06, 2.4), M['stone']); s.box((x, -0.35, 0.05), (1.7, 0.9, 0.16), M['stone']); continue
            window(s, M, x, -0.05 if f >= floors - timber else 0, z, 0.95, 1.25, -1, shut if wall != 'x' else None, r, box and f > 0)
        for k in (-1, 1):
            for y in np.arange(2.0, d - 1.2, 3.1): window(s, M, k * (w / 2 + (0.05 if f >= floors - timber else 0)), y, z, 0.95, 1.25, k, shut, r, False, True)
        for x in xs[::2]: window(s, M, x, d + 0.05, z, 0.95, 1.25, 1, shut)
    window(s, M, 0, -0.05, h + rise * 0.36, 0.9, 1.0, -1, shut)
    if balcony:
        for f in range(max(1, floors - timber - (r.random() < 0.4)), floors):
            z = f * H + 0.05; a = w + (1.0 if f == floors - 1 else 0.0); s.box((0, -0.68, z), (a, 1.3, 0.13), T); s.box((0, -1.28, z + 1.0), (a, 0.11, 0.10), T); s.box((0, -1.28, z + 0.2), (a, 0.08, 0.08), T)
            for x in np.arange(-a / 2 + 0.08, a / 2, 0.165): s.box((x, -1.28, z + 0.58), (0.105, 0.03, 0.86), T)
            for x in np.linspace(-a / 2 + 0.1, a / 2 - 0.1, 5): s.box((x, -1.26, z + H / 2), (0.13, 0.13, H), T); s.box((x, -0.6, z - 0.12), (0.14, 1.2, 0.16), T)
            flowers(s, r, M, -a / 2 + 0.1, a / 2 - 0.1, -1.33, z + 0.92, -1, r.choice(['geranio', 'geranio', 'petunia']))
    s.box((-w / 2 - 0.55, d * 0.45, 0.55), (0.75, 4.2, 1.1), M['honey']); return s.done(name)
def church(M, r):
    """Chiesa bianca col campanile a cipolla; facciata verso -y."""
    s = Shape(); w, d, h, rise = 9.5, 21.0, 8.2, 6.6; s.box((0, d / 2, h / 2 - 1.5), (w, d, h + 3), M['white']); s.box((0, d / 2, -0.6), (w + 0.35, d + 0.35, 2.4), M['stone'])
    for y, o in ((0, 1), (d, -1)): q = [(-w / 2, y, h), (w / 2, y, h), (0, y, h + rise)]; s.face(q if o > 0 else q[::-1], M['white'])
    a = math.atan2(rise, w / 2); L = math.hypot(w / 2 + 0.5, rise + 0.7)
    for k in (-1, 1): s.box((k * (w / 4 + 0.22), d / 2, h + rise / 2 - 0.12), (L, d + 0.9, 0.22), M['slate'], tilt=k * a)
    for k in (-1, 1):
        for y in (3.5, 8, 12.5, 17): s.box((k * w / 2, y, 4.8), (0.12, 1.05, 3.4), M['glass']); s.box((k * (w / 2 + 0.02), y, 3.0), (0.3, 1.5, 0.2), M['stone']); s.box((k * (w / 2 + 0.25), y + 2.2, 2.6), (0.7, 0.75, 6.2), M['white'])
    s.box((0, -0.06, 1.5), (1.9, 0.16, 3.0), M['dark']); s.box((0, -0.03, 1.6), (2.5, 0.1, 3.5), M['stone']); s.lathe((0, -0.02, 8.2), [(0, 0), (0.9, 0.01)], M['glass'])
    tx, ty, tw, th = -w / 2 - 2.4, d - 5, 5.0, 23.0; s.box((tx, ty, th / 2 - 1.5), (tw, tw, th + 3), M['white'])
    for z in (6.5, 13, 18.2, th): s.box((tx, ty, z), (tw + 0.35, tw + 0.35, 0.28), M['stone'])
    for dx, dy in ((0, 1), (0, -1), (1, 0), (-1, 0)):
        for k in (-0.75, 0.75): s.box((tx + dx * tw / 2 + dy * k, ty + dy * tw / 2 + dx * k, 20.6), (0.95 if dy else 0.1, 0.95 if dx else 0.1, 2.7), M['iron'])
        s.box((tx + dx * (tw / 2 + 0.03), ty + dy * (tw / 2 + 0.03), 16.0), (2.2 if dy else 0.08, 2.2 if dx else 0.08, 2.2), M['frame']); s.box((tx + dx * (tw / 2 + 0.09), ty + dy * (tw / 2 + 0.09), 16.35), (0.09, 0.09, 0.8), M['iron']); s.box((tx + dx * (tw / 2 + 0.09) + dy * 0.25, ty + dy * (tw / 2 + 0.09) + dx * 0.25, 16.0), (0.55 if dy else 0.05, 0.55 if dx else 0.05, 0.09), M['iron'])
    s.lathe((tx, ty, th), [(3.5, 0.1), (2.9, 0.7), (2.3, 1.2), (2.2, 1.7), (2.75, 2.3), (3.0, 3.0), (2.85, 3.8), (2.2, 4.8), (1.4, 5.6), (0.8, 6.5), (0.5, 7.6), (0.3, 9.0), (0.08, 10.6), (0.05, 11.4)], M['clay'] if r.random() < 0 else M['copper'], 8, False, True); s.lathe((tx, ty, th + 11.4), [(0, -0.35), (0.3, -0.15), (0.35, 0.05), (0.2, 0.3), (0, 0.4)], M['gold']); s.box((tx, ty, th + 12.6), (0.09, 0.09, 1.8), M['gold']); s.box((tx, ty, th + 12.9), (0.9, 0.09, 0.09), M['gold']); return s.done('chiesa')
