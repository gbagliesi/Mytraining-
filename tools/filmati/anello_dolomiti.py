"""Anello di 2 km a Santa Maddalena in Val di Funes, sotto le Odle, tra paesini, masi e prati: rilievo e colori dalle quote e dalle foto aeree vere (Provincia di Bolzano, CC BY 4.0)."""
import math
import numpy as np, bpy
from base import *
import case

RING, LENGTH, KMH, EXPOSURE, ASIDE = True, 2000, 14.0, 0.45, 1.6
WAY = ((-487, 22), (-450, -54), (-345, -73), (-221, -184), (103, -284), (253, -392), (314, -376), (342, -301), (302, -239), (234, -232), (170, -140), (27, -114), (-70, -52), (-189, -66), (-387, 105), (-450, 95)) # cercato perché resti entro il 9% di pendenza e guardi le Odle per quasi metà del giro
CX, CY = -70, -150
VILLAGES = ((330, 560), (1180, 1440)); CHURCH = 740
BASE = 1150.0
def build(ris, quality=1.0, window=(0, LENGTH)):
    first, last = math.floor(window[0] / 100) * 100 - 40, math.ceil(window[1] / 100) * 100
    r = np.random.default_rng(5); real = Relief(f'{ris}/quote/funes.npz'); G = lambda x, y: real.at(x, y) - BASE; road = Ring.through(WAY, G, LENGTH); HALF = 2.9
    def height(x, y, t=None, s=None):
        if t is None: t, s = road.near(x, y); t, s = t.reshape(np.shape(x)), s.reshape(np.shape(x))
        a = np.abs(s); z0 = road.at(t)[2]; n = fbm(x / 23, y / 23, 4, 3); k = smooth(5.5, 75, a); return z0 * (1 - k) + (G(x, y) + n * 0.8) * k - 0.07 * smooth(2.8, 3.8, a) + n * 0.35 * smooth(6, 14, a)
    # ---- foto aerea come colore, con dettaglio da vicino
    import imageio_np
    wide, close = (imageio_np.load(f'{ris}/quote/funes-{k}.jpg') for k in ('largo', 'vicino'))
    def look(img, half, x, y): n = img.shape[0]; i = np.clip(((half - y) / (2 * half) * n).astype(int), 0, n - 1); j = np.clip(((x + half) / (2 * half) * n).astype(int), 0, n - 1); return img[i, j]
    def leafy(c): c = c.astype(np.float32); s = c.sum(-1); return ((s < 235) & (c[..., 1] >= c[..., 2] * 0.95)) | (s < 200) # chiome: scure, verdi al sole e quasi blu in ombra
    q = close.shape[0] // 260; shade = leafy(close[:q * 260, :q * 260]).reshape(260, q, 260, q).mean((1, 3)); shade = np.pad(shade, 1, 'edge'); shade = sum(shade[1 + a:261 + a, 1 + b:261 + b] for a in (-1, 0, 1) for b in (-1, 0, 1)) / 9 # quanto è fitto il bosco, a quadretti di 10 metri
    def woods(x, y):
        i, j = np.clip((1300 - np.asarray(y)) / 10 - 0.5, 0, 258.99), np.clip((np.asarray(x) + 1300) / 10 - 0.5, 0, 258.99); a, b = i.astype(int), j.astype(int); u, v = i - a, j - b; return (shade[a, b] * (1 - u) + shade[a + 1, b] * u) * (1 - v) + (shade[a, b + 1] * (1 - u) + shade[a + 1, b + 1] * u) * v
    def aerial(m, name, half, P): i = bpy.data.images.load(f'{ris}/quote/{name}.jpg', check_existing=True); v = m.new('Mapping', {'Vector': P, 'Location': (0.5, 0.5, 0), 'Scale': (0.5 / half, 0.5 / half, 1)}).outputs[0]; return m.new('TexImage', {'Vector': v}, image=i, extension='EXTEND').outputs['Color']
    def land(name, near):
        g = Mat(name); P = g.pos(); up = g.new('SeparateXYZ', {0: g.new('NewGeometry').outputs['True Normal']}).outputs[2]; far = aerial(g, 'funes-largo', 9000, P); far = g.mix(1.0, far, (0.62, 0.54, 0.36), 'MULTIPLY')
        xy = g.new('SeparateXYZ', {0: P}); inside = g.math('MULTIPLY', g.ramp(g.math('ABSOLUTE', xy.outputs[0]), 1290, 1150), g.ramp(g.math('ABSOLUTE', xy.outputs[1]), 1290, 1150)); photo = g.mix(inside, far, g.mix(1.0, aerial(g, 'funes-vicino', 1300, P), (0.62, 0.54, 0.36), 'MULTIPLY'))
        rock = g.photo(f'{ris}/rock_face_03', g.scaled(P, (0.012, 0.012, 0.005)), True); strat = g.noise(0.02, 9, g.scaled(P, (1, 1, 0.35))); pale = g.mix(strat, (0.13, 0.10, 0.085), (0.36, 0.30, 0.25)); wall = g.mix(0.6, pale, g.mix(1.0, rock['diff'], (0.85, 0.76, 0.68), 'MULTIPLY')); steep = g.math('MULTIPLY', g.ramp(up, 0.70, 0.50), g.ramp(xy.outputs[2], 780, 960)); col = g.mix(steep, photo, wall)
        if near:
            gr = g.photo(f'{ris}/leafy_grass', g.scaled(P, 0.4), True); tone = g.noise(0.05, 5, P); meadow = g.mix(1.0, gr['diff'], g.mix(tone, (0.24, 0.52, 0.09), (0.40, 0.62, 0.14)), 'MULTIPLY'); floor = g.photo(f'{ris}/forrest_ground_01', g.scaled(P, 0.4), True); d = g.attr('strada'); dark = g.math('MULTIPLY', g.ramp(g.math('ADD', g.attr('bosco'), g.math('MULTIPLY', g.math('SUBTRACT', g.noise(0.3, 5, P), 0.5), 0.35)), 0.22, 0.42), g.ramp(d, 6, 11)); meadow = g.mix(dark, meadow, g.mix(1.0, floor['diff'], (0.75, 0.78, 0.60), 'MULTIPLY')); bank = g.photo(f'{ris}/coast_sand_rocks_02', g.scaled(P, 0.4), True); col = g.mix(g.ramp(d, 130, 60), photo, meadow); edge = g.math('ADD', d, g.math('MULTIPLY', g.math('SUBTRACT', g.noise(1.4, 5, P), 0.5), 1.6)); col = g.mix(g.ramp(edge, 3.9, 3.2), col, g.mix(1.0, bank['diff'], (0.62, 0.62, 0.62), 'MULTIPLY')); return g.finish(col, 0.92, gr['disp'], 0.05, 0.8)
        return g.finish(col, 0.92, g.mix(steep, g.noise(0.09, 6, P), g.math('ADD', g.math('MULTIPLY', strat, 1.6), g.noise(0.11, 8, P))), 11, 0.8)
    ss = np.concatenate([-np.geomspace(2.8, 150, 110)[::-1], [-1, 1], np.geomspace(2.8, 150, 110)]); ts = np.linspace(0, LENGTH, LENGTH + 1); X, Y, Z, _ = road.at(ts[:, None], ss[None, :]); T, S = np.broadcast_to(ts[:, None], X.shape), np.broadcast_to(ss[None, :], X.shape); H = height(X, Y, T, S); H = np.where(np.abs(S) < 2.85, np.broadcast_to(Z, X.shape) - 0.08, H)
    H = H - 5.0 * (np.abs(road.near(X, Y)[1].reshape(X.shape)) < np.abs(S) - 4) # oltre metà strada comanda l'altro ramo dell'anello
    grid('prati', X, Y, H, land('prato', True), attrs={'strada': np.abs(S), 'bosco': woods(X, Y)}, flip=True)
    a = np.linspace(-1500, 1500, 420); XX, YY = np.meshgrid(a + CX, a + CY, indexing='ij'); t2, s2 = (q.reshape(XX.shape) for q in road.near(XX, YY)); HH = height(XX, YY, t2, s2); inn = np.abs(s2) < 143; mount = land('monti', False); grid('valle', XX, YY, HH - 6.0 * inn, mount, flip=True)
    a = np.arange(-8900, 8900, 11.0); a = a[(a > -3500) & (a < 7600)]; b = np.arange(-8800, 2200, 11.0); FX, FY = np.meshgrid(a, b, indexing='ij'); FZ = G(FX, FY); gx, gy = np.gradient(FZ, 11.0); st = smooth(0.75, 1.7, np.hypot(gx, gy)) * smooth(650, 950, FZ)
    FZ = FZ + st * ((ridged(FX / 130, FY / 130, 6, 9) - 0.75) * 95 + fbm(FX / 38, FY / 38, 4, 15) * 14); hide = (np.abs(FX - CX) < 1488) & (np.abs(FY - CY) < 1488); grid('montagne', FX, FY, FZ - 25.0 * hide, mount, flip=True)
    # ---- strada, marciapiede e bordi
    m = Mat('asfalto'); uv = m.new('UVMap').outputs[0]; xy = m.new('SeparateXYZ', {0: uv}); u, v = xy.outputs[0], xy.outputs[1]; ph = m.photo(f'{ris}/clean_asphalt', m.scaled(uv, 0.45)); old = m.photo(f'{ris}/asphalt_02', m.scaled(uv, 0.21)); side = m.math('ABSOLUTE', m.math('SUBTRACT', u, HALF)); grain = m.noise(28, 5, uv)
    line = m.math('MULTIPLY', m.ramp(m.math('ABSOLUTE', m.math('SUBTRACT', side, 2.62)), 0.062, 0.052), m.ramp(grain, 0.36, 0.55)); tar = m.mix(1.0, m.mix(0.4, ph['diff'], old['diff']), (1.18, 1.14, 1.08), 'MULTIPLY'); tar = m.mix(0.5, tar, m.mix(m.ramp(m.noise(95, 2, uv), 0.35, 0.68), (0.05, 0.05, 0.05), (0.42, 0.41, 0.39)), 'OVERLAY')
    asphalt = m.finish(m.mix(line, tar, (0.72, 0.71, 0.67)), 0.85, ph['disp'], 0.02, 1.0); tr = np.linspace(0, LENGTH, LENGTH * 2 + 1); strip('strada', road, tr, [(q, 0.04 * (1 - (q / HALF) ** 2)) for q in np.linspace(-HALF, HALF, 21)], asphalt, flip=True)
    M = case.materials(ris); cob = Mat('porfido'); uv = cob.new('UVMap').outputs[0]; ph = cob.photo(f'{ris}/cobblestone_floor_04', cob.scaled(uv, 0.4)); cob = cob.finish(ph['diff'], 0.8, ph['disp'], 0.03, 0.9)
    for t0, t1 in VILLAGES: strip('marciapiede', road, np.arange(t0, t1, 0.5), [(2.92, -0.1), (2.92, 0.13), (3.06, 0.14), (3.07, 0.12), (4.65, 0.14), (4.66, -0.3)], cob, flip=True)
    # ---- case
    kinds = [case.house(f'casa{i}', M, r, *q) for i, q in enumerate([(11.5, 14, 3, 'white', 'slate', 'green', 1), (9.6, 11, 3, 'cream', 'clay', 'brown', 1), (13, 15, 3, 'white', 'slate', 'red', 0), (10.5, 12.5, 2, 'white', 'clay', 'green', 1), (12, 16, 4, 'pink', 'slate', 'green', 1), (10, 12, 3, 'white', 'slate', 'brown', 2)])]; barn = case.house('fienile', M, r, 9.5, 12, 2, 'white', 'slate', 'brown', 1, False, True); taken = []
    def place(o, t, s, turn, scale=1.0):
        c = o.copy(); c.scale = (scale,) * 3; b = np.array(o.bound_box)[:, :2]; e = np.linspace(0, 1, 6); lo, hi = b.min(0), b.max(0); rim = np.array([(lo[0] + (hi[0] - lo[0]) * u, lo[1] + (hi[1] - lo[1]) * v) for u in e for v in e]) * scale
        for _ in range(40): # la pianta intera, gronde e balconi compresi, deve restare fuori da strada e marciapiede
            x, y, _, h = (float(q) for q in road.at(t, s)); ang = -h + (math.pi / 2 if s > 0 else -math.pi / 2) + math.pi + turn; near = np.abs(road.near(x + rim[:, 0] * math.cos(ang) - rim[:, 1] * math.sin(ang), y + rim[:, 0] * math.sin(ang) + rim[:, 1] * math.cos(ang))[1]).min()
            if near > (5.4 if s > 0 else 4.9): break
            s += math.copysign(0.6, s)
        f = np.array([[0, 0], [-5, 0], [5, 0], [-5, 12], [5, 12]]) * scale; px = x + f[:, 0] * math.cos(ang) - f[:, 1] * math.sin(ang); py = y + f[:, 0] * math.sin(ang) + f[:, 1] * math.cos(ang); c.location = (x, y, float(np.percentile(height(px, py), 40)) + 0.05); c.rotation_euler = (0, 0, ang); link(c); taken.append((x - 6 * math.sin(ang), y + 6 * math.cos(ang), 11.5 * scale))
    for (t0, t1) in VILLAGES:
        for sd in (-1, 1):
            t = t0 + r.uniform(0, 8)
            while t < t1:
                if not (sd == -1 and abs(t - CHURCH) < 30): place(kinds[r.integers(len(kinds))] if r.random() < 0.9 else barn, t, sd * (r.uniform(8.0, 11.5) if sd > 0 else r.uniform(6.5, 11)), r.normal(0, 0.12) + (math.pi / 2 * r.choice([-1, 1]) if r.random() < 0.25 else 0))
                t += r.uniform(17.5, 27)
            for t in np.arange(t0 + 5, t1, 34): u = [float(q) for q in road.at(t, sd * 45)[:2]] + [float(q) for q in road.at(t, sd * 75)[:2]]; np.abs(G(u[0], u[1]) - G(u[2], u[3])) < 6 and place(kinds[r.integers(len(kinds))], t + r.uniform(-6, 6), sd * r.uniform(36, 62 if sd < 0 else 95), r.uniform(-0.7, 0.7))
    place(case.church(M, r), CHURCH, -27, 0.35)
    for t, s in ((60, -50), (200, 50), (250, -45), (620, 60), (900, 45), (1050, 50), (1560, 48), (1700, -48), (1820, 45)): place(barn if r.random() < 0.6 else kinds[3], t, s, r.uniform(-1, 1))
    free = lambda x, y, m=0.0: np.all([np.hypot(x - a, y - b) > d + m for a, b, d in taken], 0)
    # ---- staccionate e lampioni
    inside = lambda t: np.any([(t > a) & (t < b) for a, b in VILLAGES], 0)
    f = Shape(); f.box((0, 0, 0.45), (0.11, 0.11, 1.35), M['wood']); [f.box((0, 1.25, z), (0.05, 2.6, 0.13), M['wood'], ) for z in (0.42, 0.72, 1.0)]; f = f.done('steccato')
    ends = [b + 4 for a, b in VILLAGES]; starts = [a - 4 for a, b in VILLAGES[1:]] + [VILLAGES[0][0] - 4 + LENGTH]
    for t0, t1, s in [(a, b, s) for a, b in zip(ends, starts) for s in (4.2, -4.0)]: tf = np.arange(t0, t1, 2.5); x, y, _, h = road.at(tf, s); scatter('steccato', [f], x, y, height(x, y, tf, np.full(len(tf), s)), 1.0, rot=-h)
    l = Shape(); l.lathe((0, 0, 0), [(0.11, 0), (0.11, 0.5), (0.055, 0.6), (0.045, 3.6)], M['iron'], 12); l.box((0, 0, 3.95), (0.3, 0.3, 0.5), M['frame']); l.lathe((0, 0, 4.2), [(0.3, 0), (0.05, 0.25), (0, 0.3)], M['iron'], 4, False); l = l.done('lampione'); tl = np.concatenate([np.arange(q[0] + 6, q[1], 26) for q in VILLAGES]); x, y, z, h = road.at(tl, 4.4); scatter('lampioni', [l], x, y, z + 0.1, 1.0, rot=-h)
    # ---- prati, fiori, abeti dove la foto aerea mostra il bosco
    N = lambda a, names, hue=None: models(ris, a, names, hue)
    gr = N('grass_medium_01', [f'grass_medium_01_{k}_LOD1' for k in ('large_a', 'large_b', 'large_c')], (0.515, 1.25, 1.7)) + N('grass_medium_02', [f'grass_medium_02_{k}' for k in 'bcde'], (0.515, 1.25, 1.7)); fl = N('dandelion_01', [f'dandelion_01_{k}_LOD1' for k in 'ab']) + N('celandine_01', [f'celandine_01_{k}_LOD1' for k in 'cd'])
    def put(name, objs, n, lo, hi, sd, size, power=1.4, seed=1, m=-3.0, clump=None, ahead=None): # `n` ogni 820 m, come nel tratto breve; il caso si estrae per tutto il giro
        r = np.random.default_rng(1000 + seed); n = int(n * quality * LENGTH / 820); t = r.uniform(0, LENGTH, n); s = sd * (lo + (hi - lo) * r.random(n) ** power); sc = r.uniform(*size, n); ok = ~((sd > 0) & (np.abs(s) < 4.7) & inside(t))
        lit = r.random(n)
        if ahead: ok &= np.mod(t - first, LENGTH) < last - first + ahead
        k = np.flatnonzero(ok); X, Y, _, _ = road.at(t[k], s[k]); q = free(X, Y, m)
        if clump is not None: q &= fbm(X / 11, Y / 11, 3, seed) > clump
        if hi < 81 and name.startswith(('erba', 'fiori')): q &= (woods(X, Y) < 0.18 + 0.2 * lit[k]) | (np.abs(s[k]) < 6)
        if hi > 40: q &= np.abs(road.near(X, Y)[1]) > np.abs(s[k]) - 2
        k, X, Y = k[q], X[q], Y[q]; on = np.zeros(n, bool); on[k] = True; x, y, z = np.zeros(n), np.zeros(n), np.zeros(n); x[k], y[k], z[k] = X, Y, height(X, Y, t[k], s[k]) - 0.02; scatter(name, objs, x, y, z, sc, tilt=0.12, seed=seed, keep=on)
    for sd in (-1, 1): put('erba', gr, 420000, 3.05, 30, sd, (0.8, 1.7), 1.6, 20 + sd, ahead=330); put('fiori', fl, 34000, 3.4, 30, sd, (0.9, 1.7), 1.2, 30 + sd, clump=-0.1, ahead=330); put('erba lontana', gr, 1150000, 26, 80, sd, (1.4, 2.8), 1.0, 40 + sd, ahead=650)
    trees = N('tree_small_02', ['tree_small_02_LOD1'], (0.5, 1.0, 1.1)); fir = N('fir_tree_01', [f'fir_tree_01_{k}_LOD2' for k in 'abc']); young = N('fir_sapling_medium', [f'fir_sapling_medium_{k}_LOD1' for k in 'abc'])
    put('alberi in paese', trees, 70, 9, 60, 1, (0.9, 1.7), 1.0, 50, 0.0); put('alberi in paese', trees, 70, 9, 60, -1, (0.9, 1.7), 1.0, 51, 0.0)
    def wood(name, objs, n, box, size, img, half, seed, skip=None):
        x, y = r.uniform(box[0], box[1], int(n * quality)), r.uniform(box[2], box[3], int(n * quality)); c = look(img, half, x, y).astype(float); ok = leafy(c)
        if skip is not None: ok &= skip(x, y)
        x, y = x[ok], y[ok]; t, s = road.near(x, y); ok = np.abs(s) > 13; x, y, t, s = x[ok], y[ok], t[ok], s[ok]; ok = free(x, y, 1.0); x, y, t, s = x[ok], y[ok], t[ok], s[ok]; z = height(x, y, t, s) if img is close else G(x, y); ok = z < 850; scatter(name, objs, x[ok], y[ok], z[ok] - 0.3, r.uniform(*size, ok.sum()), tilt=0.02, seed=seed); return ok.sum()
    wood('abeti vicini', fir + young, 60000, (-1290, 1290, -1290, 1290), (0.7, 1.5), close, 1300, 60); wood('abeti lontani', young, 640000, (-3200, 5200, -4700, 3000), (1.5, 2.7), wide, 9000, 61, lambda x, y: ~((np.abs(x) < 1290) & (np.abs(y) < 1290)))
    sky(f'{ris}/kloofendal_48d_partly_cloudy_puresky/kloofendal_48d_partly_cloudy_puresky.hdr', math.radians(-34.3 - 215), 0.75); sun(215, 44, 5.5); haze((0.34, 0.50, 0.80), 9000, 0.7, 0.6); return road
