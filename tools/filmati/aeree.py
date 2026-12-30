"""Foto aeree libere stese sui rilievi veri: python aeree.py <cartella risorse>.
Funes: Provincia autonoma di Bolzano, ortofoto 2023, CC BY 4.0. Lavaux: © swisstopo."""
import math, os, subprocess, sys, concurrent.futures as cf
OUT = sys.argv[1]; R = 6378137.0
def merc(lat, lon): return R * math.radians(lon), R * math.log(math.tan(math.pi / 4 + math.radians(lat) / 2))
def wms(name, lat, lon, half, n, east=0, north=0, px=1024):
    """Quadrato di `half` metri veri per lato attorno al centro spostato di (east, north), in n x n pezzi uniti con ffmpeg."""
    p = f'{OUT}/quote/{name}.jpg'
    if os.path.exists(p): return
    k = 1 / math.cos(math.radians(lat)); x, y = merc(lat, lon); x += (east - half) * k; y += (north + half) * k; q = 2 * half * k / n; os.makedirs(f'{OUT}/quote/{name}', exist_ok=True)
    def get(ij):
        i, j = ij; f = f'{OUT}/quote/{name}/{i * n + j:03d}.jpg'
        if not os.path.exists(f): subprocess.run(['curl', '-sSf', '--retry', '3', '-m', '100', '-o', f, f'https://geoservices.buergernetz.bz.it/mapproxy/ows?service=WMS&version=1.3.0&request=GetMap&layers=p_bz-Orthoimagery:Aerial-2023-RGB&styles=&crs=EPSG:3857&bbox={x + j * q},{y - (i + 1) * q},{x + (j + 1) * q},{y - i * q}&width={px}&height={px}&format=image/jpeg'], check=True)
    with cf.ThreadPoolExecutor(3) as ex: list(ex.map(get, [(i, j) for i in range(n) for j in range(n)]))
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', f'{OUT}/quote/{name}/%03d.jpg', '-vf', f'tile={n}x{n}', '-frames:v', '1', '-q:v', '2', p], check=True); print(p, os.path.getsize(p))
FUNES = (46.6433, 11.7135)
wms('funes-largo', *FUNES, 9000, 4); wms('funes-vicino', *FUNES, 1300, 4)
def xyz(name, lat, lon, half, z):
    """Lo stesso quadrato dalle tessere di swisstopo (SWISSIMAGE)."""
    p = f'{OUT}/quote/{name}.jpg'
    if os.path.exists(p): return
    n = 2 ** z; W = 2 * math.pi * R; x, y = merc(lat, lon); k = 1 / math.cos(math.radians(lat)); px = W / n / 256; x0, y0 = (x - half * k + W / 2) / px, (W / 2 - y - half * k) / px; side = 2 * half * k / px; a, b = int(x0 // 256), int(y0 // 256); c, d = int((x0 + side) // 256) - a + 1, int((y0 + side) // 256) - b + 1; os.makedirs(f'{OUT}/quote/{name}', exist_ok=True)
    def get(ij):
        i, j = ij; f = f'{OUT}/quote/{name}/{i * c + j:04d}.jpg'
        if not os.path.exists(f) and subprocess.run(['curl', '-sSf', '--retry', '3', '-m', '60', '-o', f, f'https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.swissimage/default/current/3857/{z}/{a + j}/{b + i}.jpeg']).returncode: subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=white:s=256x256', '-frames:v', '1', f], check=True)
    with cf.ThreadPoolExecutor(6) as ex: list(ex.map(get, [(i, j) for i in range(d) for j in range(c)]))
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', f'{OUT}/quote/{name}/%04d.jpg', '-vf', f'tile={c}x{d},crop={round(side)}:{round(side)}:{round(x0 - a * 256)}:{round(y0 - b * 256)}', '-frames:v', '1', '-q:v', '2', p], check=True); print(p, os.path.getsize(p))
LAVAUX = (46.4880, 6.7300)
xyz('lavaux-largo', *LAVAUX, 26000, 12); xyz('lavaux-vicino', *LAVAUX, 3000, 16)
