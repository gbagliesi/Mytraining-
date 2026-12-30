import { DELIGHTECH_NAME, delightech, parseDelightech } from '../core/delightech';
import { type MachinePlugin, NO_CONTROL } from './api';

const SERVICE = 'fff0', NOTIFY = 'fff1', WRITE = 'fff2', LEVELS = 24;

export const delightechPlugin: MachinePlugin = {
  id: 'skandika.ht', name: 'skandika Ares (console HT)', version: '0.2.0', builtin: true,
  description: 'Per l\'ellittica skandika Ares e le altre macchine che via Bluetooth si chiamano HT seguito da un numero. Lettura provata su una Ares vera, regolazione della resistenza ancora da confermare.',
  kinds: ['elliptical', 'bike'], filters: [{ namePrefix: 'HT' }, { namePrefix: 'BFCP' }], services: [SERVICE],
  matches: async (g) => DELIGHTECH_NAME.test(g.name) && g.has(SERVICE, NOTIFY),
  async open(g, kind, emit) {
    let level = 1, asked = -1e9, moved = performance.now(), answered = -1e9, alive = true;
    await g.subscribe(SERVICE, NOTIFY, (dv) => {
      const r = parseDelightech(dv, kind), now = performance.now(); if (!r) return;
      answered = now;
      if ('sample' in r) { moved = now; emit(r.sample); return; }
      // A level changed by hand on the console is kept. Just after a request the reply may still carry the old one.
      if (now - asked > 3000) level = r.level;
      emit({ resistance: r.level, ...(now - moved > 4000 ? { speedKmh: 0, cadence: 0, power: 0 } : {}) });
    });
    emit({ resistance: level });
    const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
    await g.write(SERVICE, WRITE, delightech.hello()); await pause(300);
    void (async () => {
      let failures = 0;
      while (alive) {
        try { await g.write(SERVICE, WRITE, delightech.poll(level)); failures = 0; } catch { if (++failures > 30) alive = false; }
        await pause(300);
      }
    })();
    return {
      kind, levels: LEVELS, capabilities: { ...NO_CONTROL, resistance: true },
      async apply(t) {
        if (t.resistance === undefined) return;
        if (performance.now() - answered > 4000) throw new Error('La macchina non risponde.');
        const next = Math.max(1, Math.min(LEVELS, Math.round(1 + (LEVELS - 1) * t.resistance)));
        if (next !== level) { level = next; asked = performance.now(); emit({ resistance: level }); } // the older console never tells its level
      },
      async start() { /* the person starts the machine */ }, async release() { /* the level stays as it is */ }, close() { alive = false; },
    };
  },
};
