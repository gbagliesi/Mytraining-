import { fullUuid, type Gatt, type Uuid } from './transport';

/** Services worth asking about on a machine nobody knows yet: a web page only sees the ones it named beforehand. */
export const KNOWN_SERVICES: [Uuid, string][] = [
  [0x1826, 'FTMS'], [0x1818, 'potenza'], [0x1816, 'velocità e cadenza'], [0x1814, 'corsa'], [0x180d, 'battito'], [0x180a, 'informazioni'],
  ['fff0', 'fff0'], ['ffe0', 'ffe0'], ['ffe5', 'ffe5'], ['ffb0', 'ffb0'], ['fee0', 'fee0'], ['ae00', 'ae00'],
  ['49535343-fe7d-4ae5-8fa9-9fafd205e455', 'seriale ISSC'], ['6e400001-b5a3-f393-e0a9-e50e24dcca9e', 'seriale Nordic'],
];
const short = (u: Uuid) => fullUuid(u).replace(/^0000(....)-0000-1000-8000-00805f9b34fb$/, '$1').slice(0, 8);
const hex = (d: DataView | Uint8Array) => [...new Uint8Array(d.buffer, d.byteOffset, d.byteLength)].map((x) => x.toString(16).padStart(2, '0')).join(' ');

/** Notes what passes between the app and the machine, so that a person can send it when something does not work. */
export class Diagnosis {
  private head: string[] = []; private lines: string[] = []; private start = performance.now(); private last: Record<string, string> = {};
  constructor(name: string, kind: string) { this.head.push(`Mytraining ${__VERSION__}, ${name}, ${kind}`); }
  note(t: string) { this.head.push(t); }
  /** Repeated messages are written once; the first and the latest ones are kept. */
  private add(way: string, d: DataView | Uint8Array) {
    const t = hex(d), key = way + d.byteLength + (d.byteLength > 1 ? new Uint8Array(d.buffer, d.byteOffset, 2).join() : ''); if (this.last[key] === t) return; this.last[key] = t;
    this.lines.push(`${((performance.now() - this.start) / 1000).toFixed(1)} ${way} ${t}`); if (this.lines.length > 160) this.lines.splice(60, 1);
  }
  async scan(g: Gatt) { const found: string[] = []; for (const [u, n] of KNOWN_SERVICES) if (await g.has(u)) found.push(n); this.note(`Servizi: ${found.join(', ') || 'nessuno tra quelli conosciuti'}`); }
  watch(g: Gatt): Gatt {
    return {
      name: g.name, has: (s, c) => g.has(s, c), read: async (s, c) => { const d = await g.read(s, c); this.add(`${short(c)} =`, d); return d; },
      write: async (s, c, d) => { this.add(`${short(c)} >`, d); try { await g.write(s, c, d); } catch (e) { this.note(`Scrittura su ${short(c)} rifiutata: ${e instanceof Error ? e.message : e}`.slice(0, 200)); if (this.head.length > 12) this.head.pop(); throw e; } },
      subscribe: (s, c, f) => g.subscribe(s, c, (d) => { this.add(`${short(c)} <`, d); f(d); }),
    };
  }
  get text() { return [...this.head, ...this.lines].join('\n'); }
}
