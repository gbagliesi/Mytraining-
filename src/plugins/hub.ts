import { type BleDevice, type BleTransport, webBluetooth } from '../ble/transport';
import { parseHeartRate } from '../core/sensors';
import type { MachineKind, Sample } from '../core/types';
import type { MachineLink, MachinePlugin } from './api';
import { BUILTIN } from './builtin';
import { type MachineDescriptor, pluginFrom } from './descriptor';

export type LinkState = 'off' | 'connecting' | 'on' | 'lost';
export interface HubState { machine: LinkState; machineName?: string; pluginName?: string; heart: LinkState; heartName?: string; error?: string }

const HR = { service: 0x180d, char: 0x2a37 };

/** Owns the Bluetooth connections and merges every source into one sample. */
export class DeviceHub {
  state: HubState = { machine: 'off', heart: 'off' };
  link?: MachineLink;
  private machine?: BleDevice;
  private heart?: BleDevice;
  private data: Sample = {};
  private seen = 0;
  private hr?: { bpm: number; at: number };
  private installed: MachinePlugin[] = [];
  constructor(private onState: (s: HubState) => void, private ble: BleTransport = webBluetooth) {}

  get available() { return this.ble.available(); }
  get plugins() { return [...this.installed, ...BUILTIN]; }
  setInstalled(d: MachineDescriptor[]) { this.installed = d.map(pluginFrom); }

  /** Latest merged reading. A machine that goes silent for 4 s counts as stopped, so the world does not run on by itself. */
  sample(): Sample | undefined {
    if (!this.link) return undefined;
    const now = performance.now(), s: Sample = now - this.seen < 4000 ? { ...this.data } : { ...this.data, speedKmh: 0, cadence: 0, ...(this.data.power !== undefined ? { power: 0 } : {}) };
    const bpm = this.heartRate(); if (bpm) s.heartRate = bpm; // the watch beats the handlebar sensor
    return s;
  }
  heartRate() { return this.hr && performance.now() - this.hr.at < 8000 ? this.hr.bpm : undefined; }

  /** `everything` lists all nearby devices, for machines that do not announce what they are. */
  async connectMachine(kind: MachineKind, everything = false) {
    const usable = this.plugins.filter((p) => p.kinds.includes(kind));
    let device: BleDevice;
    try { device = await this.ble.request(everything ? [] : usable.flatMap((p) => p.filters), usable.flatMap((p) => p.services)); }
    catch (e) { this.set({ error: chooserError(e) }); return; }
    this.disconnectMachine();
    this.set({ machine: 'connecting', machineName: device.name, error: undefined });
    try {
      this.machine = device;
      await this.attach(device, kind, usable);
      device.onDrop(() => { if (this.machine === device) void this.recover(device, kind, usable); });
    } catch (e) {
      device.disconnect(); this.machine = undefined;
      this.set({ machine: 'off', error: e instanceof Error ? e.message : 'Collegamento non riuscito.' });
    }
  }
  private async attach(device: BleDevice, kind: MachineKind, usable: MachinePlugin[]) {
    const gatt = await device.connect();
    let plugin: MachinePlugin | undefined;
    for (const p of usable) if (await p.matches(gatt, kind)) { plugin = p; break; }
    if (!plugin) throw new Error(`${device.name} non invia dati che l'app riconosce per questa macchina. Serve un plugin dedicato.`);
    this.data = {};
    this.link = await plugin.open(gatt, kind, (s) => { Object.assign(this.data, s); this.seen = performance.now(); });
    this.set({ machine: 'on', pluginName: plugin.name });
  }
  private async recover(device: BleDevice, kind: MachineKind, usable: MachinePlugin[]) {
    this.set({ machine: 'lost' });
    for (const wait of [1, 2, 4, 8, 15]) {
      await new Promise((r) => setTimeout(r, wait * 1000));
      if (this.machine !== device) return;
      try { await this.attach(device, kind, usable); return; } catch { /* next attempt */ }
    }
    this.link = undefined; this.machine = undefined;
    this.set({ machine: 'off', error: `Collegamento con ${device.name} perso.` });
  }
  disconnectMachine() {
    const d = this.machine; this.machine = undefined;
    void this.link?.release().catch(() => undefined).finally(() => d?.disconnect());
    if (!this.link) d?.disconnect();
    this.link = undefined; this.data = {};
    this.set({ machine: 'off', machineName: undefined, pluginName: undefined });
  }

  /** Pixel Watch (heart-rate sharing on), chest straps and armbands all use the same service. */
  async connectHeart() {
    let device: BleDevice;
    try { device = await this.ble.request([{ services: [HR.service] }], [HR.service]); } catch (e) { this.set({ error: chooserError(e) }); return; }
    this.heart?.disconnect(); this.heart = device;
    this.set({ heart: 'connecting', heartName: device.name, error: undefined });
    const listen = async () => {
      const g = await device.connect();
      await g.subscribe(HR.service, HR.char, (dv) => { const bpm = parseHeartRate(dv); if (bpm) this.hr = { bpm, at: performance.now() }; });
      this.set({ heart: 'on' });
    };
    try { await listen(); } catch { device.disconnect(); this.heart = undefined; this.set({ heart: 'off', error: 'Il sensore non ha accettato il collegamento.' }); return; }
    device.onDrop(async () => {
      if (this.heart !== device) return;
      this.set({ heart: 'lost' });
      for (const wait of [1, 2, 4, 8, 15, 30]) { await new Promise((r) => setTimeout(r, wait * 1000)); if (this.heart !== device) return; try { await listen(); return; } catch { /* next */ } }
      this.heart = undefined; this.set({ heart: 'off', error: 'Battito non più disponibile.' });
    });
  }
  disconnectHeart() { const d = this.heart; this.heart = undefined; this.hr = undefined; d?.disconnect(); this.set({ heart: 'off', heartName: undefined }); }

  private set(p: Partial<HubState>) { this.state = { ...this.state, ...p }; this.onState(this.state); }
}

function chooserError(e: unknown) {
  if (e instanceof DOMException && e.name === 'NotFoundError') return undefined; // the person closed the chooser
  if (e instanceof DOMException && e.name === 'SecurityError') return 'Questa pagina non può usare il Bluetooth. Apri l\'app dal suo indirizzo https.';
  return 'Il Bluetooth non risponde. Controlla che sia acceso e che il browser possa usarlo.';
}
