import { kcalPerMinute, speedFromPower, stepCadence, zoneOf } from './body';
import type { MachineKind, Profile, Sample } from './types';

/** One stored point every five seconds: enough for charts and TCX, small enough for years of history. */
export interface Point { t: number; v: number; c: number; w: number; h: number; d: number }
export interface SessionRecord {
  id: string;
  startedAt: string;
  kind: MachineKind;
  workoutId?: string;
  title: string;
  scene: string;
  source: string;
  seconds: number;
  distanceM: number;
  climbM: number;
  /** Steps, pedal strokes or rowing strokes, depending on the machine. */
  count: number;
  /** True when no machine counter or cadence was available and steps come from the belt speed. */
  countEstimated: boolean;
  kcal: number;
  avgPower: number; maxPower: number;
  avgHr: number; maxHr: number;
  avgCadence: number;
  avgSpeed: number;
  /** Seconds in zone 0 (below) to 5. */
  zones: number[];
  xp: number;
  /** Share of time spent on target, 0..1. */
  accuracy: number;
  completed: boolean;
  points: Point[];
}

const STEP = 5;

/** Accumulates a workout. Call `tick` with the latest merged sample and the seconds since the last call. */
export class SessionRecorder {
  seconds = 0; distanceM = 0; climbM = 0; count = 0; kcal = 0; xp = 0;
  zones = [0, 0, 0, 0, 0, 0];
  countEstimated = false;
  points: Point[] = [];
  live: Required<Pick<Sample, 'speedKmh' | 'cadence' | 'power'>> & Sample = { speedKmh: 0, cadence: 0, power: 0 };
  private sum = { p: 0, pt: 0, h: 0, ht: 0, c: 0, ct: 0, on: 0, tt: 0 };
  private max = { p: 0, h: 0 };
  private last: Sample = {};
  private nextPoint = 0;

  constructor(readonly kind: MachineKind, readonly profile: Profile) {}

  tick(s: Sample, dt: number, opts: { grade?: number; onTarget?: boolean; effort?: number; assumedCadence?: number } = {}) {
    if (dt <= 0) return;
    const grade = this.kind === 'treadmill' ? s.incline ?? opts.grade ?? 0 : opts.grade ?? 0;
    const speed = s.speedKmh ?? (s.power !== undefined ? speedFromPower(s.power, grade, this.profile.weightKg) : 0);
    let cadence = s.cadence;
    // Without a connected machine the person follows the programme by feel: steps are then an estimate from its rhythm.
    if (cadence === undefined && opts.assumedCadence) { cadence = opts.assumedCadence; this.countEstimated = true; }
    if (cadence === undefined && this.kind === 'treadmill') { cadence = stepCadence(speed, this.profile.heightCm); if (s.steps === undefined && speed > 0.5) this.countEstimated = true; }
    this.live = { ...s, speedKmh: speed, cadence: cadence ?? 0, power: s.power ?? 0 };
    this.seconds += dt;

    const metres = delta(s.distanceM, this.last.distanceM) ?? (speed / 3.6) * dt;
    this.distanceM += metres;
    if (grade > 0) this.climbM += (metres * grade) / 100;
    // A bike has no step counter: one pedal stroke per crank turn.
    this.count += delta(s.steps, this.last.steps) ?? ((cadence ?? 0) / 60) * dt;
    this.kcal += (kcalPerMinute(this.kind, { ...s, speedKmh: speed, cadence, incline: grade }, this.profile) / 60) * dt;
    this.last = { distanceM: s.distanceM ?? this.last.distanceM, steps: s.steps ?? this.last.steps };

    if (s.power !== undefined) { this.sum.p += s.power * dt; this.sum.pt += dt; this.max.p = Math.max(this.max.p, s.power); }
    if (s.heartRate) { this.sum.h += s.heartRate * dt; this.sum.ht += dt; this.max.h = Math.max(this.max.h, s.heartRate); }
    if (cadence) { this.sum.c += cadence * dt; this.sum.ct += dt; }
    const z = zoneOf(s.heartRate, this.profile);
    this.zones[z] += dt;
    if (opts.onTarget !== undefined) { this.sum.tt += dt; if (opts.onTarget) this.sum.on += dt; }
    const working = speed > 0.5 || (cadence ?? 0) > 5;
    // Experience: a minute is worth 10 points, weighted by heart-rate zone or, without a sensor, by the block's effort.
    if (working) this.xp += (dt / 60) * 10 * (s.heartRate ? 0.6 + z * 0.25 : 0.5 + (opts.effort ?? 0.6));

    if (this.seconds >= this.nextPoint) {
      this.nextPoint = this.seconds + STEP;
      this.points.push({ t: Math.round(this.seconds), v: r1(speed), c: Math.round(cadence ?? 0), w: Math.round(s.power ?? 0), h: s.heartRate ?? 0, d: Math.round(this.distanceM) });
    }
  }

  get averages() {
    return {
      power: this.sum.pt ? this.sum.p / this.sum.pt : 0, hr: this.sum.ht ? this.sum.h / this.sum.ht : 0,
      cadence: this.sum.ct ? this.sum.c / this.sum.ct : 0, speed: this.seconds ? (this.distanceM / this.seconds) * 3.6 : 0,
      accuracy: this.sum.tt ? this.sum.on / this.sum.tt : 0,
    };
  }

  finish(meta: Pick<SessionRecord, 'title' | 'scene' | 'source' | 'completed' | 'startedAt'> & { workoutId?: string }): SessionRecord {
    const a = this.averages;
    return {
      ...meta, id: `${Date.parse(meta.startedAt).toString(36)}${Math.random().toString(36).slice(2, 6)}`, kind: this.kind,
      seconds: Math.round(this.seconds), distanceM: Math.round(this.distanceM), climbM: Math.round(this.climbM), count: Math.round(this.count),
      countEstimated: this.countEstimated, kcal: Math.round(this.kcal), avgPower: Math.round(a.power), maxPower: Math.round(this.max.p),
      avgHr: Math.round(a.hr), maxHr: this.max.h, avgCadence: Math.round(a.cadence), avgSpeed: r1(a.speed), zones: this.zones.map(Math.round),
      xp: Math.round(this.xp), accuracy: Math.round(a.accuracy * 100) / 100, points: this.points,
    };
  }
}

const r1 = (v: number) => Math.round(v * 10) / 10;
/** Growth of a cumulative counter. A reset (new value lower) or an implausible jump counts as unknown. */
function delta(now?: number, before?: number) {
  if (now === undefined || before === undefined) return undefined;
  const d = now - before;
  return d >= 0 && d < 400 ? d : 0;
}

/** Garmin TCX, readable by Strava, Garmin Connect and TrainingPeaks. */
export function toTcx(s: SessionRecord): string {
  const t0 = Date.parse(s.startedAt), sport = s.kind === 'bike' ? 'Biking' : s.kind === 'treadmill' ? 'Running' : 'Other';
  const pts = s.points.map((p) => `<Trackpoint><Time>${new Date(t0 + p.t * 1000).toISOString()}</Time><DistanceMeters>${p.d}</DistanceMeters>${p.h ? `<HeartRateBpm><Value>${p.h}</Value></HeartRateBpm>` : ''}${s.kind === 'bike' ? `<Cadence>${Math.min(254, p.c)}</Cadence>` : ''}<Extensions><TPX xmlns="http://www.garmin.com/xmlschemas/ActivityExtension/v2"><Speed>${(p.v / 3.6).toFixed(2)}</Speed>${p.w ? `<Watts>${p.w}</Watts>` : ''}</TPX></Extensions></Trackpoint>`).join('');
  return `<?xml version="1.0" encoding="UTF-8"?><TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2"><Activities><Activity Sport="${sport}"><Id>${s.startedAt}</Id><Lap StartTime="${s.startedAt}"><TotalTimeSeconds>${s.seconds}</TotalTimeSeconds><DistanceMeters>${s.distanceM}</DistanceMeters><Calories>${s.kcal}</Calories>${s.avgHr ? `<AverageHeartRateBpm><Value>${s.avgHr}</Value></AverageHeartRateBpm><MaximumHeartRateBpm><Value>${s.maxHr}</Value></MaximumHeartRateBpm>` : ''}<Intensity>Active</Intensity><TriggerMethod>Manual</TriggerMethod><Track>${pts}</Track></Lap></Activity></Activities></TrainingCenterDatabase>`;
}
