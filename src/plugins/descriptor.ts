/**
 * Installable machine plugins. A descriptor is data, never code: it says which characteristic to listen to and
 * where each value sits in the packet, so installing one cannot run anything on the device.
 */
import type { MachineKind, Sample, Targets } from '../core/types';
import { MACHINE_KINDS } from '../core/types';
import { type MachinePlugin, NO_CONTROL } from './api';

const TYPES = { u8: 1, s8: 1, u16le: 2, u16be: 2, s16le: 2, s16be: 2, u24le: 3, u32le: 4, u32be: 4 } as const;
type FieldType = keyof typeof TYPES;
const FIELDS = ['speedKmh', 'cadence', 'power', 'distanceM', 'steps', 'heartRate', 'incline', 'resistance', 'kcal'] as const;
const COMMANDS = ['speedKmh', 'incline', 'resistance', 'power'] as const;

export interface FieldSpec { offset: number; type: FieldType; scale?: number; add?: number }
export interface PacketSpec { when?: { offset: number; equals: number }[]; minLength?: number; fields: Partial<Record<(typeof FIELDS)[number], FieldSpec>> }
export interface CommandSpec {
  /** Bytes in hex, with {v} where the value goes: "f0 05 {v}". */
  bytes: string; type: FieldType; scale?: number; min: number; max: number; checksum?: 'sum8' | 'xor8';
}
export interface MachineDescriptor {
  type: 'mytraining.machine'; schema: 1;
  id: string; name: string; version: string; description?: string; kind: MachineKind;
  match: { namePrefix?: string; service: string };
  notify: { service: string; characteristic: string };
  write?: { service: string; characteristic: string };
  init?: string[];
  packets: PacketSpec[];
  commands?: Partial<Record<(typeof COMMANDS)[number], CommandSpec>>;
}

const UUID = /^([0-9a-f]{4}|[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12})$/i;
const HEX = /^([0-9a-f]{2})(\s+[0-9a-f]{2})*$/i;

/** Checks a descriptor and explains, in Italian, the first thing that is wrong. */
export function checkDescriptor(raw: unknown): MachineDescriptor {
  const fail = (m: string): never => { throw new Error(m); };
  const obj = (v: unknown, n: string) => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : fail(`${n}: manca o non è un oggetto.`));
  const text = (v: unknown, n: string, max = 80) => (typeof v === 'string' && v.trim() && v.length <= max ? v : fail(`${n}: serve un testo di massimo ${max} caratteri.`));
  const uuid = (v: unknown, n: string) => (typeof v === 'string' && UUID.test(v) ? v : fail(`${n}: serve un UUID Bluetooth.`));
  const num = (v: unknown, n: string, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? v : fail(`${n}: serve un numero tra ${lo} e ${hi}.`));
  const d = obj(raw, 'Plugin');
  if (d.type !== 'mytraining.machine') fail('Il file non è un plugin per macchine di Mytraining.');
  if (d.schema !== 1) fail('Versione del formato non supportata: serve "schema": 1.');
  const id = text(d.id, 'id', 60);
  if (!/^[a-z0-9]+([.-][a-z0-9]+)+$/.test(id) || id.startsWith('standard.')) fail('id: usa minuscole, numeri e punti, per esempio "marca.modello".');
  const chars = (v: unknown, n: string) => { const o = obj(v, n); return { service: uuid(o.service, `${n}.service`), characteristic: uuid(o.characteristic, `${n}.characteristic`) }; };
  const field = (v: unknown, n: string): FieldSpec => {
    const o = obj(v, n);
    if (!(typeof o.type === 'string' && Object.hasOwn(TYPES, o.type))) fail(`${n}.type: valori ammessi ${Object.keys(TYPES).join(', ')}.`);
    return { offset: num(o.offset, `${n}.offset`, 0, 511), type: o.type as FieldType, scale: o.scale === undefined ? 1 : num(o.scale, `${n}.scale`, -1e6, 1e6), add: o.add === undefined ? 0 : num(o.add, `${n}.add`, -1e6, 1e6) };
  };
  if (!MACHINE_KINDS.includes(d.kind as MachineKind)) fail(`kind: valori ammessi ${MACHINE_KINDS.join(', ')}.`);
  const match = obj(d.match, 'match');
  if (!Array.isArray(d.packets) || !d.packets.length || d.packets.length > 20) fail('packets: serve un elenco con almeno un pacchetto.');
  const packets = (d.packets as unknown[]).map((p, i): PacketSpec => {
    const o = obj(p, `packets[${i}]`), f = obj(o.fields, `packets[${i}].fields`), fields: PacketSpec['fields'] = {};
    for (const k of Object.keys(f)) { if (!(FIELDS as readonly string[]).includes(k)) fail(`packets[${i}]: campo "${k}" sconosciuto.`); fields[k as (typeof FIELDS)[number]] = field(f[k], `packets[${i}].${k}`); }
    if (!Object.keys(fields).length) fail(`packets[${i}]: indica almeno un campo.`);
    const when = o.when === undefined ? [] : (Array.isArray(o.when) ? o.when : fail(`packets[${i}].when: serve un elenco.`)).map((w: unknown, j: number) => { const q = obj(w, `when[${j}]`); return { offset: num(q.offset, 'when.offset', 0, 511), equals: num(q.equals, 'when.equals', 0, 255) }; });
    return { when, minLength: o.minLength === undefined ? 0 : num(o.minLength, 'minLength', 0, 512), fields };
  });
  const init = d.init === undefined ? [] : (Array.isArray(d.init) && d.init.length <= 20 && d.init.every((x) => typeof x === 'string' && HEX.test(x)) ? (d.init as string[]) : fail('init: serve un elenco di byte esadecimali, per esempio "f0 a0 01".'));
  const write = d.write === undefined ? undefined : chars(d.write, 'write');
  const commands: MachineDescriptor['commands'] = {};
  if (d.commands !== undefined) {
    const c = obj(d.commands, 'commands');
    for (const k of Object.keys(c)) {
      if (!(COMMANDS as readonly string[]).includes(k)) fail(`commands: "${k}" sconosciuto.`);
      const o = obj(c[k], `commands.${k}`), bytes = text(o.bytes, `commands.${k}.bytes`, 200);
      if (bytes.split('{v}').length !== 2 || !HEX.test(bytes.replace('{v}', '00').trim())) fail(`commands.${k}.bytes: usa byte esadecimali e un solo {v}.`);
      if (!(typeof o.type === 'string' && Object.hasOwn(TYPES, o.type))) fail(`commands.${k}.type non valido.`);
      if (o.checksum !== undefined && o.checksum !== 'sum8' && o.checksum !== 'xor8') fail(`commands.${k}.checksum: valori ammessi sum8, xor8.`);
      const min = num(o.min, `commands.${k}.min`, -100, 5000), max = num(o.max, `commands.${k}.max`, -100, 5000);
      if (max <= min) fail(`commands.${k}: max deve superare min.`);
      commands[k as (typeof COMMANDS)[number]] = { bytes, type: o.type as FieldType, scale: o.scale === undefined ? 1 : num(o.scale, 'scale', 1e-6, 1e6), min, max, checksum: o.checksum as CommandSpec['checksum'] };
    }
  }
  // The app never moves a treadmill belt, and a file downloaded from somewhere must not either: only the slope is allowed.
  if (d.kind === 'treadmill') {
    if (init.length || Object.keys(commands).some((k) => k !== 'incline')) fail('Per un tapis roulant un plugin può comandare solo la pendenza (incline), senza init.');
    if (write && /^(0000)?2ad9/.test(String(write.characteristic).toLowerCase())) fail('Per un tapis roulant un plugin non può scrivere sul controllo standard della macchina.');
  }
  if ((init.length || Object.keys(commands).length) && !write) fail('write: serve per usare init o commands.');
  return {
    type: 'mytraining.machine', schema: 1, id, name: text(d.name, 'name'), version: text(d.version, 'version', 20),
    description: d.description === undefined ? '' : text(d.description, 'description', 300), kind: d.kind as MachineKind,
    match: { service: uuid(match.service, 'match.service'), namePrefix: match.namePrefix === undefined ? undefined : text(match.namePrefix, 'match.namePrefix', 40) },
    notify: chars(d.notify, 'notify'), write, init, packets, commands,
  };
}

function readField(dv: DataView, f: FieldSpec): number | undefined {
  const o = f.offset;
  if (o + TYPES[f.type] > dv.byteLength) return undefined;
  const raw = {
    u8: () => dv.getUint8(o), s8: () => dv.getInt8(o), u16le: () => dv.getUint16(o, true), u16be: () => dv.getUint16(o), s16le: () => dv.getInt16(o, true),
    s16be: () => dv.getInt16(o), u24le: () => dv.getUint16(o, true) | (dv.getUint8(o + 2) << 16), u32le: () => dv.getUint32(o, true), u32be: () => dv.getUint32(o),
  }[f.type]();
  return Math.round((raw * (f.scale ?? 1) + (f.add ?? 0)) * 1000) / 1000;
}

export function decode(d: MachineDescriptor, dv: DataView): Sample {
  const out: Sample = {};
  for (const p of d.packets) {
    if (dv.byteLength < (p.minLength ?? 0) || !(p.when ?? []).every((w) => w.offset < dv.byteLength && dv.getUint8(w.offset) === w.equals)) continue;
    for (const k of Object.keys(p.fields) as (keyof typeof p.fields)[]) { const v = readField(dv, p.fields[k]!); if (v !== undefined) out[k] = v; }
  }
  return out;
}

const hex = (s: string) => s.trim().split(/\s+/).filter(Boolean).map((b) => parseInt(b, 16));

export function encode(c: CommandSpec, value: number): Uint8Array {
  const v = Math.round(Math.max(c.min, Math.min(c.max, value)) / (c.scale ?? 1)), n = TYPES[c.type];
  const le = Array.from({ length: n }, (_, i) => (v >> (8 * i)) & 255);
  const [a, b] = c.bytes.split('{v}');
  const bytes = [...hex(a), ...(c.type.endsWith('be') ? le.reverse() : le), ...hex(b)];
  if (c.checksum) bytes.push(bytes.reduce((x, y) => (c.checksum === 'xor8' ? x ^ y : (x + y) & 255), 0));
  return new Uint8Array(bytes);
}

export function pluginFrom(d: MachineDescriptor): MachinePlugin {
  return {
    id: d.id, name: d.name, version: d.version, description: d.description ?? '', kinds: [d.kind], builtin: false,
    filters: [{ namePrefix: d.match.namePrefix, services: d.match.namePrefix ? undefined : [d.match.service] }],
    services: [d.match.service, d.notify.service, ...(d.write ? [d.write.service] : [])],
    matches: async (g, kind) => kind === d.kind && (!d.match.namePrefix || g.name.startsWith(d.match.namePrefix)) && g.has(d.notify.service, d.notify.characteristic),
    async open(g, kind, emit) {
      await g.subscribe(d.notify.service, d.notify.characteristic, (dv) => emit(decode(d, dv)));
      for (const b of d.init ?? []) await g.write(d.write!.service, d.write!.characteristic, new Uint8Array(hex(b)));
      const c = d.commands ?? {};
      const send = (k: keyof typeof c, v: number) => g.write(d.write!.service, d.write!.characteristic, encode(c[k]!, v));
      let sent = '';
      return {
        kind, capabilities: { ...NO_CONTROL, incline: !!c.incline, resistance: !!c.resistance, power: !!c.power },
        async apply(t: Targets) {
          const key = JSON.stringify(t);
          if (key === sent) return;
          if (c.power && t.power !== undefined) await send('power', t.power);
          else if (c.resistance && t.resistance !== undefined) { const v = c.resistance.min + (c.resistance.max - c.resistance.min) * t.resistance; await send('resistance', v); if (!d.packets.some((p) => p.fields.resistance)) emit({ resistance: Math.round(v * 10) / 10 }); }
          if (c.incline && t.incline !== undefined) await send('incline', t.incline);
          sent = key;
        },
        async start() { /* nothing to prepare */ },
        close() { /* no background work */ },
        async release() { sent = ''; if (c.incline) await send('incline', 0); },
      };
    },
  };
}
