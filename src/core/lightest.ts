import type { Sample, Targets } from './types';

const round5 = (v: number) => Math.round(v / 5) * 5;

/**
 * The lightest load of a machine whose knob is turned by hand. Some cheap bikes read 80 W with the knob all the way down, so a goal of 40 W
 * at the same rhythm cannot be reached. This learns that load while the person rides, and raises every goal of the programme by the same watts.
 * Watts are taken as proportional to the rhythm: a real bike of this kind (Sport01, December 2026) sends 1.23 W for each turn a minute, whatever the rhythm.
 * It cannot see the knob: it takes for the minimum what is left after asking for less, and gives way as soon as it sees less.
 */
export class LightestLoad {
  private over = 0; private under = 0; private watts = 0; private seconds = 0; private asked = false;
  constructor(public k = 0) {}
  at(cadence: number) { return this.k * cadence; }
  /** Watts to add to every goal, so that even the easiest block can be reached. */
  lift(blocks: Targets[]) { return this.k ? Math.max(0, ...blocks.map((b) => (b.power && b.cadence ? round5(this.at(b.cadence)) - b.power : 0))) : 0; }
  /** `ask`: time to say that less resistance is wanted. `learned`: the goals have just moved. */
  push(dt: number, s: Sample, goal: Targets): 'ask' | 'learned' | undefined {
    const c = s.cadence ?? 0, w = s.power ?? 0; if (!goal.power || !goal.cadence || !w || Math.abs(c / goal.cadence - 1) > 0.12) { this.over = Math.max(0, this.over - dt); this.under = 0; return undefined; }
    const now = w / c;
    if (this.k && now < this.k * 0.9) { this.under += dt; if (this.under > 8) { this.under = 0; this.k = now; return 'learned'; } return undefined; }
    this.under = 0;
    if (w <= goal.power * 1.09) { this.over = Math.max(0, this.over - dt); if (!this.over) this.asked = false; return undefined; }
    this.over += dt;
    if (!this.asked && this.over >= 10) { this.asked = true; this.watts = this.seconds = 0; return 'ask'; }
    if (!this.asked) return undefined;
    // What counts is the load kept after the request, not the one before it.
    if (this.over > 20) { this.watts += now * dt; this.seconds += dt; }
    if (this.over < 35 || !this.seconds) return undefined;
    this.k = this.watts / this.seconds; this.over = 0; this.asked = false; return 'learned';
  }
}
