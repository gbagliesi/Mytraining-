import type { MachineKind } from '../core/types';
import type { SceneId } from './scenes';
/** Filmed scenes, made by tools/assets/filma.mjs. The road was filmed at this speed, the instructor at these rhythms: the player goes faster or slower from there. */
export const ROAD_KMH = 14, RHYTHM: Record<MachineKind, number> = { bike: 80, elliptical: 120, treadmill: 162, rower: 24 };
/** Only the roads already filmed: the others keep their still picture. */
const FILMED: SceneId[] = ['costa', 'alpi'];
export const roadFilm = (scene: SceneId) => (FILMED.includes(scene) ? `./filmati/${scene}.mp4` : undefined);
/** The instructor is one full turn of the movement on a sheet of pictures (tools/assets/istruttore.py), not a video: many televisions play only one video at a time. */
export const coachSheet = (kind: MachineKind, coach: string) => `./filmati/${coach}-${kind}.webp`;
export const SHEET = { columns: 6, frames: 24, width: 640, height: 400 };
/** Full turns in a second: an elliptical counts two steps a turn, a runner two steps a stride. */
export const turnsPerSecond = (kind: MachineKind, cadence: number) => Math.max(0, cadence) / (kind === 'elliptical' || kind === 'treadmill' ? 120 : 60);
