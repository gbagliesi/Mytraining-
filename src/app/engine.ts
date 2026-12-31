import { isTv } from './tv';
import { Coach, FIXED, gap } from '../coach/coach';
import { beep, hush, speak } from '../coach/voice';
import { stepCadence, threshold, zoneOf } from '../core/body';
import { locateOnTrack } from '../core/film';
import { LightestLoad } from '../core/lightest';
import { load, save } from '../core/storage';
import { SessionRecorder, type SessionRecord } from '../core/session';
import type { MachineKind, Profile, Sample, Targets } from '../core/types';
import { type Block, duration, locate, targetsFor, type Workout } from '../core/workouts';
import type { Film } from '../film/library';
import type { DeviceHub } from '../plugins/hub';
import { Simulator } from '../plugins/simulator';
import type { WorldState } from '../world/world';

/** Where the numbers come from: a connected machine, the person following along on an unconnected one, or a simulated try-out. */
export type Source = 'macchina' | 'manuale' | 'prova';
export interface Setup { workout: Workout; kind: MachineKind; source: Source; sceneName: string; film?: Film }
export interface Hud {
  status: 'attesa' | 'corre' | 'pausa' | 'fine'; t: number; total: number; index: number; block?: Block; remaining: number; next?: Block;
  targets: Targets; live: Sample; zone: number; distanceM: number; count: number; countEstimated: boolean; kcal: number; climbM: number; grade: number;
  line?: string; trim: number; resist?: number; drive: number; miss?: number; trained: number;
}
export interface EngineHooks { gesture(g: import('../coach/coach').Gesture, seconds: number): void; ended(r: SessionRecord): void; snapshot(r: SessionRecord): void }

/** Rhythm to show when a machine sends its speed but never a cadence: it follows the speed, so that slowing down is seen. */
const CRUISE: Record<MachineKind, number> = { bike: 25, elliptical: 10, rower: 10, treadmill: 10 };
const rhythm = (kind: MachineKind, speedKmh: number, usual: number) => (kind === 'treadmill' ? speedKmh * 14 : usual * 0.8 * Math.min(1.4, speedKmh / CRUISE[kind]));

const MOVE = (s: Sample | undefined) => !!s && ((s.speedKmh ?? 0) > 0.8 || (s.cadence ?? 0) > 8 || (s.power ?? 0) > 8);

/** Runs one workout: reads the machine, advances the programme, drives the machine, feeds the scene. No React in here. */
export class Engine {
  hud: Hud;
  readonly recorder: SessionRecorder;
  /** Metres along the road or the footage. Without a machine they come from the programme and are not saved as distance. */
  get roadM() { return this.setup.source === 'manuale' ? this.road : this.recorder.distanceM; }
  readonly world: WorldState = { speedKmh: 0, cadence: 0, effort: 0.4 };
  private light: LightestLoad;
  private coach: Coach; private sim?: Simulator; private subs = new Set<() => void>();
  private t = 0; private trim = 0; private drive = 1; private still = 0; private coachClock = 0; private hudClock = 0; private saveClock = 0; private lineLeft = 0; private lastCount = -1; private sent = ''; private sentTo?: object; private retryIn = 0; private road = 0; private started = new Date().toISOString(); private greeted = false; private cadenced = false; private disposed = false;

  constructor(readonly setup: Setup, private profile: Profile, private hub: DeviceHub, private hooks: EngineHooks) {
    this.recorder = new SessionRecorder(setup.kind, profile);
    this.coach = new Coach(setup.workout, setup.kind, profile.name.trim());
    this.light = new LightestLoad(setup.source === 'macchina' ? load<Record<string, number>>('minimi', {})[this.machineName] : 0);
    if (setup.source === 'prova') this.sim = new Simulator(setup.kind, profile);
    this.hud = { status: setup.source === 'macchina' ? 'attesa' : 'corre', t: 0, total: duration(setup.workout), index: 0, block: setup.workout.blocks[0], remaining: setup.workout.blocks[0].seconds, next: setup.workout.blocks[1], targets: {}, live: {}, zone: 0, distanceM: 0, count: 0, countEstimated: false, kcal: 0, climbM: 0, grade: 0, trim: 0, drive: 1, trained: 0 };
    void this.link?.start().catch(() => undefined);
  }
  subscribe = (f: () => void) => { this.subs.add(f); return () => { this.subs.delete(f); }; };
  snapshot = () => this.hud;

  pause() { if (this.hud.status === 'corre' || this.hud.status === 'attesa') { this.set({ status: 'pausa' }); hush(); this.sent = ''; void this.link?.release().catch(() => undefined); } }
  resume() { if (this.hud.status === 'pausa') { this.still = 0; void this.link?.start().catch(() => undefined); this.set({ status: this.setup.source === 'macchina' ? 'attesa' : 'corre' }); } }
  /** One step is 5% of effort. */
  /** The + and − buttons: 5% of the target per press. In a free ride there is no target, so they move the machine's resistance. */
  adjust(d: number) {
    const { workout } = this.setup;
    if (workout.free) {
      // One press is one level, counted from where the machine is now.
      const n = this.link?.levels, now = this.hud.live.resistance, from = this.resist ?? (n && now ? (now - 1) / (n - 1) : 0.25), to = Math.max(0, Math.min(1, from + d * (n && n <= 40 ? 1 / (n - 1) : 0.05)));
      this.resist = to; this.lineLeft = 2.5; this.set({ resist: to, line: n ? `Livello ${Math.round(1 + to * (n - 1))} di ${n}` : `Resistenza al ${Math.round(to * 100)}%` }); return;
    }
    this.trim = Math.max(-6, Math.min(6, this.trim + d));
    const t = this.goals(this.hud.block ?? workout.blocks[0]), goal = this.hud.targets.power === undefined && t.power ? '' : t.power ? `${t.power} W` : `${String(t.speedKmh).replace('.', ',')} km/h`;
    this.lineLeft = 2.5; this.set({ trim: this.trim, line: `Intensità ${100 + this.trim * 5}%${goal && `, obiettivo ${goal}`}` });
  }
  /** Resistance chosen by hand in a free ride, 0..1. Until then the machine keeps its own. */
  private resist?: number;
  setDrive(v: number) { this.drive = v; this.set({ drive: v }); }
  skip() { const at = locate(this.setup.workout, this.t); if (at && at.next) this.t += at.remaining; }

  private get machineName() { return this.hub.state?.machineName ?? ''; }
  /** What to ask in a block. On a machine that cannot go as low as the programme, every goal moves up by the same watts. */
  private goals(b: Block): Targets {
    const { kind, workout, source } = this.setup, t = targetsFor(kind, b, this.profile, this.trim); if (!t.power || source !== 'macchina' || !this.light.k) return t;
    return { ...t, power: t.power + this.light.lift(workout.blocks.map((x) => targetsFor(kind, x, this.profile, this.trim))) };
  }
  private get link() { return this.setup.source === 'macchina' ? this.hub.link : undefined; }

  /** Advances by `dt` seconds of real time. */
  frame(dt: number) {
    const h = this.hud, { workout, kind, source, film } = this.setup;
    if (h.status === 'fine' || this.disposed) return;
    dt = Math.min(dt, 1);
    const at = locate(workout, this.t); if (!at) { this.finish(this.recorder.seconds >= duration(workout) * 0.6); return; } // skipping to the end does not complete a programme
    const filmed = film?.tracked ? locateOnTrack(film.track, this.roadM).grade : undefined;
    const targets: Targets = workout.free ? { incline: Math.max(0, filmed ?? 0), ...(this.resist !== undefined ? { resistance: this.resist } : {}) } : this.goals(at.block), grade = filmed ?? targets.incline ?? 0;
    if (at.block.level !== undefined && this.link?.capabilities.resistance) delete targets.power; // the machine follows the levels, the person only keeps the cadence
    const paused = h.status === 'pausa';
    let s: Sample | undefined;
    if (this.sim) s = this.sim.step(dt, { ...targets, incline: Math.max(-6, grade) }, this.drive, !paused);
    else if (source === 'macchina') s = this.hub.sample();
    else s = { heartRate: this.hub.heartRate() };
    s ??= {};
    const moving = source !== 'macchina' || MOVE(s);
    this.still = moving ? 0 : this.still + dt;
    // The clock waits for the athlete: it starts with the first pedal stroke and stops a few seconds after the last.
    const status = paused ? 'pausa' : moving || (h.status === 'corre' && this.still < 5) ? 'corre' : 'attesa', running = status === 'corre';
    const th = threshold(kind, this.profile), manualCadence = kind === 'treadmill' ? stepCadence(targets.speedKmh ?? th.speedKmh * 0.6, this.profile.heightCm) : targets.cadence ?? th.cadence;
    const usual = targetsFor(kind, at.block, this.profile), assumed: Sample = kind === 'treadmill' ? { cadence: manualCadence, speedKmh: targets.speedKmh ?? usual.speedKmh, incline: grade } : { cadence: manualCadence, power: targets.power ?? usual.power };
    if (!running) this.recorder.mark(s);
    if (!this.greeted && running) { this.greeted = true; if (this.t === 0) this.say(this.coach.greet(this.profile.coach === 'giulia' ? 'Giulia' : 'Marco')); }
    if (running) {
      this.t += dt;
      const miss = workout.free || source === 'manuale' ? undefined : gap(s, targets);
      this.recorder.tick(s, dt, { grade, effort: at.block.effort, ...(miss !== undefined ? { onTarget: Math.abs(miss) <= 0.1 } : {}), ...(source === 'manuale' ? { assumed } : {}) });
      if (source === 'macchina' && !workout.free) {
        const news = this.light.push(dt, s, targets);
        if (news === 'ask') this.say({ text: FIXED.lighter, gesture: 'talk' });
        else if (news) { save('minimi', { ...load('minimi', {}), [this.machineName]: this.light.k }); this.say({ text: `Adeguo gli obiettivi alla tua macchina: ora ${this.goals(at.block).power} watt.`, say: FIXED.adapted, gesture: 'thumbs' }); }
      }
      this.coachClock += dt;
      if (this.coachClock >= 1 && this.lineLeft <= 0) { const line = this.coach.update(this.t, this.coachClock, s, source === 'manuale' || workout.free ? {} : targets, zoneOf(s.heartRate, this.profile)); this.coachClock = 0; if (line) this.say(line); }
      const left = Math.ceil(at.remaining); if (left !== this.lastCount) { if (this.profile.sound && !workout.free && at.next && left <= 3 && left > 0) beep(left === 1); this.lastCount = left; }
      this.saveClock += dt; if (this.saveClock > 10) { this.saveClock = 0; if (source !== 'prova') this.hooks.snapshot(this.record(false)); }
    }
    this.lineLeft -= dt;
    this.retryIn -= dt; if (running) this.send(targets, grade);
    const live = this.recorder.live, w = this.world;
    if (source === 'manuale') { w.cadence = running ? manualCadence : 0; w.speedKmh = running ? { bike: 25, elliptical: 11, rower: 10.5, treadmill: targets.speedKmh ?? th.speedKmh * 0.6 }[kind] * (kind === 'treadmill' ? 1 : 0.6 + 0.5 * at.block.effort * (1 + this.trim * 0.05)) : 0; }
    else if (paused || !running) { w.speedKmh = 0; w.cadence = 0; } else { w.speedKmh = live.speedKmh; this.cadenced ||= (s.cadence ?? 0) > 0; w.cadence = live.cadence || (this.cadenced ? 0 : rhythm(kind, live.speedKmh, th.cadence)); }
    w.effort = Math.min(1.3, live.power ? live.power / th.power : at.block.effort);
    if (source === 'manuale') this.road += (w.speedKmh / 3.6) * dt;
    this.hudClock += dt;
    if (this.hudClock > (isTv ? 0.45 : 0.2) || status !== h.status || at.index !== h.index) {
      this.hudClock = 0; const r = this.recorder;
      this.set({ status, t: this.t, index: at.index, block: at.block, remaining: at.remaining, next: at.next, targets, live: source === 'manuale' ? { heartRate: s.heartRate } : { ...live, heartRate: s.heartRate }, zone: zoneOf(s.heartRate, this.profile), distanceM: r.distanceM, count: r.count, countEstimated: r.countEstimated, kcal: r.kcal, climbM: r.climbM, grade: kind === 'rower' ? 0 : grade, trained: r.seconds, miss: workout.free || source === 'manuale' ? undefined : gap(s, targets), line: this.lineLeft > 0 ? this.hud.line : undefined });
    }
  }
  private send(t: Targets, grade: number) {
    const l = this.link; if (!l || this.retryIn > 0) return;
    if (l !== this.sentTo) { this.sentTo = l; this.sent = ''; } // a new connection knows nothing of the old targets
    const want = { ...t, incline: Math.round(grade * 2) / 2, ...(t.resistance !== undefined ? { resistance: Math.round(t.resistance * 50) / 50 } : {}) }, key = JSON.stringify(want);
    if (key === this.sent) return; this.sent = key;
    void l.apply(want).catch(() => { this.sent = ''; this.retryIn = 10; });
  }
  private say(l: import('../coach/coach').Line) {
    const secs = 1.6 + l.text.length * 0.065; this.lineLeft = Math.max(4, secs + 1.2); this.set({ line: l.text }); this.hooks.gesture(l.gesture, secs);
    speak(l.say ?? l.text, this.profile.coach, this.profile.voice, (on) => { if (!on && !this.disposed) this.hooks.gesture(l.gesture, 0); });
  }
  record(completed: boolean) { const { workout, sceneName, source } = this.setup; return this.recorder.finish({ workoutId: workout.id, title: workout.title, scene: sceneName, source, completed, startedAt: this.started }); }
  finish(completed: boolean) {
    if (this.hud.status === 'fine') return;
    const r = this.record(completed); void this.link?.release().catch(() => undefined);
    if (completed) this.say(this.coach.farewell(r.kcal, Math.round(r.seconds / 60))); else hush();
    this.world.speedKmh = this.world.cadence = 0; this.set({ status: 'fine' }); this.hooks.ended(r);
  }
  dispose() { this.disposed = true; hush(); if (this.hud.status !== 'fine') void this.link?.release().catch(() => undefined); this.subs.clear(); }
  private set(p: Partial<Hud>) { this.hud = { ...this.hud, ...p }; this.subs.forEach((f) => f()); }
}
