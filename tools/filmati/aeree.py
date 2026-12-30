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
