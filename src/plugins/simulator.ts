import { speedFromPower, stepCadence, threshold, maxHeartRate } from '../core/body';
import type { MachineKind, Profile, Sample, Targets } from '../core/types';

/** A believable athlete on a virtual machine: follows the targets with some lag and noise. Used without hardware. */
export class Simulator {
  private speed = 0; private cadence = 0; private power = 0; private hr = 72; private distance = 0; private steps = 0; private clock = 0;
  constructor(readonly kind: MachineKind, private profile: Profile) {}
  /** `drive` 0..1.4 is how hard the person pushes relative to the target. */
  step(dt: number, t: Targets, drive: number, moving: boolean): Sample {
    this.clock += dt;
    const wob = Math.sin(this.clock * 0.31) * 0.02 + Math.sin(this.clock * 0.117 + 1) * 0.02 + (Math.random() - 0.5) * 0.02;
    const k = this.kind, th = threshold(k, this.profile), on = moving ? drive * (1 + wob) : 0;
    const ease = (from: number, to: number, tau: number) => from + (to - from) * (1 - Math.exp(-dt / tau));
    let effort: number;
    if (k === 'treadmill') {
      this.speed = ease(this.speed, (t.speedKmh ?? th.speedKmh * 0.6) * on, 3);
      this.cadence = stepCadence(this.speed, this.profile.heightCm);
      effort = (this.speed / th.speedKmh) * (1 + (t.incline ?? 0) * 0.055);
    } else {
      this.power = ease(this.power, (t.power ?? th.power * 0.6) * on, 2.2);
      this.cadence = ease(this.cadence, moving ? (t.cadence ?? th.cadence) * (0.55 + 0.45 * drive) * (1 + wob * 0.6) : 0, 1.6);
      const v = k === 'bike' ? speedFromPower(this.power, t.incline ?? 0, this.profile.weightKg)
        : k === 'rower' ? 3.6 * Math.cbrt(this.power / 2.8) // Concept2 pace formula
        : (this.cadence * 0.72 * 60) / 1000;
      this.speed = ease(this.speed, moving || this.speed > 1 ? v : 0, k === 'bike' ? 4 : 2);
      effort = this.power / th.power;
    }
    this.hr = ease(this.hr, moving ? Math.min(maxHeartRate(this.profile), 62 + (maxHeartRate(this.profile) - 62) * (0.3 + 0.53 * effort)) : 80, 28);
    this.distance += (this.speed / 3.6) * dt;
    this.steps += (this.cadence / 60) * dt;
    return {
      speedKmh: round(this.speed, 1), cadence: Math.round(this.cadence), heartRate: Math.round(this.hr), distanceM: this.distance, steps: Math.floor(this.steps),
      ...(k === 'treadmill' ? { incline: t.incline ?? 0 } : { power: Math.round(this.power) }),
    };
  }
}
const round = (v: number, d: number) => Math.round(v * 10 ** d) / 10 ** d;
