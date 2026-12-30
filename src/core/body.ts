/** Physiology: zones, energy, thresholds, step cadence. Every figure here is an estimate and is labelled so in the UI. */
import type { MachineKind, Profile, Sample } from './types';

export const age = (p: Profile, now = new Date()) => Math.max(10, now.getFullYear() - p.birthYear);
/** Tanaka: 208 − 0.7 × age. */
export const maxHeartRate = (p: Profile) => Math.round(208 - 0.7 * age(p));

export const ZONES = [
  { n: 1, name: 'Riscaldamento', from: 0.5 }, { n: 2, name: 'Fondo', from: 0.6 }, { n: 3, name: 'Aerobica', from: 0.7 },
  { n: 4, name: 'Soglia', from: 0.8 }, { n: 5, name: 'Massima', from: 0.9 },
] as const;
/** 0 below zone 1, else 1..5. */
export function zoneOf(hr: number | undefined, p: Profile): number {
  if (!hr) return 0;
  const f = hr / maxHeartRate(p);
  let z = 0;
  for (const q of ZONES) if (f >= q.from) z = q.n;
  return z;
}

const lerpTable = (x: number, t: [number, number][]) => {
  if (x <= t[0][0]) return t[0][1];
  for (let i = 1; i < t.length; i++) if (x <= t[i][0]) {
    const [x0, y0] = t[i - 1], [x1, y1] = t[i];
    return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
  }
  return t[t.length - 1][1];
};

/** Typical steps per minute at a belt speed, when the machine does not count them. */
export const stepCadence = (kmh: number, heightCm = 174) =>
  kmh < 0.3 ? 0 : lerpTable(kmh, [[0, 40], [2, 65], [3, 82], [4.8, 105], [6.4, 126], [7.5, 146], [9, 160], [12, 168], [16, 180], [22, 192]]) * (1 - (heightCm - 174) * 0.0025);

/** Effort a person at this personal intensity can hold for about an hour. */
export function threshold(kind: MachineKind, p: Profile) {
  const x = (Math.max(1, Math.min(10, p.intensity)) - 1) / 9;
  const mix = (a: number, b: number) => a + (b - a) * x;
  const k = p.sex === 'f' ? 0.88 : 1;
  return {
    power: Math.round(p.weightKg * k * (kind === 'bike' ? mix(1.1, 4.3) : kind === 'rower' ? mix(0.9, 3.4) : mix(0.9, 3.2))),
    speedKmh: Math.round(mix(6, 16.5) * (k === 1 ? 1 : 0.92) * 10) / 10,
    // Beginners turn more slowly: a goal nobody at their level reaches is only discouraging.
    cadence: Math.round({ bike: mix(68, 95), treadmill: 165, elliptical: mix(84, 140), rower: mix(20, 30) }[kind]),
  };
}

/** kcal per minute, from the best evidence available: power, then belt speed and slope, then heart rate. */
export function kcalPerMinute(kind: MachineKind, s: Sample, p: Profile): number {
  const moving = (s.speedKmh ?? 0) > 0.5 || (s.cadence ?? 0) > 5 || (s.power ?? 0) > 5;
  if (kind === 'treadmill' && s.speedKmh !== undefined) {
    if (s.speedKmh < 0.5) return 0;
    const v = (s.speedKmh * 1000) / 60, g = Math.max(0, s.incline ?? 0) / 100;
    const vo2 = s.speedKmh < 7.5 ? 0.1 * v + 1.8 * v * g + 3.5 : 0.2 * v + 0.9 * v * g + 3.5; // ACSM
    return (vo2 * p.weightKg) / 200;
  }
  // Mechanical work at 24% efficiency, plus resting metabolism.
  if (s.power !== undefined && s.power > 0) return (s.power * 60) / 4184 / 0.24 + (p.weightKg * 3.5) / 200;
  if (!moving) return 0;
  if (s.heartRate && s.heartRate > 90) {
    const a = age(p), kj = p.sex === 'm' // Keytel et al.
      ? -55.0969 + 0.6309 * s.heartRate + 0.1988 * p.weightKg + 0.2017 * a
      : -20.4022 + 0.4472 * s.heartRate - 0.1263 * p.weightKg + 0.074 * a;
    return Math.max(1, kj / 4.184);
  }
  const effort = Math.min(1.3, (s.cadence ?? 0) / threshold(kind, p).cadence || 0.5);
  return ((3 + 5 * effort) * 3.5 * p.weightKg) / 200;
}

/** Road speed for a given pedal power and slope, for machines that send power but no speed. */
export function speedFromPower(watts: number, grade: number, massKg: number): number {
  const m = massKg + 9, g = 9.81, f = (v: number) => v * (0.5 * 1.225 * 0.32 * v * v + m * g * (0.005 + grade / 100)) - watts * 0.97;
  let lo = 0, hi = 25;
  for (let i = 0; i < 30; i++) { const mid = (lo + hi) / 2; if (f(mid) > 0) hi = mid; else lo = mid; }
  return lo * 3.6;
}
