import type { MachineKind } from '../core/types';
import { SCENES, type SceneId } from './scenes';
/** Filmed scenes, made by tools/assets/filma.mjs. The road was filmed at this speed, the instructor at these rhythms: the player goes faster or slower from there. */
export const ROAD_KMH = 14, RHYTHM: Record<MachineKind, number> = { bike: 80, elliptical: 120, treadmill: 162, rower: 24 };
/** The roads already filmed. The 3D scenes not listed keep their still picture; the film-only ones stay hidden until their film is here. */
const FILMED: SceneId[] = ['costa', 'alpi'];
/** What the athlete can choose. */
export const PLACES = SCENES.filter((s) => s.id === 'studio' || FILMED.includes(s.id));
export const roadFilm = (scene: SceneId) => (FILMED.includes(scene) ? `./filmati/${scene}.mp4` : undefined);
/** The instructor is one full turn of the movement on four sheets of pictures (tools/filmati/istruttori.sh), not a video: many televisions play only one video at a time, and none takes pictures wider than 4096. */
export const SHEET = { columns: 3, each: 6, frames: 24 };
export const coachSheets = (kind: MachineKind, coach: string, small: boolean) => ({ width: small ? 960 : 1280, height: small ? 600 : 800, urls: [0, 1, 2, 3].map((i) => `./filmati/${coach}-${kind}${small ? '-tv' : ''}-${i}.webp`) });
/** Full turns in a second: an elliptical counts two steps a turn, a runner two steps a stride. */
export const turnsPerSecond = (kind: MachineKind, cadence: number) => Math.max(0, cadence) / (kind === 'elliptical' || kind === 'treadmill' ? 120 : 60);
