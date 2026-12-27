/** Standard Bluetooth sensors other than FTMS: heart rate, cycling power, speed/cadence, running cadence. */
import type { Sample } from './types';

/** Heart Rate Measurement (0x2A37): Pixel Watch, chest straps, armbands. */
export function parseHeartRate(dv: DataView): number | undefined {
  if (dv.byteLength < 2) return undefined;
  const wide = dv.getUint8(0) & 1;
  const v = wide ? (dv.byteLength >= 3 ? dv.getUint16(1, true) : 0) : dv.getUint8(1);
  return v > 25 && v < 250 ? v : undefined;
}

/** Running Speed and Cadence Measurement (0x2A53). Cadence arrives per leg; samples use total steps. */
export function parseRunning(dv: DataView): Sample {
  if (dv.byteLength < 4) return {};
  return { speedKmh: (dv.getUint16(1, true) / 256) * 3.6, cadence: dv.getUint8(3) * 2 };
}

/** Turns cumulative crank/wheel counters into rpm. Counters and clock are 16 bits and roll over. */
export class RevolutionCounter {
  private last?: { rev: number; time: number; at: number };
  private rpm = 0;
  constructor(private readonly bits: 16 | 32 = 16, private readonly ticksPerSecond = 1024) {}
  push(rev: number, time: number, at = performance.now()): number {
    const p = this.last;
    if (!p) { this.last = { rev, time, at }; return 0; }
    const mod = this.bits === 16 ? 0x10000 : 0x100000000;
    const dRev = (rev - p.rev + mod) % mod;
    const dTime = ((time - p.time + 0x10000) % 0x10000) / this.ticksPerSecond;
    if (dTime > 0 && dRev >= 0) {
      const rpm = (dRev / dTime) * 60;
      if (rpm < 2500) this.rpm = rpm;
      this.last = { rev, time, at };
      return this.rpm;
    }
    // Same event repeated: the next turn is late, so the real rhythm is at most one turn in the time gone by. After 2.5 s it has stopped.
    const wait = (at - p.at) / 1000;
    if (wait > 2.5) this.rpm = 0;
    return Math.min(this.rpm, 60 / Math.max(0.05, wait - 0.3));
  }
}

const WHEEL_M = 2.105;

export function cyclingPowerParser() {
  const crank = new RevolutionCounter();
  return (dv: DataView): Sample => {
    if (dv.byteLength < 4) return {};
    const flags = dv.getUint16(0, true);
    const out: Sample = { power: Math.max(0, dv.getInt16(2, true)) };
    let o = 4;
    if (flags & 1) o += 1;
    if (flags & 4) o += 2;
    if (flags & 16) o += 6;
    if (flags & 32 && dv.byteLength >= o + 4) out.cadence = crank.push(dv.getUint16(o, true), dv.getUint16(o + 2, true));
    return out;
  };
}

export function speedCadenceParser() {
  const wheel = new RevolutionCounter(32), crank = new RevolutionCounter();
  return (dv: DataView): Sample => {
    const out: Sample = {};
    if (dv.byteLength < 1) return out;
    const flags = dv.getUint8(0);
    let o = 1;
    if (flags & 1 && dv.byteLength >= o + 6) {
      out.speedKmh = (wheel.push(dv.getUint32(o, true), dv.getUint16(o + 4, true)) * WHEEL_M * 60) / 1000; o += 6;
    }
    if (flags & 2 && dv.byteLength >= o + 4) out.cadence = crank.push(dv.getUint16(o, true), dv.getUint16(o + 2, true));
    return out;
  };
}
