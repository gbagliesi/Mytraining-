import { Vector3 } from 'three';
import type { OutdoorDef } from './scenes';
import type { Tour } from '../core/tour';
import { fbm, mix, smooth } from './noise';

const N = 4096;
/** A closed circuit in polar coordinates, sampled by distance. Shared by the road, the riders and the scenery. */
export class Route {
  readonly length: number;
  private cum = new Float64Array(N + 1);
  constructor(readonly def: OutdoorDef, readonly offset: (a: number) => number = () => 0, readonly onWater = false) {
    let px = 0, pz = 0, s = 0;
    for (let i = 0; i <= N; i++) { const a = (i / N) * Math.PI * 2, r = def.radius(a) + offset(a), x = Math.cos(a) * r, z = Math.sin(a) * r; if (i) s += Math.hypot(x - px, z - pz); this.cum[i] = s; px = x; pz = z; }
    this.length = s;
  }
  angle(s: number) {
    s = ((s % this.length) + this.length) % this.length;
    let lo = 0, hi = N; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (this.cum[m] <= s) lo = m; else hi = m; }
    return ((lo + (s - this.cum[lo]) / (this.cum[hi] - this.cum[lo])) / N) * Math.PI * 2;
  }
  /** Position at distance `s`, `side` metres to the right of travel. */
  at(s: number, side = 0, out = new Vector3()) {
    const a = this.angle(s), e = 0.0015, r = (q: number) => this.def.radius(q) + this.offset(q);
    const x = Math.cos(a) * r(a), z = Math.sin(a) * r(a), x2 = Math.cos(a + e) * r(a + e), z2 = Math.sin(a + e) * r(a + e), l = Math.hypot(x2 - x, z2 - z);
    // Travel follows growing angle; its right-hand side is (−dz, dx).
    out.set(x - ((z2 - z) / l) * side, 0, z + ((x2 - x) / l) * side);
    out.y = this.onWater ? 0 : this.def.roadHeight(a) + 0.045;
    return out;
  }
  /** The whole circuit for the map: seen from above, and its heights. */
  tour(steps = 160): Tour {
    const p = Array.from({ length: steps + 1 }, (_, i) => this.at((i / steps) * this.length - (i === steps ? 1e-6 : 0)));
    return { metres: this.length, loop: true, plan: p.map(({ x, z }) => ({ x, z })), profile: this.onWater ? [] : p.map(({ y }, i) => ({ d: (i / steps) * this.length, e: y })) };
  }
  heading(s: number) { const a = this.at(s - 0.6), b = this.at(s + 0.6); return Math.atan2(b.x - a.x, b.z - a.z); }
  pitch(s: number) { const a = this.at(s - 1.5), b = this.at(s + 1.5); return Math.atan2(b.y - a.y, Math.hypot(b.x - a.x, b.z - a.z)); }
}

/** Ground height with the road bed cut into it. */
export function heightAt(def: OutdoorDef, x: number, z: number) {
  const r = Math.hypot(x, z), a = Math.atan2(z, x);
  return heightPolar(def, r, a, x, z);
}
export function heightPolar(def: OutdoorDef, r: number, a: number, x: number, z: number) {
  const d = Math.abs(r - def.radius(a)), g = def.ground(r, a, x, z);
  const bank = smooth(def.roadHalf + 1.3, def.roadHalf + 26, d);
  if (bank >= 1) return g;
  const bed = def.roadHeight(a) + (d > def.roadHalf ? 0.16 * fbm(x / 3.1, z / 3.1, 2) * smooth(def.roadHalf, def.roadHalf + 2, d) - 0.05 * smooth(def.roadHalf, def.roadHalf + 1, d) : -0.05);
  return mix(bed, g, bank);
}
