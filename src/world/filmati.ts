import type { MachineKind } from '../core/types';
import type { Tour } from '../core/tour';
import ways from './percorsi.json';
import people from './persone.json';
import { SCENES, type SceneId } from './scenes';
/** Filmed scenes, made by tools/assets/filma.mjs. The road was filmed at this speed, the instructor at these rhythms: the player goes faster or slower from there. */
export const ROAD_KMH = 14, RHYTHM: Record<MachineKind, number> = { bike: 80, elliptical: 120, treadmill: 162, rower: 24 };
/** The roads already filmed. The 3D scenes not listed keep their still picture; the film-only ones stay hidden until their film is here. */
const FILMED: SceneId[] = ['costa', 'alpi', 'sardegna', 'dolomiti', 'lemano'];
/** What the athlete can choose. */
export const PLACES = SCENES.filter((s) => s.id === 'studio' || FILMED.includes(s.id));
/** The scenes whose road is a ring, filmed whole and cut into pieces. */
const RINGS: SceneId[] = [];
export const roadFilm = (scene: SceneId) => (RINGS.includes(scene) ? `./filmati/${scene}/giro.m3u8` : FILMED.includes(scene) ? `./filmati/${scene}.mp4` : undefined);
/** The instructor is one full turn of the movement on four sheets of pictures (tools/filmati/istruttori.sh), not a video: many televisions play only one video at a time, and none takes pictures wider than 4096. */
export const SHEET = { columns: 3, each: 6, frames: 24 };
export const coachSheets = (kind: MachineKind, coach: string, small: boolean) => ({ width: small ? 960 : 1280, height: small ? 600 : 800, urls: [0, 1, 2, 3].map((i) => `./filmati/${coach}-${kind}${small ? '-tv' : ''}-${i}.webp`) });
/** Full turns in a second: an elliptical counts two steps a turn, a runner two steps a stride. */
export const turnsPerSecond = (kind: MachineKind, cadence: number) => Math.max(0, cadence) / (kind === 'elliptical' || kind === 'treadmill' ? 120 : 60);

/** People seen from behind, to stand inside the filmed roads (tools/filmati/persone.sh): one full turn on a 6x4 sheet with a transparent ground and their shadow.
 * `metres` is the width of one picture, `x` and `y` the point where they touch the road, as fractions of it. */
export interface Cutout { metres: number; w: number; h: number; x: number; y: number; url: string; mirrored: boolean }
export const CUTOUT = { columns: 6, rows: 4, frames: 24 };
/** The light the people were drawn under: degrees from straight ahead to the sun, turning left. Mirrored, the same pictures serve a sun on the right. */
const LIGHTS: Record<string, number> = { fronte: 0, obliquo: 60, lato: 125, dietro: 180 };
/** Where the sun stands along the short films, which hardly turn. A ring says it moment by moment in its track. */
const SUN: Partial<Record<SceneId, number>> = { costa: 0, alpi: 101, sardegna: 156, dolomiti: 229, lemano: 286 };
export const sunOf = (scene: SceneId) => SUN[scene] ?? 125;
const apart = (a: number, b: number) => Math.abs(((((a - b) % 360) + 540) % 360) - 180);
/** The closest light, preferring the one in use: on a bend it must not flicker between two. */
export function lightFor(sun: number, now?: string): string {
  const all = Object.entries(LIGHTS).flatMap(([name, deg]) => (deg % 180 ? [[name, deg], [`${name}*`, 360 - deg]] : [[name, deg]]) as [string, number][]), best = all.reduce((a, b) => (apart(b[1], sun) < apart(a[1], sun) ? b : a)), kept = all.find(([n]) => n === now);
  return kept && apart(kept[1], sun) < apart(best[1], sun) + 8 ? kept[0] : best[0];
}
/** `light` is a name from `lightFor`: a star means mirrored. */
export function cutout(light: string, kind: MachineKind, who: string, small: boolean): Cutout | undefined {
  const key = `${who}-${kind}-${light.replace('*', '')}`, m = (people as Record<string, Omit<Cutout, 'url' | 'mirrored'>>)[key];
  return m && { ...m, url: `./filmati/strada-${key}${small ? '-tv' : ''}.webp`, mirrored: light.endsWith('*') };
}
/** Where the athlete and the instructor fall on the picture, every half second of the film: x and y of each, as fractions (tools/filmati/tracce.py, filma.mjs tracce). */
export interface Track { focal: number; far: [number, number]; every: number; spots: [number, number, number, number][]; /** Seconds of a lap, for a ring; the spots then start again from the first. */ lap?: number; sun?: number[] }
export const trackOf = (scene: SceneId) => `./filmati/${scene}.json`;

/** The road of a scene that exists only as a film, for the map (written by tools/filmati/tracce.py). One lap is one run of the film. */
export function filmedTour(scene: SceneId): Tour | undefined {
  const w = (ways as Record<string, { metres: number; loop?: boolean; plan: number[][]; heights: number[] }>)[scene];
  return w && { metres: w.metres, loop: !!w.loop, plan: w.plan.map(([x, z]) => ({ x, z })), profile: w.heights.map((e, i) => ({ d: (i / (w.heights.length - 1)) * w.metres, e })) };
}
/** A film drifts from the metres counted by the machine, and the map would then show another bend. This is how much faster or slower to run it to get back, gently. */
export function catchUp(metres: number, seconds: number, lap: number) {
  let gap = (metres - (seconds * ROAD_KMH) / 3.6) % lap; if (gap > lap / 2) gap -= lap; else if (gap < -lap / 2) gap += lap;
  return Math.abs(gap) < 6 ? 1 : 1 + Math.max(-0.2, Math.min(0.2, gap / 60));
}
