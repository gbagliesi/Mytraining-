import { describe, expect, it, vi } from 'vitest';
import { type Found, Native, type NativePort, nativeTransport } from '../src/ble/native';

/** Plays the part of the television app: answers requests and sends events. */
function fakeApp(answers: Record<string, unknown | ((q: Record<string, unknown>) => unknown)> = {}) {
  const asked: Record<string, unknown>[] = [];
  const port: NativePort = { onmessage: null, postMessage(m) {
    const q = JSON.parse(m) as Record<string, unknown>; asked.push(q); const a = answers[q.op as string], v = typeof a === 'function' ? (a as (q: unknown) => unknown)(q) : a;
    queueMicrotask(() => port.onmessage!({ data: JSON.stringify(v instanceof Error ? { id: q.id, error: v.message } : { id: q.id, value: v ?? null }) }));
  } };
  return { native: new Native(port), asked, emit: (e: object) => port.onmessage!({ data: JSON.stringify(e) }) };
}
const HR = '0000180d-0000-1000-8000-00805f9b34fb', HRM = '00002a37-0000-1000-8000-00805f9b34fb', FTMS = '00001826-0000-1000-8000-00805f9b34fb';
const seen = (device: string, name: string, services: string[] = [], rssi = -60) => ({ event: 'found', device, name, rssi, services });
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

describe('Bluetooth della app per TV', () => {
  it('mostra solo i dispositivi adatti, anche se nome e servizi arrivano separati', async () => {
    const app = fakeApp(); let list: Found[] = [], pick = (_: string) => {};
    const p = nativeTransport(app.native, (ok) => { pick = ok; return { show: (l) => { list = l; }, hide: () => {} }; }).request([{ services: [0x180d] }, { namePrefix: 'Topu' }], []);
    app.emit(seen('A', '', [HR])); app.emit(seen('B', 'Televisore')); app.emit(seen('C', 'Toputure 1')); app.emit(seen('A', 'Pixel Watch 5')); await tick(750);
    expect(list.map((d) => d.name).sort()).toEqual(['Pixel Watch 5', 'Toputure 1']);
    pick('A'); const d = await p; expect(d.name).toBe('Pixel Watch 5'); expect(app.asked.map((q) => q.op)).toEqual(['scan', 'stopScan']);
  });
  it('chiudere la scelta equivale a chiuderla nel browser', async () => {
    const app = fakeApp(); let cancel = () => {}; const hide = vi.fn();
    const p = nativeTransport(app.native, (_, no) => { cancel = no; return { show: () => {}, hide }; }).request([], []); cancel();
    await expect(p).rejects.toMatchObject({ name: 'NotFoundError' }); expect(hide).toHaveBeenCalled();
  });
  it('spiega perché la ricerca non parte', async () => {
    const app = fakeApp({ scan: new Error('Il Bluetooth è spento.') }); const show = vi.fn(); void nativeTransport(app.native, () => ({ show, hide: () => {} })).request([], []); await tick();
    expect(show).toHaveBeenCalledWith([], 'Il Bluetooth è spento.');
  });
  it('legge, scrive, riceve valori e si accorge della disconnessione', async () => {
    const app = fakeApp({ connect: [{ service: HR, chars: [HRM] }], read: '0a0bff' }); let pick = (_: string) => {};
    const p = nativeTransport(app.native, (ok) => { pick = ok; return { show: () => {}, hide: () => {} }; }).request([], []); app.emit(seen('A', 'Fascia', [HR])); pick('A');
    const d = await p, g = await d.connect(), got: number[] = [], drop = vi.fn(); d.onDrop(drop);
    expect([await g.has(0x180d), await g.has(0x180d, 0x2a37), await g.has(FTMS)]).toEqual([true, true, false]);
    expect((await g.read(0x180d, 0x2a37)).getUint8(2)).toBe(255);
    await g.write(0x180d, 0x2a37, new Uint8Array([1, 160])); expect(app.asked.at(-1)).toMatchObject({ op: 'write', data: '01a0', service: HR, char: HRM });
    await g.subscribe(0x180d, 0x2a37, (v) => got.push(v.getUint8(1)));
    app.emit({ event: 'value', device: 'A', service: HR, char: HRM, data: '0048' }); app.emit({ event: 'value', device: 'Z', service: HR, char: HRM, data: '0099' }); expect(got).toEqual([72]);
    app.emit({ event: 'drop', device: 'A' }); expect(drop).toHaveBeenCalledTimes(1);
  });
});
