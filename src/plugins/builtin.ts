import type { Gatt } from '../ble/transport';
import { control, FTMS_CHAR, FTMS_CONTROL, FTMS_FEATURE, FTMS_RANGE, FTMS_SERVICE, parseFeatures, parseFtms } from '../core/ftms';
import { cyclingPowerParser, parseRunning, speedCadenceParser } from '../core/sensors';
import type { MachineKind, Sample, Targets } from '../core/types';
import { MACHINE_KINDS } from '../core/types';
import { delightechPlugin } from './delightech';
import { iconsolePlugin } from './iconsole';
import { type MachineLink, type MachinePlugin, NO_CONTROL } from './api';

interface Range { min: number; max: number; step: number }
async function range(g: Gatt, c: number, scale: number, signed: boolean): Promise<Range | undefined> {
  try {
    const dv = await g.read(FTMS_SERVICE, c);
    const at = (o: number) => (signed ? dv.getInt16(o, true) : dv.getUint16(o, true)) * scale;
    const r = { min: at(0), max: at(2), step: Math.abs(at(4)) || scale };
    return r.max > r.min ? r : undefined;
  } catch { return undefined; }
}
const fit = (v: number, r: Range) => Math.max(r.min, Math.min(r.max, Math.round(v / r.step) * r.step));

class FtmsLink implements MachineLink {
  capabilities = { ...NO_CONTROL };
  private ranges: Partial<Record<keyof typeof FTMS_RANGE, Range>> = {};
  private pending?: { op: number; done: (code: number) => void };
  private sent = '';
  private owned = false;
  /** Commands go one after the other. A pause raises `era`, and whatever was still waiting from before it is dropped. */
  private line: Promise<unknown> = Promise.resolve(); private era = 0;
  /** Level asked for last. Many bikes never report theirs, or always report zero. */
  private level?: number;
  commandAt?: number; private refused = 0;
  readOnly() { this.capabilities = { ...NO_CONTROL }; }
  constructor(private g: Gatt, readonly kind: MachineKind, private emit: (s: Sample) => void) {}
  get levels() { const r = this.ranges.resistance; return this.capabilities.resistance && r?.min === 1 && r.step === 1 ? r.max : undefined; }
  heard(s: Sample) { if (!s.resistance && this.level !== undefined) s.resistance = this.level; this.emit(s); }

  async init() {
    if (!(await this.g.has(FTMS_SERVICE, FTMS_CONTROL))) return;
    try {
      const f = parseFeatures(await this.g.read(FTMS_SERVICE, FTMS_FEATURE));
      if (f.speed) this.ranges.speed = await range(this.g, FTMS_RANGE.speed, 0.01, false);
      if (f.incline) this.ranges.incline = await range(this.g, FTMS_RANGE.incline, 0.1, true);
      if (f.resistance) this.ranges.resistance = await range(this.g, FTMS_RANGE.resistance, 0.1, true);
      if (f.power) this.ranges.power = await range(this.g, FTMS_RANGE.power, 1, true);
      await this.g.subscribe(FTMS_SERVICE, FTMS_CONTROL, (dv) => {
        if (dv.byteLength >= 3 && dv.getUint8(0) === 0x80 && this.pending?.op === dv.getUint8(1)) this.pending.done(dv.getUint8(2));
      });
      this.capabilities = {
        speed: f.speed && !!this.ranges.speed, incline: f.incline && !!this.ranges.incline,
        resistance: f.resistance && !!this.ranges.resistance, power: f.power && !!this.ranges.power,
        simulation: f.simulation && this.kind === 'bike',
      };
    } catch { this.capabilities = { ...NO_CONTROL }; } // Readable but not controllable: still useful.
  }

  private async command(data: Uint8Array): Promise<boolean> {
    const answer = new Promise<number>((res) => {
      const timer = setTimeout(() => res(0), 1500);
      this.pending = { op: data[0], done: (c) => { clearTimeout(timer); res(c); } };
    });
    this.commandAt = performance.now();
    try { await this.g.write(FTMS_SERVICE, FTMS_CONTROL, data); } catch { return false; }
    const code = await answer;
    if (code === 5) this.owned = false; // control not permitted: ask again next time
    return code === 1;
  }

  private next<T>(f: () => Promise<T>): Promise<T> { const p = this.line.then(f, f); this.line = p.catch(() => undefined); return p; }

  /** Rejects when the machine refuses, so that the caller can try again later. */
  apply(t: Targets) {
    const era = this.era;
    return this.next(() => this.drive(t, () => era === this.era)).then(() => { this.refused = 0; }, (e: Error) => { if (++this.refused >= 3) this.readOnly(); throw e; });
  }
  private async drive(t: Targets, current: () => boolean) {
    const c = this.capabilities, key = JSON.stringify(t);
    if (!current() || key === this.sent || !Object.values(c).some(Boolean)) return;
    if (!this.owned) this.owned = await this.command(control.request());
    if (!current()) return;
    if (!this.owned) throw new Error('La macchina non accetta comandi.');
    for (const data of this.commands(t)) { if (!(await this.command(data))) throw new Error('Comando rifiutato.'); if (data[0] === 4) { this.level = data[1] / 10; this.emit({ resistance: this.level }); } if (!current()) return; }
    this.sent = key;
  }
  private commands(t: Targets): Uint8Array[] {
    const c = this.capabilities, incline = () => (c.incline && t.incline !== undefined ? [control.incline(fit(t.incline, this.ranges.incline!))] : []);
    if (this.kind === 'treadmill') {
      // The belt speed is never raised by the app: the person sets it on the machine. Only the slope is driven.
      return incline();
    }
    if (c.power && t.power !== undefined) return [control.power(fit(t.power, this.ranges.power!))];
    if (c.resistance && t.resistance !== undefined) { const r = this.ranges.resistance!; return [control.resistance(fit(r.min + (r.max - r.min) * t.resistance, r)), ...incline()]; }
    if (c.simulation && t.incline !== undefined) return [control.simulation(t.incline)];
    return incline();
  }

  async start() { /* the person starts the machine */ }
  close() { this.era++; }
  release() { this.era++; return this.next(() => this.neutral()); }
  private async neutral() {
    this.sent = '';
    if (!this.owned) return;
    if (this.capabilities.incline) await this.command(control.incline(Math.max(0, this.ranges.incline!.min)));
    if (this.capabilities.simulation) await this.command(control.simulation(0));
    this.owned = false;
  }
}

const ftms: MachinePlugin = {
  id: 'standard.ftms', name: 'Fitness Machine (FTMS)', version: '1.0.0', builtin: true,
  description: 'Lo standard Bluetooth delle macchine cardio. Legge i dati e regola pendenza, resistenza o potenza dove la macchina lo permette.',
  kinds: MACHINE_KINDS, filters: [{ services: [FTMS_SERVICE] }], services: [FTMS_SERVICE],
  matches: (g, kind) => g.has(FTMS_SERVICE, FTMS_CHAR[kind]),
  async open(g, kind, emit) {
    const link = new FtmsLink(g, kind, emit);
    await g.subscribe(FTMS_SERVICE, FTMS_CHAR[kind], (dv) => link.heard(parseFtms(kind, dv)));
    await link.init();
    return link;
  },
};

/** Sensors that only send data. */
function readOnly(p: Omit<MachinePlugin, 'builtin' | 'version' | 'matches' | 'open' | 'services' | 'filters'> & { service: number; char: number; parser: () => (dv: DataView) => Sample }): MachinePlugin {
  const { service, char, parser, ...rest } = p;
  return {
    ...rest, version: '1.0.0', builtin: true, services: [service], filters: [{ services: [service] }],
    matches: (g) => g.has(service, char),
    async open(g, kind, emit) {
      const parse = parser();
      await g.subscribe(service, char, (dv) => emit(parse(dv)));
      return { kind, capabilities: { ...NO_CONTROL }, apply: async () => {}, start: async () => {}, release: async () => {}, close: () => {} };
    },
  };
}

export const BUILTIN: MachinePlugin[] = [
  ftms,
  delightechPlugin,
  iconsolePlugin,
  readOnly({ id: 'standard.potenza', name: 'Misuratore di potenza', description: 'Pedali, guarniture e rulli che trasmettono potenza e cadenza.', kinds: ['bike'], service: 0x1818, char: 0x2a63, parser: cyclingPowerParser }),
  readOnly({ id: 'standard.cadenza', name: 'Sensore velocità e cadenza', description: 'Un sensore economico rende compatibile anche una cyclette senza Bluetooth.', kinds: ['bike', 'elliptical'], service: 0x1816, char: 0x2a5b, parser: speedCadenceParser }),
  readOnly({ id: 'standard.passi', name: 'Sensore di corsa', description: 'Contapassi da scarpa e orologi che trasmettono velocità e passi.', kinds: ['treadmill'], service: 0x1814, char: 0x2a53, parser: () => parseRunning }),
];
