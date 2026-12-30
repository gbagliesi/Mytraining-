import type { MachineKind } from '../core/types';
import type { SceneId } from './scenes';
/** Filmed scenes for televisions, made by tools/assets/filma.mjs. The road was filmed at this speed, the instructor at these rhythms: the player goes faster or slower from there. */
export const ROAD_KMH = 14, RHYTHM: Record<MachineKind, number> = { bike: 80, elliptical: 120, treadmill: 162, rower: 24 };
export const roadFilm = (scene: SceneId) => (scene === 'studio' ? undefined : `./filmati/${scene}.mp4`);
export const coachFilm = (kind: MachineKind, coach: string) => `./filmati/${coach}-${kind}.mp4`;
