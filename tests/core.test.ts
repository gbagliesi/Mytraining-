import { describe, expect, it, vi } from 'vitest';
import plugin from '../public/esempi/plugin-cyclette.json';
import pack from '../public/esempi/livelli-dolomiti.json';
import { Coach } from '../src/coach/coach';
import { kcalPerMinute, maxHeartRate, speedFromPower, stepCadence, zoneOf } from '../src/core/body';
import { control, parseFeatures, parseFtms } from '../src/core/ftms';
import { iconsole, IconsoleReader, parseStatus } from '../src/core/iconsole';
import { athleteLevel, xpFor } from '../src/core/levels';
import { checkPack } from '../src/core/packs';
import { cyclingPowerParser, parseHeartRate, parseRunning, RevolutionCounter } from '../src/core/sensors';
import { SessionRecorder, toTcx } from '../src/core/session';
import { DEFAULT_PROFILE, MACHINE_KINDS } from '../src/core/types';
import { duration, locate, targetsFor, WORKOUTS } from '../src/core/workouts';
import { checkDescriptor, decode, encode } from '../src/plugins/descriptor';
import { DeviceHub } from '../src/plugins/hub';
import type { BleTransport, Gatt } from '../src/ble/transport';
import { fullUuid } from '../src/ble/transport';
import { Simulator } from '../src/plugins/simulator';

const dv = (...b: number[]) => new DataView(new Uint8Array(b).buffer);
const P = { ...DEFAULT_PROFILE, birthYear: new Date().getFullYear() - 40 };

describe('FTMS', () => {
  it('reads an indoor bike: speed, cadence, distance, resistance, power, heart rate', () => {
    // flags: cadence(2) distance(4) resistance(5) power(6) heart rate(9)
    expect(parseFtms('bike', dv(0x74, 0x02, 0xc4, 0x09, 0xb4, 0x00, 0x10, 0x27, 0x00, 0x08, 0x00, 0xc8, 0x00, 0x8c)))
      .toEqual({ speedKmh: 25, cadence: 90, distanceM: 10000, resistance: 8, power: 200, heartRate: 140 });
  });
  it('honours the inverted More Data bit', () => {
    expect(parseFtms('bike', dv(0x41, 0x00, 0x96, 0x00))).toEqual({ power: 150 });
  });
  it('reads a treadmill with slope, energy and unavailable heart rate', () => {
    // distance(2) incline(3) energy(7) heart rate(8)
    expect(parseFtms('treadmill', dv(0x8c, 0x01, 0xe8, 0x03, 0xf4, 0x01, 0x00, 0x23, 0x00, 0xff, 0x7f, 0x2a, 0x00, 0xff, 0xff, 0xff, 0xff)))
      .toEqual({ speedKmh: 10, distanceM: 500, incline: 3.5, kcal: 42 });
  });
  it('reads an elliptical with either a 24-bit or a 16-bit flags field', () => {
    const body = [0x20, 0x03, 0x78, 0x00, 0x76, 0x00, 0xe8, 0x03, 0x78, 0x00]; // 8 km/h, 120 steps/min, 100 strides, 120 W
    const want = { speedKmh: 8, cadence: 120, steps: 200, power: 120 };
    expect(parseFtms('elliptical', dv(0x18, 0x01, 0x00, ...body))).toEqual(want);
    expect(parseFtms('elliptical', dv(0x18, 0x01, ...body))).toEqual(want);
  });
  it('reads a rower and turns pace into speed', () => {
    // distance(2) pace(3) power(5)
    expect(parseFtms('rower', dv(0x2c, 0x00, 0x34, 0x0a, 0x00, 0xe8, 0x03, 0x00, 0x78, 0x00, 0xb4, 0x00)))
      .toEqual({ cadence: 26, steps: 10, distanceM: 1000, speedKmh: 15, power: 180 });
  });
  it('survives truncated packets', () => {
    for (const k of MACHINE_KINDS) for (let n = 0; n < 6; n++) expect(() => parseFtms(k, dv(...Array(n).fill(0xff)))).not.toThrow();
  });
  it('writes control commands', () => {
    expect([...control.power(200)]).toEqual([5, 200, 0]);
    expect([...control.incline(-1.5)]).toEqual([3, 0xf1, 0xff]);
    expect([...control.simulation(4.5)]).toEqual([0x11, 0, 0, 0xc2, 0x01, 40, 51]);
    expect(parseFeatures(dv(0, 0, 0, 0, 0x0c, 0x20, 0, 0))).toEqual({ speed: false, incline: false, resistance: true, power: true, simulation: true });
  });
});

describe('iConsole+', () => {
  const status = [0xf0, 0xb2, 1, 1, 6, 31, 1, 86, 1, 53, 1, 12, 1, 43, 2, 33, 12, 6, 9, 2];
  const full = [...status, status.reduce((a, b) => (a + b) & 255, 0)];
  it('reads a status packet split in two, after noise', () => {
    const r = new IconsoleReader();
    expect(r.push(dv(0x00, 0xf0, 0x99, ...full.slice(0, 7)))).toEqual([]);
    const [p] = r.push(dv(...full.slice(7)));
    expect(parseStatus(p, 'elliptical')).toEqual({ speedKmh: 8.5, cadence: 104, kcal: 42, power: 110.5, resistance: 8, heartRate: 132 });
  });
  it('reads consoles that leave out the last byte, one packet after the other', () => { const s = status.slice(0, -1), p = [...s, s.reduce((a, b) => (a + b) & 255, 0)], r = new IconsoleReader(); expect([...r.push(dv(...p, ...p)), ...r.push(dv(...p))].length).toBe(3); });
  it('drops packets with a wrong checksum', () => { const r = new IconsoleReader(); expect(r.push(dv(...full.slice(0, -1), 0))).toEqual([]); });
  it('builds the known commands', () => {
    expect([...iconsole.hello()]).toEqual([0xf0, 0xa0, 1, 1, 0x92]); expect([...iconsole.level(12)]).toEqual([0xf0, 0xa6, 1, 1, 13, 0xa5]);
  });
});

describe('sensors', () => {
  it('reads heart rate in both widths and ignores nonsense', () => {
    expect(parseHeartRate(dv(0x00, 141))).toBe(141);
    expect(parseHeartRate(dv(0x01, 0x8d, 0x00))).toBe(141);
    expect(parseHeartRate(dv(0x00, 0))).toBeUndefined();
  });
  it('doubles running cadence into steps', () => expect(parseRunning(dv(0, 0x00, 0x03, 82)).cadence).toBe(164));
  it('derives cadence across a counter rollover and drops to zero when the crank stops', () => {
    const c = new RevolutionCounter();
    c.push(65535, 65000, 0);
    expect(c.push(1, (65000 + 1365) % 65536, 1300)).toBeCloseTo(90, 0);
    expect(c.push(1, (65000 + 1365) % 65536, 1900)).toBeCloseTo(90, 0); // a late packet is not a slower rider
    expect(c.push(1, (65000 + 1365) % 65536, 3300)).toBeLessThan(40);
    expect(c.push(1, (65000 + 1365) % 65536, 4500)).toBe(0);
  });
  it('reads cycling power with crank data', () => {
    const p = cyclingPowerParser();
    p(dv(0x20, 0, 0xc8, 0, 10, 0, 0, 0));
    expect(p(dv(0x20, 0, 0xc8, 0, 11, 0, 0x00, 0x04))).toEqual({ power: 200, cadence: 60 });
  });
});

describe('body', () => {
  it('has sane zones, energy and speed', () => {
    expect(maxHeartRate(P)).toBe(180);
    expect(zoneOf(80, P)).toBe(0); expect(zoneOf(130, P)).toBe(3); expect(zoneOf(170, P)).toBe(5);
    expect(kcalPerMinute('treadmill', { speedKmh: 10 }, P)).toBeCloseTo(13.3, 0);
    expect(kcalPerMinute('bike', { power: 200 }, P)).toBeGreaterThan(11);
    expect(kcalPerMinute('bike', { power: 0, speedKmh: 0 }, P)).toBe(0);
    expect(speedFromPower(200, 0, 72)).toBeGreaterThan(30); expect(speedFromPower(200, 0, 72)).toBeLessThan(38);
    expect(speedFromPower(200, 8, 72)).toBeLessThan(12);
    expect(stepCadence(0)).toBe(0); expect(stepCadence(10)).toBeGreaterThan(155);
  });
});

describe('workouts', () => {
  it('gives every built-in programme sane targets on every machine and intensity', () => {
    for (const w of WORKOUTS) {
      expect(duration(w)).toBeGreaterThan(600);
      for (const k of w.kinds) for (const intensity of [1, 10]) for (const b of w.blocks) {
        const t = targetsFor(k, b, { ...P, intensity });
        if (k === 'treadmill') { expect(t.speedKmh).toBeGreaterThan(1.5); expect(t.speedKmh).toBeLessThan(21); } else { expect(t.power).toBeGreaterThan(15); expect(t.power).toBeLessThan(420); }
        expect(t.resistance).toBeLessThanOrEqual(1);
      }
    }
  });
  it('locates blocks and ends', () => {
    const w = WORKOUTS.find((x) => !x.free)!;
    expect(locate(w, 0)!.index).toBe(0); expect(locate(w, 180)!.index).toBe(1); expect(locate(w, duration(w))).toBeUndefined();
  });
  it('installs the sample pack and explains bad ones', () => {
    expect(checkPack(pack).workouts).toHaveLength(4);
    expect(() => checkPack({ ...pack, workouts: [{ ...pack.workouts[0], difficulty: 'x' }] })).toThrow(/difficulty/);
    expect(() => checkPack(plugin)).toThrow(/pacchetto di livelli/);
  });
});

describe('session', () => {
  it('integrates distance and prefers machine counters', () => {
    const r = new SessionRecorder('treadmill', P);
    for (let i = 0; i < 600; i++) r.tick({ speedKmh: 9 }, 1, { effort: 0.7 });
    expect(r.distanceM).toBeCloseTo(1500, 0); expect(r.count).toBeGreaterThan(1500); expect(r.countEstimated).toBe(true);
    const q = new SessionRecorder('treadmill', P);
    for (let i = 0; i <= 60; i++) q.tick({ speedKmh: 9, distanceM: 5000 + i * 3, steps: 900 + i * 2 }, 1);
    expect(q.count).toBeCloseTo(123, -1); expect(q.countEstimated).toBe(false); expect(q.distanceM).toBeCloseTo(182, -1);
  });
  it('ignores a machine counter reset', () => {
    const r = new SessionRecorder('bike', P);
    r.tick({ speedKmh: 30, distanceM: 9000 }, 1); r.tick({ speedKmh: 30, distanceM: 9010 }, 1); r.tick({ speedKmh: 30, distanceM: 0 }, 1); r.tick({ speedKmh: 30, distanceM: 8 }, 1);
    expect(r.distanceM).toBeCloseTo(26, 0);
  });
  it('produces a well-formed TCX', () => {
    const r = new SessionRecorder('bike', P);
    for (let i = 0; i < 30; i++) r.tick({ speedKmh: 30, power: 200, cadence: 90, heartRate: 150 }, 1);
    const x = toTcx(r.finish({ title: 't', scene: 'costa', source: 's', completed: true, startedAt: '2026-01-01T10:00:00.000Z' }));
    expect(x).toContain('Sport="Biking"'); expect(x.match(/<Trackpoint>/g)!.length).toBe(6); expect(x).toContain('<Watts>200</Watts>');
  });
  it('levels grow with experience', () => {
    expect(athleteLevel(0).level).toBe(1); expect(athleteLevel(xpFor(7)).level).toBe(7); expect(athleteLevel(xpFor(7) - 1).level).toBe(6); expect(athleteLevel(xpFor(7)).tier).toBe('Attivo');
  });
});

describe('installable plugins', () => {
  const d = checkDescriptor(plugin);
  it('decodes packets and encodes commands with a checksum', () => {
    expect(decode(d, dv(0xf0, 0xb2, 1, 1, 0x00, 0xfa, 0, 88, 0, 12, 0x05, 0xdc))).toEqual({ speedKmh: 25, cadence: 88, distanceM: 1200, power: 150 });
    expect(decode(d, dv(0xf0, 0xff, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0))).toEqual({});
    expect([...encode(d.commands!.resistance!, 12)]).toEqual([0xf0, 0xa6, 1, 1, 12, 0xa4]);
    expect(encode(d.commands!.resistance!, 99)[4]).toBe(24);
  });
  it('rejects malformed descriptors', () => {
    for (const bad of [null, {}, { ...plugin, id: 'standard.x' }, { ...plugin, kind: 'auto' }, { ...plugin, packets: [] }, { ...plugin, write: undefined },
      { ...plugin, commands: { resistance: { bytes: 'zz {v}', type: 'u8', min: 1, max: 2 } } }]) expect(() => checkDescriptor(bad)).toThrow();
  });
});

describe('device hub', () => {
  const rig = () => {
    const subs: Record<string, (d: DataView) => void> = {}, writes: number[][] = [];
    const reads: Record<number, DataView> = { 0x2acc: dv(0, 0, 0, 0, 0x02, 0, 0, 0), 0x2ad5: dv(0, 0, 0x96, 0, 5, 0) };
    const g: Gatt = {
      name: 'TREAD', has: async (s, c) => fullUuid(s) === fullUuid(0x1826) && [0x2acd, 0x2ad9].includes(c as number),
      read: async (_s, c) => reads[c as number], subscribe: async (_s, c, cb) => { subs[fullUuid(c)] = cb; },
      write: async (_s, _c, b) => { writes.push([...b]); queueMicrotask(() => subs[fullUuid(0x2ad9)](dv(0x80, b[0], 1))); },
    };
    const ble: BleTransport = { available: () => true, request: async () => ({ id: '1', name: 'TREAD', connect: async () => g, disconnect: () => {}, onDrop: () => {} }) };
    return { hub: new DeviceHub(() => {}, ble), subs, writes };
  };
  it('connects a treadmill, sets the slope and never drives the belt', async () => {
    const { hub, subs, writes } = rig();
    await hub.connectMachine('treadmill');
    expect(hub.state.machine).toBe('on'); expect(hub.link!.capabilities.incline).toBe(true);
    await hub.link!.apply({ speedKmh: 14, incline: 22 });
    expect(writes).toEqual([[0], [3, 150, 0]]);
    subs[fullUuid(0x2acd)](dv(0, 0, 0xe8, 3));
    expect(hub.sample()!.speedKmh).toBe(10);
    vi.spyOn(performance, 'now').mockReturnValue(performance.now() + 5000);
    expect(hub.sample()!.speedKmh).toBe(0);
    vi.restoreAllMocks();
  });
  it('says which kind to choose when the wrong one is picked', async () => {
    const { hub } = rig(); await hub.connectMachine('bike');
    expect(hub.state.machine).toBe('off'); expect(hub.state.error).toMatch(/Scegli Tapis roulant/);
  });
});

describe('coach and simulator', () => {
  it('every press of + or − changes the target', () => {
    for (const kind of ['bike', 'elliptical', 'rower', 'treadmill'] as const) for (let k = -6; k < 6; k++) { const of = (n: number) => { const t = targetsFor(kind, WORKOUTS[1].blocks[0], DEFAULT_PROFILE, n); return t.power ?? t.speedKmh!; }; expect(of(k + 1), `${kind} ${k}`).toBeGreaterThan(of(k)); }
  });
  it('announces blocks, corrects, and does not chatter', () => {
    const w = WORKOUTS[2], c = new Coach(w, 'bike', 'Ada'); let lines = 0;
    for (let t = 0; t < duration(w); t++) { const b = locate(w, t)!.block; if (c.update(t, 1, { power: 60, cadence: 60 }, targetsFor('bike', b, P), 2)) lines++; }
    expect(lines).toBeGreaterThan(w.blocks.length - 1); expect(lines).toBeLessThan(duration(w) / 15);
  });
  it('simulated athlete reaches the target on every machine', () => {
    for (const k of MACHINE_KINDS) {
      const s = new Simulator(k, P), t = targetsFor(k, { phase: 'ritmo', seconds: 60, effort: 0.8 }, P); let x = s.step(1, t, 1, true);
      for (let i = 0; i < 240; i++) x = s.step(1, t, 1, true);
      expect(x.speedKmh).toBeGreaterThan(4); expect(x.heartRate).toBeGreaterThan(115); expect(x.heartRate).toBeLessThan(175);
      if (t.power) expect(Math.abs(x.power! / t.power - 1)).toBeLessThan(0.1);
    }
  });
});
