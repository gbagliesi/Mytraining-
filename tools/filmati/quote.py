"""Quote reali del terreno (archivio pubblico Terrain Tiles, dati aperti): python quote.py <cartella risorse>. Per ogni luogo salva una griglia in metri, x a est e y a nord del centro."""
import math, os, subprocess, sys, concurrent.futures as cf
import numpy as np
PLACES = {'tavolara': (40.9270, 9.6520, 12, 15000), 'funes': (46.6433, 11.7135, 13, 11000), 'lavaux': (46.4880, 6.7300, 12, 32000)}
def main(out):
    import bpy
    os.makedirs(f'{out}/quote', exist_ok=True)
    for name, (lat, lon, z, half) in PLACES.items():
        if os.path.exists(f'{out}/quote/{name}.npz'): continue
        n = 2 ** z; mpp = 40075016.7 * math.cos(math.radians(lat)) / n / 256; cx = (lon + 180) / 360 * n; cy = (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n; k = half / mpp / 256
        xs, ys = range(int(cx - k), int(cx + k) + 1), range(int(cy - k), int(cy + k) + 1); os.makedirs(f'{out}/quote/{name}', exist_ok=True)
        def get(q):
            p = f'{out}/quote/{name}/{q[0]}-{q[1]}.png'
            if not os.path.exists(p): subprocess.run(['curl', '-sSf', '--retry', '4', '-o', p + '.x', f'https://elevation-tiles-prod.s3.amazonaws.com/terrarium/{z}/{q[0]}/{q[1]}.png'], check=True); os.replace(p + '.x', p)
        with cf.ThreadPoolExecutor(8) as ex: list(ex.map(get, [(x, y) for x in xs for y in ys]))
        H = np.zeros((len(ys) * 256, len(xs) * 256), np.float32)
        for i, y in enumerate(ys):
            for j, x in enumerate(xs):
                im = bpy.data.images.load(os.path.abspath(f'{out}/quote/{name}/{x}-{y}.png')); im.colorspace_settings.name = 'Non-Color'; a = np.empty(256 * 256 * 4, np.float32); im.pixels.foreach_get(a); a = np.round(a.reshape(256, 256, 4)[::-1] * 255); H[i * 256:i * 256 + 256, j * 256:j * 256 + 256] = a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768; bpy.data.images.remove(im)
        E = ((np.arange(H.shape[1]) + 0.5) / 256 + xs[0] - cx) * 256 * mpp; N = (cy - (np.arange(H.shape[0]) + 0.5) / 256 - ys[0]) * 256 * mpp
        np.savez_compressed(f'{out}/quote/{name}.npz', h=H[::-1], x=E, y=N[::-1]); print(name, H.shape, H.min(), H.max(), 'centro', H[np.argmin(abs(N)), np.argmin(abs(E))])
if __name__ == '__main__': main(sys.argv[1])
