"""Scarica da Poly Haven (licenza CC0) modelli, materiali e cieli per i filmati: python scarica.py <cartella>. Riprende da dove era rimasto."""
import json, os, subprocess, sys, concurrent.futures as cf
OUT = sys.argv[1]
MODELS = {'island_tree_01': '2k', 'island_tree_02': '2k', 'island_tree_03': '2k', 'tree_small_02': '2k', 'searsia_burchellii': '2k', 'searsia_lucida': '2k', 'shrub_01': '2k', 'shrub_03': '2k', 'wild_rooibos_bush': '2k',
          'grass_medium_01': '2k', 'grass_medium_02': '2k', 'grass_bermuda_01': '2k', 'dandelion_01': '1k', 'coast_land_rocks_02': '2k', 'namaqualand_boulder_02': '2k', 'namaqualand_boulder_05': '2k', 'rock_07': '2k',
          'fir_sapling_medium': '1k', 'fir_sapling': '1k', 'fir_tree_01': '1k', 'celandine_01': '1k', 'periwinkle_plant': '1k'}
TEXTURES = {'asphalt_02': '4k', 'clean_asphalt': '4k', 'red_laterite_soil_stones': '2k', 'coast_sand_rocks_02': '4k', 'aerial_grass_rock': '4k', 'medieval_blocks_05': '4k', 'rock_face_03': '4k', 'aerial_rocks_02': '4k',
            'white_rough_plaster': '2k', 'weathered_brown_planks': '2k', 'dark_wooden_planks': '2k', 'roof_slates_02': '2k', 'grey_roof_tiles_02': '2k', 'clay_roof_tiles_02': '2k', 'stacked_stone_wall': '2k', 'cobblestone_floor_04': '2k', 'leafy_grass': '2k', 'sparse_grass': '2k', 'forrest_ground_01': '2k', 'rock_face': '4k'}
SKIES = {'kloofendal_48d_partly_cloudy_puresky': '8k'}
def get(url, path, size=None):
    if os.path.exists(path) and (size is None or os.path.getsize(path) == size): return
    os.makedirs(os.path.dirname(path), exist_ok=True)
    subprocess.run(['curl', '-sSf', '--retry', '4', '-o', path + '.x', url], check=True); os.replace(path + '.x', path)
def safe(rel):
    p = os.path.normpath(rel); assert not os.path.isabs(p) and not p.startswith('..'), rel; return p
jobs = []
def info(a):
    p = f'{OUT}/elenchi/{a}.json'; get(f'https://api.polyhaven.com/files/{a}', p); return json.load(open(p))
for a, res in MODELS.items():
    b = info(a)['blend'][res]['blend']; jobs.append((b['url'], f'{OUT}/{a}/{a}.blend', b['size']))
    for rel, x in b.get('include', {}).items(): jobs.append((x['url'], f'{OUT}/{a}/{safe(rel)}', x['size']))
for a, res in TEXTURES.items():
    j = info(a)
    for k, n in (('Diffuse', 'diff'), ('nor_gl', 'nor'), ('Rough', 'rough'), ('Displacement', 'disp')):
        if k in j: x = j[k][res]['jpg']; jobs.append((x['url'], f'{OUT}/{a}/{n}.jpg', x['size']))
for a, res in SKIES.items(): x = info(a)['hdri'][res]['hdr']; jobs.append((x['url'], f'{OUT}/{a}/{a}.hdr', x['size']))
with cf.ThreadPoolExecutor(8) as ex: list(ex.map(lambda j: get(*j), jobs))
print(len(jobs), 'file,', round(sum(j[2] for j in jobs) / 1e6), 'MB')
