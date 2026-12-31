import { type BleDevice, type BleTransport, type Gatt, webBluetooth } from '../ble/transport';
import { Diagnosis, KNOWN_SERVICES } from '../ble/diagnosis';
import { FTMS_CHAR, FTMS_SERVICE } from '../core/ftms';
import { parseHeartRate } from '../core/sensors';
import { KIND_LABEL, MACHINE_KINDS, type MachineKind, type Sample } from '../core/types';
import type { MachineLink, MachinePlugin } from './api';
import { BUILTIN } from './builtin';
import { type MachineDescriptor, pluginFrom } from './descriptor';

/** `waiting`: a device used before is expected, and connects by itself as soon as it is heard. */
export type LinkState = 'off' | 'waiting' | 'connecting' | 'on' | 'lost';
export interface HubState { machine: LinkState; machineName?: string; pluginName?: string; heart: LinkState; heartName?: string; error?: string; /** Names of the devices that can be used again without choosing them. */ known?: { machine?: string; heart?: string } }

export interface Saved { role: 'machine' | 'heart'; id: string; name: string; kind?: MachineKind }
export interface Memory { load(): Saved[]; save(s: Saved[]): void; /** The latest connections and losses, kept so that they can be sent after the page has been closed. */ notes?(lines?: string[]): string[] }
type Role = Saved['role'];
const forgetful = (): Memory => { let all: Saved[] = []; return { load: () => all, save: (s) => { all = s; } }; };
/** A radio that never answers must not hold everything else: browsers set no limit of their own. */
const within = <T,>(ms: number, p: Promise<T>, what: string) => { let t: ReturnType<typeof setTimeout>; return Promise.race([p, new Promise<never>((_, no) => { t = setTimeout(() => no(new Error(what)), ms); })]).finally(() => clearTimeout(t)); };
const CONNECT = 20_000;
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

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
  /** Times the machine fell silent right after a command. */
  private blame = 0;
  /** What to do if the machine disconnects now. */
  private gone: () => void = () => {};
  /** The latest attempt to connect a machine, ready to be copied and sent. */
  diagnosis?: Diagnosis;
  private hr?: { bpm: number; at: number };
  private installed: MachinePlugin[] = [];
  constructor(private onState: (s: HubState) => void, private ble: BleTransport = webBluetooth, private memory: Memory = forgetful()) {}

  private air: Promise<unknown> = Promise.resolve();
  /** Phones often fail two connections begun together (machine and watch at the opening), so they go one after the other. */
  private join(d: BleDevice): Promise<Gatt> {
    const go = () => within(CONNECT, d.connect(), `${d.name} non risponde.`).catch((e) => { d.disconnect(); throw e; });
    const p = this.air.then(go, go); this.air = p.catch(() => undefined); return p;
  }
  private diary: string[] = [];
  private jot(t: string) {
    if (!this.diary.length) this.diary = this.memory.notes?.() ?? [];
    this.diary.push(`${new Date().toLocaleString('it-IT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })} ${t}`.slice(0, 200)); this.diary = this.diary.slice(-80); this.memory.notes?.(this.diary);
  }
  /** What to send when something does not work: the story of the connections, then the messages of the last machine. */
  get report() { const d = this.diary.length ? this.diary : (this.memory.notes?.() ?? []); return [d.length ? `Collegamenti, ${typeof navigator === 'undefined' ? '' : navigator.userAgent}\n${d.join('\n')}` : '', this.diagnosis?.text ?? ''].filter(Boolean).join('\n\n'); }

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
    catch (e) { this.jot(`Attrezzo: ${chosen(e)}`); this.set({ error: chooserError(e) }); return; }
    await this.takeMachine(device, kind);
  }
  private async takeMachine(device: BleDevice, kind: MachineKind, quiet = false): Promise<boolean> {
    const usable = this.plugins.filter((p) => p.kinds.includes(kind));
    // The old connection must be fully closed first: it may be the same machine.
    await this.disconnectMachine();
    const turn = this.turn; this.blame = 0; this.diagnosis = new Diagnosis(device.name, KIND_LABEL[kind]); this.machine = device; this.set({ machine: 'connecting', machineName: device.name, error: undefined });
    device.onDrop(() => { if (this.machine === device) this.gone(); });
    try { await this.attach(device, kind, usable, turn); this.remember('machine', device, kind); return true; }
    catch (e) {
      if (turn !== this.turn) return false;
      this.jot(`${device.name}: collegamento non riuscito, ${why(e)}`);
      this.gone = () => {}; device.disconnect(); this.machine = undefined; this.diagnosis?.note(`Errore: ${e instanceof Error ? e.message : e}`);
      this.set({ machine: 'off', error: quiet ? undefined : e instanceof Error && !(e instanceof DOMException) ? e.message : `Collegamento con ${device.name} non riuscito. Avvicinati e riprova.` });
      return false;
    }
  }
  private async attach(device: BleDevice, kind: MachineKind, usable: MachinePlugin[], turn: number) {
    let dropped = false; this.gone = () => { dropped = true; };
    const raw = await this.join(device), gatt = this.diagnosis!.watch(raw);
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
    // Twice silent right after a command: some bikes announce a control they do not have. From then on the app only reads.
    if (this.blame >= 2) link.readOnly?.();
    this.jot(`${device.name}: collegato con ${plugin.name}${this.blame >= 2 ? ', solo lettura' : ''}`);
    this.link = link; this.gone = () => void this.recover(device, kind, usable, turn);
    this.set({ machine: 'on', pluginName: plugin.name });
  }
  /** Keeps trying for about five minutes: enough to change a battery without losing the workout. */
  private async recover(device: BleDevice, kind: MachineKind, usable: MachinePlugin[], turn: number) {
    const after = this.link?.commandAt !== undefined ? performance.now() - this.link.commandAt : Infinity; if (after < 5000) this.blame++;
    this.jot(`${device.name}: caduto${after < 60_000 ? `, ${(after / 1000).toFixed(1)} s dopo un comando` : ''}`);
    this.gone = () => {}; this.link?.close(); this.link = undefined; this.set({ machine: 'lost' });
    for (const wait of [0.3, 1, 2, 4, 8, 15, 30, 30, 30, 30, 30, 30, 30, 30]) {
      await new Promise((r) => setTimeout(r, wait * 1000)); if (turn !== this.turn) return;
      try { await this.attach(device, kind, usable, turn); return; } catch (e) { if (turn !== this.turn) return; this.jot(`${device.name}: tentativo fallito, ${why(e)}`); this.gone = () => {}; device.disconnect(); }
    }
    this.machine = undefined; this.set({ machine: 'off', error: `Collegamento con ${device.name} perso.` });
  }
  /** `chosen` when the person asked for it: the machine is then left alone until the app is opened again. */
  async disconnectMachine(chosen = false) {
    if (chosen) this.dismissed.add('machine'); this.waits.machine?.abort();
    const d = this.machine, l = this.link; this.turn++; this.gone = () => {}; this.machine = undefined; this.link = undefined; this.data = {};
    this.set({ machine: 'off', machineName: undefined, pluginName: undefined });
    if (l) { await Promise.race([l.release().catch(() => undefined), new Promise((r) => setTimeout(r, 2500))]); l.close(); }
    d?.disconnect();
  }

  /** Pixel Watch (heart-rate sharing on), chest straps and armbands all use the same service. */
  async connectHeart() {
    let device: BleDevice;
    try { device = await this.ble.request([{ services: [HR.service] }, { namePrefix: 'Pixel Watch' }, { namePrefix: 'Google Pixel Watch' }], [HR.service]); } catch (e) { this.jot(`Battito: ${chosen(e)}`); this.set({ error: chooserError(e) }); return; }
    await this.takeHeart(device);
  }
  private async takeHeart(device: BleDevice, quiet = false): Promise<boolean> {
    this.disconnectHeart(); const turn = ++this.beatTurn, stale = () => turn !== this.beatTurn; this.heart = device;
    this.set({ heart: 'connecting', heartName: device.name, error: undefined });
    let retrying = false, since = 0, silent = 0;
    const listen = async () => {
      const g = await this.join(device); if (stale()) { if (this.heart !== device) device.disconnect(); return; }
      // The first time the watch asks for a confirmation, or a code, and that can take a minute.
      const hear = () => within(60_000, g.subscribe(HR.service, HR.char, (dv) => { if (stale()) return; const bpm = parseHeartRate(dv); if (bpm) { silent = 0; this.hr = { bpm, at: performance.now() }; } }), 'conferma non arrivata');
      // Android may refuse once and pair meanwhile: asking again on the same connection works, closing it would undo the pairing.
      for (let n = 0; ; n++) try { await hear(); break; } catch (e) { if (stale() || quiet || n === 2) throw e; await pause(4000); }
      if (stale()) { if (this.heart !== device) device.disconnect(); return; }
      since = performance.now(); this.jot(`${device.name}: battito collegato`); this.set({ heart: 'on' });
    };
    const again = async (reason: string) => {
      if (stale() || retrying || this.state.heart !== 'on') return;
      retrying = true; this.jot(`${device.name}: ${reason}`); this.set({ heart: 'lost' }); device.disconnect();
      for (const wait of [0.5, 1, 2, 4, 8, 15, 30, 30, 30, 30, 30, 30]) { await pause(wait * 1000); if (stale()) return; try { await listen(); retrying = false; return; } catch (e) { if (stale()) return; this.jot(`${device.name}: tentativo fallito, ${why(e)}`); device.disconnect(); } }
      this.heart = undefined; this.set({ heart: 'off', heartName: undefined, error: 'Battito non più disponibile.' });
    };
    device.onDrop(() => void again('battito caduto'));
    // A Pixel Watch can stay connected and send nothing: joining again usually wakes it. Not for ever, because it is also silent off the wrist.
    const guard = setInterval(() => { if (stale()) clearInterval(guard); else if (this.state.heart === 'on' && silent < 3 && performance.now() - Math.max(since, this.hr?.at ?? 0) > 20_000) { silent++; void again('collegato ma senza battito'); } }, 5000);
    for (let n = 0; n < (quiet ? 1 : 3); n++) {
      if (n) await pause(1500); if (stale()) return false;
      try { await listen(); if (stale()) return false; this.remember('heart', device); return true; } catch (e) { if (stale()) return false; this.jot(`${device.name}: battito non collegato, ${why(e)}`); device.disconnect(); }
    }
    clearInterval(guard); this.beatTurn++; this.heart = undefined;
    this.set({ heart: 'off', heartName: undefined, error: quiet ? undefined : 'L\'orologio non ha accettato il collegamento. Guarda i consigli in Attrezzi.' }); return false;
  }
  /** Devices the person has already chosen, latest first, that can be used without asking again. */
  private async recall(role: Role, kind?: MachineKind): Promise<BleDevice[]> {
    const saved = this.memory.load().filter((s) => s.role === role && s.kind === kind), here = [...this.held, ...(await this.ble.known?.(saved).catch(() => []) ?? [])], out: BleDevice[] = [];
    // A browser may give a device a new id: its name will do, when only one has it.
    for (const s of saved) { const same = here.filter((d) => d.name === s.name), d = here.find((x) => x.id === s.id) ?? (new Set(same.map((x) => x.id)).size === 1 ? same[0] : undefined); if (d && !out.includes(d)) out.push(d); }
    return out;
  }
  private remember(role: Role, d: BleDevice, kind?: MachineKind) {
    this.held = [d, ...this.held.filter((x) => x.id !== d.id)]; this.dismissed.delete(role);
    this.memory.save([{ role, id: d.id, name: d.name, kind }, ...this.memory.load().filter((s) => !(s.role === role && s.kind === kind && (s.id === d.id || s.name === d.name)))].slice(0, 12));
    this.set({ known: { ...this.state.known, [role]: d.name } });
  }
  private held: BleDevice[] = []; private waits: Partial<Record<Role, AbortController>> = {}; private dismissed = new Set<Role>(); private beatTurn = 0;

  /** Called when the app opens, comes back into view or changes machine: whatever was used before connects by itself. */
  async awake(kind: MachineKind) { await Promise.all([this.expect('machine', kind), this.expect('heart')]); }
  private async expect(role: Role, kind?: MachineKind, asked = false) {
    const free = () => this.state[role] === 'off' || this.state[role] === 'waiting';
    if (!free()) return;
    this.waits[role]?.abort(); const wait = (this.waits[role] = new AbortController()), over = () => wait.signal.aborted;
    const all = await this.recall(role, kind); if (over() || !free()) return;
    this.set({ known: { ...this.state.known, [role]: all[0]?.name } });
    // A browser that forgets devices when the page closes still holds the ones of this session, but cannot hear them: the person asks with a button.
    if (!all.length || (!asked && (this.dismissed.has(role) || !this.ble.known))) { this.set({ [role]: 'off' }); return; }
    const until = Date.now() + 300_000, hears = all.every((d) => d.near), name = role === 'machine' ? 'machineName' : 'heartName';
    for (let i = 0; i < (hears ? 20 : 4) && Date.now() < until; i++) {
      this.set({ [role]: 'waiting', [name]: all[0].name });
      if (i) await pause(hears ? 3000 : 20_000); if (over()) return;
      let d: BleDevice | undefined = all[i % all.length];
      if (hears) {
        const stop = new AbortController(), end = () => stop.abort(), timer = setTimeout(end, until - Date.now()); wait.signal.addEventListener('abort', end, { once: true });
        d = await Promise.any(all.map((x) => x.near!(stop.signal).then(() => x))).catch(() => undefined); clearTimeout(timer); end();
        if (!d && !over()) break;
      }
      if (over() || !d) return;
      this.waits[role] = undefined; // connecting closes what was there before, and must not count as giving up
      if (await (role === 'machine' ? this.takeMachine(d, kind!, true) : this.takeHeart(d, true))) return;
      if (this.state[role] !== 'off' || this.waits[role]) return;
      this.waits[role] = wait;
    }
    if (!over()) this.set({ [role]: 'off', [name]: undefined });
  }
  /** Uses again a device chosen before, at the person's request. */
  async again(role: Role, kind?: MachineKind) {
    this.dismissed.delete(role); const d = (await this.recall(role, role === 'machine' ? kind : undefined))[0]; if (!d) return;
    if (d.near) await this.expect(role, role === 'machine' ? kind : undefined, true); else if (role === 'machine') await this.takeMachine(d, kind!); else await this.takeHeart(d);
  }

  /** `chosen`: see `disconnectMachine`. */
  disconnectHeart(chosen = false) { if (chosen) this.dismissed.add('heart'); this.waits.heart?.abort(); this.beatTurn++; const d = this.heart; this.heart = undefined; this.hr = undefined; d?.disconnect(); this.set({ heart: 'off', heartName: undefined }); }

  private set(p: Partial<HubState>) { this.state = { ...this.state, ...p }; this.onState(this.state); }
}

const why = (e: unknown) => (e instanceof Error ? `${e.name === 'Error' ? '' : `${e.name}: `}${e.message}` : String(e));
const chosen = (e: unknown) => (e instanceof DOMException && e.name === 'NotFoundError' ? 'elenco chiuso senza scegliere' : why(e));
function chooserError(e: unknown) {
  if (e instanceof DOMException && e.name === 'NotFoundError') return undefined; // the person closed the chooser
  if (e instanceof DOMException && e.name === 'SecurityError') return 'Questa pagina non può usare il Bluetooth. Apri l\'app dal suo indirizzo https.';
  return 'Il Bluetooth non risponde. Controlla che sia acceso e che il browser possa usarlo.';
}
