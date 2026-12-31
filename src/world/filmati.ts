import type { MachineKind } from '../core/types';
import type { Tour } from '../core/tour';
import ways from './percorsi.json';
import people from './persone.json';
import { SCENES, type SceneId } from './scenes';
/** Filmed scenes, made by tools/assets/filma.mjs. The road was filmed at this speed, the instructor at these rhythms: the player goes faster or slower from there. */
export const ROAD_KMH = 14, RHYTHM: Record<MachineKind, number> = { bike: 80, elliptical: 120, treadmill: 162, rower: 24 };
/** The roads already filmed. The 3D scenes not listed keep their still picture; the film-only ones stay hidden until their film is here. */
const FILMED: SceneId[] = ['costa', 'alpi', 'sardegna'];
/** What the athlete can choose. */
export const PLACES = SCENES.filter((s) => s.id === 'studio' || FILMED.includes(s.id));
export const roadFilm = (scene: SceneId) => (FILMED.includes(scene) ? `./filmati/${scene}.mp4` : undefined);
/** The instructor is one full turn of the movement on four sheets of pictures (tools/filmati/istruttori.sh), not a video: many televisions play only one video at a time, and none takes pictures wider than 4096. */
export const SHEET = { columns: 3, each: 6, frames: 24 };
export const coachSheets = (kind: MachineKind, coach: string, small: boolean) => ({ width: small ? 960 : 1280, height: small ? 600 : 800, urls: [0, 1, 2, 3].map((i) => `./filmati/${coach}-${kind}${small ? '-tv' : ''}-${i}.webp`) });
/** Full turns in a second: an elliptical counts two steps a turn, a runner two steps a stride. */
export const turnsPerSecond = (kind: MachineKind, cadence: number) => Math.max(0, cadence) / (kind === 'elliptical' || kind === 'treadmill' ? 120 : 60);

/** People seen from behind, to stand inside the filmed roads (tools/filmati/persone.sh): one full turn on a 6x4 sheet with a transparent ground and their shadow.
 * `metres` is the width of one picture, `x` and `y` the point where they touch the road, as fractions of it. */
export interface Cutout { metres: number; w: number; h: number; x: number; y: number; url: string; mirrored: boolean }
export const CUTOUT = { columns: 6, rows: 4, frames: 24 };
/** Where the sun stands along each filmed road, as seen by who rides it. */
const SUN: Partial<Record<SceneId, 'sinistra' | 'destra' | 'fronte'>> = { costa: 'fronte', alpi: 'sinistra', sardegna: 'sinistra', dolomiti: 'destra', lemano: 'destra' };
export function cutout(scene: SceneId, kind: MachineKind, who: string, small: boolean): Cutout | undefined {
  const all = people as Record<string, Omit<Cutout, 'url' | 'mirrored'>>, name = `${who}-${kind}`, key = `${name}-${SUN[scene] === 'fronte' ? 'fronte' : 'lato'}`, m = all[key];
  return m && { ...m, url: `./filmati/strada-${key}${small ? '-tv' : ''}.webp`, mirrored: SUN[scene] === 'destra' };
}
/** Where the athlete and the instructor fall on the picture, every half second of the film: x and y of each, as fractions (tools/filmati/tracce.py, filma.mjs tracce). */
export interface Track { focal: number; far: [number, number]; every: number; spots: [number, number, number, number][] }
export const trackOf = (scene: SceneId) => `./filmati/${scene}.json`;

/** The road of a scene that exists only as a film, for the map (written by tools/filmati/tracce.py). One lap is one run of the film. */
export function filmedTour(scene: SceneId): Tour | undefined {
  const w = (ways as Record<string, { metres: number; plan: number[][]; heights: number[] }>)[scene];
  return w && { metres: w.metres, loop: false, plan: w.plan.map(([x, z]) => ({ x, z })), profile: w.heights.map((e, i) => ({ d: (i / (w.heights.length - 1)) * w.metres, e })) };
}
/** A film drifts from the metres counted by the machine, and the map would then show another bend. This is how much faster or slower to run it to get back, gently. */
export function catchUp(metres: number, seconds: number, lap: number) {
  let gap = (metres - (seconds * ROAD_KMH) / 3.6) % lap; if (gap > lap / 2) gap -= lap; else if (gap < -lap / 2) gap += lap;
  return Math.abs(gap) < 6 ? 1 : 1 + Math.max(-0.2, Math.min(0.2, gap / 60));
}
