"""Anello di 2 km fra due villaggi e i vigneti terrazzati del Lavaux sul lago Lemano, verso Montreux: rilievo vero e foto aeree SWISSIMAGE (© swisstopo)."""
import math
import numpy as np, bpy
from base import *
import case

RING, LENGTH, KMH, EXPOSURE, ASIDE = True, 2000, 14.0, 0.4, 1.5
WAY = ((428, 450), (979, 374), (960, 380), (1013, 373), (992, 376), (1239, 341), (1285, 383), (1277, 443), (1246, 463), (1095, 501), (559, 568), (478, 546), (434, 582), (374, 568), (348, 520), (371, 468)) # sotto Riex ed Epesses, cercato perché resti entro il 10% di pendenza
VILLAGES, CHURCH, INSIDE = ((830, 1050), (1640, 1830)), 985, 48        # fin dove arrivano le terrazze all'interno dell'anello
BASE, HALF, STEP, FIRST = 372.0, 2.9, 9.0, 7.0          # lago, mezza strada, larghezza di una terrazza, prima terrazza
def vine(name, r, M, leaf):
    """Un metro e mezzo di filare: palo, ceppo e tralci carichi di foglie."""
    s = Shape(); s.box((0, 0.02, 0.75), (0.06, 0.06, 1.75), M['wood']); s.box((0.02, 0.6, 0.35), (0.05, 0.06, 0.75), M['dark']); [s.box((0, 0.6, z), (0.012, 1.5, 0.012), M['iron']) for z in (0.7, 1.2)]
    for _ in range(330):
        c = np.array([r.normal(0, 0.15), r.uniform(-0.2, 1.4), 0.55 + 1.1 * r.random() ** 0.85]); a, b = r.uniform(0, 6.28), r.normal(0, 0.7); u = np.array([math.cos(a), math.sin(a), 0.15 * r.normal()]); v = np.cross(u, [math.sin(b), 0, math.cos(b)]); q = r.uniform(0.055, 0.10)
        s.face([c - u * q, c - v * q * 0.9, c + u * q * 0.8 + np.array([0, 0, -q * 0.3]), c + v * q * 0.9], leaf)
    return s.done(name)
def tower(M):
    """Chiesetta di vignaioli: navata bassa e campanile quadrato con la guglia a quattro falde."""
    s = Shape(); s.box((0, 7, 2.2), (8, 14, 8.4), M['cream']); a = math.radians(38)
    for k in (-1, 1): s.box((k * 2.25, 7, 7.85), (4.7 / math.cos(a) + 0.3, 14.8, 0.2), M['clay'], tilt=k * a)
    for y, o in ((0, 1), (14, -1)): q = [(-4, y, 6.4), (4, y, 6.4), (0, y, 9.5)]; s.face(q if o > 0 else q[::-1], M['cream'])
    s.box((0, -2.2, 6), (4.6, 4.6, 16), M['stone'])
    for z in (6, 10.5, 14): s.box((0, -2.2, z), (4.9, 4.9, 0.22), M['stone'])
    for dx, dy in ((0, 1), (0, -1), (1, 0), (-1, 0)): s.box((dx * 2.3, -2.2 + dy * 2.3, 12.2), (1.3 if dy else 0.12, 1.3 if dx else 0.12, 2.2), M['iron'])
    s.lathe((0, -2.2, 14), [(3.6, 0), (2.4, 2.0), (0.05, 8.0)], M['clay'], 4, False, True); s.box((0, -4.55, 1.3), (1.5, 0.12, 2.7), M['dark']); return s.done('campanile')
def build(ris, quality=1.0, window=(0, LENGTH)):
    first_, last_ = math.floor(window[0] / 100) * 100 - 40, math.ceil(window[1] / 100) * 100
    r = np.random.default_rng(8); real = Relief(f'{ris}/quote/lavaux.npz'); G = lambda x, y: real.at(x, y) - BASE
    # la strada segue la curva di livello, come quelle vere fra una vigna e l'altra
    road = Ring.through(WAY, G, LENGTH); ts0 = np.arange(0, LENGTH, 10.0); lean = {} # pendenza di lato, positiva se il terreno sale allontanandosi dalla strada
    for sd in (-1, 1): a, b = (G(*road.at(ts0, sd * q)[:2]) for q in (8, 60 if sd > 0 else 45)); v = np.clip((b - a) / (52 if sd > 0 else 37), -0.5, 0.5); lean[sd] = np.convolve(np.pad(v, 6, 'wrap'), np.ones(13) / 13, 'valid')
    side_lean = lambda t, s: np.where(np.asarray(s) < 0, np.interp(t, ts0, lean[-1], period=LENGTH), np.interp(t, ts0, lean[1], period=LENGTH))
    def height(x, y, t=None, s=None):
        if t is None: t, s = road.near(x, y); t, s = t.reshape(np.shape(x)), s.reshape(np.shape(x))
        a = np.abs(s); z0 = road.at(t)[2]; k = smooth(4.5, 60, a); m = side_lean(t, s); c = np.clip(m / 0.15, -1, 1); near = z0 + m * np.maximum(a - 3.6, 0)
        base = near * (1 - k) + G(x, y) * k; saw = np.mod(a - FIRST, STEP) / STEP - 0.5; fade = np.where(s < 0, 1 - smooth(INSIDE + 4, INSIDE + 14, a), 1 - smooth(165, 200, a)); terr = np.where(a > FIRST, -saw * STEP * m * 0.62, 0.0) * fade
        first = np.where((a > np.where(c > 0, 3.95, 4.1)) & (a <= FIRST), np.where(c > 0, 1.15, 1.2) * c, 0.0) - 1.7 * np.maximum(-c, 0) * smooth(4.0, 4.2, a) * (1 - smooth(45, 100, a)); return base + terr + first - 0.05 * smooth(2.8, 3.5, a) + fbm(x / 7, y / 7, 3, 4) * 0.10 * smooth(4.2, 6, a)
    def other(X, Y, S): return np.abs(road.near(X, Y)[1].reshape(np.shape(X))) < np.abs(S) - 1.5 # di qui in là comanda l'altro ramo dell'anello
    # ---- terreno: foto aerea lontano, terra ed erba fra i filari vicino
    def aerial(m, name, half, P): i = bpy.data.images.load(f'{ris}/quote/{name}.jpg', check_existing=True); v = m.new('Mapping', {'Vector': P, 'Location': (0.5, 0.5, 0), 'Scale': (0.5 / half, 0.5 / half, 1)}).outputs[0]; return m.new('TexImage', {'Vector': v}, image=i, extension='EXTEND').outputs['Color']
    def land(name, near):
        g = Mat(name); P = g.pos(); xy = g.new('SeparateXYZ', {0: P}); up = g.new('SeparateXYZ', {0: g.new('NewGeometry').outputs['True Normal']}).outputs[2]; far = aerial(g, 'lavaux-largo', 26000, P); hole = g.ramp(g.new('SeparateColor', {0: far}).outputs[2], 0.80, 0.90); wood = g.mix(g.noise(0.004, 6, P), (0.022, 0.05, 0.018), (0.10, 0.12, 0.05))
        far = g.mix(hole, g.mix(1.0, far, (0.66, 0.66, 0.42), 'MULTIPLY'), wood); inside = g.math('MULTIPLY', g.ramp(g.math('ABSOLUTE', xy.outputs[0]), 2990, 2600), g.ramp(g.math('ABSOLUTE', xy.outputs[1]), 2990, 2600)); photo = g.mix(inside, far, g.mix(1.0, aerial(g, 'lavaux-vicino', 3000, P), (0.62, 0.60, 0.30), 'MULTIPLY'))
        if near:
            gr, so = g.photo(f'{ris}/leafy_grass', g.scaled(P, 0.4), True), g.photo(f'{ris}/coast_sand_rocks_02', g.scaled(P, 0.4), True); col = g.mix(g.ramp(g.noise(0.55, 6, P), 0.42, 0.60), g.mix(1.0, so['diff'], (0.72, 0.64, 0.52), 'MULTIPLY'), g.mix(1.0, gr['diff'], (0.36, 0.55, 0.13), 'MULTIPLY')); col = g.mix(g.ramp(g.attr('strada'), 160, 198), col, photo); return g.finish(col, 0.93, so['disp'], 0.05, 0.8)
        high = xy.outputs[2]; rock = g.photo(f'{ris}/rock_face_03', g.scaled(P, 0.006), True); steep = g.math('MULTIPLY', g.ramp(up, 0.80, 0.62), g.ramp(high, 700, 1300)); col = g.mix(g.math('MULTIPLY', steep, 0.75), photo, g.mix(1.0, rock['diff'], (0.62, 0.58, 0.54), 'MULTIPLY'))
        snow = g.math('MULTIPLY', g.ramp(g.math('ADD', high, g.math('MULTIPLY', g.noise(0.004, 8, P), 900.0)), 1950, 2350), g.ramp(up, 0.55, 0.78)); return g.finish(g.mix(snow, col, (0.86, 0.88, 0.92)), 0.92, g.noise(0.02, 8, P), 18, 0.7)
    ss = np.concatenate([[HALF, 3.55, 3.93, 3.97, 4.08, 4.12, 5.5, FIRST - 0.01]] + [np.array([0.01, 1.5, 3, 4.5, 6, 7.5, STEP - 0.01]) + FIRST + STEP * k for k in range(22)]); ss = np.concatenate([-ss[::-1], [-1, 1], ss]); ts = np.linspace(0, LENGTH, LENGTH + 1)
    X, Y, Z, _ = road.at(ts[:, None], ss[None, :]); T, S = np.broadcast_to(ts[:, None], X.shape), np.broadcast_to(ss[None, :], X.shape); H = height(X, Y, T, S); H = np.where(np.abs(S) <= HALF, np.broadcast_to(Z, X.shape) - 0.08, H); H = H - 6.0 * other(X, Y, S); grid('vigne', X, Y, np.maximum(H, -1.5), land('terra', True), attrs={'strada': np.abs(S)}, flip=True)
    far = land('monti', False); water = lambda x, y, z: np.where(z < 1.3, -25.0, z)
    a = np.arange(-2500, 2700, 7.0); XX, YY = np.meshgrid(a + 900, a + 100, indexing='ij'); t2, s2 = (q.reshape(XX.shape) for q in road.near(XX, YY)); HH = G(XX, YY); w = np.abs(s2) < 198; grid('versante', XX, YY, water(XX, YY, HH) - 9.0 * w, far, flip=True)
    a = np.arange(-25500, 25500, 38.0); FX, FY = np.meshgrid(a, a, indexing='ij'); FZ = G(FX, FY); gx, gy = np.gradient(FZ, 38.0); st = smooth(0.45, 1.1, np.hypot(gx, gy)) * smooth(600, 1100, FZ); FZ = FZ + st * ((ridged(FX / 420, FY / 420, 6, 9) - 0.75) * 120); hide = (np.abs(FX - 1000) < 2480) & (np.abs(FY - 200) < 2480); grid('alpi', FX, FY, water(FX, FY, FZ) - 60.0 * hide, far, flip=True)
    # ---- lago
    sea = Mat('lago'); P = sea.pos(); clock = sea.new('Value'); clock.name = clock.label = 'tempo'; clock = clock.outputs[0]; wave = lambda k, sp, d: sea.new('TexNoise', {'Scale': k, 'Detail': d, 'Roughness': 0.6, 'Vector': P, 'W': sea.math('MULTIPLY', clock, sp)}, noise_dimensions='4D').outputs[0]
    calm = sea.ramp(sea.noise(0.0016, 5, sea.scaled(P, (1, 2.6, 1))), 0.42, 0.62); h = sea.math('MULTIPLY', sea.math('ADD', sea.math('MULTIPLY', wave(0.22, 0.3, 3), 0.7), sea.math('MULTIPLY', wave(1.1, 0.6, 4), 0.22)), sea.math('ADD', 0.35, sea.math('MULTIPLY', calm, 0.65)))
    lake = sea.finish(sea.mix(calm, (0.010, 0.080, 0.125), (0.006, 0.050, 0.100)), sea.math('ADD', 0.10, sea.math('MULTIPLY', calm, 0.10)), h, 0.7, 1.0, IOR=1.33, Specular_IOR_Level=0.45); e = np.linspace(-26000, 26000, 40); LX, LY = np.meshgrid(e, e, indexing='ij'); grid('lago', LX, LY, np.zeros_like(LX), lake, flip=True)
    # ---- strada
    m = Mat('asfalto'); uv = m.new('UVMap').outputs[0]; xy = m.new('SeparateXYZ', {0: uv}); u = xy.outputs[0]; ph = m.photo(f'{ris}/clean_asphalt', m.scaled(uv, 0.45)); old = m.photo(f'{ris}/asphalt_02', m.scaled(uv, 0.21)); side = m.math('ABSOLUTE', m.math('SUBTRACT', u, HALF)); grain = m.noise(28, 5, uv)
    line = m.math('MULTIPLY', m.ramp(m.math('ABSOLUTE', m.math('SUBTRACT', side, 2.62)), 0.062, 0.052), m.ramp(grain, 0.36, 0.55)); tar = m.mix(1.0, m.mix(0.4, ph['diff'], old['diff']), (1.22, 1.17, 1.10), 'MULTIPLY'); tar = m.mix(0.5, tar, m.mix(m.ramp(m.noise(95, 2, uv), 0.35, 0.68), (0.05, 0.05, 0.05), (0.42, 0.41, 0.39)), 'OVERLAY'); asphalt = m.finish(m.mix(line, tar, (0.72, 0.71, 0.67)), 0.85, ph['disp'], 0.02, 1.0)
    tr = np.linspace(0, LENGTH, LENGTH * 2 + 1); strip('strada', road, tr, [(q, 0.04 * (1 - (q / HALF) ** 2)) for q in np.linspace(-HALF, HALF, 21)], asphalt, flip=True)
    M = case.materials(ris)
    # ---- muri a secco: due lungo la strada, uno per ogni terrazza
    wall = Mat('muro'); q = wall.new('UVMap').outputs[0]; ph = wall.photo(f'{ris}/medieval_blocks_05', wall.scaled(q, 0.8)); moss = wall.ramp(wall.noise(0.8, 6, wall.pos()), 0.56, 0.75); wm = wall.finish(wall.mix(wall.math('MULTIPLY', moss, 0.45), wall.mix(1.0, ph['diff'], (0.50, 0.55, 0.60), 'MULTIPLY'), (0.10, 0.12, 0.05)), 0.92, ph['disp'], 0.09, 1.0)
    inside = lambda t, m=0: np.any([(t > a - m) & (t < b + m) for a, b in VILLAGES], 0)
    low = [(3.62, -0.4)] + [(3.64 + 0.01 * i, 0.06 * i) for i in range(8)] + [(3.72, 0.47), (3.90, 0.49), (4.04, 0.45)] + [(4.10, 0.3 - 0.3 * i) for i in range(14)]; tall = [(4.18, 0.9), (4.15, 1.46), (3.95, 1.48)] + [(3.62 + 0.02 * i, -0.2 + 0.16 * i) for i in range(10, -1, -1)]; tall = tall[::-1]
    fine = np.arange(0, LENGTH + 0.1, 0.2)
    for sd in (-1, 1): # muro alto verso monte, parapetto verso il lago; nei tornanti uno diventa l'altro
        up = np.convolve(np.pad((side_lean(fine, sd) > 0.055).astype(float), 40, 'wrap'), np.hanning(81) / np.hanning(81).sum(), 'valid')[:, None]; even = lambda p: (lambda p, d: np.stack([np.interp(np.linspace(0, d[-1], 26), d, p[:, i]) for i in (0, 1)], 1))(np.array(p), np.concatenate([[0], np.cumsum(np.hypot(*np.diff(np.array(p), axis=0).T))]))
        a, b = even(low), even(tall); off, hh = (a[None, :, i] * (1 - up) + b[None, :, i] * up for i in (0, 1)); X, Y, Z, _ = road.at(fine[:, None], sd * off); d = np.concatenate([np.zeros((len(fine), 1)), np.cumsum(np.hypot(np.diff(off, axis=1), np.diff(hh, axis=1)), 1)], 1); Z = Z + hh
        X, Y, Z = (q + fbm(X * 2.7 + Z * 3, Y * 2.7 + Z * 2, 3, 40 + i) * 0.035 for i, q in enumerate((X, Y, Z))); grid('muri della strada', X, Y, Z, wm, (d, np.broadcast_to(fine[:, None], X.shape)), flip=True)
    tv = np.linspace(0, LENGTH, LENGTH + 1)
    for sd in (-1, 1):
        for k in range(18 if sd > 0 else int((INSIDE - FIRST) / STEP) + 1):
            s0 = sd * (FIRST + STEP * k); x, y, _, _ = road.at(tv, s0); lo, hi = height(x, y, tv, np.full(len(tv), s0 - 0.012)), height(x, y, tv, np.full(len(tv), s0 + 0.012)); bot, top = np.minimum(lo, hi) - 0.3, np.maximum(lo, hi) + 0.12; j = np.linspace(0, 1, 7)[None, :]; away = 8.0 * other(x, y, np.full(len(tv), s0)); bot, top = bot - away, top - away; hh = np.concatenate([bot[:, None] + (top - bot)[:, None] * j, top[:, None], top[:, None] - 0.4], 1)
            off = np.concatenate([0.10 * (1 - j[0]), [-0.32, -0.33]]); X, Y, _, _ = road.at(tv[:, None], s0 + off[None, :]); dist = np.concatenate([(top - bot)[:, None] * j, (top - bot)[:, None] + 0.3, (top - bot)[:, None] + 0.7], 1); X = X + fbm(X * 1.1, Y * 1.1 + hh * 2, 3, 5) * 0.06; grid('muretto', X, Y, hh, wm, (dist, np.broadcast_to(tv[:, None], X.shape)), flip=True)
    # ---- villaggio di vignaioli
    spec = [(9.0, 11, 3, 'cream', 'clay', 'green', 0, False), (8.0, 10, 3, 'white', 'clay', 'brown', 0, False), (10.5, 12, 3, 'pink', 'clay', 'green', 0, False), (8.6, 12, 2, 'white', 'clay', 'red', 0, False), (9.4, 10, 4, 'cream', 'clay', 'brown', 0, False)]; kinds = [case.house(f'casa{i}', M, r, *q) for i, q in enumerate(spec)]; taken = []
    def place(o, t, s, turn, clear):
        c = o.copy(); b = np.array(o.bound_box)[:, :2]; e = np.linspace(0, 1, 6); lo, hi = b.min(0), b.max(0); rim = np.array([(lo[0] + (hi[0] - lo[0]) * p, lo[1] + (hi[1] - lo[1]) * q) for p in e for q in e])
        for _ in range(60): # la pianta intera resta fuori dalla strada e non tocca le altre case
            x, y, _, h = (float(q) for q in road.at(t, s)); ang = -h + (math.pi / 2 if s > 0 else -math.pi / 2) + math.pi + turn; wx, wy = x + rim[:, 0] * math.cos(ang) - rim[:, 1] * math.sin(ang), y + rim[:, 0] * math.sin(ang) + rim[:, 1] * math.cos(ang)
            if np.abs(road.near(wx, wy)[1]).min() > clear: break
            s += math.copysign(0.5, s)
        mx, my = wx.mean(), wy.mean()
        if any(math.hypot(mx - a, my - b) < 11.5 for a, b, _ in taken): return
        c.location = (x, y, float(np.percentile(height(wx, wy), 45)) + 0.1); c.rotation_euler = (0, 0, ang); link(c); taken.append((mx, my, 8.5))
    place(tower(M), CHURCH, 22, 0.5, 9)
    for sd in (-1, 1):
        for row, lo in ((0, 6.0), (1, 22), (2, 38), (3, 54)):
            for t in np.concatenate([np.arange(a, b, 12.5) for a, b in VILLAGES]): place(kinds[r.integers(5)], t + r.uniform(-2, 2) + row * 4, sd * (lo + r.uniform(0, 2.5)), r.normal(0, 0.10) + (math.pi / 2 if row and r.random() < 0.3 else 0), 4.9)
    for t, s in ((60, 48), (300, 70), (450, -40), (560, 40), (700, 62), (1190, 45), (1330, 60), (1480, -42), (1930, 50)): place(kinds[r.integers(5)], t, s, r.uniform(-0.3, 0.3), 5)
    free = lambda x, y, m=0.0: np.all([np.hypot(x - a, y - b) > d + m for a, b, d in taken], 0)
    # ---- filari, erba, alberi
    leaf = []
    for i, (a, b) in enumerate((((0.05, 0.13, 0.016), (0.15, 0.25, 0.035)), ((0.04, 0.115, 0.018), (0.20, 0.27, 0.045)))): m = Mat(f'foglia{i}'); m.finish(m.mix(m.new('ObjectInfo').outputs['Random'], a, b), 0.65, Transmission_Weight=0.0, Specular_IOR_Level=0.12, Subsurface_Weight=0.35, Subsurface_Scale=0.02); leaf.append(m.m)
    vines = [vine(f'vite{i}', r, M, leaf[i % 2]) for i in range(5)]
    for sd in (-1, 1):
        rows = [FIRST + STEP * k + q for k in range(18 if sd > 0 else int((INSIDE - FIRST) / STEP) + 1) for q in (1.4, 2.9, 4.4, 5.9, 7.4)] + [5.4]; T, S = np.meshgrid(np.arange(0, LENGTH, 1.5), rows, indexing='ij'); T = T + (S * 7.3 % 1.5); T, S = T.ravel(), S.ravel() * sd; ok = r.random(len(T)) < 0.97 * min(1, quality * 1.2); x, y, _, h = road.at(T, S); ok &= free(x, y, 1.0) & ~(inside(T, 6) & (np.abs(S) < 62)) & ~other(x, y, np.abs(S) - 1.0); T, S, x, y, h = (q[ok] for q in (T, S, x, y, h)); z = height(x, y, T, S); ok = z > 3
        scatter('filari', vines, x[ok], y[ok], z[ok] - 0.05, r.uniform(0.80, 1.0, ok.sum()), rot=(-h[ok] + r.normal(0, 0.05, ok.sum())), seed=60 + sd)
    N = lambda a, names, hue=None: models(ris, a, names, hue); gr = N('grass_medium_01', [f'grass_medium_01_{k}_LOD1' for k in ('large_a', 'large_b', 'large_c')], (0.50, 1.1, 1.5)) + N('grass_medium_02', [f'grass_medium_02_{k}' for k in 'bcde'], (0.50, 1.1, 1.5)); fl = N('dandelion_01', [f'dandelion_01_{k}_LOD1' for k in 'ab'])
    def put(name, objs, n, lo, hi, sd, size, power, seed, m=-2.0, clump=None, ahead=None): # il caso si estrae per tutto il giro, poi si tiene solo quello che si vede dal pezzo in calcolo
        r = np.random.default_rng(1000 + seed); n = int(n * quality * LENGTH / 840); t = r.uniform(0, LENGTH, n); s = sd * (lo + (hi - lo) * r.random(n) ** power); sc = r.uniform(*size, n); ok = np.ones(n, bool)
        if ahead: ok &= np.mod(t - first_, LENGTH) < last_ - first_ + ahead
        k = np.flatnonzero(ok); X, Y, _, _ = road.at(t[k], s[k]); q = free(X, Y, m) & ~other(X, Y, s[k])
        if clump is not None: q &= fbm(X / 6, Y / 6, 3, seed) > clump
        k, X, Y = k[q], X[q], Y[q]; on = np.zeros(n, bool); on[k] = True; x, y, z = np.zeros(n), np.zeros(n), np.zeros(n); x[k], y[k], z[k] = X, Y, height(X, Y, t[k], s[k]) - 0.02; scatter(name, objs, x, y, z, sc, tilt=0.12, seed=seed, keep=on)
    for sd in (-1, 1): put('erba', gr, 90000, 4.2, 34, sd, (0.5, 1.2), 1.2, 20 + sd, clump=-0.1, ahead=330)
    put('erba al ciglio', gr, 9000, 3.0, 3.6, -1, (0.4, 0.9), 1.0, 25, clump=0.05, ahead=330); put('erba al ciglio', gr, 9000, 3.0, 3.6, 1, (0.4, 0.9), 1.0, 27, clump=0.05, ahead=330); put('fiori', fl, 5000, 4.3, 14, -1, (0.8, 1.4), 1.0, 26, clump=0.0); trees = N('tree_small_02', ['tree_small_02_LOD1'], (0.5, 1.0, 1.1)); put('alberi', trees, 22, 12, 55, -1, (0.8, 1.5), 1.0, 50, 1.0); put('alberi', trees, 40, 14, 100, 1, (0.6, 1.1), 1.0, 51, 1.0)
    # siepi e boschetti dove finiscono le vigne, alberi sulla riva
    bush = N('searsia_lucida', [f'searsia_lucida_{k}_LOD1' for k in 'abc'], (0.5, 1.0, 0.8)) + N('shrub_01', [f'shrub_01_{k}_LOD1' for k in 'abc'], (0.5, 1.0, 0.8)) + trees
    def grove(name, n, lo, hi, sd, size, seed, clump, low=None, high=None):
        t = r.uniform(0, LENGTH, int(n * quality * LENGTH / 1210)); s = sd * r.uniform(lo, hi, len(t)); x, y, _, _ = road.at(t, s); z = np.where(np.abs(s) < 190, height(x, y, t, s), G(x, y)); ok = (fbm(x / 28, y / 28, 3, seed) > clump) & (z > 1.6) & free(x, y, 2.0) & ~other(x, y, s)
        if low is not None: ok &= z > low
        if high is not None: ok &= z < high
        scatter(name, bush, x[ok], y[ok], z[ok] - 0.15, r.uniform(*size, ok.sum()), tilt=0.05, seed=seed)
    grove('boschetti in alto', 26000, 172, 620, 1, (1.3, 3.2), 80, 0.02, low=95); grove('riva', 5000, 60, 330, 1, (1.2, 3.0), 81, -0.15, high=9.0)
    # ---- vele sul lago
    sail = Mat('vela'); sail = sail.finish((0.85, 0.85, 0.82), 0.7, Subsurface_Weight=0.3, Subsurface_Scale=0.2); b = Shape(); b.box((0, 0, 0.35), (7.5, 2.0, 0.9), M['frame']); b.box((0.4, 0, 5.5), (0.1, 0.1, 10.5), M['iron']); [b.face(q, sail) for q in ([(0.3, 0, 1.5), (0.3, 0.05, 10.8), (-3.6, 0.7, 1.6)], [(0.6, 0, 9.5), (0.6, 0, 1.2), (3.7, 0.4, 1.2)])]; b = b.done('barca')
    x, y = r.uniform(200, 3600, 160), r.uniform(-2800, 100, 160); ok = G(x, y) < 0.8; x, y = x[ok][:26], y[ok][:26]; scatter('vele', [b], x, y, np.zeros(len(x)), r.uniform(1.0, 1.7, len(x)), rot=r.normal(0.6, 0.35, len(x)), seed=70)
    sky(f'{ris}/kloofendal_48d_partly_cloudy_puresky/kloofendal_48d_partly_cloudy_puresky.hdr', math.radians(-34.3 - 245), 0.75); sun(245, 43, 5.5); haze((0.34, 0.50, 0.80), 13000, 0.72, 0.6); return road
