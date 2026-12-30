import type { Uuid } from '../ble/transport';
import { iconsole, IconsoleReader, parseStatus } from '../core/iconsole';
import { type MachinePlugin, NO_CONTROL } from './api';

/** The two radio modules these consoles are built with. */
const PORTS: { service: Uuid; notify: Uuid; write: Uuid }[] = [
  { service: '49535343-fe7d-4ae5-8fa9-9fafd205e455', notify: '49535343-1e4d-4bd9-ba61-23c647249616', write: '49535343-8841-43f4-a8d4-ecbe34729bb3' },
  { service: 'fff0', notify: 'fff1', write: 'fff2' },
];

export const iconsolePlugin: MachinePlugin = {
  id: 'skandika.iconsole', name: 'iConsole+', version: '0.1.0', builtin: true,
  description: 'Per le macchine che usano l\'app iConsole+. Da verificare su una macchina vera.',
  kinds: ['elliptical', 'bike', 'rower'],
  filters: [{ namePrefix: 'iConsole' }, { namePrefix: 'ICONSOLE' }, { namePrefix: 'i-Console' }, { namePrefix: 'I-CONSOLE' }, { namePrefix: 'I-Console' }, { namePrefix: 'skandika' }, { namePrefix: 'Skandika' }, { services: [PORTS[0].service] }],
  services: PORTS.map((p) => p.service),
  async matches(g) { for (const p of PORTS) if (await g.has(p.service, p.notify)) return /console|skandika/i.test(g.name) || p === PORTS[0]; return false; },
  async open(g, kind, emit) {
    let port = PORTS[0];
    for (const p of PORTS) if (await g.has(p.service, p.notify)) { port = p; break; }
    const reader = new IconsoleReader(), send = (b: Uint8Array) => g.write(port.service, port.write, b);
    let max = 24, sent = -1, answered = 0, alive = true;
    await g.subscribe(port.service, port.notify, (dv) => {
      for (const p of reader.push(dv)) {
        if (p[1] === 0xb1 && p[4] > 2) max = p[4] - 1;
        const s = parseStatus(p, kind);
        if (s) { answered = performance.now(); emit(s); }
      }
    });
    const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
    for (const b of [iconsole.hello(), iconsole.maxLevel(), iconsole.mode(), iconsole.params(), iconsole.run(true)]) { await send(b); await pause(250); }
    // The console only answers when asked.
    void (async () => {
      let failures = 0;
      while (alive) {
        try { await send(iconsole.status()); failures = 0; } catch { if (++failures > 20) alive = false; }
        await pause(500);
      }
    })();
    return {
      kind, get levels() { return max; }, capabilities: { ...NO_CONTROL, resistance: true },
      async apply(t) {
        if (t.resistance === undefined || performance.now() - answered > 4000) return;
        const level = Math.max(1, Math.min(max, Math.round(1 + (max - 1) * t.resistance)));
        if (level !== sent) { await send(iconsole.level(level)); sent = level; emit({ resistance: level }); }
      },
      async start() { sent = -1; if (alive) await send(iconsole.run(true)); },
      async release() { sent = -1; if (alive) await send(iconsole.run(false)); },
      close() { alive = false; },
    };
  },
};
