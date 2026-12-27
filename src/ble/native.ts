import { type BleDevice, type BleTransport, type DeviceFilter, fullUuid, type Gatt, type Uuid } from './transport';

/**
 * Bluetooth, voice and screen lock offered by the Fire TV / Android TV app (android/…/Bridge.java) to the page it shows.
 * Requests carry an id and get one answer; found devices, new values and lost connections arrive as events.
 */
export interface NativePort { postMessage(m: string): void; onmessage: ((e: { data: string }) => void) | null }
type Event = { event: 'found'; device: string; name: string; rssi: number; services: string[] } | { event: 'value'; device: string; service: string; char: string; data: string } | { event: 'drop'; device: string } | { event: 'scanFailed'; code: number } | { event: 'voice'; on: boolean };
type Answer = { id: number; value?: unknown; error?: string };

export class Native {
  private n = 0; private waiting = new Map<number, { ok(v: unknown): void; no(e: Error): void }>(); private ears = new Set<(e: Event) => void>();
  constructor(private port: NativePort) {
    port.onmessage = ({ data }) => {
      const m = JSON.parse(data) as Event | Answer;
      if ('event' in m) { for (const f of [...this.ears]) f(m); return; }
      const w = this.waiting.get(m.id); this.waiting.delete(m.id); if (m.error !== undefined) w?.no(new Error(m.error)); else w?.ok(m.value);
    };
  }
  ask<T = unknown>(op: string, more: object = {}) { return new Promise<T>((ok, no) => { const id = ++this.n; this.waiting.set(id, { ok: ok as (v: unknown) => void, no }); this.port.postMessage(JSON.stringify({ ...more, id, op })); }); }
  on(f: (e: Event) => void) { this.ears.add(f); return () => void this.ears.delete(f); }
}

const toHex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
const fromHex = (s: string) => new DataView(Uint8Array.from({ length: s.length >> 1 }, (_, i) => parseInt(s.slice(i * 2, i * 2 + 2), 16)).buffer);

export interface Found { id: string; name: string; rssi: number }
/** The list of devices to choose from: a web page has the browser's own, here the app draws it. */
export interface Chooser { show(list: Found[], problem?: string): void; hide(): void }
export type OpenChooser = (pick: (id: string) => void, cancel: () => void) => Chooser;

export function nativeTransport(native: Native, open: OpenChooser): BleTransport {
  return {
    available: () => true,
    known: async (saved) => saved.map((d) => device(native, { ...d, rssi: 0 })),
    request: (filters, _optional) => new Promise<BleDevice>((ok, no) => {
      const seen = new Map<string, Found & { fits: boolean }>(); let drawn = 0, timer: ReturnType<typeof setTimeout> | undefined, over = false;
      const draw = () => { timer = undefined; drawn = Date.now(); if (!over) chooser.show([...seen.values()].filter((d) => d.fits).sort((a, b) => Number(!!b.name) - Number(!!a.name) || b.rssi - a.rssi)); };
      const end = () => { over = true; off(); clearTimeout(timer); chooser.hide(); void native.ask('stopScan').catch(() => undefined); };
      const off = native.on((e) => {
        if (e.event === 'scanFailed') { chooser.show([], 'La ricerca Bluetooth non è partita. Spegni e riaccendi il Bluetooth, poi riprova.'); return; }
        if (e.event !== 'found') return;
        // Name and services may come in separate packets, so what was learned earlier is kept.
        const old = seen.get(e.device); seen.set(e.device, { id: e.device, name: e.name || old?.name || '', rssi: old ? Math.round(old.rssi * 0.8 + e.rssi * 0.2) : e.rssi, fits: !!old?.fits || fits(filters, e.name, e.services) });
        timer ??= setTimeout(draw, Math.max(0, 700 - (Date.now() - drawn))); // a list that jumps under the finger is hard to use
      });
      const chooser = open((id) => { const d = seen.get(id); if (!d || over) return; end(); ok(device(native, d)); }, () => { if (over) return; end(); no(new DOMException('chiuso', 'NotFoundError')); });
      native.ask('scan').catch((e: Error) => { if (!over) chooser.show([], e.message); });
    }),
  };
}
const fits = (filters: DeviceFilter[], name: string, services: string[]) => !filters.length || filters.some((f) => (!f.services || f.services.every((s) => services.includes(fullUuid(s)))) && (!f.namePrefix || name.startsWith(f.namePrefix)));

function device(native: Native, d: Found): BleDevice {
  const drops: (() => void)[] = [], cbs = new Map<string, (dv: DataView) => void>(), name = d.name || 'Dispositivo';
  let queue: Promise<unknown> = Promise.resolve(), off: (() => void) | undefined;
  const serial = <T,>(f: () => Promise<T>): Promise<T> => { const p = queue.then(f, f); queue = p.catch(() => undefined); return p; };
  const key = (s: Uuid, c: Uuid) => fullUuid(s) + fullUuid(c), where = (s: Uuid, c: Uuid) => ({ device: d.id, service: fullUuid(s), char: fullUuid(c) });
  return {
    id: d.id, name,
    async connect(): Promise<Gatt> {
      cbs.clear(); queue = Promise.resolve();
      const list = await native.ask<{ service: string; chars: string[] }[]>('connect', { device: d.id });
      off?.(); off = native.on((e) => { if (e.event === 'value' && e.device === d.id) cbs.get(e.service + e.char)?.(fromHex(e.data)); else if (e.event === 'drop' && e.device === d.id) { off?.(); off = undefined; for (const f of drops) f(); } });
      return {
        name,
        has: async (s, c) => list.some((x) => x.service === fullUuid(s) && (c === undefined || x.chars.includes(fullUuid(c)))),
        read: (s, c) => serial(async () => fromHex(await native.ask<string>('read', where(s, c)))),
        write: (s, c, data) => serial(async () => { await native.ask('write', { ...where(s, c), data: toHex(data) }); }),
        subscribe: (s, c, cb) => serial(async () => { cbs.set(key(s, c), cb); await native.ask('subscribe', where(s, c)); }),
      };
    },
    disconnect: () => { off?.(); off = undefined; void native.ask('disconnect', { device: d.id }).catch(() => undefined); },
    onDrop: (cb) => { drops.push(cb); },
  };
}

const port = typeof window === 'undefined' ? undefined : (window as unknown as { mytrainingNative?: NativePort }).mytrainingNative;
/** Present only inside the television app. */
export const native = port && new Native(port);
export const nativeInfo = { bluetooth: false, voice: false };
export const nativeReady = native ? native.ask<typeof nativeInfo>('info').then((i) => { Object.assign(nativeInfo, i); }, () => undefined) : Promise.resolve();
native?.on((e) => { if (e.event === 'voice') nativeInfo.voice = e.on; });
