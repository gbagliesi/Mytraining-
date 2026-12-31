import { drawPlan, lapAt } from '../src/core/tour';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Engine, type Setup } from '../src/app/engine';
import type { SessionRecord } from '../src/core/session';
import { SessionRecorder, toTcx } from '../src/core/session';
import { DEFAULT_PROFILE, MACHINE_KINDS, type Sample } from '../src/core/types';
import { duration, WORKOUTS } from '../src/core/workouts';
import type { DeviceHub } from '../src/plugins/hub';

beforeEach(() => { (globalThis as { window?: unknown }).window ??= globalThis; });
const by = (id: string) => WORKOUTS.find((w) => w.id === id)!;
/** Runs a workout in simulated time. `read` plays the machine; without it nothing is connected. */
function run(o: Partial<Setup> & { workoutId: string; seconds?: number; intensity?: number; heart?: number; read?: (t: number, e: Engine) => Sample; act?: (t: number, e: Engine) => void }) {
  let t = 0, end: SessionRecord | undefined; const lines: string[] = [], hints: (number | undefined)[] = [], workout = by(o.workoutId), eng: { e?: Engine } = {};
  const link = { capabilities: {}, start: async () => {}, apply: async () => {}, release: async () => {}, close() {} }, hub = { link: o.read && link, heartRate: () => o.heart, sample: () => o.read?.(t, eng.e!) } as unknown as DeviceHub;
  const e = (eng.e = new Engine({ kind: 'bike', source: o.read ? 'macchina' : 'manuale', sceneName: 's', ...o, workout }, { ...DEFAULT_PROFILE, voice: false, sound: false, intensity: o.intensity ?? 4 }, hub, { gesture() {}, ended: (r) => { end = r; }, snapshot() {} }));
  let last: string | undefined; for (; t < (o.seconds ?? duration(workout) + 5) && !end; t += 0.5) { o.act?.(t, e); e.frame(0.5); hints.push(e.hud.miss); if (e.hud.line && e.hud.line !== last) lines.push(e.hud.line); last = e.hud.line; }
  e.dispose(); return { e, r: end ?? e.record(false), lines, hints };
}
const PRAISE = /perfetto|preciso|Esatto|Bel ritmo/;

describe('allenamento senza attrezzo collegato', () => {
  it('le calorie seguono lo sforzo del programma, anche sul tapis roulant', () => {
    const k = [1, 4, 10].map((intensity) => run({ workoutId: 'fondo-dolce', intensity }).r.kcal); expect(k[0]).toBeLessThan(130); expect(k[1]).toBeGreaterThan(k[0] * 1.3); expect(k[2]).toBeGreaterThan(k[1] * 1.4);
    for (const kind of MACHINE_KINDS) expect(run({ workoutId: 'primo-passo', kind }).r.kcal).toBeGreaterThan(30);
  });
  it('la ripresa reale va avanti, ma la distanza non viene salvata', () => { const { e, r } = run({ workoutId: 'primo-passo', seconds: 300 }); expect(e.roadM).toBeGreaterThan(1000); expect(r.distanceM).toBe(0); });
  it('l\'istruttore non loda quello che non può misurare', () => { expect(run({ workoutId: 'fondo-dolce' }).lines.filter((l) => PRAISE.test(l))).toEqual([]); const free = run({ workoutId: 'libero', seconds: 5 * 3600 }); expect(free.lines.some((l) => PRAISE.test(l) || /metà/.test(l))).toBe(false); expect(free.e.hud.status).toBe('corre'); });
  it('la cadenza presunta non finisce nel file per Strava', () => { expect(toTcx(run({ workoutId: 'primo-passo' }).r)).not.toContain('<Cadence>'); });
});
describe('allenamento con la macchina', () => {
  it('una macchina senza watt non viene spinta a fare di più', () => { const x = run({ workoutId: 'fondo-dolce', read: (_, e) => ({ cadence: e.hud.targets.cadence ?? 80, speedKmh: 20 }) }); expect(x.hints.filter((m) => m && Math.abs(m) >= 0.1).length).toBeLessThan(x.hints.length * 0.02); expect(x.lines.some((l) => /spingi un filo/.test(l))).toBe(false); expect(x.e.recorder.live.power).toBeUndefined(); });
  it('senza dati confrontabili non inventa un tempo in obiettivo', () => { expect(run({ workoutId: 'primo-passo', read: () => ({ speedKmh: 20 }) }).r.accuracy).toBe(0); });
  it('quello che succede in pausa non entra nei totali', () => { let m = 0; const { r } = run({ workoutId: 'primo-passo', kind: 'treadmill', seconds: 480, read: () => ({ speedKmh: 6, distanceM: (m += 6 / 7.2) }), act: (t, e) => { if (t === 60) e.pause(); if (t === 260) e.resume(); } }); expect(r.distanceM / r.seconds).toBeCloseTo(6 / 3.6, 1); });
  it('il dislivello di una cyclette è quello che i watt permettono', () => { const flat = run({ workoutId: 'passo-alpino', intensity: 4, read: (_, e) => ({ power: e.hud.targets.power ?? 100, speedKmh: 30, cadence: 75 }) }).r.climbM; expect(flat).toBeGreaterThan(100); expect(flat).toBeLessThan(400); expect(WORKOUTS.filter((w) => w.kinds.includes('rower') && w.blocks.some((b) => b.incline))).toEqual([]); });
  it('una cyclette che dà sempre 1,23 watt a pedalata alza gli obiettivi, che restano raggiungibili e in ordine', () => {
    const heavy = (_: number, e: Engine) => { const c = e.hud.targets.cadence ?? 68; return { cadence: c, power: Math.round((c * 1.23) / 5) * 5, speedKmh: 17 }; }, x = run({ workoutId: 'primo-passo', intensity: 2, read: heavy });
    expect(x.lines.some((l) => /togli un po' di resistenza/.test(l))).toBe(true); expect(x.lines.filter((l) => /Adeguo gli obiettivi/.test(l))).toHaveLength(1); expect(Math.abs(x.hints.filter((h) => h !== undefined).at(-1)!)).toBeLessThan(0.15); expect(x.e.hud.targets.power).toBeGreaterThan(55);
    // Heavy by choice for a while, then the knob goes down: the goals come back.
    const y = run({ workoutId: 'primo-passo', intensity: 2, read: (t, e) => { const c = e.hud.targets.cadence ?? 68; return { cadence: c, power: t < 100 ? 120 : 40, speedKmh: 17 }; } }); expect(y.e.hud.targets.power).toBeLessThan(55);
  });
  it('saltare fino in fondo non completa il programma', () => { const { r } = run({ workoutId: 'primo-passo', act: (t, e) => { if (t > 5) e.skip(); } }); expect(r.completed).toBe(false); expect(run({ workoutId: 'primo-passo' }).r.completed).toBe(true); });
  it('la copia di sicurezza e il risultato sono lo stesso allenamento', () => { const s = new SessionRecorder('bike', DEFAULT_PROFILE), meta = { title: '', scene: '', source: '', completed: false, startedAt: new Date().toISOString() }; expect(s.finish(meta).id).toBe(s.finish(meta).id); });
});
it('non accetta chiavi ereditate in un pacchetto', async () => { const { checkPack } = await import('../src/core/packs'), { default: pack } = await import('../public/esempi/livelli-dolomiti.json'); const bad = structuredClone(pack) as { workouts: { blocks: { phase: string }[] }[] }; bad.workouts[0].blocks[0].phase = 'constructor'; expect(() => checkPack(bad)).toThrow(/phase/); vi.restoreAllMocks(); });

describe('mappa del percorso', () => {
  it('conta i giri e mette il segno nel punto raggiunto', () => {
    expect(lapAt({ metres: 1000 }, 250)).toEqual({ lap: 1, into: 250, share: 0.25 }); expect(lapAt({ metres: 1000 }, 2100)).toMatchObject({ lap: 3, into: 100 });
    const p = drawPlan([{ x: 0, z: 0 }, { x: 100, z: 0 }, { x: 100, z: 100 }, { x: 0, z: 100 }, { x: 0, z: 0 }], 120, 10); expect(p.at(0)).toEqual({ x: 10, y: 10 }); expect(p.at(0.5)).toEqual({ x: 110, y: 110 }); expect(p.at(0.125)).toEqual({ x: 60, y: 10 }); expect(p.done(0.125)).toBe('M10.0 10.0L60.0 10.0');
  });
});
