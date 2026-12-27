import { type BleDevice, type BleTransport, webBluetooth } from '../ble/transport';
import { Diagnosis, KNOWN_SERVICES } from '../ble/diagnosis';
import { FTMS_CHAR, FTMS_SERVICE } from '../core/ftms';
import { parseHeartRate } from '../core/sensors';
import { KIND_LABEL, MACHINE_KINDS, type MachineKind, type Sample } from '../core/types';
import type { MachineLink, MachinePlugin } from './api';
import { BUILTIN } from './builtin';
import { type MachineDescriptor, pluginFrom } from './descriptor';

export type LinkState = 'off' | 'connecting' | 'on' | 'lost';
export interface HubState { machine: LinkState; machineName?: string; pluginName?: string; heart: LinkState; heartName?: string; error?: string }

const HR = { service: 0x180d, char: 0x2a37 };

const MOTION = ['speedKmh', 'cadence', 'power'] as const;

/** Owns the Bluetooth connections and merges every source into one sample. */
export class DeviceHub {
  state: HubState = { machine: 'off', heart: 'off' };
  link?: MachineLink;
  private machine?: BleDevice;
  private heart?: BleDevice;
  private data: Sample = {};
  /** When speed, cadence and power last arrived, and how far apart they usually come. */
  private beat: Partial<Record<(typeof MOTION)[number], { at: number; gap: number }>> = {};
  /** Grows with every new choice of machine: work begun for an earlier one sees it and stops. */
  private turn = 0;
  /** What to do if the machine disconnects now. */
  private gone: () => void = () => {};
  /** The latest attempt to connect a machine, ready to be copied and sent. */
  diagnosis?: Diagnosis;
  private hr?: { bpm: number; at: number };
  private installed: MachinePlugin[] = [];
  constructor(private onState: (s: HubState) => void, private ble: BleTransport = webBluetooth) {}

  get available() { return this.ble.available(); }
  get plugins() { return [...this.installed, ...BUILTIN]; }
  setInstalled(d: MachineDescriptor[]) { this.installed = d.map(pluginFrom); }

  /** Latest merged reading. A value that misses about three deliveries (2 to 4 s) counts as zero, so the world does not run on by itself. */
  sample(): Sample | undefined {
    if (!this.link) return undefined;
    const now = performance.now(), s: Sample = { ...this.data };
    for (const k of MOTION) { const b = this.beat[k]; if (b && now - b.at > Math.max(2000, Math.min(4000, b.gap * 3))) s[k] = 0; }
    const bpm = this.heartRate(); if (bpm) s.heartRate = bpm; // the watch beats the handlebar sensor
    return s;
  }
  private receive(s: Sample) {
    Object.assign(this.data, s); const now = performance.now();
    for (const k of MOTION) if (s[k] !== undefined) { const b = this.beat[k], gap = b ? now - b.at : 1300; this.beat[k] = { at: now, gap: b ? Math.max(gap < 4000 ? gap : 0, b.gap * 0.9) : gap }; }
  }
  heartRate() { return this.hr && performance.now() - this.hr.at < 8000 ? this.hr.bpm : undefined; }

  /** `everything` lists all nearby devices, for machines that do not announce what they are. */
  async connectMachine(kind: MachineKind, everything = false) {
    const usable = this.plugins.filter((p) => p.kinds.includes(kind));
    let device: BleDevice;
    try { device = await this.ble.request(everything ? [] : usable.flatMap((p) => p.filters), [...usable.flatMap((p) => p.services), ...KNOWN_SERVICES.map(([u]) => u)]); }
    catch (e) { this.set({ error: chooserError(e) }); return; }
    // The old connection must be fully closed first: it may be the same machine.
    await this.disconnectMachine();
    const turn = this.turn; this.diagnosis = new Diagnosis(device.name, KIND_LABEL[kind]); this.machine = device; this.set({ machine: 'connecting', machineName: device.name, error: undefined });
    device.onDrop(() => { if (this.machine === device) this.gone(); });
    try { await this.attach(device, kind, usable, turn); }
    catch (e) {
      if (turn !== this.turn) return;
      this.gone = () => {}; device.disconnect(); this.machine = undefined; this.diagnosis?.note(`Errore: ${e instanceof Error ? e.message : e}`);
      this.set({ machine: 'off', error: e instanceof Error && !(e instanceof DOMException) ? e.message : `Collegamento con ${device.name} non riuscito. Avvicinati e riprova.` });
    }
  }
  private async attach(device: BleDevice, kind: MachineKind, usable: MachinePlugin[], turn: number) {
    let dropped = false; this.gone = () => { dropped = true; };
    const raw = await device.connect(), gatt = this.diagnosis!.watch(raw);
    let plugin: MachinePlugin | undefined;
    for (const p of usable) if (await p.matches(gatt, kind)) { plugin = p; break; }
    if (dropped) throw new Error(`${device.name} si è scollegato. Riprova.`);
    if (!plugin) {
      for (const k of MACHINE_KINDS) if (k !== kind && (await raw.has(FTMS_SERVICE, FTMS_CHAR[k]))) throw new Error(`${device.name} risulta di un altro tipo. Scegli ${KIND_LABEL[k]} e riprova.`);
      await this.diagnosis!.scan(raw);
      throw new Error(`L'app non conosce ancora ${device.name}. Tocca Copia diagnosi e inviala: serve per aggiungerlo.`);
    }
    this.diagnosis!.note(`Plugin: ${plugin.name} ${plugin.version}`);
    this.data = {}; this.beat = {};
    const link = await plugin.open(gatt, kind, (s) => { if (turn !== this.turn) return; this.receive(s); });
    if (dropped || turn !== this.turn) { link.close(); throw new Error(`${device.name} si è scollegato. Riprova.`); }
    this.link = link; this.gone = () => void this.recover(device, kind, usable, turn);
    this.set({ machine: 'on', pluginName: plugin.name });
  }
  /** Keeps trying for about five minutes: enough to change a battery without losing the workout. */
  private async recover(device: BleDevice, kind: MachineKind, usable: MachinePlugin[], turn: number) {
    this.gone = () => {}; this.link?.close(); this.link = undefined; this.set({ machine: 'lost' });
    for (const wait of [1, 2, 4, 8, 15, 30, 30, 30, 30, 30, 30, 30, 30]) {
      await new Promise((r) => setTimeout(r, wait * 1000)); if (turn !== this.turn) return;
      try { await this.attach(device, kind, usable, turn); return; } catch { if (turn !== this.turn) return; this.gone = () => {}; device.disconnect(); }
    }
    this.machine = undefined; this.set({ machine: 'off', error: `Collegamento con ${device.name} perso.` });
  }
  async disconnectMachine() {
    const d = this.machine, l = this.link; this.turn++; this.gone = () => {}; this.machine = undefined; this.link = undefined; this.data = {};
    this.set({ machine: 'off', machineName: undefined, pluginName: undefined });
    if (l) { await Promise.race([l.release().catch(() => undefined), new Promise((r) => setTimeout(r, 2500))]); l.close(); }
    d?.disconnect();
  }

  /** Pixel Watch (heart-rate sharing on), chest straps and armbands all use the same service. */
  async connectHeart() {
    let device: BleDevice;
    try { device = await this.ble.request([{ services: [HR.service] }], [HR.service]); } catch (e) { this.set({ error: chooserError(e) }); return; }
    this.disconnectHeart(); this.heart = device;
    this.set({ heart: 'connecting', heartName: device.name, error: undefined });
    let retrying = false;
    const listen = async () => {
      const g = await device.connect();
      await g.subscribe(HR.service, HR.char, (dv) => { if (this.heart !== device) return; const bpm = parseHeartRate(dv); if (bpm) this.hr = { bpm, at: performance.now() }; });
      if (this.heart !== device) { device.disconnect(); return; }
      this.set({ heart: 'on' });
    };
    device.onDrop(async () => {
      if (this.heart !== device || retrying || this.state.heart !== 'on') return;
      retrying = true; this.set({ heart: 'lost' });
      for (const wait of [1, 2, 4, 8, 15, 30, 30, 30, 30, 30, 30]) { await new Promise((r) => setTimeout(r, wait * 1000)); if (this.heart !== device) return; try { await listen(); retrying = false; return; } catch { if (this.heart !== device) return; device.disconnect(); } }
      this.heart = undefined; this.set({ heart: 'off', heartName: undefined, error: 'Battito non più disponibile.' });
    });
    try { await listen(); } catch { if (this.heart !== device) return; device.disconnect(); this.heart = undefined; this.set({ heart: 'off', heartName: undefined, error: 'Il sensore non ha accettato il collegamento. Se è un orologio, guarda se chiede conferma sul suo schermo, poi riprova.' }); }
  }
  disconnectHeart() { const d = this.heart; this.heart = undefined; this.hr = undefined; d?.disconnect(); this.set({ heart: 'off', heartName: undefined }); }

  private set(p: Partial<HubState>) { this.state = { ...this.state, ...p }; this.onState(this.state); }
}

function chooserError(e: unknown) {
  if (e instanceof DOMException && e.name === 'NotFoundError') return undefined; // the person closed the chooser
  if (e instanceof DOMException && e.name === 'SecurityError') return 'Questa pagina non può usare il Bluetooth. Apri l\'app dal suo indirizzo https.';
  return 'Il Bluetooth non risponde. Controlla che sia acceso e che il browser possa usarlo.';
}
