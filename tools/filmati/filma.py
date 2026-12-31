"""Calcola un filmato con Blender: python filma.py <scena> <cartella risorse> <cartella uscita> [--gpu] [--da N] [--a N] [--passo N] [--misura 1920x1080] [--campioni 64] [--densita 1.0]
Ogni fotogramma è un file: rilanciando lo stesso comando si riprende da dove era rimasto. Il video lo monta monta.sh."""
import argparse, importlib, os, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy, base
p = argparse.ArgumentParser(); p.add_argument('scena'); p.add_argument('ris'); p.add_argument('out'); p.add_argument('--gpu', action='store_true'); p.add_argument('--da', type=int, default=0); p.add_argument('--a', type=int); p.add_argument('--passo', type=int, default=1); p.add_argument('--misura', default='1920x1080'); p.add_argument('--campioni', type=int, default=64); p.add_argument('--densita', type=float, default=1.0); a = p.parse_args()
FPS = 24; t0 = time.time(); bpy.ops.wm.read_factory_settings(use_empty=True); s = importlib.import_module(a.scena)
ring = getattr(s, 'RING', False)
if ring: s.KMH = s.LENGTH / round(s.LENGTH / (s.KMH / 3.6) * FPS) * FPS * 3.6 # un giro dura un numero intero di fotogrammi
M = s.KMH / 3.6 / FPS; road = s.build(os.path.abspath(a.ris), a.densita, **({'window': (a.da * M, (a.a or a.da + 150) * M)} if ring else {})); w, h = map(int, a.misura.split('x')); base.setup(w, h, a.campioni, FPS, a.gpu, getattr(s, 'EXPOSURE', 0.0)); place = base.camera(road, FPS, s.KMH, start=getattr(s, 'START', 0), aside=getattr(s, 'ASIDE', 0.3))
end = a.a if a.a is not None else round(s.LENGTH / M) + FPS if ring else int(s.LENGTH / (s.KMH / 3.6) * FPS); os.makedirs(a.out, exist_ok=True); sc = bpy.context.scene; clocks = [n for m in bpy.data.materials if m.use_nodes for n in m.node_tree.nodes if n.name == 'tempo']; print('scena pronta in', round(time.time() - t0), 's; fotogrammi', end, flush=True)
for f in range(a.da, end, a.passo):
    out = os.path.join(a.out, f'{f:05d}.jpg')
    if os.path.exists(out): continue
    t = time.time(); sc.camera.animation_data_clear(); [place(q) for q in (f - 1, f, f + 1)]
    for n in clocks: n.outputs[0].default_value = f / FPS
    sc.cycles.seed = f; sc.frame_set(f); sc.render.filepath = out + '.tmp.jpg'; bpy.ops.render.render(write_still=True); os.replace(out + '.tmp.jpg', out); print(f, round(time.time() - t, 1), 's', flush=True)
