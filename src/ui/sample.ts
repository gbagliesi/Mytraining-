import { SessionRecorder, type SessionRecord } from '../core/session';
import { DEFAULT_PROFILE, type MachineKind } from '../core/types';
import { duration, locate, targetsFor, WORKOUTS } from '../core/workouts';
import { Simulator } from '../plugins/simulator';

/** Example history for the empty statistics page. Shown with a label, never stored. */
export function sample(): SessionRecord[] {
  const kinds: MachineKind[] = ['bike', 'elliptical', 'bike', 'treadmill'], out: SessionRecord[] = [];
  for (let i = 0; i < 26; i++) {
    const kind = kinds[i % 4], w = WORKOUTS[1 + ((i * 5) % 7)], r = new SessionRecorder(kind, DEFAULT_PROFILE), sim = new Simulator(kind, DEFAULT_PROFILE), at = new Date(); at.setDate(at.getDate() - Math.round(i * 2.9)); at.setHours(i % 3 ? 18 : 7, 15 + ((i * 7) % 30), 0, 0);
    for (let t = 0; t < duration(w); t += 5) { const b = locate(w, t)!.block, g = targetsFor(kind, b, DEFAULT_PROFILE); r.tick(sim.step(5, g, 0.94 + (i % 5) * 0.03, true), 5, { grade: b.incline, effort: b.effort, onTarget: (i + t) % 9 > 1 }); }
    out.push({ ...r.finish({ title: w.title, workoutId: w.id, scene: 'Costa', source: 'esempio', completed: true, startedAt: at.toISOString() }), id: `esempio-${i}` });
  }
  return out;
}
