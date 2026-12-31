/**
 * Bluetooth Fitness Machine Service (FTMS 1.0): reading machine data and writing the control point.
 * Pure functions on bytes, so they are tested without a radio.
 */
import type { MachineKind, Sample } from './types';

export const FTMS_SERVICE = 0x1826;
export const FTMS_CHAR: Record<MachineKind, number> = {
  treadmill: 0x2acd, elliptical: 0x2ace, rower: 0x2ad1, bike: 0x2ad2,
};
export const FTMS_FEATURE = 0x2acc;
export const FTMS_CONTROL = 0x2ad9;
export const FTMS_RANGE = { speed: 0x2ad4, incline: 0x2ad5, resistance: 0x2ad6, power: 0x2ad8 } as const;

/** [flag bit, byte length] of every optional field, in transmission order. Used to size a packet. */
const LAYOUT: Record<MachineKind, [bit: number, bytes: number][]> = {
  treadmill: [[1, 2], [2, 3], [3, 4], [4, 4], [5, 1], [6, 1], [7, 5], [8, 1], [9, 1], [10, 2], [11, 2], [12, 4], [13, 3]],
  elliptical: [[1, 2], [2, 3], [3, 4], [4, 2], [5, 4], [6, 4], [7, 2], [8, 2], [9, 2], [10, 5], [11, 1], [12, 1], [13, 2], [14, 2]],
  rower: [[1, 1], [2, 3], [3, 2], [4, 2], [5, 2], [6, 2], [7, 2], [8, 5], [9, 1], [10, 1], [11, 2], [12, 2]],
  bike: [[1, 2], [2, 2], [3, 2], [4, 3], [5, 2], [6, 2], [7, 2], [8, 5], [9, 1], [10, 1], [11, 2], [12, 2]],
};

function expectedLength(kind: MachineKind, flags: number, header: number) {
  // Bit 0 ("More Data") is inverted: when 0, the first mandatory fields are present.
  let n = header + (flags & 1 ? 0 : kind === 'rower' ? 3 : 2);
  for (const [bit, bytes] of LAYOUT[kind]) if (flags & (1 << bit)) n += bytes;
  return n;
}

const u16NA = (v: number) => (v === 0xffff ? undefined : v);
const s16NA = (v: number) => (v === 0x7fff ? undefined : v);
const u8NA = (v: number) => (v === 0xff ? undefined : v);

/** Decodes one machine-data notification. Truncated packets return the fields that did arrive. */
export function parseFtms(kind: MachineKind, dv: DataView): Sample {
  const out: Sample = {};
  if (dv.byteLength < 2) return out;
  const flags = dv.getUint16(0, true);
  let o = 2;
  // Cross-trainer data has a 24-bit flags field, but some machines send 16 bits: trust the packet's length.
  if (kind === 'elliptical' && dv.byteLength >= 3 && expectedLength(kind, flags, 2) !== dv.byteLength) o = 3;

  const has = (bit: number) => (flags & (1 << bit)) !== 0;
  const room = (n: number) => o + n <= dv.byteLength;
  const u8 = () => { if (!room(1)) { o = dv.byteLength; return undefined; } return dv.getUint8(o++); };
  const u16 = () => { if (!room(2)) { o = dv.byteLength; return undefined; } const v = dv.getUint16(o, true); o += 2; return u16NA(v); };
  const s16 = () => { if (!room(2)) { o = dv.byteLength; return undefined; } const v = dv.getInt16(o, true); o += 2; return s16NA(v); };
  const u24 = () => {
    if (!room(3)) { o = dv.byteLength; return undefined; }
    const v = dv.getUint16(o, true) | (dv.getUint8(o + 2) << 16); o += 3; return v === 0xffffff ? undefined : v;
  };
  const scale = (v: number | undefined, k: number) => (v === undefined ? undefined : Math.round(v * k * 1000) / 1000);
  const energy = () => { out.kcal = u16(); u16(); u8(); };
  const heart = () => { const v = u8(); if (v !== undefined && u8NA(v)) out.heartRate = v; };

  if (kind === 'rower') {
    if (!has(0)) { out.cadence = scale(u8(), 0.5); out.steps = u16(); }
    if (has(1)) u8();
    if (has(2)) out.distanceM = u24();
    if (has(3)) { const pace = u16(); if (pace !== undefined) out.speedKmh = pace > 0 ? Math.round((1800 / pace) * 100) / 100 : 0; }
    if (has(4)) u16();
    if (has(5)) out.power = s16();
    if (has(6)) s16();
    if (has(7)) out.resistance = s16();
    if (has(8)) energy();
    if (has(9)) heart();
    return strip(out);
  }

  if (!has(0)) out.speedKmh = scale(u16(), 0.01);
  if (has(1)) u16();

  if (kind === 'bike') {
    if (has(2)) out.cadence = scale(u16(), 0.5);
    if (has(3)) u16();
    if (has(4)) out.distanceM = u24();
    if (has(5)) out.resistance = s16();
    if (has(6)) out.power = s16();
    if (has(7)) s16();
    if (has(8)) energy();
    if (has(9)) heart();
  } else if (kind === 'treadmill') {
    if (has(2)) out.distanceM = u24();
    if (has(3)) { out.incline = scale(s16(), 0.1); s16(); }
    if (has(4)) { u16(); u16(); }
    if (has(5)) u8();
    if (has(6)) u8();
    if (has(7)) energy();
    if (has(8)) heart();
    if (has(9)) u8();
    if (has(10)) u16();
    if (has(11)) u16();
    if (has(12)) { s16(); out.power = s16(); }
    if (has(13)) out.steps = u24();
  } else {
    if (has(2)) out.distanceM = u24();
    if (has(3)) { out.cadence = u16(); u16(); }
    if (has(4)) { const strides = u16(); if (strides !== undefined) out.steps = Math.round(strides * 0.1 * 2); }
    if (has(5)) { u16(); u16(); }
    if (has(6)) { out.incline = scale(s16(), 0.1); s16(); }
    if (has(7)) out.resistance = scale(s16(), 0.1);
    if (has(8)) out.power = s16();
    if (has(9)) s16();
    if (has(10)) energy();
    if (has(11)) heart();
  }
  return strip(out);
}

function strip(s: Sample): Sample {
  // Some bikes put a raw sensor reading (358) where the level should be: no machine has so many levels.
  if (s.resistance !== undefined && (s.resistance > 100 || s.resistance < 0)) delete s.resistance;
  for (const k of Object.keys(s) as (keyof Sample)[]) if (s[k] === undefined) delete s[k];
  return s;
}

/** Fitness Machine Control Point commands. */
export const control = {
  request: () => new Uint8Array([0x00]),
  reset: () => new Uint8Array([0x01]),
  speed: (kmh: number) => withU16(0x02, Math.round(Math.max(0, kmh) * 100)),
  incline: (percent: number) => withS16(0x03, Math.round(percent * 10)),
  /** Resistance level is an unsigned byte in FTMS 1.0, in steps of 0.1. */
  resistance: (level: number) => new Uint8Array([0x04, Math.max(0, Math.min(255, Math.round(level * 10)))]),
  power: (watts: number) => withS16(0x05, Math.round(watts)),
  start: () => new Uint8Array([0x07]),
  stop: () => new Uint8Array([0x08, 0x01]),
  pause: () => new Uint8Array([0x08, 0x02]),
  /** Simulated road for bikes: wind 0, given grade, road tyres, average rider. */
  simulation: (grade: number) => {
    const b = new DataView(new ArrayBuffer(7));
    b.setUint8(0, 0x11); b.setInt16(1, 0, true); b.setInt16(3, Math.round(grade * 100), true);
    b.setUint8(5, 40); b.setUint8(6, 51);
    return new Uint8Array(b.buffer);
  },
};
function withU16(op: number, v: number) { return new Uint8Array([op, v & 255, (v >> 8) & 255]); }
function withS16(op: number, v: number) { return withU16(op, v & 0xffff); }

export interface MachineFeatures { speed: boolean; incline: boolean; resistance: boolean; power: boolean; simulation: boolean }
/** Second 32-bit word of the Fitness Machine Feature characteristic: what can be set. */
export function parseFeatures(dv: DataView): MachineFeatures {
  const t = dv.byteLength >= 8 ? dv.getUint32(4, true) : 0;
  return { speed: !!(t & 1), incline: !!(t & 2), resistance: !!(t & 4), power: !!(t & 8), simulation: !!(t & (1 << 13)) };
}
