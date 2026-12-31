import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Engine, type Setup } from '../src/app/engine';
import { type BleDevice, type BleTransport, fullUuid, type Gatt } from '../src/ble/transport';
import { DEFAULT_PROFILE, type MachineKind } from '../src/core/types';
import { duration, PROFILES, sized, WORKOUTS } from '../src/core/workouts';
import { checkDescriptor } from '../src/plugins/descriptor';
import { DeviceHub, type Saved } from '../src/plugins/hub';

// Situations found by the review before the first release: each one used to break a workout on a real machine.
const bytes = (...b: number[]) => new DataView(new Uint8Array(b).buffer), quiet = { ...DEFAULT_PROFILE, voice: false, sound: false }, hooks = { gesture() {}, ended() {}, snapshot() {} };
const later = (ms: number) => vi.advanceTimersByTimeAsync(ms);
beforeEach(() => { vi.useFakeTimers(); (globalThis as { window?: unknown }).window ??= globalThis; }); afterEach(() => { vi.useRealTimers(); });

function hubWith(gatt: Gatt, connect: () => Promise<Gatt> = async () => gatt) {
  const drops: (() => void)[] = [], log: string[] = [], ble: BleTransport = { available: () => true, request: async () => ({ id: '1', name: gatt.name, connect: async () => { log.push('connect'); return connect(); }, disconnect: () => { log.push('disconnect'); }, onDrop: (f) => { drops.push(f); } }) };
  return { hub: new DeviceHub(() => {}, ble), drop: () => [...drops].forEach((f) => f()), log };
}
function iconsoleMachine() {
  const s = [0xf0, 0xb2, 1, 1, 6, 31, 1, 86, 1, 53, 1, 12, 1, 43, 2, 33, 12, 6, 9, 2], status = [...s, s.reduce((a, b) => (a + b) & 255, 0)], sent: number[][] = []; let tell = (_: DataView) => {}, running = false;
  const gatt: Gatt = { name: 'iConsole+0123', has: async (u) => fullUuid(u).startsWith('49535343'), read: async () => bytes(), subscribe: async (_, __, f) => { tell = f; }, write: async (_, __, d) => { sent.push([...d]); if (d[1] === 0xa5) running = d[4] === 2; if (d[1] === 0xa2 && running) tell(bytes(...status)); } };
  return { gatt, polls: () => sent.filter((x) => x[1] === 0xa2).length, levels: () => sent.filter((x) => x[1] === 0xa6).length };
}
function standardMachine(char: number, features: number, reads: Record<number, DataView>, answer: (b: Uint8Array) => number = () => 1, delay = 50) {
  const sent: number[][] = [], subs: Record<number, (d: DataView) => void> = {};
  const gatt: Gatt = { name: 'Macchina', has: async (s, c) => fullUuid(s) === fullUuid(0x1826) && (c === char || c === 0x2ad9), read: async (_, c) => (c === 0x2acc ? bytes(0, 0, 0, 0, features & 255, features >> 8, 0, 0) : reads[c as number]), subscribe: async (_, c, f) => { subs[c as number] = f; }, write: async (_, __, d) => { sent.push([...d]); setTimeout(() => subs[0x2ad9](bytes(0x80, d[0], answer(d))), delay); } };
  return { gatt, sent, say: (...b: number[]) => subs[char]?.(bytes(...b)), move: () => subs[char]?.(bytes(0, 0, 0xe8, 3)) };
}
const slopes = { 0x2ad5: bytes(0, 0, 150, 0, 5, 0) }, climb = { ...WORKOUTS[1], id: 'x', blocks: [{ phase: 'salita' as const, seconds: 600, effort: 0.8, incline: 5 }] };
const engineOn = (hub: DeviceHub, kind: MachineKind, workout: Setup['workout'] = WORKOUTS[1]) => new Engine({ workout, kind, source: 'macchina', sceneName: '' }, quiet, hub, hooks);
async function ride(e: Engine, seconds: number, each = () => {}) { for (let i = 0; i < seconds * 4; i++) { each(); e.frame(0.25); await later(250); } }

describe('collegamento con le macchine', () => {
  it('ellittica iConsole+: legge i dati e riparte dopo una pausa', async () => {
    const m = iconsoleMachine(), { hub } = hubWith(m.gatt), p = hub.connectMachine('elliptical'); await later(3000); await p;
    const e = engineOn(hub, 'elliptical'); await ride(e, 5); expect(e.hud.status).toBe('corre'); expect(hub.sample()!.speedKmh).toBe(8.5);
    e.pause(); await ride(e, 8); const before = m.levels(); e.resume(); await ride(e, 5); expect(e.hud.status).toBe('corre'); expect(m.levels()).toBeGreaterThan(before);
  });
  it('ellittica skandika Ares (console HT): si collega, legge i dati e regola la resistenza', async () => {
    const sent: number[][] = []; let tell = (_: DataView) => {}, n = 0, held = 6; // the level set by hand before connecting
    const gatt: Gatt = { name: 'HT1704210060', has: async (s, c) => fullUuid(s) === fullUuid('fff0') && (c === undefined || ['fff1', 'fff2'].includes(c as string)), read: async () => bytes(), subscribe: async (_, __, f) => { tell = f; }, write: async (_, __, d) => {
      sent.push([...d]); if (d[0] !== 0x20) return; if (sent.length > 14) held = d[2];
      tell([bytes(0x20, 0x00, 0x01, 0x23, 0, 0x12, 0x00, 0x45, 0, 0x00, 0x98, 0), bytes(0x20, 0x10, 0x00, 0x62, 0, 0x12, 0x00, 0x45, 0, 0x00, 0x98, 0), bytes(0x20, 1, held, 0, 0)][n++ % 3]); } };
    const { hub } = hubWith(gatt), p = hub.connectMachine('elliptical'); await later(400); await p; expect(hub.state).toMatchObject({ machine: 'on', pluginName: 'skandika Ares (console HT)' });
    await later(3600); expect(sent[0]).toEqual([0x40, 0, 0x9a, 0x24, 0xfe]); expect(sent[1]).toEqual([0x20, 1, 1, 0, 0x22]);
    expect(hub.sample()).toMatchObject({ speedKmh: 12.3, cadence: 124, power: 98, kcal: 45, resistance: 6 }); expect(sent.at(-1)![2]).toBe(6);
    await hub.link!.apply({ resistance: 1 }); await later(4000); expect(sent.at(-1)![2]).toBe(24); expect(hub.sample()!.resistance).toBe(24);
    expect(hub.diagnosis!.text).toContain('fff1 < 20 00 01 23'); await hub.disconnectMachine(); const k = sent.length; await later(2000); expect(sent.length).toBe(k);
  });
  it('skandika Ares del 2017: con i messaggi copiati dalla macchina vera parte, segue la pedalata e si ferma', async () => {
    const hx = (t: string) => bytes(...t.split(' ').map((x) => parseInt(x, 16))); let tell = (_: DataView) => {}, n = 0, now = ['20 30 00 38 00 12 00 02 00 00 00 9c', '20 20 01 41 00 12 00 02 00 00 00 96', '20 05 0a 04 48 f2'];
    const gatt: Gatt = { name: 'HT1704210060', has: async (s) => fullUuid(s) === fullUuid('fff0'), read: async () => bytes(), subscribe: async (_, __, f) => { tell = f; }, write: async (_, __, d) => { if (d[0] === 0x20) tell(hx(now[n++ % 3])); } };
    const { hub } = hubWith(gatt), p = hub.connectMachine('elliptical'); await later(400); await p; const e = engineOn(hub, 'elliptical'); await ride(e, 4);
    expect(e.hud.status).toBe('corre'); expect(hub.sample()).toMatchObject({ speedKmh: 14.1, cadence: 76, kcal: 2 }); expect(hub.sample()!.power).toBeUndefined(); expect(hub.sample()!.resistance).toBe(9);
    const f = engineOn(hub, 'elliptical', WORKOUTS[0]); await ride(f, 2); f.adjust(1); expect(f.hud.line).toBe('Livello 10 di 24'); await ride(f, 1); expect(f.hud.live.resistance).toBe(10); f.adjust(-1); f.adjust(-1); await ride(f, 1); expect(f.hud.live.resistance).toBe(8);
    now = ['20 30 00 00 00 18 00 03 00 00 00 6b', '20 20 00 00 00 18 00 03 00 00 00 5b', '20 30 00 38 00 12 00 02 00 00 00 00']; await ride(e, 2); expect(e.world.cadence).toBe(0); await ride(e, 6); expect(e.hud.status).toBe('attesa'); await hub.disconnectMachine();
  });
  it('la pedalata sullo schermo rallenta con quella vera, anche se la macchina manda solo la velocità o smette di trasmettere', async () => {
    const m = standardMachine(0x2ad2, 0, {}), { hub } = hubWith(m.gatt), p = hub.connectMachine('bike'); await later(500); await p; let kmh = 25; const subs = () => m.say(0, 0, (kmh * 100) & 255, (kmh * 100) >> 8);
    const e = engineOn(hub, 'bike'); await ride(e, 4, subs); const fast = e.world.cadence; kmh = 8; await ride(e, 1, subs); expect(e.world.cadence).toBeLessThan(fast / 2); expect(e.world.cadence).toBeGreaterThan(5);
    await ride(e, 2.5); expect(e.world.cadence).toBe(0); expect(e.world.speedKmh).toBe(0);
  });
  it('i tasti + e − cambiano obiettivo, resistenza della macchina e messaggio', async () => {
    const m = standardMachine(0x2ad2, 0x2004, { 0x2ad6: bytes(10, 0, 240, 0, 10, 0) }), { hub } = hubWith(m.gatt), p = hub.connectMachine('bike'); await later(500); await p; const level = () => m.sent.filter((x) => x[0] === 4).at(-1)![1];
    const e = engineOn(hub, 'bike'); await ride(e, 3, m.move); const was = level(), goal = e.hud.targets.power!; e.adjust(2); expect(e.hud.line).toMatch(/^Intensità 110%/); await ride(e, 2, m.move); expect(level()).toBeGreaterThan(was); expect(e.hud.targets.power!).toBeGreaterThan(goal);
    const f = engineOn(hub, 'bike', WORKOUTS[0]); await ride(f, 3, m.move); const n = m.sent.length; await ride(f, 2, m.move); expect(m.sent.length).toBe(n); f.adjust(1); await ride(f, 2, m.move); expect(m.sent.length).toBeGreaterThan(n);
  });
  it('una cyclette che non dice il livello, o dice sempre zero, mostra quello chiesto', async () => {
    const m = standardMachine(0x2ad2, 0x2004, { 0x2ad6: bytes(10, 0, 240, 0, 10, 0) }), { hub } = hubWith(m.gatt), p = hub.connectMachine('bike'); await later(500); await p; const go = () => m.say(0x20, 0, 0xe8, 3, 0, 0);
    const f = engineOn(hub, 'bike', WORKOUTS[0]); await ride(f, 2, go); f.adjust(1); await ride(f, 2, go); const one = f.hud.live.resistance!; expect(one).toBeGreaterThan(0); f.adjust(1); await ride(f, 2, go); expect(f.hud.live.resistance!).toBeGreaterThan(one);
  });
  it('un profilo fa salire e scendere la resistenza e dura quanto si sceglie', async () => {
    for (const w of PROFILES) expect(duration(sized(w, 35))).toBeCloseTo(2100);
    const m = standardMachine(0x2ad2, 0x200c, { 0x2ad6: bytes(10, 0, 240, 0, 10, 0), 0x2ad8: bytes(0, 0, 200, 0, 1, 0) }), { hub } = hubWith(m.gatt), p = hub.connectMachine('bike'); await later(500); await p;
    const e = engineOn(hub, 'bike', sized(PROFILES[1], 5)); await ride(e, 290, m.move); const v = m.sent.filter((x) => x[0] === 4).map((x) => x[1]), top = v.indexOf(Math.max(...v));
    expect(new Set(v).size).toBeGreaterThan(6); expect(v.slice(0, top + 1)).toEqual([...v.slice(0, top + 1)].sort((x, y) => x - y)); expect(v.at(-1)!).toBeLessThan(v[top]); expect(m.sent.some((x) => x[0] === 5)).toBe(false);
  });
  it('una macchina sconosciuta lascia una diagnosi, una del tipo sbagliato dice quale scegliere', async () => {
    const odd: Gatt = { name: 'Boh', has: async (s) => fullUuid(s) === fullUuid('ffe0'), read: async () => bytes(), subscribe: async () => {}, write: async () => {} }, a = hubWith(odd);
    await a.hub.connectMachine('bike'); expect(a.hub.state.error).toMatch(/Copia diagnosi/); expect(a.hub.diagnosis!.text).toContain('Servizi: ffe0');
    const b = hubWith(standardMachine(0x2ace, 0, {}).gatt); await b.hub.connectMachine('bike'); expect(b.hub.state.error).toMatch(/Scegli Ellittica/);
  });
  it('dopo più interruzioni resta una sola serie di richieste', async () => {
    const m = iconsoleMachine(), { hub, drop } = hubWith(m.gatt), p = hub.connectMachine('elliptical'); await later(3000); await p;
    for (let i = 0; i < 3; i++) { drop(); await later(6000); } expect(hub.state.machine).toBe('on');
    const n = m.polls(); await later(10_000); expect(m.polls() - n).toBeLessThanOrEqual(21);
  });
  it('se la macchina cade durante il collegamento non risulta collegata', async () => {
    const m = standardMachine(0x2ad2, 0, {}), h = hubWith(m.gatt); m.gatt.read = async () => { h.drop(); throw new Error('giù'); };
    await h.hub.connectMachine('bike'); expect(h.hub.state.machine).toBe('off');
  });
  it('riscegliere la stessa macchina chiude prima il vecchio collegamento', async () => {
    const m = standardMachine(0x2ad2, 0, {}), h = hubWith(m.gatt); await h.hub.connectMachine('bike'); h.drop(); expect(h.hub.state.machine).toBe('lost');
    await h.hub.connectMachine('bike'); await later(60_000); expect(h.hub.state.machine).toBe('on'); expect(h.log).toEqual(['connect', 'disconnect', 'connect']);
  });
  it('rimanda la pendenza dopo una riconnessione e dopo un rifiuto', async () => {
    let refuse = true; const m = standardMachine(0x2acd, 2, slopes, () => { if (refuse) { refuse = false; return 4; } return 1; }), h = hubWith(m.gatt); const p = h.hub.connectMachine('treadmill'); await later(500); await p;
    const e = engineOn(h.hub, 'treadmill', climb); await ride(e, 20, m.move); expect(m.sent.filter((x) => x[0] === 3)).toEqual([[3, 50, 0]]);
    h.drop(); await ride(e, 20, m.move); expect(m.sent.filter((x) => x[0] === 3)).toEqual([[3, 50, 0], [3, 50, 0]]);
  });
  it('una macchina che non risponde non blocca il resto, e la diagnosi racconta le cadute', async () => {
    const m = standardMachine(0x2ad2, 0, {}); let dead = true; const h = hubWith(m.gatt, () => (dead ? new Promise(() => {}) : Promise.resolve(m.gatt))), p = h.hub.connectMachine('bike'); await later(21_000); await p; expect(h.hub.state.machine).toBe('off');
    dead = false; const q = h.hub.connectMachine('bike'); await later(500); await q; expect(h.hub.state.machine).toBe('on'); h.drop(); await later(500); expect(h.hub.state.machine).toBe('on'); expect(h.hub.report).toMatch(/non risponde[^]*collegato con[^]*caduto/);
  });
  it('una cyclette che tace dopo ogni comando viene solo letta', async () => {
    const m = standardMachine(0x2ad2, 2, slopes), h = hubWith(m.gatt), p = h.hub.connectMachine('bike'); await later(500); await p;
    for (let i = 0; i < 2; i++) { void h.hub.link!.apply({ incline: i + 1 }).catch(() => {}); await later(300); h.drop(); await later(1000); }
    const n = m.sent.length; await h.hub.link!.apply({ incline: 4 }); expect(h.hub.state.machine).toBe('on'); expect(m.sent.length).toBe(n);
  });
  it('un livello impossibile non viene mostrato', async () => {
    const m = standardMachine(0x2ad2, 0, {}), { hub } = hubWith(m.gatt), p = hub.connectMachine('bike'); await later(500); await p; m.say(0x24, 0, 0x90, 6, 130, 0, 0x66, 1); expect(hub.sample()).toMatchObject({ speedKmh: 16.8, cadence: 65 }); expect(hub.sample()!.resistance).toBeUndefined();
  });
  it('un tapis roulant non si inclina dopo la pausa', async () => {
    const m = standardMachine(0x2acd, 2, slopes, undefined, 400), { hub } = hubWith(m.gatt); const p = hub.connectMachine('treadmill'); await later(500); await p;
    void hub.link!.apply({ incline: 8 }).catch(() => {}); await later(100); void hub.link!.release(); await later(5000);
    expect(m.sent.some((x) => x[0] === 3 && x[1] > 0)).toBe(false); expect(m.sent.some((x) => [2, 7].includes(x[0]))).toBe(false);
  });
  it('una cyclette senza controllo in watt riceve la resistenza del programma', async () => {
    const m = standardMachine(0x2ad2, 0x2004, { 0x2ad6: bytes(10, 0, 240, 0, 10, 0) }), { hub } = hubWith(m.gatt); const p = hub.connectMachine('bike'); await later(500); await p;
    for (const r of [0.2, 0.9]) { const q = hub.link!.apply({ power: 100, resistance: r, incline: 0 }); await later(500); await q; } const levels = m.sent.filter((x) => x[0] === 4).map((x) => x[1]); expect(levels.length).toBe(2); expect(levels[1]).toBeGreaterThan(levels[0]);
  });
  it('un plugin installato non può muovere il nastro', () => {
    const base = { type: 'mytraining.machine', schema: 1, id: 'a.b', name: 'x', version: '1', kind: 'treadmill', match: { service: '1826' }, notify: { service: '1826', characteristic: '2acd' }, packets: [{ fields: { speedKmh: { offset: 2, type: 'u16le', scale: 0.01 } } }] };
    expect(() => checkDescriptor(base)).not.toThrow(); expect(() => checkDescriptor({ ...base, write: { service: 'fff0', characteristic: 'fff2' }, init: ['07'] })).toThrow(/pendenza/);
    expect(() => checkDescriptor({ ...base, write: { service: '1826', characteristic: '2ad9' } })).toThrow(/controllo standard/);
    expect(() => checkDescriptor({ ...base, packets: [{ fields: { power: { offset: 0, type: 'constructor' } } }] })).toThrow(/valori ammessi/);
  });
});

describe('dispositivi ricordati', () => {
  const pulse = (o: { hears?: boolean; keeps?: boolean } = {}) => {
    let tell = (_: DataView) => {}, asked = 0, joined = 0, all: Saved[] = []; const heard: (() => void)[] = [], drops: (() => void)[] = [], memory = { load: () => all, save: (s: Saved[]) => { all = s; } };
    const gatt: Gatt = { name: 'Pixel Watch', has: async () => true, read: async () => bytes(), write: async () => {}, subscribe: async (_, __, f) => { tell = f; } };
    const make = (id: string): BleDevice => ({ id, name: 'Pixel Watch', connect: async () => { joined++; return gatt; }, disconnect() {}, onDrop: (f) => { drops.push(f); }, ...(o.hears === false ? {} : { near: (stop: AbortSignal) => new Promise<void>((r, no) => { heard.push(r); stop.addEventListener('abort', no); }) }) });
    const ble: BleTransport = { available: () => true, request: async () => { asked++; return make('a'); }, ...(o.keeps === false ? {} : { known: async () => [make('nuovo id')] }) };
    return { open: () => new DeviceHub(() => {}, ble, memory), beat: () => tell(bytes(0, 77)), hear: () => heard.splice(0).forEach((f) => f()), get asked() { return asked; }, get joined() { return joined; } };
  };
  it('alla riapertura aspetta l\'orologio e lo collega appena lo sente, senza chiedere', async () => {
    const w = pulse(), first = w.open(); await first.connectHeart(); expect(first.state.heart).toBe('on');
    const next = w.open(); void next.awake('bike'); await later(10_000); expect(next.state).toMatchObject({ heart: 'waiting', heartName: 'Pixel Watch', machine: 'off' }); expect(w.joined).toBe(1);
    w.hear(); await later(10); expect(next.state).toMatchObject({ heart: 'on' }); w.beat(); expect(next.heartRate()).toBe(77); expect(w.asked).toBe(1);
  });
  it('smette di aspettare dopo cinque minuti, e non insiste se è stato scollegato apposta', async () => {
    const w = pulse(), hub = w.open(); await hub.connectHeart(); hub.disconnectHeart(true); void hub.awake('bike'); await later(1000); expect(hub.state).toMatchObject({ heart: 'off', known: { heart: 'Pixel Watch' } });
    void hub.again('heart'); await later(1000); expect(hub.state.heart).toBe('waiting'); await later(301_000); expect(hub.state.heart).toBe('off');
    void hub.again('heart'); await later(10); expect(hub.state.heart).toBe('waiting'); hub.disconnectHeart(); w.hear(); await later(10); expect(hub.state.heart).toBe('off'); expect(w.joined).toBe(1);
  });
  it('un orologio che rifiuta la prima volta, perché si sta abbinando, si collega lo stesso', async () => {
    let n = 0; const m = hubWith({ name: 'Pixel Watch', has: async () => true, read: async () => bytes(), write: async () => {}, subscribe: async () => { if (n++ < 1) throw new Error('GATT'); } }), p = m.hub.connectHeart();
    await later(5000); await p; expect(m.hub.state.heart).toBe('on'); expect(m.log).toEqual(['connect']);
  });
  it('un orologio collegato ma muto viene richiamato, senza insistere per sempre', async () => {
    let n = 0; const m = hubWith({ name: 'Pixel Watch', has: async () => true, read: async () => bytes(), write: async () => {}, subscribe: async (_, __, f) => { if (++n === 2) f(bytes(0, 77)); } }), p = m.hub.connectHeart();
    await later(10); await p; await later(27_000); expect(n).toBe(2); expect(m.hub.heartRate()).toBe(77); await later(300_000); expect(n).toBe(5); expect(m.hub.state.heart).toBe('on'); expect(m.hub.report).toContain('senza battito');
  });
  it('dove il browser dimentica, il pulsante Ricollega vale finché l\'app resta aperta', async () => {
    const w = pulse({ hears: false, keeps: false }), hub = w.open(); await hub.connectHeart(); hub.disconnectHeart(true); expect(hub.state.known?.heart).toBe('Pixel Watch');
    await hub.again('heart'); expect(hub.state.heart).toBe('on'); expect(w.asked).toBe(1); const next = w.open(); await next.awake('bike'); expect(next.state.heart).toBe('off'); expect(next.state.known?.heart).toBeUndefined();
  });
});
