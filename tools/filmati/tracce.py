"""Dove cadono sullo schermo chi si allena e l'istruttore, momento per momento, in un filmato: python tracce.py <scena> <risorse> <uscita.json>
Ogni mezzo secondo di video: [x, y] a terra di chi si allena e [x, y] dell'istruttore, in frazioni dell'immagine. Il video montato parte dal fotogramma 24."""
import json, math, os, sys, importlib
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy, numpy as np
from base import *
ME, COACH = (11.5, 1.45), (15.0, -0.35)      # metri avanti e a destra dell'asse
FPS = 24; name, ris, out = sys.argv[1:4]; bpy.ops.wm.read_factory_settings(use_empty=True); s = importlib.import_module(name); ring = getattr(s, 'RING', False)
if ring: s.KMH = s.LENGTH / round(s.LENGTH / (s.KMH / 3.6) * FPS) * FPS * 3.6 # come in filma.py
road = s.build(os.path.abspath(ris), 0.02); place = camera(road, FPS, s.KMH, aside=getattr(s, 'ASIDE', 0.3)); cam = bpy.context.scene.camera; v = s.KMH / 3.6; T = round(s.LENGTH / v * FPS) if ring else int(s.LENGTH / v * FPS) - FPS; rows, turn = [], []
half = math.tan(cam.data.angle / 2); light = next(q for q in bpy.data.objects if q.type == 'LIGHT').rotation_quaternion.to_matrix().col[2]; light = math.atan2(light[1], light[0])
for f in range(FPS, FPS + T + (0 if ring else 1), 12):
    place(f); R = np.array(cam.rotation_quaternion.to_matrix()); o = np.array(cam.location); row = []; t = f / FPS * v
    for d, side in (ME, COACH): x, y, z, _ = road.at(t + d, side); q = (np.array([float(x), float(y), float(z) + 0.04]) - o) @ R; row += [round(float(0.5 + q[0] / -q[2] / half / 2), 4), round(float(0.5 - q[1] / -q[2] / half / 2 * 16 / 9), 4)]
    rows.append(row); turn.append(round(math.degrees(light - (math.pi / 2 - float(road.at(t + ME[0])[3])))) % 360)
json.dump({'focal': round(0.5 / half, 4), 'far': [ME[0], COACH[0]], 'every': 0.5, 'spots': rows, **({'lap': round(T / FPS, 4), 'sun': turn} if ring else {})}, open(out, 'w')); xs = np.array(rows); print(name, len(rows), 'x', xs[:, ::2].min(0), xs[:, ::2].max(0), 'y', xs[:, 1::2].min(0), xs[:, 1::2].max(0), 'sole a sinistra di', turn[::max(1, len(turn) // 12)])
# La mappa del percorso per l'app: il video montato comincia dal secondo 1 e poi si ripete.
m = T / FPS * v; ds = np.linspace(v, v + m, 161 if ring else 81); X, Y, Z, _ = road.at(ds); book = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../src/world/percorsi.json'); key = name.replace('anello_', '')
all_ = json.load(open(book)) if os.path.exists(book) else {}
all_[key] = {'metres': round(m, 1), **({'loop': True} if ring else {}), 'plan': [[round(float(x - X[0]), 1), round(float(Y[0] - y), 1)] for x, y in zip(X, Y)], 'heights': [round(float(z), 1) for z in Z]}
open(book, 'w').write('{\n' + ',\n'.join(f'  {json.dumps(k)}: {json.dumps(all_[k])}' for k in sorted(all_)) + '\n}\n')
