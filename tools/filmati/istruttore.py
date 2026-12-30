"""Istruttore realistico con Blender: python istruttore.py <cartella di posa.mjs> <risorse> <texture dei personaggi> <uscita> [--gpu] [--da N] [--a N] [--misura 640x400] [--campioni 128] [--vista viso]
Il personaggio e la macchina arrivano dall'app (stesse pose), qui prendono pelle, tessuti, metallo, luce da palestra e uno sfondo fotografato (Poly Haven, CC0)."""
import argparse, json, math, os, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy, numpy as np
from mathutils import Vector
from base import Mat, link, setup, sky, sun
p = argparse.ArgumentParser(); [p.add_argument(k) for k in ('posa', 'ris', 'tex', 'out')]; p.add_argument('--gpu', action='store_true'); p.add_argument('--da', type=int, default=0); p.add_argument('--a', type=int); p.add_argument('--misura', default='640x400'); p.add_argument('--campioni', type=int, default=128); p.add_argument('--vista', default='intera'); p.add_argument('--sole', type=float, default=140); a = p.parse_args()
bpy.ops.wm.read_factory_settings(use_empty=True); W, H = map(int, a.misura.split('x')); FLOOR = 0.14; ROAD = a.vista == 'strada'
J = json.load(open(f'{a.posa}/posa.json')); B = open(f'{a.posa}/posa.bin', 'rb').read(); N = J['frames']; o = 0; man = J['coach'] in ('marco', 'atleta_m')
def take(n, t):
    global o; r = np.frombuffer(B, t, n, o); o += r.nbytes; return r

def image(m, name, vec=None, data=False):
    i = bpy.data.images.load(f'{a.tex}/{name}', check_existing=True)
    if data: i.colorspace_settings.name = 'Non-Color'
    return m.new('TexImage', {'Vector': vec}, image=i)
def material(d, col):
    n, c = d['name'], tuple(d['color']); m = Mat(n or 'macchina'); P = m.p.inputs; obj = m.new('TexCoord').outputs['Generated']; pos = m.new('Attribute', attribute_name='riposo').outputs['Vector']
    tex = d['map'] if d['map'] and os.path.exists(f'{a.tex}/{d["map"]}') else None; t = image(m, tex) if tex else None; base = m.mix(1.0, t.outputs['Color'], c, 'MULTIPLY') if t else c
    if n in ('Skin', 'Mouth'):
        pores = m.new('TexVoronoi', {'Scale': 900.0, 'Vector': pos}).outputs[0]; fine = m.noise(260.0, 4, pos); blot = m.noise(14.0, 4, pos)
        base = m.mix(m.math('MULTIPLY', m.ramp(blot, 0.45, 0.75), 0.22), base, (0.80, 0.36, 0.26), 'MULTIPLY')
        m.finish(base, m.math('ADD', 0.36, m.math('MULTIPLY', fine, 0.24)), m.math('ADD', m.math('MULTIPLY', pores, 0.6), m.math('MULTIPLY', fine, 0.7)), 0.0006, 0.55, Subsurface_Weight=0.35, Subsurface_Scale=0.009, Specular_IOR_Level=0.45)
        P['Subsurface Radius'].default_value = (1.0, 0.34, 0.17); P['Coat Weight'].default_value = 0.10; P['Coat Roughness'].default_value = 0.32 # un velo di sudore
    elif n == 'Hair':
        P['Alpha'].default_value = 1; m.set(P['Alpha'], m.ramp(t.outputs['Alpha'], 0.25, 0.6)); strand = m.noise(1.0, 3, m.scaled(m.new('UVMap').outputs[0], (420, 6, 1)))
        m.finish(m.mix(strand, m.mix(1.0, base, (0.55, 0.5, 0.45), 'MULTIPLY'), m.mix(0.5, base, (0.10, 0.05, 0.025))), 0.52, strand, 0.0015, 0.5, Specular_IOR_Level=0.22)
    elif n in ('Eyebrows', 'Eyelashes', 'Skin details'): m.finish(base, 0.7); m.set(P['Alpha'], m.math('MULTIPLY', t.outputs['Alpha'], d['opacity'] * (0.45 if man and n == 'Eyelashes' else 1)))
    elif n == 'Eyes': m.finish(base, 0.25, Coat_Weight=1.0, Coat_Roughness=0.02, Subsurface_Weight=0.1, Subsurface_Scale=0.003)
    elif n in ('Teeth', 'Tongue'): m.finish(base, 0.25)
    elif t or any(k in n for k in ('shorts', 'Singlet', 'laces')): # tessuti
        if col: base = m.mix(1.0, base, m.new('Attribute', attribute_name='tinta').outputs['Color'], 'MULTIPLY')
        leather = 'leather' in n; uv = m.new('UVMap').outputs[0]; weave = m.new('TexWave', {'Scale': 420.0, 'Distortion': 0.6, 'Vector': pos}, bands_direction='DIAGONAL').outputs[1]; fold = m.noise(8.0, 2, m.scaled(pos, (1.0, 1.0, 2.2)), 0.4)
        nm = m.new('NormalMap', {'Color': image(m, d['normalMap'], None, True).outputs['Color'], 'Strength': 0.9}) if d['normalMap'] and os.path.exists(f'{a.tex}/{d["normalMap"]}') else None
        m.finish(base, 0.5 if leather else 0.72, None, **({} if leather else {'Sheen_Weight': 0.35, 'Sheen_Roughness': 0.4}))
        m.set(P['Normal'], m.new('Bump', {'Height': m.math('ADD', m.math('MULTIPLY', weave, 0.05), fold), 'Distance': 0.022, 'Strength': 0.5, **({'Normal': nm} if nm else {})}))
    elif d['emissive'][0] > 0.5: m.finish((0.01, 0.015, 0.02), 0.12, Emission_Strength=0.5); m.set(P['Emission Color'], (0.10, 0.32, 0.42))
    else:
        c = m.mix(1.0, c, m.new('Attribute', attribute_name='tinta').outputs['Color'], 'MULTIPLY') if col else c; metal = d['metalness']; smear = m.noise(18.0, 5, pos); m.finish(c, m.math('ADD', max(0.12, d['roughness'] - 0.08), m.math('MULTIPLY', smear, 0.16)), Metallic=metal, Coat_Weight=0.5 if d.get('clearcoat') else 0.0, Coat_Roughness=0.12)
        m.set(P['Normal'], m.new('Bevel', {'Radius': 0.004}, samples=4))
    return m.m

raw = []
for d in J['meshes']: idx = take(d['index'], np.uint32); uv = take(d['verts'] * 2, np.float32).reshape(-1, 2); raw.append((d, idx, uv, take(d['verts'], np.float32) if d['col'] else None))
poses = [[take(d['verts'] * 3, np.float32).reshape(-1, 3)[:, [0, 2, 1]] * (1, -1, 1) for d, *_ in raw] for _ in range(N)]; body = []
for k, (d, idx, uv, col) in enumerate(raw):
    P0 = poses[0][k]; _, first, inv = np.unique(np.round(P0, 5), axis=0, return_index=True, return_inverse=True); inv = inv.ravel(); f = inv[idx].reshape(-1, 3); ok = (f[:, 0] != f[:, 1]) & (f[:, 1] != f[:, 2]) & (f[:, 0] != f[:, 2]); f = f[ok]; q = idx.reshape(-1, 3)[ok]
    me = bpy.data.meshes.new(d['name'] or 'pezzo'); me.vertices.add(len(first)); me.vertices.foreach_set('co', P0[first].astype(np.float32).ravel()); me.loops.add(f.size); me.loops.foreach_set('vertex_index', f.ravel().astype(np.int32)); me.polygons.add(len(f)); me.polygons.foreach_set('loop_start', np.arange(0, f.size, 3, dtype=np.int32))
    me.uv_layers.new(name='UVMap').data.foreach_set('uv', (uv[q.ravel()] * (1, -1) + (0, 1)).astype(np.float32).ravel()); me.attributes.new('riposo', 'FLOAT_VECTOR', 'POINT').data.foreach_set('vector', P0[first].astype(np.float32).ravel())
    if col is not None: me.attributes.new('tinta', 'FLOAT_COLOR', 'POINT').data.foreach_set('color', np.repeat(col[first][:, None], 4, 1).astype(np.float32).ravel())
    me.update(calc_edges=True); me.validate(); ob = link(bpy.data.objects.new(me.name, me)); me.materials.append(material(d['material'], col is not None)); soft = d['skinned']
    if soft: me.polygons.foreach_set('use_smooth', np.ones(len(me.polygons), bool))
    else: me.shade_smooth_by_angle(angle=math.radians(35)) if hasattr(me, 'shade_smooth_by_angle') else me.set_sharp_from_angle(angle=math.radians(35))
    if soft and d['material']['name'] in ('Skin', 'Outfit', 'Singlet rib-knit cotton', 'Loose shorts fabric', 'Eyes', 'Hair'): s = ob.modifiers.new('liscia', 'SUBSURF'); s.levels = s.render_levels = 1
    body.append((me, first, k))

# capelli veri: ciuffi di fili cresciuti sulla capigliatura del modello, nel verso disegnato dalle sue uv
def strands(k, count, length, lift, melanin, red, seed=3):
    from mathutils.bvhtree import BVHTree; from mathutils.kdtree import KDTree
    d, idx, uv, _ = raw[k]; V = poses[0][k].astype(float); T = idx.reshape(-1, 3); A, B_, C = V[T[:, 0]], V[T[:, 1]], V[T[:, 2]]; ua, ub, uc = uv[T[:, 0]], uv[T[:, 1]], uv[T[:, 2]]; e1, e2, d1, d2 = B_ - A, C - A, ub - ua, uc - ua; det = d1[:, 0] * d2[:, 1] - d1[:, 1] * d2[:, 0]
    area = np.linalg.norm(np.cross(e1, e2), axis=1) / 2; good = (np.abs(det) > 1e-9) & (area > 1e-9); D = np.zeros_like(A); D[good] = (e2[good] * d1[good, :1] - e1[good] * d2[good, :1]) / det[good, None]; ln = np.linalg.norm(D, axis=1); good &= ln > 1e-6; D[good] /= ln[good, None]
    skull = V[(V[:, 2] > np.percentile(V[:, 2], 40))].mean(0); front = head - skull; front[2] = 0; front /= np.linalg.norm(front); flow = -front * 0.8 + np.array([0, 0, -0.6]); D[(D @ flow) < 0] *= -1; mid = (A + B_ + C) / 3
    kd = KDTree(int(good.sum())); gi = np.flatnonzero(good); [kd.insert(mid[g], n) for n, g in enumerate(gi)]; kd.balance(); field = np.array([sum((np.array(D[gi[n]]) for _, n, _ in kd.find_n(mid[g], 10)), np.zeros(3)) for g in gi]); field /= np.linalg.norm(field, axis=1, keepdims=True) + 1e-9
    bvh = BVHTree.FromPolygons(V.tolist(), T.tolist()); r = np.random.default_rng(seed); pick = r.choice(len(T), count, p=area * good / (area * good).sum()); w = r.dirichlet((1, 1, 1), count); P = A[pick] * w[:, :1] + B_[pick] * w[:, 1:2] + C[pick] * w[:, 2:]; steps = 10; out = np.empty((count, steps, 3))
    for i in range(count):
        q, L = P[i], length * r.uniform(0.6, 1.2) / (steps - 1); wob = r.normal(0, 0.10, 3); up = r.uniform(0.0005, 1) * lift
        for s_ in range(steps):
            c, n, _, _ = bvh.find_nearest(q); n = np.array(n); n = n if n @ (np.array(c) - skull) > 0 else -n; out[i, s_] = np.array(c) + n * (0.0012 + up * math.sin(math.pi * min(1, s_ / (steps - 1) * 0.75)))
            v = field[kd.find(q)[1]] + wob; q = np.array(c) + v / np.linalg.norm(v) * L
    h = bpy.data.hair_curves.new('capelli'); h.add_curves([steps] * count); h.attributes['position'].data.foreach_set('vector', out.astype(np.float32).ravel()); rad = h.attributes.get('radius') or h.attributes.new('radius', 'FLOAT', 'POINT'); rad.data.foreach_set('value', np.tile(np.linspace(0.00012, 0.00003, steps), count).astype(np.float32))
    m = bpy.data.materials.new('capelli'); m.use_nodes = True; t = m.node_tree; b = t.nodes.new('ShaderNodeBsdfHairPrincipled'); b.parametrization = 'MELANIN'
    for n, v in (('Melanin', melanin), ('Melanin Redness', red), ('Roughness', 0.32), ('Radial Roughness', 0.4), ('Random Color', 0.25), ('Random Roughness', 0.2)): b.inputs[n].default_value = v
    t.links.new(b.outputs[0], next(n for n in t.nodes if n.type == 'OUTPUT_MATERIAL').inputs['Surface']); h.materials.append(m); ob = link(bpy.data.objects.new('capelli', h)); ob.rotation_mode = 'QUATERNION'
    c0 = V.mean(0)
    def follow(f):
        W_ = poses[f][k].astype(float); c1 = W_.mean(0); U, _, Vt = np.linalg.svd((V - c0).T @ (W_ - c1)); R = (U @ np.diag([1, 1, np.sign(np.linalg.det(U @ Vt))]) @ Vt).T
        from mathutils import Matrix
        ob.matrix_world = Matrix.Translation(c1.tolist()) @ Matrix(R.tolist()).to_4x4() @ Matrix.Translation((-c0).tolist())
    return follow
head = next(x for x, (d, *_) in zip(poses[0], raw) if d['material']['name'] == 'Eyes').mean(0); hk = next(k for k, (d, *_) in enumerate(raw) if d['material']['name'] == 'Hair')
follow = strands(hk, 45000, 0.028 if man else 0.075, 0.004 if man else 0.002, 0.86 if man else 0.78, 0.45)

WAY = {'bike': (0.62, -1.0, 0.16), 'treadmill': (1.0, -0.42, 0.14), 'elliptical': (1.0, -0.62, 0.12), 'rower': (1.0, -0.5, 0.22)}[J['kind']] # il lato da cui la macchina non copre la persona
cam = bpy.data.cameras.new('camera'); eye = link(bpy.data.objects.new('camera', cam)); bpy.context.scene.camera = eye; eye.rotation_mode = 'QUATERNION'
if not ROAD:
    # palestra: sfondo fotografato, pavimento in gomma vero che sfuma in quello della foto
    sky(f'{a.ris}/gym_01/gym_01.hdr', math.radians(float(os.environ.get('GIRO', 150))) - (math.atan2(WAY[1], WAY[0]) - math.atan2(-1.0, 0.62)), 0.8)
    m = Mat('gomma'); P = m.pos(); speck = m.noise(300.0, 2, P); r = m.new('VectorMath', {0: P}, operation='LENGTH').outputs['Value']; m.finish(m.mix(m.ramp(speck, 0.62, 0.70), (0.022, 0.023, 0.025), (0.10, 0.10, 0.105)), m.math('ADD', 0.42, m.math('MULTIPLY', m.noise(3.0, 5, P), 0.3)), speck, 0.001, 0.4); m.set(m.p.inputs['Alpha'], m.math('SUBTRACT', 1.0, m.ramp(r, 2.4, 5.0)))
    me = bpy.data.meshes.new('pavimento'); me.from_pydata([(-7, -7, FLOOR), (7, -7, FLOOR), (7, 7, FLOOR), (-7, 7, FLOOR)], [], [(0, 1, 2, 3)]); me.materials.append(m.m); link(bpy.data.objects.new('pavimento', me))
    def softbox(at, to, size, watts, color):
        l = bpy.data.lights.new('luce', 'AREA'); l.shape = 'RECTANGLE'; l.size, l.size_y = size; l.energy = watts; l.color = color; b = link(bpy.data.objects.new('luce', l)); b.location = at; b.rotation_mode = 'QUATERNION'; b.rotation_quaternion = (Vector(to) - Vector(at)).to_track_quat('-Z', 'Y')
    softbox((-1.6 if J['kind'] == 'bike' else 1.2, -2.9, 3.1), (0, 0, 1.2), (1.6, 1.0), 230, (1.0, 0.93, 0.85)); softbox((2.4, 2.2, 2.7), (0, 0, 1.3), (0.7, 1.6), 130, (0.85, 0.92, 1.0)); softbox((-2.3, 2.0, 2.3), (0, 0, 1.2), (0.6, 1.4), 80, (1.0, 0.82, 0.66))

    # inquadratura: la più stretta che contiene persona e macchina in tutte le pose
    every = np.concatenate([x[k] for x in poses[::4] for k in range(len(raw))]); lo, hi = every.min(0), every.max(0); mid = Vector(((lo + hi) / 2).tolist())
    way = Vector(WAY).normalized(); target = Vector(head.tolist()) if a.vista == 'viso' else mid; eye.location = target + way * (1.3 if a.vista == 'viso' else 4.2); rot = (target - eye.location).to_track_quat('-Z', 'Y')
    if a.vista == 'viso': cam.angle = math.radians(24)
    else:
        R = np.array(rot.to_matrix()); v = (every - np.array(eye.location)) @ R; x, y = v[:, 0] / -v[:, 2], v[:, 1] / -v[:, 2]; cx, cy = (x.min() + x.max()) / 2, (y.min() + y.max()) / 2; rot = (rot @ Vector((cx, cy, -1))).to_track_quat('-Z', 'Y'); half = max((x.max() - x.min()) / 2, (y.max() - y.min()) / 2 * W / H) * 1.06; cam.angle = 2 * math.atan(half)
    eye.rotation_quaternion = rot; cam.dof.use_dof = True; cam.dof.focus_distance = (Vector(head.tolist()) - eye.location).length; cam.dof.aperture_fstop = 1.6
else:
    # in strada: visto da dietro a DIST metri, con gli stessi occhi dei filmati (1,75 m da terra), fondo trasparente e ombra a terra
    DIST, EYE, UP = 10.0, 1.75, 45.0; az = -90 + a.sole; sky(f'{a.ris}/kloofendal_48d_partly_cloudy_puresky/kloofendal_48d_partly_cloudy_puresky.hdr', math.radians(-34.3 - az), 0.75); sun(az, UP, 5.5)
    me = bpy.data.meshes.new('terra'); me.from_pydata([(-9, -9, 0), (9, -9, 0), (9, 9, 0), (-9, 9, 0)], [], [(0, 1, 2, 3)]); g = Mat('terra'); me.materials.append(g.finish((0.16, 0.155, 0.15), 0.9)); g = link(bpy.data.objects.new('terra', me)); g.is_shadow_catcher = True
    eye.location = (0, DIST, EYE); eye.rotation_quaternion = Vector((0, -1, 0)).to_track_quat('-Z', 'Y'); every = np.concatenate([x[k] for x in poses[::3] for k in range(len(raw))]); every = every[every[:, 2] > -0.05]; r = math.radians(az); cast = every - np.outer(every[:, 2] / math.tan(math.radians(UP)), (math.cos(r), math.sin(r), 0)); cast[:, 2] = 0
    q = np.concatenate([every, cast]); u, v = -q[:, 0] / (DIST - q[:, 1]), (q[:, 2] - EYE) / (DIST - q[:, 1]); lo, hi = np.array([u.min(), v.min()]) - 0.006, np.array([u.max(), v.max()]) + 0.006; PX = W / (hi[0] - lo[0]); H = round((hi[1] - lo[1]) * PX / 2) * 2
    cam.sensor_fit = 'HORIZONTAL'; cam.angle = 2 * math.atan((hi[0] - lo[0]) / 2); cam.shift_x, cam.shift_y = (lo[0] + hi[0]) / 2 / (hi[0] - lo[0]), (lo[1] + hi[1]) / 2 / (hi[0] - lo[0])
    os.makedirs(a.out, exist_ok=True); json.dump({'w': W, 'h': H, 'metres': float((hi[0] - lo[0]) * DIST), 'x': float(-lo[0] / (hi[0] - lo[0])), 'y': float((hi[1] + EYE / DIST) / (hi[1] - lo[1]))}, open(f'{a.out}/misure.json', 'w'))
setup(W, H, a.campioni, 24, a.gpu, 0.35); S = bpy.context.scene; S.render.use_motion_blur = False; EXT = 'png' if ROAD else 'jpg'
if ROAD: S.render.film_transparent = True; S.render.image_settings.file_format = 'PNG'; S.render.image_settings.color_mode = 'RGBA'
S.cycles.diffuse_bounces = 4; os.makedirs(a.out, exist_ok=True)
for f in range(a.da, N if a.a is None else a.a):
    out = f'{a.out}/{f:05d}.{EXT}'
    if os.path.exists(out): continue
    t = time.time()
    for me, first, k in body: me.vertices.foreach_set('co', poses[f][k][first].astype(np.float32).ravel()); me.update()
    follow(f); S.cycles.seed = 7; S.render.filepath = out + f'.tmp.{EXT}'; bpy.ops.render.render(write_still=True); os.replace(out + f'.tmp.{EXT}', out); print(f, round(time.time() - t, 1), 's', flush=True)
