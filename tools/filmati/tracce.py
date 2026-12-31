"""Dove cadono sullo schermo chi si allena e l'istruttore, momento per momento, in un filmato: python tracce.py <scena> <risorse> <uscita.json>
Ogni mezzo secondo di video: [x, y] a terra di chi si allena e [x, y] dell'istruttore, in frazioni dell'immagine. Il video montato parte dal fotogramma 24."""
import json, math, os, sys, importlib
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy, numpy as np
from base import *
ME, COACH = (11.5, 1.45), (15.0, -0.35)      # metri avanti e a destra dell'asse
name, ris, out = sys.argv[1:4]; bpy.ops.wm.read_factory_settings(use_empty=True); s = importlib.import_module(name); road = s.build(os.path.abspath(ris), 0.02); place = camera(road, 24, s.KMH, aside=getattr(s, 'ASIDE', 0.3)); cam = bpy.context.scene.camera; end = int(s.LENGTH / (s.KMH / 3.6) * 24); rows = []
half = math.tan(cam.data.angle / 2)
for f in range(24, end + 1, 12):
    place(f); R = np.array(cam.rotation_quaternion.to_matrix()); o = np.array(cam.location); row = []
    for d, side in (ME, COACH): x, y, z, _ = road.at(f / 24 * s.KMH / 3.6 + d, side); v = (np.array([float(x), float(y), float(z) + 0.04]) - o) @ R; row += [round(float(0.5 + v[0] / -v[2] / half / 2), 4), round(float(0.5 - v[1] / -v[2] / half / 2 * 16 / 9), 4)]
    rows.append(row)
sun_ = next(q for q in bpy.data.objects if q.type == 'LIGHT'); v = sun_.rotation_quaternion.to_matrix().col[2]; h = float(np.interp(s.LENGTH / 2, road.t, road.h)); print('sole a sinistra di', round(math.degrees(math.atan2(v[1], v[0]) - (math.pi / 2 - h)) % 360), 'gradi')
json.dump({'focal': round(0.5 / half, 4), 'far': [ME[0], COACH[0]], 'every': 0.5, 'spots': rows}, open(out, 'w')); print(name, len(rows), 'x', min(r[0] for r in rows), max(r[0] for r in rows), min(r[2] for r in rows), max(r[2] for r in rows), 'y', min(r[1] for r in rows), max(r[1] for r in rows))
# La mappa del percorso per l'app: il video montato va dal secondo 1 alla fine e poi si ripete.
v = s.KMH / 3.6; m = (end - 24) / 24 * v; ds = np.linspace(v, v + m, 81); X, Y, Z, _ = road.at(ds); book = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../src/world/percorsi.json')
all_ = json.load(open(book)) if os.path.exists(book) else {}
all_[name] = {'metres': round(m, 1), 'plan': [[round(float(x - X[0]), 1), round(float(Y[0] - y), 1)] for x, y in zip(X, Y)], 'heights': [round(float(z), 1) for z in Z]}
open(book, 'w').write('{\n' + ',\n'.join(f'  {json.dumps(k)}: {json.dumps(all_[k])}' for k in sorted(all_)) + '\n}\n')
