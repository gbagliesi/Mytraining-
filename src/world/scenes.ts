import { clamp, fbm, mix, noise2, ridged, smooth } from './noise';

/** Scenes that also exist in 3D. The others are only films. */
export type LiveScene = 'costa' | 'alpi';
export type SceneId = LiveScene | 'studio' | 'sardegna' | 'dolomiti' | 'lemano';
export type Species = 'pineA' | 'pineB' | 'aspen' | 'oak' | 'cypress' | 'umbrella' | 'olive' | 'bush';

export const SCENES: { id: SceneId; name: string; place: string; blurb: string }[] = [
  { id: 'costa', name: 'Costa', place: 'Isola mediterranea, cielo di mare', blurb: 'Una strada litoranea tra pini, ulivi e mare aperto.' },
  { id: 'alpi', name: 'Lago alpino', place: 'Conca dolomitica, mattina d\'autunno', blurb: 'L\'anello del lago, tra larici dorati e pareti di roccia.' },
  { id: 'sardegna', name: 'Sardegna', place: 'Filmato, strada sul mare con Tavolara', blurb: 'Graniti rosati, macchia e acqua turchese.' },
  { id: 'dolomiti', name: 'Dolomiti', place: 'Filmato, paesini sotto le Odle', blurb: 'Prati, masi e campanili in Val di Funes.' },
  { id: 'lemano', name: 'Lago Lemano', place: 'Filmato, vigneti verso Montreux', blurb: 'Terrazze di vite, il lago e le Alpi di fronte.' },
  { id: 'studio', name: 'Studio', place: 'Sala indoor, luci basse', blurb: 'Tu, l\'istruttore e la macchina. Nessuna distrazione.' },
];

export const isLive = (s: SceneId): s is LiveScene => s === 'costa' || s === 'alpi';

export interface OutdoorDef {
  id: LiveScene;
  /** Route radius around the scene's centre, by angle. The road, the terrain and the water all use these polar coordinates. */
  radius(a: number): number;
  roadHeight(a: number): number;
  ground(r: number, a: number, x: number, z: number): number;
  /** Rowing circuit, as an offset from the road. */
  rowOffset(a: number): number;
  roadHalf: number;
  /** Radial extent of the terrain mesh, inwards and outwards from the road. */
  inner: number; outer: number;
  waterSide: 1 | -1;
  sun: { azimuth: number; elevation: number; color: number; intensity: number };
  /** Colour of the light coming back from the land. */
  soil: number;
  fog: number;
  env: number;
  exposure: number;
  trees: { count: number; spread: number; pick(n: number, h: number, d: number): Species | undefined; density(x: number, z: number, h: number, d: number): number };
  grass: { colors: number[]; density: number; height: number };
  terrain: { grassTint: number; dry: number; snow: number; sand: number; rockTint: number; strata: number };
  water: { deep: number; shallow: number; clarity: number; waves: number };
}

const wave = (a: number, t: [number, number, number][]) => t.reduce((s, [k, amp, ph]) => s + amp * Math.sin(k * a + ph), 0);

const costa: OutdoorDef = {
  id: 'costa',
  radius: (a) => 780 + wave(a, [[2, 95, 0.4], [3, 62, 2.1], [5, 34, 4.4], [8, 15, 1.2], [13, 6.5, 0.3]]),
  roadHeight: (a) => 19 + wave(a, [[2, 9, 1], [3, 5, 3.3], [5, 2.4, 0.2]]),
  ground(r, a, x, z) {
    const road = this.radius(a), rh = this.roadHeight(a);
    const shore = road + 46 + 34 * noise2(Math.cos(a) * 5.1 + 3, Math.sin(a) * 5.1) + 9 * noise2(Math.cos(a) * 31, Math.sin(a) * 31 + 7);
    const toSea = shore - r; // > 0 on land
    const cliff = smooth(-0.25, 0.3, noise2(Math.cos(a) * 3.3 - 8, Math.sin(a) * 3.3));
    if (toSea < 0) return -0.9 * smooth(0, 9, -toSea) - Math.min(26, -toSea * mix(0.075, 0.24, cliff)) + 0.8 * fbm(x / 23, z / 23, 3);
    const rough = fbm(x / 34, z / 34, 4);
    const beach = 0.15 + toSea * 0.055 + Math.pow(toSea / 46, 2.4) * rh * 0.8;
    const bluff = rh * (1 - Math.pow(1 - clamp(toSea / 46), 3.2)) + rough * 3.4 * smooth(0, 14, toSea);
    let h = mix(Math.min(beach, rh), bluff, cliff);
    const inland = Math.max(0, road - r);
    const hill = smooth(20, 560, inland);
    h += hill * (150 + 80 * fbm(x / 260, z / 260, 3)) * (0.55 + 0.75 * ridged(x / 330 + 5, z / 330, 4)) + smooth(4, 60, inland) * (rough * 5 + 5);
    return h;
  },
  rowOffset: (a) => 158 + 16 * Math.sin(3 * a),
  roadHalf: 3.3, inner: 740, outer: 1900, waterSide: 1,
  sun: { azimuth: 2.2, elevation: 0.838, color: 0xffdfb4, intensity: 6.2 },
  soil: 0xa39a80,
  fog: 0.00024, env: 0.8, exposure: 1.32,
  trees: {
    count: 7600, spread: 520,
    density: (x, z, h, d) => (h < 3.2 ? 0 : smooth(-0.35, 0.45, fbm(x / 95, z / 95, 3)) * (d < 60 ? 0.75 : 1)),
    pick: (n, h, d) => (h < 5 ? (n < 0.5 ? 'bush' : undefined) : n < 0.24 ? 'umbrella' : n < 0.42 ? 'olive' : n < 0.52 && d > 8 ? 'cypress' : n < 0.62 ? 'oak' : 'bush'),
  },
  grass: { colors: [0xb9a868, 0x9c9a55, 0x7f8c48, 0xc8b67c], density: 1.15, height: 0.5 },
  terrain: { grassTint: 0xb9c184, dry: 0.4, snow: 1e5, sand: 2.6, rockTint: 0xe9d8bd, strata: 0.25 },
  water: { deep: 0x0b3d5c, shallow: 0x3fb7b4, clarity: 5.5, waves: 1 },
};

const alpi: OutdoorDef = {
  id: 'alpi',
  radius: (a) => 640 + wave(a, [[2, 78, 1.7], [3, 40, 0.4], [5, 24, 2.9], [7, 13, 5], [12, 6, 1]]),
  roadHeight: (a) => 15 + wave(a, [[1, 6, 0.4], [2, 5, 2.2], [4, 2, 1.1]]),
  ground(r, a, x, z) {
    const road = this.radius(a), rh = this.roadHeight(a);
    const shore = road - 74 - 38 * noise2(Math.cos(a) * 4.3, Math.sin(a) * 4.3 + 4) - 8 * noise2(Math.cos(a) * 27, Math.sin(a) * 27);
    const rough = fbm(x / 40, z / 40, 4);
    if (r < shore) return -0.5 * smooth(0, 6, shore - r) - Math.min(30, (shore - r) * 0.13) + 0.5 * rough * smooth(0, 20, shore - r);
    if (r < road) { const t = (r - shore) / (road - shore); return 0.1 + rh * Math.pow(t, 1.5) + rough * 2.2 * smooth(0, 0.4, t) * smooth(0, 0.3, 1 - t); }
    const out = r - road;
    const meadow = out * 0.075 + rough * 5 * smooth(4, 70, out) + 7 * fbm(x / 130, z / 130, 3) * smooth(20, 160, out);
    // Warped ridges, sharpened near the top, give the Dolomites' walls above softer wooded slopes.
    const wx = x + 130 * fbm(x / 420, z / 420, 3), wz = z + 130 * fbm(x / 420 + 40, z / 420, 3);
    const ridge = ridged(wx / 1150 + 2.3, wz / 1150 + 7.1, 6);
    const rise = smooth(110, 1500, out);
    let mountain = rise * (240 + 1050 * Math.pow(ridge, 1.35));
    const wall = smooth(330, 480, mountain) * 190 + smooth(640, 760, mountain) * 150;
    mountain += wall * (0.55 + 0.45 * noise2(wx / 160, wz / 160));
    return rh + meadow + mountain + rise * 26 * fbm(x / 55, z / 55, 3) - smooth(2300, 3600, out) * 400;
  },
  rowOffset: (a) => -(210 + 22 * Math.sin(2 * a + 1)),
  roadHalf: 2.8, inner: 600, outer: 3700, waterSide: -1,
  sun: { azimuth: 0.95, elevation: 0.586, color: 0xfff0dc, intensity: 6.2 },
  soil: 0x6f7a62,
  fog: 0.00015, env: 0.8, exposure: 1.25,
  trees: {
    count: 11000, spread: 1250,
    density: (x, z, h, d) => (h < 1.6 || h > 430 ? 0 : smooth(-0.12, 0.3, fbm(x / 120 + 9, z / 120, 3) + smooth(70, 330, d) * 0.42)),
    pick: (n, h) => (n < 0.34 ? 'pineA' : n < 0.66 ? 'pineB' : n < 0.86 && h < 210 ? 'aspen' : h < 60 ? 'bush' : 'pineA'),
  },
  grass: { colors: [0x7f9440, 0x92a04a, 0x6c8637, 0xa89f55], density: 1, height: 0.46 },
  terrain: { grassTint: 0xb6cf7a, dry: 0.16, snow: 560, sand: 0.9, rockTint: 0xf0e4d6, strata: 0.75 },
  water: { deep: 0x0d3f45, shallow: 0x3c9c86, clarity: 6.5, waves: 0.28 },
};

export const OUTDOOR: Record<LiveScene, OutdoorDef> = { costa, alpi };
