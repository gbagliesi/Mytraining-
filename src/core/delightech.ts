/**
 * Consoles named HT followed by nine or ten digits (skandika Ares, Morpheus, Wiri), made by Delightech.
 * They answer only when polled: twelve bytes with the readings, or five with the resistance level.
 * There are two generations. In the older one (the Ares of 2017, read from a real machine) the pages are 0x20 and 0x30
 * instead of 0x00 and 0x10, there are no watts, and the level comes back garbled in six bytes: it is not read.
 * Numbers are packed decimals (0x45 means 45), two digits per byte. The layout was checked against qdomyos-zwift.
 */
import type { MachineKind, Sample } from './types';

const packet = (...b: number[]) => new Uint8Array([...b, b.reduce((x, y) => (x + y) & 255, 0)]);
export const DELIGHTECH_NAME = /^(HT\d{9,10}|BFCP)/i;
export const delightech = {
  hello: () => packet(0x40, 0x00, 0x9a, 0x24),
  /** Every request for data also carries the resistance level that the machine should hold. */
  poll: (level: number) => packet(0x20, 0x01, Math.round(level), 0x00),
};

export type DelightechReply = { level: number } | { sample: Sample };
export function parseDelightech(dv: DataView, kind: MachineKind): DelightechReply | undefined {
  const b = (i: number) => dv.getUint8(i);
  if (dv.byteLength === 5) return b(2) >= 1 && b(2) <= 32 ? { level: b(2) } : undefined;
  if (dv.byteLength !== 12 || b(1) & 0xcf) return undefined;
  const older = b(1) >= 0x20;
  if (older) { let sum = 0; for (let i = 0; i < 11; i++) sum += b(i); if ((sum & 255) !== b(11)) return undefined; }
  const two = (i: number) => (b(i) >> 4) * 10 + (b(i) & 15), four = (i: number) => two(i) * 100 + two(i + 1);
  const s: Sample = { kcal: four(6), ...(older ? {} : { power: four(9) }) };
  if (!(b(1) & 0x10)) s.speedKmh = four(2) / 10; else s.cadence = four(2) * (kind === 'elliptical' ? 2 : 1); // turns of the pedals, two steps each
  if (b(8) > 25 && b(8) < 250) s.heartRate = b(8);
  return { sample: s };
}
