"""Anello sul mare in Sardegna, attorno a un promontorio, col mare sempre a sinistra: muretto e olivastri, spiaggia, bosco, salita panoramica, graniti.
Si calcola a pezzi: di ogni pezzo si mettono solo le piante che si vedono da lì (`window`, metri), sempre le stesse."""
import math
import numpy as np, bpy
from base import *

RING, LENGTH, KMH, EXPOSURE, ASIDE = True, 2000, 14.0, 0.35, -2.2
def build(ris, quality=1.0, window=(0, LENGTH)):
    U = LENGTH / 2000; first, last = math.floor(window[0] / 100) * 100 - 40, math.ceil(window[1] / 100) * 100 # il disegno è pensato per 2000 m e si allunga in proporzione
    def zone(t, a, b, e=60): # 1 tra a e b (metri del disegno), 0 fuori, sfumato, anche a cavallo della partenza
        m = (a + b) / 2; d = np.abs((np.asarray(t) / U - m + 1000) % 2000 - 1000); return 1 - smooth((b - a) / 2 - e / 2, (b - a) / 2 + e / 2, d)
    beach, wood, cape, tors = (lambda t: zone(t, 470, 840)), (lambda t: zone(t, 850, 1230)), (lambda t: zone(t, 1290, 1610, 120)), (lambda t: zone(t, 1620, 1960))
    knots = [(0, 17), (180, 19), (430, 9), (560, 4.2), (780, 4.0), (960, 9), (1200, 15), (1460, 36), (1580, 36), (1800, 23), (2000, 17)]
    def climb(a):
        t = a / (2 * math.pi) * 2000; kt, kz = np.array(knots, float).T; fine = np.arange(-600, 2601, 2.0); z = np.interp(fine % 2000, kt, kz); w = np.hanning(121); z = np.convolve(z, w / w.sum(), 'same'); return np.interp(t, fine, z) + 0.7 * np.sin(6 * a + 1) * (1 - beach(t * U))
    road = Ring(LENGTH, lambda a: 0.26 * np.sin(3 * a + 0.4) + 0.17 * np.sin(5 * a + 2.2) + 0.05 * np.sin(8 * a + 1), climb); CX, CY = road.x.mean(), road.y.mean()
    HALF = 3.1
    # ---- terreno
    def height(x, y, t, s, detail=True):
        ax, ay, z0, _ = road.at(t); n = fbm(x / 60, y / 60, 5, 3); n2 = fbm(x / 9, y / 9, 4, 8); big = fbm(x / 300, y / 300, 5, 21); B, W, K = beach(t), wood(t), cape(t); calm = 1 - 0.8 * B - 0.5 * W
        inner = z0 + (20 - z0) * smooth(25, 170, s); right = inner + smooth(4.2, 16, s) * (1.6 + 1.5 * n) * calm + smooth(8, 270, s) * (78 + 48 * big) * (1 - 0.35 * (B + W) * (1 - smooth(30, 150, s))) + smooth(6, 40, s) * n * 4 * calm + smooth(5, 14, s) * n2 * 0.55 * calm
        w = 34 + 26 * fbm(ax / 70, ay / 70, 3, 5) + 9 * np.sin(6 * np.pi * t / LENGTH); w = np.maximum(w, 16) * (1 - B) * (1 - W) + B * (34 + 9 * fbm(ax / 60, ay / 60, 2, 6)) + W * 72 + K * 12          # distanza della riva dalla strada
        d = -s; cliff = z0 * (1 - smooth(5.2, np.maximum(w, 14), d) ** (0.8 - 0.25 * B)); rough = smooth(5, 12, d) * (n2 * 1.1 + n * 2.2) * (1 - smooth(w * 0.9, w * 1.5, d) * 0.6) * (1 - 0.93 * B)
        under = -np.maximum(d - w, 0) * (0.075 - 0.045 * B) * (1 + 0.5 * n); left = cliff + rough + np.maximum(under, -30)
        return np.where(s > 0, right, left) - 0.05 * smooth(3.0, 4.0, np.abs(s))
    def shore(t, s): return beach(t) * (s < 0) * smooth(4.5, 11, -s) # sabbia chiara
    ground = Mat('terreno'); g = ground; P = g.pos(); slope = g.new('SeparateXYZ', {0: g.new('NewGeometry').outputs['True Normal']}).outputs[2]
    soil, grit, cliff = g.photo(f'{ris}/coast_sand_rocks_02', g.scaled(P, 0.36), True), g.photo(f'{ris}/aerial_grass_rock', g.scaled(P, 0.055), True), g.photo(f'{ris}/rock_face_03', g.scaled(P, 0.13), True)
    steep = g.math('ADD', g.ramp(slope, 0.86, 0.66), g.math('MULTIPLY', g.math('SUBTRACT', g.noise(0.35, 5, P), 0.5), 0.7), clamp=True); veg = g.ramp(g.noise(0.11, 6, P), 0.50, 0.72)
    pink = g.mix(1.0, cliff['diff'], (1.0, 0.80, 0.66), 'MULTIPLY'); sand = g.mix(1.0, soil['diff'], (1.0, 0.86, 0.70), 'MULTIPLY'); bush = g.mix(1.0, grit['diff'], (1.15, 0.92, 0.74), 'MULTIPLY')
    low = g.mix(veg, sand, bush); white = g.mix(1.0, g.mix(0.45, soil['diff'], (0.62, 0.55, 0.45)), (1.25, 1.17, 1.05), 'MULTIPLY'); col = g.mix(g.attr('sabbia'), g.mix(steep, low, pink), white); wet = g.ramp(g.new('SeparateXYZ', {0: P}).outputs[2], 0.9, 0.1); col = g.mix(wet, col, g.mix(1.0, col, (0.42, 0.40, 0.38), 'MULTIPLY'))
    h = g.mix(steep, soil['disp'], cliff['disp']); ground = g.finish(col, g.mix(wet, (0.92, 0.92, 0.92), (0.35, 0.35, 0.35)), h, 0.22, 0.9)
    ts = np.linspace(0, LENGTH, int(LENGTH * 2 * quality ** 0.5) + 1); ss = np.concatenate([-np.geomspace(3.0, 95, int(150 * quality ** 0.5))[::-1], [-1, 1], np.geomspace(3.0, 70, int(130 * quality ** 0.5))])
    X, Y, Z, _ = road.at(ts[:, None], ss[None, :]); T, S = np.broadcast_to(ts[:, None], X.shape), np.broadcast_to(ss[None, :], X.shape); H = height(X, Y, T, S)
    H = np.where(np.abs(S) < 3.05, np.broadcast_to(Z, X.shape) - 0.06, H); grid('vicino', X, Y, H, ground, attrs={'sabbia': shore(T, S)}, flip=True)
    cx, cy = [CX], [CY]; a = np.linspace(-1, 1, 900); a = 1500 * a * (0.42 + 0.58 * a * a); XX, YY = np.meshgrid(a + cx[0], a + cy[0], indexing='ij'); T2, S2 = (q.reshape(XX.shape) for q in road.near(XX, YY)); HH = height(XX, YY, T2, S2)
    HH -= 3.5 * (1 - smooth(55, 68, S2)) * (S2 > 0) + 3.5 * (1 - smooth(75, 93, -S2)) * (S2 <= 0); grid('lontano', XX, YY, HH, ground, attrs={'sabbia': shore(T2, S2)}, flip=True)
    # ---- Tavolara e la costa vera all'orizzonte
    real = Relief(f'{ris}/quote/tavolara.npz', 138); rock = Mat('calcare'); P = rock.pos(); up = rock.new('SeparateXYZ', {0: rock.new('NewGeometry').outputs['Normal']}).outputs[2]; ph = rock.photo(f'{ris}/rock_face_03', rock.scaled(P, 0.006), True); bare = rock.ramp(rock.math('ADD', up, rock.math('MULTIPLY', rock.math('SUBTRACT', rock.noise(0.012, 8, P), 0.5), 0.55)), 0.84, 0.62)
    lime = rock.finish(rock.mix(bare, rock.mix(rock.noise(0.02, 8, P), (0.016, 0.026, 0.010), (0.045, 0.045, 0.02)), rock.mix(0.5, rock.mix(1.0, ph['diff'], (0.36, 0.31, 0.27), 'MULTIPLY'), (0.105, 0.088, 0.07))), 0.95, rock.noise(0.05, 10, P), 10, 0.7)
    a = np.arange(-13500, 13500, 26.0); FX, FY = np.meshgrid(a, a, indexing='ij'); FZ = real.at(FX, FY); dist = np.hypot(FX - cx[0], FY - cy[0]); FZ = np.where((dist > 2700) & (FX < 0.35 * np.abs(FY)), FZ + fbm(FX / 90, FY / 90, 4, 77) * np.clip(FZ / 60, 0, 1) * 9 - 2.0, -60); grid('orizzonte', FX, FY, FZ, lime, flip=True)
    # ---- mare: turchese dove il fondo è vicino, schiuma a riva
    w = Mat('mare'); far = np.hypot(road.x - CX, road.y - CY); rr = np.concatenate([np.arange(far.min() - 40, far.max() + 110, 1.6), np.geomspace(far.max() + 112, 14000, 160)]); aa = np.linspace(0, 2 * np.pi, int(2 * np.pi * far.max() / 2.2)); RR, AA = np.meshgrid(rr, aa, indexing='ij'); SX, SY = CX + RR * np.cos(AA), CY + RR * np.sin(AA); t3, s3 = (q.reshape(SX.shape) for q in road.near(SX, SY)); depth = -height(SX, SY, t3, s3); sea = Mat('mare'); P = sea.pos(); dp = sea.attr('fondo')
    clock = sea.new('Value'); clock.name = clock.label = 'tempo'; clock = clock.outputs[0]
    dn = sea.math('ADD', dp, sea.math('MULTIPLY', sea.math('SUBTRACT', sea.noise(0.045, 4, P), 0.5), 3.0)); shade = sea.mix(sea.ramp(dn, 0.0, 2.2), (0.30, 0.62, 0.55), sea.mix(sea.ramp(dn, 1.5, 7.0), (0.015, 0.36, 0.42), sea.mix(sea.ramp(dn, 5.0, 24.0), (0.004, 0.13, 0.27), (0.002, 0.05, 0.17))))
    def wave(k, sp, det): return sea.new('TexNoise', {'Scale': k, 'Detail': det, 'Roughness': 0.6, 'Vector': P, 'W': sea.math('MULTIPLY', clock, sp)}, noise_dimensions='4D').outputs[0]
    hgt = sea.math('ADD', sea.math('MULTIPLY', wave(0.10, 0.25, 3), 1.2), sea.math('ADD', sea.math('MULTIPLY', wave(0.6, 0.5, 4), 0.34), sea.math('MULTIPLY', wave(3.0, 0.9, 3), 0.05)))
    edge = sea.math('ADD', dp, sea.math('MULTIPLY', sea.math('SUBTRACT', wave(0.35, 0.35, 5), 0.5), 1.8)); foam = sea.math('MULTIPLY', sea.ramp(edge, 0.55, 0.05), sea.ramp(wave(1.6, 0.6, 7), 0.44, 0.60)); shade = sea.mix(foam, shade, (0.85, 0.88, 0.88))
    sea_m = sea.finish(shade, sea.mix(foam, (0.16, 0.16, 0.16), (0.7, 0.7, 0.7)), hgt, 1.6, 1.0, IOR=1.33, Specular_IOR_Level=0.32); grid('mare', SX, SY, np.zeros_like(SX), sea_m, attrs={'fondo': np.clip(depth, -5, 60)}, flip=True)
    # ---- asfalto con le righe consumate
    m = Mat('asfalto'); uv = m.new('UVMap').outputs[0]; xy = m.new('SeparateXYZ', {0: uv}); u, v = xy.outputs[0], xy.outputs[1]; ph = m.photo(f'{ris}/clean_asphalt', m.scaled(uv, 0.45)); old = m.photo(f'{ris}/asphalt_02', m.scaled(uv, 0.21)); grain, spots = m.noise(28, 5, uv), m.noise(0.55, 5, uv)
    side = m.math('ABSOLUTE', m.math('SUBTRACT', u, HALF)); edge_l = m.ramp(m.math('ABSOLUTE', m.math('SUBTRACT', side, 2.78)), 0.066, 0.056); mid = m.math('MULTIPLY', m.ramp(side, 0.064, 0.054), m.math('LESS_THAN', m.math('MODULO', m.math('ADD', v, 100.0), 7.5), 3.0))
    paint = m.math('MULTIPLY', m.math('MAXIMUM', edge_l, mid), m.ramp(m.math('ADD', grain, 0.25), 0.42, 0.66)); tone = m.mix(m.ramp(spots, 0.3, 0.75), (1.33, 1.28, 1.21), (1.39, 1.34, 1.27)); tar = m.mix(1.0, m.mix(0.35, ph['diff'], m.mix(1.0, old['diff'], (0.85, 0.83, 0.8), 'MULTIPLY')), tone, 'MULTIPLY'); tar = m.mix(0.55, tar, m.mix(m.ramp(m.noise(95, 2, uv), 0.35, 0.68), (0.05, 0.05, 0.05), (0.42, 0.41, 0.39)), 'OVERLAY')
    track = m.ramp(m.math('ABSOLUTE', m.math('SUBTRACT', m.math('ABSOLUTE', m.math('SUBTRACT', side, 1.45)), 0.0)), 0.55, 0.1); tar = m.mix(m.math('MULTIPLY', track, 0.12), tar, (0.10, 0.10, 0.10)); dust = m.math('MULTIPLY', m.ramp(m.math('ADD', side, m.math('MULTIPLY', m.noise(1.7, 6, uv), 0.6)), 3.05, 3.45), 0.9); tar = m.mix(dust, tar, (0.42, 0.32, 0.22))
    asphalt = m.finish(m.mix(paint, tar, (0.72, 0.71, 0.67)), m.mix(paint, ph['rough'], (0.6, 0.6, 0.6)), ph['disp'], 0.02, 1.0); ts = np.linspace(0, LENGTH, LENGTH * 2 + 1); c = np.linspace(-HALF, HALF, 25); strip('strada', road, ts, [(q, 0.045 * (1 - (q / HALF) ** 2) + 0.0) for q in c], asphalt, flip=True)
    # ---- muretto a secco, poi guardrail
    wall = Mat('muretto'); P = wall.new('UVMap').outputs[0]; ph = wall.photo(f'{ris}/medieval_blocks_05', wall.scaled(P, 0.42)); wm = wall.finish(wall.mix(1.0, ph['diff'], (1.0, 0.88, 0.76), 'MULTIPLY'), 0.9, ph['disp'], 0.10, 1.0)
    for a, b in ((1660 * U - LENGTH, 440 * U),):
        tw = np.arange(a, b, 0.12); prof = [(-3.62, -0.5)] + [(-3.62 - 0.02 * i, 0.02 + 0.075 * i) for i in range(8)] + [(-3.80, 0.60), (-3.95, 0.62), (-4.10, 0.60)] + [(-4.14, 0.5 - 0.2 * i) for i in range(12)]
        o = strip('muretto', road, tw, prof, wm, flip=True); co = np.empty(len(o.data.vertices) * 3, np.float32); o.data.vertices.foreach_get('co', co); co = co.reshape(-1, 3); co += np.stack([fbm(co[:, 0] * 2.7 + co[:, 2] * 3, co[:, 1] * 2.7 + co[:, 2] * 2, 3, 40 + i) for i in range(3)], -1) * 0.045; o.data.vertices.foreach_set('co', co.ravel()); o.data.update()
    steel = Mat('zinco'); sn = steel.noise(9, 5, steel.pos()); zinc = steel.finish(steel.mix(sn, (0.42, 0.43, 0.43), (0.62, 0.63, 0.63)), steel.math('ADD', steel.math('MULTIPLY', sn, 0.3), 0.32), Metallic=0.9)
    beam = [(-3.62, 0.44), (-3.55, 0.47), (-3.54, 0.51), (-3.61, 0.565), (-3.62, 0.60), (-3.61, 0.635), (-3.54, 0.69), (-3.55, 0.73), (-3.62, 0.76)]; strip('guardrail', road, np.arange(1235 * U, 1661 * U, 0.5), beam, zinc, flip=True); bpy.context.object
    bpy.ops.mesh.primitive_cube_add(size=1); post = bpy.context.object; post.scale = (0.09, 0.05, 1.3); bpy.ops.object.transform_apply(scale=True); post.data.materials.append(zinc); bpy.context.scene.collection.objects.unlink(post); tp = np.arange(1236 * U, 1660 * U, 3.0); x, y, z, hd = road.at(tp, -3.70); scatter('paletti', [post], x, y, z + 0.1, 1.0, rot=-hd)
    # ---- piante e sassi
    def blocks(objs, m, tilt, seed, k, X, Y, Z, sc, t, half=3.0, high=3.0):
        """Chi sporge sulla strada sotto i tre metri: massi grandi e rami bassi. Ripete i sorteggi di `scatter` per sapere modello e giro di ognuno."""
        r = np.random.default_rng(seed); yaw = r.random(m) * 6.283; r.normal(0, tilt, (m, 2)); pick = r.integers(0, len(objs), m); bad = np.zeros(len(k), bool); ground = road.at(t, 0 * t)[2]; side = np.abs(road.near(X, Y)[1])
        for i, o in enumerate(objs):
            v = np.empty(len(o.data.vertices) * 3, np.float32); o.data.vertices.foreach_get('co', v); v = v.reshape(-1, 3)[::1 + len(o.data.vertices) // 5000]; far = np.hypot(v[:, 0], v[:, 1]).max()
            for j in np.flatnonzero((pick[k] == i) & (side < half + far * sc)):
                w = v[(Z[j] + v[:, 2] * sc[j] < ground[j] + high) & (Z[j] + v[:, 2] * sc[j] > ground[j] - 0.1)] * sc[j]; c, e = np.cos(yaw[k[j]]), np.sin(yaw[k[j]])
                if len(w): bad[j] = np.abs(road.near(X[j] + c * w[:, 0] - e * w[:, 1], Y[j] + e * w[:, 0] + c * w[:, 1])[1]).min() < half
        return bad
    def put(name, objs, n, lo, hi, side, size, power=1.0, keep=None, sink=0.03, tilt=0.06, seed=1, above=1.6, ahead=None, dens=None):
        """`ahead`: fin dove si mettono, in metri davanti; `dens(t)`: quante ne restano, da 0 a 1, tratto per tratto."""
        r = np.random.default_rng(1000 + seed); m = int(n * quality * LENGTH / 728); t = r.uniform(0, LENGTH, m); s = (lo + (hi - lo) * r.random(m) ** power) * side; sc = r.uniform(*size, m); jit = r.normal(0, 0.18, m); ok = r.random(m) < (1 if dens is None else dens(t))
        if ahead: ok &= np.mod(t - first, LENGTH) < last - first + ahead
        k = np.flatnonzero(ok); x, y, z = np.zeros(m), np.zeros(m), np.zeros(m); X, Y, _, _ = road.at(t[k], s[k])
        if keep: q = keep(X, Y) + jit[k] > 0; k, X, Y = k[q], X[q], Y[q]
        if s.max() > 60: q = np.abs(road.near(X, Y)[1] - s[k]) < 2; k, X, Y = k[q], X[q], Y[q] # verso il centro dell'anello i due lati si sovrappongono
        Z = height(X, Y, t[k], s[k]); good = Z > above; e = np.maximum(0.6, 0.35 * size[1])
        if len(k) < 60000 and len(k):
            zs = np.stack([height(X + e * p, Y + e * q, *road.near(X + e * p, Y + e * q)) for p, q in ((1, 0), (-1, 0), (0, 1), (0, -1))]); good &= (zs.max(0) - zs.min(0)) / (2 * e) < 1.0; Z = np.minimum(Z, zs.mean(0) if size[1] < 3 else zs.min(0))
        k, X, Y, Z = k[good], X[good], Y[good], Z[good]; Z = Z - sink * sc[k]
        if name.startswith(('alberi', 'bosco', 'graniti')) and len(k): q = ~blocks(objs, m, tilt, seed, k, X, Y, Z, sc[k], t[k]); k, X, Y, Z = k[q], X[q], Y[q], Z[q]
        on = np.zeros(m, bool); on[k] = True; x[k], y[k], z[k] = X, Y, Z; scatter(name, objs, x, y, z, sc, tilt=tilt, seed=seed, keep=on)
    M = lambda a, names, hue=None: models(ris, a, names, hue); patch = lambda k, lo, sd: (lambda x, y: fbm(x / k, y / k, 3, sd) - lo); dune = lambda t: 1 - 0.72 * beach(t); bare = lambda t: 1 - 0.95 * beach(t)
    lent = M('searsia_lucida', [f'searsia_lucida_{k}_LOD1' for k in 'abc'], (0.5, 0.85, 0.75)); big = M('searsia_burchellii', [f'searsia_burchellii_{k}_LOD2' for k in ('large', 'medium', 'small')], (0.5, 0.8, 0.8)); roo = M('wild_rooibos_bush', ['wild_rooibos_bush_a_LOD1', 'wild_rooibos_bush_b_LOD1'], (0.49, 0.75, 0.9))
    sh = M('shrub_01', [f'shrub_01_{k}_LOD1' for k in 'abc'], (0.49, 0.8, 0.9)); trees = M('island_tree_01', ['island_tree_01_LOD1'], (0.5, 0.8, 0.85)) + M('island_tree_02', ['island_tree_02_LOD1'], (0.5, 0.8, 0.85)) + M('island_tree_03', ['island_tree_03_LOD1'], (0.5, 0.8, 0.85))
    gr = M('grass_medium_01', [f'grass_medium_01_{k}_LOD1' for k in ('large_a', 'large_b', 'large_c')], (0.43, 0.95, 2.1)); gr2 = M('grass_medium_02', [f'grass_medium_02_{k}' for k in 'bcde'], (0.43, 0.95, 2.2))
    put('erba secca destra', gr + gr2, 170000, 3.5, 26, 1, (0.9, 2.3), 1.5, patch(7, -0.25, 50), 0.01, 0.12, 2, ahead=330); put('erba secca sinistra', gr + gr2, 90000, 4.4, 22, -1, (0.9, 2.1), 1.4, patch(7, -0.2, 51), 0.01, 0.12, 3, ahead=330, dens=dune)
    put('cisto destra', roo + sh, 15000, 4.4, 45, 1, (1.0, 2.3), 1.4, patch(9, -0.05, 52), 0.03, 0.1, 4, ahead=600); put('cisto sinistra', roo + sh, 8000, 4.8, 34, -1, (0.9, 1.9), 1.2, patch(9, -0.05, 53), 0.03, 0.1, 5, ahead=600, dens=bare)
    put('lentisco destra', lent + big[1:], 4200, 6.5, 75, 1, (0.55, 1.15), 1.2, patch(16, -0.12, 54), 0.05, 0.05, 6); put('lentisco sinistra', lent, 1000, 6.5, 34, -1, (0.4, 0.8), 1.0, patch(16, 0.05, 55), 0.05, 0.05, 7, dens=bare)
    put('macchia lontana', lent + big, 9000, 45, 300, 1, (0.8, 1.9), 1.2, patch(40, -0.2, 56), 0.05, 0.05, 8)
    put('alberi', trees, 170, 6.5, 60, 1, (0.9, 1.7), 1.0, patch(30, 0.0, 57), 0.04, 0.04, 9); put('alberi al mare', trees, 46, 5.2, 11, -1, (1.0, 1.6), 1.0, None, 0.04, 0.05, 10, dens=lambda t: zone(t, -330, 440))
    put('bosco destra', trees, 1500, 5.4, 62, 1, (1.2, 2.3), 1.1, None, 0.04, 0.05, 15, dens=wood); put('bosco sinistra', trees, 1300, 5.6, 58, -1, (1.2, 2.2), 1.1, None, 0.04, 0.05, 16, dens=wood)
    put('sottobosco', lent + sh, 5200, 5.0, 45, -1, (0.5, 1.1), 1.1, patch(12, -0.1, 59), 0.04, 0.06, 17, ahead=600, dens=wood)
    pinkish = (0.49, 0.85, 0.95); rocks = M('namaqualand_boulder_02', ['namaqualand_boulder_02_LOD2'], pinkish) + M('namaqualand_boulder_05', ['namaqualand_boulder_05_LOD1'], pinkish)
    put('graniti destra', rocks, 240, 7, 80, 1, (0.8, 4.2), 1.3, patch(22, 0.05, 58), 0.12, 0.25, 11); put('graniti a mare', rocks, 900, 9, 70, -1, (0.9, 4.6), 0.9, None, 0.15, 0.3, 12, above=-1.2, dens=lambda t: 1 - 0.97 * beach(t) - 0.6 * wood(t))
    put('graniti grandi', rocks, 420, 8.5, 48, 1, (2.6, 8.5), 1.2, None, 0.16, 0.3, 18, dens=tors); put('graniti grandi a mare', rocks, 330, 10, 42, -1, (2.2, 7.0), 1.0, None, 0.16, 0.3, 19, dens=tors)
    put('sassi', M('rock_07', ['rock_07_LOD1'], pinkish), 5200, 3.3, 14, 1, (0.2, 1.1), 1.6, None, 0.02, 0.5, 13, ahead=330); put('sassi a sinistra', M('rock_07', ['rock_07_LOD1'], pinkish), 2600, 4.3, 14, -1, (0.2, 1.1), 1.4, None, 0.02, 0.5, 14, ahead=330, dens=dune)
    sky(f'{ris}/kloofendal_48d_partly_cloudy_puresky/kloofendal_48d_partly_cloudy_puresky.hdr', math.radians(96), 0.75); sun(230, 47, 5.5); haze((0.30, 0.48, 0.80), 9000, 0.75, 0.6)
    return road
