/**
 * iConsole+ protocol (skandika, Christopeit, Zipro and other machines of the same maker).
 * Packets: F0, command, client, meter, parameters, sum of all bytes. Every number travels with 1 added,
 * and two-byte numbers are in base 100.
 */
import type { MachineKind, Sample } from './types';

const packet = (...b: number[]) => new Uint8Array([...b, b.reduce((x, y) => (x + y) & 255, 0)]);
export const iconsole = {
  hello: () => packet(0xf0, 0xa0, 1, 1),
  maxLevel: () => packet(0xf0, 0xa1, 1, 1),
  status: () => packet(0xf0, 0xa2, 1, 1),
  mode: () => packet(0xf0, 0xa3, 1, 1, 1),
  params: () => packet(0xf0, 0xa4, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1),
  run: (on: boolean) => packet(0xf0, 0xa5, 1, 1, on ? 2 : 4),
  level: (n: number) => packet(0xf0, 0xa6, 1, 1, Math.round(n) + 1),
};

/** Reassembles packets split across notifications and drops the ones whose checksum is wrong. */
export class IconsoleReader {
  private buf: number[] = [];
  /** Total length of a packet by reply kind. The status ends with a run/stop byte that some consoles leave out. */
  private static LEN: Record<number, number[]> = { 0xb0: [5], 0xb1: [6], 0xb2: [21, 20], 0xb3: [6], 0xb4: [15], 0xb5: [6], 0xb6: [6], 0xb7: [5] };
  push(dv: DataView): number[][] {
    for (let i = 0; i < dv.byteLength; i++) this.buf.push(dv.getUint8(i));
    const out: number[][] = [];
    for (;;) {
      while (this.buf.length && this.buf[0] !== 0xf0) this.buf.shift();
      if (this.buf.length < 2) break;
      const lengths = IconsoleReader.LEN[this.buf[1]];
      if (!lengths) { this.buf.shift(); continue; }
      const n = lengths.find((k) => this.buf.length >= k && this.buf.slice(0, k - 1).reduce((x, y) => (x + y) & 255, 0) === this.buf[k - 1]);
      if (n) out.push(this.buf.splice(0, n)); else if (this.buf.length < lengths[0]) break; else this.buf.shift();
    }
    return out;
  }
}

export function parseStatus(p: number[], kind: MachineKind): Sample | undefined {
  if (p[1] !== 0xb2) return undefined;
  const one = (i: number) => p[4 + i] - 1, two = (i: number) => (p[4 + i] - 1) * 100 + p[5 + i] - 1;
  const hr = two(10), s: Sample = { speedKmh: two(2) / 10, cadence: two(4) * (kind === 'elliptical' ? 2 : 1), kcal: two(8), power: two(12) / 10, resistance: one(14) };
  if (hr > 25 && hr < 250) s.heartRate = hr;
  return s;
}
