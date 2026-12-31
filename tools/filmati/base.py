"""Mattoni comuni delle scene filmate con Blender (modulo bpy): strada, terreno, materiali da foto, piante sparse, cielo, camera."""
import math, os
import bpy, numpy as np

# ---------- numeri ----------
def _hash(ix, iy, seed):
    n = (ix.astype(np.int64) * 374761393 + iy.astype(np.int64) * 668265263 + seed * 1274126177) & 0xffffffff
    n = ((n ^ (n >> 13)) * 1274126177) & 0xffffffff
    return ((n ^ (n >> 16)) & 0xffffff) / 0xffffff
def noise(x, y, seed=0):
    x, y = np.asarray(x, float), np.asarray(y, float); ix, iy = np.floor(x), np.floor(y); fx, fy = x - ix, y - iy
    u, v = fx * fx * fx * (fx * (fx * 6 - 15) + 10), fy * fy * fy * (fy * (fy * 6 - 15) + 10)
    a, b, c, d = _hash(ix, iy, seed), _hash(ix + 1, iy, seed), _hash(ix, iy + 1, seed), _hash(ix + 1, iy + 1, seed)
    return (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) * 2 - 1
def fbm(x, y, octaves=5, seed=0, gain=0.5):
    t, k, f = 0, 1, 1
    for i in range(octaves): t = t + k * noise(x * f + i * 17.3, y * f - i * 9.1, seed + i); k *= gain; f *= 2.03
    return t
def ridged(x, y, octaves=6, seed=0):
    t, k, f, w = 0, 0.5, 1, 1
    for i in range(octaves): n = (1 - np.abs(noise(x * f, y * f, seed + i))) ** 2 * w; t = t + n * k; w = np.clip(n * 1.6, 0, 1); k *= 0.5; f *= 2.07
    return t
def smooth(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)

class Road:
    """Asse della strada campionato ogni metro. s > 0 è a destra di chi pedala."""
    def __init__(self, length, heading, height, before=2500, after=4000):
        self.t = np.arange(-before, length + after, 1.0); h = heading(self.t); self.h = h
        self.x, self.y = np.cumsum(np.sin(h)), np.cumsum(np.cos(h)); o = np.searchsorted(self.t, 0); self.x -= self.x[o]; self.y -= self.y[o]; self.z = height(self.t)
    @classmethod
    def through(cls, points, ground, before=300, after=1500, smoothing=55):
        """Strada vera: passa vicino ai punti (x, y) dati, con curve ammorbidite e pendenze da strada."""
        p = np.array(points, float); d = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(p, axis=0).T))]); L = d[-1]; u = np.arange(-before, L + after, 1.0); a, b = (p[1] - p[0]) / (d[1]), (p[-1] - p[-2]) / (d[-1] - d[-2])
        q = np.stack([np.interp(u, d, p[:, k]) + np.minimum(u, 0) * a[k] + np.maximum(u - L, 0) * b[k] for k in (0, 1)], 1); w = np.hanning(2 * smoothing + 1); w /= w.sum(); pad = lambda v: np.convolve(np.pad(v, smoothing, mode='reflect', reflect_type='odd'), w, 'valid')
        for _ in range(2): q = np.stack([pad(q[:, 0]), pad(q[:, 1])], 1)
        m = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(q, axis=0).T))]); t = np.arange(0, m[-1], 1.0); o = cls.__new__(cls); o.x, o.y = np.interp(t, m, q[:, 0]), np.interp(t, m, q[:, 1]); o.h = np.unwrap(np.arctan2(np.gradient(o.x), np.gradient(o.y))); z = ground(o.x, o.y)
        for _ in range(3): z = pad(z)
        o.z = z; o.t = t - np.argmin(np.hypot(o.x - p[0, 0], o.y - p[0, 1])); return o
    def at(self, t, s=0.0):
        f = lambda a: np.interp(t, self.t, a); h = f(self.h); return f(self.x) + np.cos(h) * s, f(self.y) - np.sin(h) * s, f(self.z), h
    def near(self, x, y):
        """(t, s) del punto dell'asse più vicino a ogni (x, y)."""
        x, y = np.ravel(x), np.ravel(y); T, S = np.empty(len(x)), np.empty(len(x)); k = 12; px, py = self.x[::k], self.y[::k]
        for a in range(0, len(x), 40000):
            X, Y = x[a:a + 40000], y[a:a + 40000]; i = np.argmin((X[:, None] - px) ** 2 + (Y[:, None] - py) ** 2, 1) * k
            for _ in range(3): # rifinitura lungo la tangente
                h = np.interp(i, np.arange(len(self.t)), self.h); cx, cy = np.interp(i, np.arange(len(self.t)), self.x), np.interp(i, np.arange(len(self.t)), self.y)
                i = np.clip(i + (X - cx) * np.sin(h) + (Y - cy) * np.cos(h), 0, len(self.t) - 1)
            h = np.interp(i, np.arange(len(self.t)), self.h); cx, cy = np.interp(i, np.arange(len(self.t)), self.x), np.interp(i, np.arange(len(self.t)), self.y)
            side = (X - cx) * np.cos(h) - (Y - cy) * np.sin(h); T[a:a + 40000] = i + self.t[0]; S[a:a + 40000] = np.sign(side) * np.hypot(X - cx, Y - cy)
        return T, S

class Ring(Road):
    """Strada chiusa lunga `length` metri, percorsa in senso orario (l'interno è a destra). `bend(a)` e `height(a)` sono periodiche nell'angolo a = 0..2 pi del giro."""
    def __init__(self, length, bend, height):
        self.L = float(length); n = int(length) * 2; self.t = np.linspace(0, self.L, n + 1); a = self.t / self.L * 2 * math.pi; p = np.zeros(2); mid = lambda v: (v[1:] + v[:-1]) / 2; self.k = 2
        shape = lambda p: a + bend(a) + p[0] * np.sin(a) + p[1] * (np.cos(a) - 1); gap = lambda p: np.array([mid(np.sin(shape(p))).sum(), mid(np.cos(shape(p))).sum()]) * self.L / n
        for _ in range(30): # due piccole correzioni di rotta per tornare esattamente al punto di partenza
            g = gap(p); J = np.stack([(gap(p + e) - g) / 1e-4 for e in np.eye(2) * 1e-4], 1); p = p - np.linalg.solve(J, g)
        self.h = shape(p); self.x, self.y = (np.concatenate([[0], np.cumsum(mid(f(self.h)))]) * self.L / n for f in (np.sin, np.cos)); self.z = height(a)
    @classmethod
    def through(cls, points, ground, length, smoothing=45, level=90):
        """Anello vero sul terreno: passa vicino ai punti dati, con curve e pendenze ammorbidite, allargato o stretto quel poco che serve per essere lungo `length` metri."""
        p = np.array(points, float); c = p.mean(0); k = 1.0; n = int(length) * 2
        def wrap(v, m): w = np.hanning(2 * m + 1); w /= w.sum(); return np.convolve(np.pad(v, m, mode='wrap'), w, 'valid')
        def even(q, n): q = np.vstack([q, q[:1]]); d = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(q, axis=0).T))]); u = np.linspace(0, d[-1], n, endpoint=False); return np.stack([np.interp(u, d, q[:, i]) for i in (0, 1)], 1), d[-1]
        for _ in range(12):
            q, _d = even(c + (p - c) * k, n)
            for _ in range(2): q = np.stack([wrap(q[:, i], smoothing * 2) for i in (0, 1)], 1)
            for _ in range(3): q, L = even(q, n)
            k *= length / L
        o = cls.__new__(cls); o.L = float(length); o.t = np.linspace(0, o.L, n + 1); d = np.roll(q, -1, 0) - np.roll(q, 1, 0); h = np.unwrap(np.arctan2(d[:, 0], d[:, 1])); o.h = np.append(h, h[0] + 2 * math.pi * round((h[-1] - h[0]) / (2 * math.pi))); z = ground(q[:, 0], q[:, 1])
        for _ in range(3): z = wrap(z, level * 2)
        o.x, o.y, o.z = np.append(q[:, 0], q[0, 0]), np.append(q[:, 1], q[0, 1]), np.append(z, z[0]); return o
    def at(self, t, s=0.0):
        t = np.mod(t, self.L); f = lambda a: np.interp(t, self.t, a); h = f(self.h); return f(self.x) + np.cos(h) * s, f(self.y) - np.sin(h) * s, f(self.z), h
    def near(self, x, y):
        x, y = np.ravel(x), np.ravel(y); T, S = np.empty(len(x)), np.empty(len(x)); px, py, pt = self.x[:-1:8], self.y[:-1:8], self.t[:-1:8]
        for a in range(0, len(x), 40000):
            X, Y = x[a:a + 40000], y[a:a + 40000]; t = pt[np.argmin((X[:, None] - px) ** 2 + (Y[:, None] - py) ** 2, 1)]
            for _ in range(3): cx, cy, _z, h = self.at(t); t = np.mod(t + np.clip((X - cx) * np.sin(h) + (Y - cy) * np.cos(h), -3, 3), self.L)
            cx, cy, _z, h = self.at(t); T[a:a + 40000] = t; S[a:a + 40000] = np.sign((X - cx) * np.cos(h) - (Y - cy) * np.sin(h)) * np.hypot(X - cx, Y - cy)
        return T, S

class Relief:
    """Quote reali scaricate da quote.py. `turn`: azimut bussola (gradi) verso cui guarda l'asse y della scena."""
    def __init__(self, path, turn=0.0, origin=(0, 0)): d = np.load(path); self.h, self.x, self.y = d['h'], d['x'], d['y']; self.a = math.radians(turn); self.o = origin
    def at(self, x, y):
        c, s = math.cos(self.a), math.sin(self.a); e, n = np.asarray(x) * c + np.asarray(y) * s + self.o[0], -np.asarray(x) * s + np.asarray(y) * c + self.o[1]
        j, i = np.clip((e - self.x[0]) / (self.x[1] - self.x[0]), 0, len(self.x) - 1.001), np.clip((n - self.y[0]) / (self.y[1] - self.y[0]), 0, len(self.y) - 1.001); a, b = i.astype(int), j.astype(int); u, v = i - a, j - b; H = self.h
        return (H[a, b] * (1 - u) + H[a + 1, b] * u) * (1 - v) + (H[a, b + 1] * (1 - u) + H[a + 1, b + 1] * u) * v

# ---------- oggetti ----------
def link(o): bpy.context.scene.collection.objects.link(o); return o
def grid(name, X, Y, Z, mat, uv=None, attrs=None, smoothed=True, flip=False):
    n, m = X.shape; me = bpy.data.meshes.new(name); co = np.stack([X, Y, Z], -1).reshape(-1, 3).astype(np.float32); i = np.arange(n * m).reshape(n, m)
    q = np.stack([i[:-1, :-1], i[:-1, 1:], i[1:, 1:], i[1:, :-1]], -1).reshape(-1, 4)
    if flip: q = q[:, ::-1]
    me.vertices.add(len(co)); me.vertices.foreach_set('co', co.ravel()); me.loops.add(q.size); me.loops.foreach_set('vertex_index', q.ravel().astype(np.int32)); me.polygons.add(len(q)); me.polygons.foreach_set('loop_start', np.arange(0, q.size, 4, dtype=np.int32))
    if uv is not None: l = me.uv_layers.new(name='UVMap'); l.data.foreach_set('uv', np.stack(uv, -1).reshape(-1, 2)[q.ravel()].astype(np.float32).ravel())
    for k, v in (attrs or {}).items(): me.attributes.new(k, 'FLOAT', 'POINT').data.foreach_set('value', np.ravel(v).astype(np.float32))
    me.update(calc_edges=True)
    if smoothed: me.polygons.foreach_set('use_smooth', np.ones(len(q), bool))
    me.materials.append(mat); return link(bpy.data.objects.new(name, me))
def strip(name, road, t, profile, mat, uvk=1.0, flip=False):
    """Un profilo [(s, z)] trascinato lungo la strada."""
    p = np.array(profile, float); X, Y, Z, _ = road.at(t[:, None], p[None, :, 0]); Z = np.broadcast_to(Z, X.shape) + p[None, :, 1]
    d = np.concatenate([[0], np.cumsum(np.hypot(np.diff(p[:, 0]), np.diff(p[:, 1])))]); return grid(name, X, Y, Z, mat, (np.broadcast_to(d * uvk, X.shape), np.broadcast_to(t[:, None] * uvk, X.shape)), flip=flip)

# ---------- materiali ----------
class Mat:
    """Scorciatoie per comporre un materiale a nodi."""
    def __init__(self, name):
        self.m = bpy.data.materials.new(name); self.m.use_nodes = True; self.n = self.m.node_tree.nodes; self.l = self.m.node_tree.links; self.p = next(x for x in self.n if x.type == 'BSDF_PRINCIPLED')
    def new(self, kind, inputs=None, **props):
        x = self.n.new('ShaderNode' + kind)
        for k, v in props.items(): setattr(x, k, v)
        for k, v in (inputs or {}).items(): self.set(x.inputs[k], v)
        return x
    def set(self, sock, v):
        if isinstance(v, bpy.types.NodeSocket): self.l.new(v, sock)
        elif isinstance(v, bpy.types.Node): self.l.new(v.outputs[0], sock)
        elif v is not None: sock.default_value = (*v, 1.0) if isinstance(v, tuple) and len(v) == 3 and sock.type == 'RGBA' else v
    def math(self, op, a, b=None, c=None, clamp=False): return self.new('Math', {0: a, 1: b, 2: c}, operation=op, use_clamp=clamp).outputs[0]
    def ramp(self, v, a, b): return self.new('MapRange', {'Value': v, 'From Min': a, 'From Max': b}, interpolation_type='SMOOTHSTEP').outputs[0]
    def mix(self, f, a, b, blend='MIX'):
        x = self.new('Mix', data_type='RGBA', blend_type=blend); s = [i for i in x.inputs if i.enabled]; self.set(s[0], f); self.set(s[1], a); self.set(s[2], b); return next(o for o in x.outputs if o.enabled)
    def attr(self, name): return self.new('Attribute', attribute_name=name).outputs['Fac']
    def noise(self, scale, detail=6, vec=None, rough=0.55): return self.new('TexNoise', {'Scale': scale, 'Detail': detail, 'Roughness': rough, 'Vector': vec}).outputs[0]
    def pos(self): return self.new('NewGeometry').outputs['Position']
    def scaled(self, v, k, rot=0.0): return self.new('Mapping', {'Vector': v, 'Scale': (k, k, k) if not isinstance(k, tuple) else k, 'Rotation': (0, 0, rot)}).outputs[0]
    def photo(self, folder, vec, box=False):
        """Colore, ruvidità, rilievo di un materiale fotografato."""
        out = {}
        for k in ('diff', 'rough', 'nor', 'disp'):
            f = f'{folder}/{k}.jpg'
            if not os.path.exists(f): continue
            i = bpy.data.images.load(f, check_existing=True); i.colorspace_settings.name = 'sRGB' if k == 'diff' else 'Non-Color'
            out[k] = self.new('TexImage', {'Vector': vec}, image=i, **({'projection': 'BOX', 'projection_blend': 0.3} if box else {})).outputs['Color']
        return out
    def finish(self, color, rough, height=None, dist=0.05, strength=0.8, **more):
        self.set(self.p.inputs['Base Color'], color); self.set(self.p.inputs['Roughness'], rough)
        if height is not None: self.set(self.p.inputs['Normal'], self.new('Bump', {'Height': height, 'Distance': dist, 'Strength': strength}))
        for k, v in more.items(): self.set(self.p.inputs[k.replace('_', ' ')], v)
        return self.m

def flat(name, color, rough=0.5, metal=0.0): m = Mat(name); return m.finish(color, rough, Metallic=metal)

class Shape:
    """Un oggetto fatto di scatole, prismi e solidi di rotazione, ognuno col suo materiale."""
    def __init__(self): self.v, self.f, self.m, self.uv, self.mats, self.soft = [], [], [], [], [], []
    def mat(self, m):
        if m not in self.mats: self.mats.append(m)
        return self.mats.index(m)
    def face(self, pts, m, soft=False):
        i = len(self.v); p = np.array(pts, float); self.v += [tuple(q) for q in p]; self.f.append(tuple(range(i, i + len(p)))); self.m.append(self.mat(m)); self.soft.append(soft)
        n = np.cross(p[1] - p[0], p[2] - p[0]); n /= np.linalg.norm(n) + 1e-9; e = np.array([-n[1], n[0], 0.0]); e = e / np.linalg.norm(e) if np.linalg.norm(e) > 0.05 else np.array([1.0, 0, 0]); g = np.cross(n, e); self.uv += [(float(q @ e), float(q @ g)) for q in p]
    def box(self, c, s, m, rot=0.0, tilt=None):
        x, y, z = (k / 2 for k in s); P = np.array([(-x, -y, -z), (x, -y, -z), (x, y, -z), (-x, y, -z), (-x, -y, z), (x, -y, z), (x, y, z), (-x, y, z)])
        if tilt: a = tilt; R = np.array([[math.cos(a), 0, math.sin(a)], [0, 1, 0], [-math.sin(a), 0, math.cos(a)]]); P = P @ R.T
        if rot: R = np.array([[math.cos(rot), -math.sin(rot), 0], [math.sin(rot), math.cos(rot), 0], [0, 0, 1]]); P = P @ R.T
        P = P + np.array(c)
        for q in ((0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)): self.face(P[list(q)], m)
    def lathe(self, c, prof, m, n=24, soft=True, sq=False):
        a = np.arange(n) / n * 2 * math.pi + (math.pi / n if sq else 0)
        for (r0, z0), (r1, z1) in zip(prof[:-1], prof[1:]):
            for i in range(n):
                j = (i + 1) % n; q = [(c[0] + r0 * math.cos(a[i]), c[1] + r0 * math.sin(a[i]), c[2] + z0), (c[0] + r0 * math.cos(a[j]), c[1] + r0 * math.sin(a[j]), c[2] + z0), (c[0] + r1 * math.cos(a[j]), c[1] + r1 * math.sin(a[j]), c[2] + z1), (c[0] + r1 * math.cos(a[i]), c[1] + r1 * math.sin(a[i]), c[2] + z1)]
                self.face(q if r1 > 1e-3 else q[:3], m, soft) if r0 > 1e-3 else self.face([q[0], q[2], q[3]], m, soft)
    def done(self, name):
        me = bpy.data.meshes.new(name); me.from_pydata(self.v, [], self.f); l = me.uv_layers.new(name='UVMap'); l.data.foreach_set('uv', np.array(self.uv, np.float32).ravel()); me.polygons.foreach_set('material_index', np.array(self.m, np.int32)); me.polygons.foreach_set('use_smooth', np.array(self.soft, bool))
        for m in self.mats: me.materials.append(m)
        if any(self.soft): import bmesh; b = bmesh.new(); b.from_mesh(me); bmesh.ops.remove_doubles(b, verts=b.verts, dist=1e-4); b.to_mesh(me); b.free()
        me.update(); return bpy.data.objects.new(name, me)

# ---------- piante e sassi ----------
_loaded = {}
def models(ris, asset, names, hue=None):
    """Mesh di un modello Poly Haven. `hue` = (tinta, saturazione, valore) ritocca le foglie."""
    if (asset, hue) not in _loaded:
        before = set(bpy.data.materials)
        with bpy.data.libraries.load(f'{ris}/{asset}/{asset}.blend') as (a, b): b.objects = [n for n in a.objects if n in names]
        got = {o.name.split('.')[0]: o for o in b.objects}; _loaded[asset, hue] = [got[n] for n in names]
        if hue:
            for m in set(bpy.data.materials) - before:
                t = m.node_tree
                for x in [n for n in t.nodes if n.type == 'TEX_IMAGE' and n.image and 'diff' in n.image.filepath]:
                    outs = [l.to_socket for l in x.outputs['Color'].links]; h = t.nodes.new('ShaderNodeHueSaturation'); h.inputs['Hue'].default_value, h.inputs['Saturation'].default_value, h.inputs['Value'].default_value = hue
                    t.links.new(x.outputs['Color'], h.inputs['Color']); [t.links.new(h.outputs[0], o) for o in outs]
    return _loaded[asset, hue]
def scatter(name, objects, x, y, z, scale, rot=None, tilt=None, pick=None, seed=1, keep=None):
    """Copie leggere (istanze) di alcuni oggetti in tanti punti."""
    r = np.random.default_rng(seed); n = len(x); keep = np.ones(n, bool) if keep is None else keep # `keep`: il caso si estrae per tutti, così ogni pezzo di strada ha sempre le stesse piante
    if not keep.any(): return
    col = bpy.data.collections.new(name + ' modelli')
    for i, o in enumerate(objects):
        c = o.copy(); c.name = f'{name}-{i:02d}'; c.location = (0, 0, 0); c.hide_render = False; col.objects.link(c)
    me = bpy.data.meshes.new(name); me.vertices.add(int(keep.sum())); me.vertices.foreach_set('co', np.stack([x, y, z], -1)[keep].astype(np.float32).ravel())
    e = np.zeros((n, 3), np.float32); e[:, 2] = r.random(n) * 6.283 if rot is None else rot
    if tilt: e[:, :2] = r.normal(0, tilt, (n, 2))
    me.attributes.new('giro', 'FLOAT_VECTOR', 'POINT').data.foreach_set('vector', e[keep].ravel()); me.attributes.new('misura', 'FLOAT', 'POINT').data.foreach_set('value', np.broadcast_to(scale, n)[keep].astype(np.float32))
    me.attributes.new('scelta', 'INT', 'POINT').data.foreach_set('value', (r.integers(0, len(objects), n) if pick is None else pick)[keep].astype(np.int32))
    o = link(bpy.data.objects.new(name, me)); g = bpy.data.node_groups.new(name, 'GeometryNodeTree'); g.interface.new_socket('Geometry', in_out='INPUT', socket_type='NodeSocketGeometry'); g.interface.new_socket('Geometry', in_out='OUTPUT', socket_type='NodeSocketGeometry')
    N = lambda k: g.nodes.new(k); i, u, inst, ci = N('NodeGroupInput'), N('NodeGroupOutput'), N('GeometryNodeInstanceOnPoints'), N('GeometryNodeCollectionInfo')
    ci.inputs[0].default_value = col; ci.inputs['Separate Children'].default_value = True; ci.inputs['Reset Children'].default_value = True
    def at(nm, ty): a = N('GeometryNodeInputNamedAttribute'); a.data_type = ty; a.inputs['Name'].default_value = nm; return next(q for q in a.outputs if q.enabled and q.name == 'Attribute')
    e2r = N('FunctionNodeEulerToRotation'); g.links.new(at('giro', 'FLOAT_VECTOR'), e2r.inputs[0])
    for a, b in ((i.outputs[0], inst.inputs['Points']), (ci.outputs[0], inst.inputs['Instance']), (at('scelta', 'INT'), inst.inputs['Instance Index']), (e2r.outputs[0], inst.inputs['Rotation']), (at('misura', 'FLOAT'), inst.inputs['Scale']), (inst.outputs[0], u.inputs[0])): g.links.new(a, b)
    inst.inputs['Pick Instance'].default_value = True; o.modifiers.new('istanze', 'NODES').node_group = g; return o

# ---------- luce, camera, calcolo ----------
def sky(hdr, turn=0.0, strength=1.0):
    w = bpy.data.worlds.new('cielo'); bpy.context.scene.world = w; w.use_nodes = True; t = w.node_tree; bg = next(n for n in t.nodes if n.type == 'BACKGROUND'); c, m, e = (t.nodes.new('ShaderNode' + k) for k in ('TexCoord', 'Mapping', 'TexEnvironment'))
    e.image = bpy.data.images.load(hdr); m.inputs['Rotation'].default_value[2] = turn; t.links.new(c.outputs['Generated'], m.inputs[0]); t.links.new(m.outputs[0], e.inputs[0]); t.links.new(e.outputs[0], bg.inputs[0]); bg.inputs[1].default_value = strength
def sun(azimuth, elevation, strength, color=(1.0, 0.93, 0.82), angle=0.53):
    """Sole netto. Azimut in gradi, in senso antiorario dall'asse x (est), da dove arriva la luce."""
    from mathutils import Vector
    l = bpy.data.lights.new('sole', 'SUN'); l.energy = strength; l.color = color; l.angle = math.radians(angle); o = link(bpy.data.objects.new('sole', l)); a, e = math.radians(azimuth), math.radians(elevation)
    o.rotation_mode = 'QUATERNION'; o.rotation_quaternion = Vector((math.cos(a) * math.cos(e), math.sin(a) * math.cos(e), math.sin(e))).to_track_quat('Z', 'Y')
def haze(color, half, most=0.9, strength=1.0):
    """Foschia con la distanza dentro ogni materiale, così anche i bordi di foglie e creste restano puliti. `half`: metri a cui vale metà del massimo."""
    for m in bpy.data.materials:
        if not m.node_tree: continue
        t = m.node_tree; out = next((n for n in t.nodes if n.type == 'OUTPUT_MATERIAL' and n.is_active_output), None)
        if not out or not out.inputs['Surface'].links: continue
        src = out.inputs['Surface'].links[0].from_socket; N = lambda k: t.nodes.new('ShaderNode' + k); lp, e, x, k, f, g = N('LightPath'), N('Emission'), N('MixShader'), N('Math'), N('Math'), N('Math')
        e.inputs[0].default_value = (*color, 1); e.inputs[1].default_value = strength; cam = N('CameraData'); k.operation = 'POWER'; k.inputs[0].default_value = 0.5; d = N('Math'); d.operation = 'DIVIDE'; d.inputs[1].default_value = half
        t.links.new(cam.outputs['View Distance'], d.inputs[0]); t.links.new(d.outputs[0], k.inputs[1]); f.operation = 'SUBTRACT'; f.inputs[0].default_value = 1; t.links.new(k.outputs[0], f.inputs[1]); g.operation = 'MULTIPLY'; t.links.new(f.outputs[0], g.inputs[0])
        q = N('Math'); q.operation = 'MULTIPLY'; q.inputs[1].default_value = most; t.links.new(lp.outputs['Is Camera Ray'], q.inputs[0]); cover = next((n for n in t.nodes if n.type == 'TEX_IMAGE' and n.image and any(w in os.path.basename(n.image.filepath) for w in ('alpha', 'mask'))), None); last = q.outputs[0]
        if cover: al = N('Math'); al.operation = 'MULTIPLY'; t.links.new(last, al.inputs[0]); t.links.new(cover.outputs['Color'], al.inputs[1]); last = al.outputs[0] # i ritagli trasparenti delle foglie non hanno foschia
        t.links.new(last, g.inputs[1]); t.links.new(g.outputs[0], x.inputs[0]); t.links.new(src, x.inputs[1]); t.links.new(e.outputs[0], x.inputs[2]); t.links.new(x.outputs[0], out.inputs['Surface'])
def camera(road, fps, kmh, eye=1.75, fov=62, start=0.0, aside=0.3):
    c = bpy.data.cameras.new('occhi'); c.angle = math.radians(fov); c.clip_end = 30000; c.clip_start = 0.05; o = link(bpy.data.objects.new('occhi', c)); bpy.context.scene.camera = o; o.rotation_mode = 'QUATERNION'
    from mathutils import Vector
    def place(frame):
        t = start + frame / fps * kmh / 3.6; x, y, z, _ = road.at(t, 0.55); ax, ay, az, _ = road.at(np.linspace(t + 10, t + 34, 9), aside); step = road.L / round(road.L / 5.2) if hasattr(road, 'L') else 5.2; beat = t * 2 * math.pi / step
        p = Vector((float(x), float(y), float(z) + eye + 0.012 * math.sin(beat * 2))); q = Vector((float(ax.mean()), float(ay.mean()), float(az.mean()) + eye * 0.62)); o.location = p; o.rotation_quaternion = (q - p).to_track_quat('-Z', 'Y')
        for d in ('location', 'rotation_quaternion'): o.keyframe_insert(d, frame=frame)
    return place
def setup(w=1920, h=1080, samples=64, fps=24, gpu=False, exposure=0.0, look='AgX - High Contrast'):
    s = bpy.context.scene; s.render.engine = 'CYCLES'; s.render.resolution_x, s.render.resolution_y, s.render.resolution_percentage = w, h, 100; s.render.fps = fps; c = s.cycles; c.samples = samples; c.use_adaptive_sampling = True; c.adaptive_threshold = 0.03
    c.use_denoising = True; c.denoiser = 'OPENIMAGEDENOISE'; c.max_bounces, c.diffuse_bounces, c.glossy_bounces, c.transparent_max_bounces, c.transmission_bounces = 6, 3, 2, 16, 3; c.sample_clamp_indirect = 6; c.caustics_reflective = c.caustics_refractive = False
    if not gpu: s.render.compositor_device = 'CPU'
    s.render.use_persistent_data = True; s.render.use_motion_blur = True; s.render.motion_blur_shutter = 0.35; s.view_settings.view_transform = 'AgX'; s.view_settings.look = look; s.view_settings.exposure = exposure
    s.render.image_settings.file_format = 'JPEG'; s.render.image_settings.quality = 95
    if gpu:
        p = bpy.context.preferences.addons['cycles'].preferences; p.compute_device_type = 'METAL'; p.get_devices()
        for d in p.devices: d.use = d.type != 'CPU'
        c.device = 'GPU'; c.denoising_use_gpu = True
