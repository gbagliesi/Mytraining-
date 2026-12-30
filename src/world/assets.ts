import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

export type Textures = Record<'grass' | 'dirt' | 'dirtN' | 'rock' | 'rockN' | 'sand' | 'asphalt' | 'asphaltN' | 'waterN' | 'noise' | 'concrete' | 'atlas' | 'view', THREE.Texture>;
const FILES: Record<keyof Textures, [file: string, color: boolean]> = {
  grass: ['grass', true], dirt: ['dirt', true], dirtN: ['dirt_n', false], rock: ['rock', true], rockN: ['rock_n', false], sand: ['sand', true], asphalt: ['asphalt', true],
  asphaltN: ['asphalt_n', false], waterN: ['water_n', false], noise: ['noise', false], concrete: ['concrete', true], atlas: ['trees_atlas', true], view: ['vetrata', true],
};
const base = import.meta.env.BASE_URL;
let textures: Promise<Textures> | undefined;
export function loadTextures(anisotropy: number): Promise<Textures> {
  return (textures ??= (async () => {
    const l = new THREE.TextureLoader();
    const e = await Promise.all((Object.keys(FILES) as (keyof Textures)[]).map(async (k) => {
      const t = await l.loadAsync(`${base}textures/${FILES[k][0]}.webp`);
      if (k === 'view') t.wrapS = THREE.MirroredRepeatWrapping; else if (k !== 'atlas') t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.colorSpace = FILES[k][1] ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = anisotropy;
      return [k, t] as const;
    }));
    return Object.fromEntries(e) as Textures;
  })().catch((e) => { textures = undefined; throw e; }));
}
/** Photographed sky of a scene (see tools/assets/cielo.py). */
const skies = new Map<string, Promise<THREE.Texture>>();
export function loadSky(id: string) {
  let p = skies.get(id);
  if (!p) {
    p = new THREE.TextureLoader().loadAsync(`${base}cieli/${id}.webp`).then((t) => { t.wrapS = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; return t; });
    p.catch(() => skies.delete(id)); skies.set(id, p);
  }
  return p;
}
const models = new Map<string, Promise<{ scene: THREE.Group; animations: THREE.AnimationClip[] }>>();
export function loadModel(name: string) {
  let p = models.get(name);
  if (!p) { p = new GLTFLoader().loadAsync(`${base}models/${name}.glb`); p.catch(() => models.delete(name)); models.set(name, p); }
  return p;
}
