import type { Block, Workout } from '../core/workouts';
import { locate } from '../core/workouts';
import type { MachineKind, Sample, Targets } from '../core/types';

export type Gesture = 'talk' | 'clap' | 'thumbs' | 'wave' | 'cheer';
/** `say` is what is heard, when it differs from what is written: names and numbers are left to the screen. */
export interface Line { text: string; gesture: Gesture; say?: string }

const CADENCE_NAME: Record<MachineKind, string> = { bike: 'pedalate', treadmill: 'passi', elliptical: 'passi', rower: 'colpi' };
const TECHNIQUE: Record<MachineKind, string[]> = {
  bike: ['Ginocchia in linea con i piedi.', 'Alleggerisci la presa sul manubrio.', 'Pedalata rotonda: spingi e poi accompagna.'],
  treadmill: ['Passi corti e leggeri.', 'Atterra sotto il bacino, non davanti.', 'Gomiti piegati, mani morbide.'],
  elliptical: ['Tallone appoggiato, spingi con tutta la pianta.', 'Usa anche le braccia: tira e spingi.', 'Busto alto, addome attivo.'],
  rower: ['Prima le gambe, poi il busto, poi le braccia.', 'Schiena lunga, mai curva.', 'Torna avanti lentamente: è lì che recuperi.'],
};
const PRAISE = ['Così, perfetto.', 'Sei preciso, continua.', 'Bel ritmo, tienilo.', 'Esatto, proprio questo.'];

export const FIXED = {
  hot: 'Il battito è molto alto. Rallenta e respira: contano le tue sensazioni, non il programma.', ten: 'Ultimi dieci secondi!', half: 'Sei a metà del blocco.', push: 'Ci manca poco: spingi un filo di più.', ease: 'Stai andando oltre. Risparmia per dopo.', lighter: 'Il ritmo va bene. Se puoi, togli un po\' di resistenza.', adapted: 'Ho adeguato gli obiettivi alla tua macchina.',
  faster: 'Aumenta un po\' il ritmo.', slower: 'Rallenta un po\' il ritmo.', end: 'Finito! Ottimo lavoro.',
};
const hello = (coach: string, w: Workout) => (w.pack ? `Ciao, sono ${coach}. Andiamo!` : `Ciao, sono ${coach}. Oggi facciamo ${w.profile ? `il profilo numero ${['due', 'tre', 'quattro', 'cinque', 'sei'][Number(w.profile[1]) - 2]}` : w.title.toLowerCase()}. Andiamo!`);

/** Every sentence the instructor can be heard saying in the app's own programmes. The recordings are made from this list (tools/assets/voce.mjs). */
export function script(coach: string, workouts: Workout[]): string[] {
  const cues = workouts.flatMap((w) => w.blocks.flatMap((b) => [b.cue, defaultCue(b)]));
  return [...new Set([...Object.values(FIXED), ...PRAISE, ...Object.values(TECHNIQUE).flat(), ...cues, ...workouts.map((w) => hello(coach, w)), `Ciao, sono ${coach}. Andiamo!`].filter((x): x is string => !!x))];
}

/** Decides what the instructor says. Pure logic: speech and animation live elsewhere. */
export class Coach {
  private block = -1;
  private silentUntil = 0;
  private flags = new Set<string>();
  private hotUntil = -1;
  private off = 0; private on = 0; private tip = 0; private praise = 0;
  constructor(private workout: Workout, private kind: MachineKind, private name: string) {}

  greet(coach: string): Line { return { text: `Ciao${this.name ? ` ${this.name}` : ''}, sono ${coach}. Oggi facciamo ${this.workout.title}. Andiamo!`, say: hello(coach, this.workout), gesture: 'wave' }; }
  farewell(kcal: number, minutes: number): Line { return { text: `Finito! ${minutes < 1 ? 'Circa' : `${minutes === 1 ? 'Un minuto' : `${minutes} minuti`} e circa`} ${kcal} chilocalorie. Ottimo lavoro.`, say: FIXED.end, gesture: 'cheer' }; }

  /** Call about once a second. Returns a line only when there is something worth saying. */
  update(t: number, dt: number, s: Sample, target: Targets, zone: number): Line | undefined {
    const at = locate(this.workout, t);
    if (!at) return undefined;
    if (at.index !== this.block) {
      const before = this.workout.blocks[at.index - 1], same = at.block.level !== undefined && before?.phase === at.block.phase; // sixteen columns would be sixteen speeches
      this.block = at.index; this.flags.clear(); this.off = this.on = 0;
      const line = at.block.cue ?? (at.block.seconds >= 45 && !same ? defaultCue(at.block) : undefined);
      if (line) return this.say(t, line, at.block.phase === 'spinta' || at.block.phase === 'salita' ? 'clap' : 'talk', 9);
    }
    if (zone === 5 && t > this.hotUntil && at.block.effort < 0.95) { this.hotUntil = t + 180; return this.say(t, FIXED.hot, 'talk', 12); }
    if (t < this.silentUntil) return undefined;
    const hard = at.block.phase === 'spinta' || at.block.phase === 'salita';
    if (hard && at.block.seconds >= 60 && at.remaining <= 10 && !this.flags.has('ten')) { this.flags.add('ten'); return this.say(t, FIXED.ten, 'clap', 6); }
    if (!this.workout.free && at.block.seconds >= 240 && at.elapsed >= at.block.seconds / 2 && !this.flags.has('half')) { this.flags.add('half'); return this.say(t, FIXED.half, 'thumbs', 20); }
    if (at.elapsed < 15 || at.remaining < 15) return undefined;

    const miss = gap(s, target);
    // Nothing to compare: no praise and no reproach, only technique now and then.
    if (miss === undefined) { this.on += dt; if (this.on > 75) { this.on = 0; return this.say(t, TECHNIQUE[this.kind][this.tip++ % 3], 'talk', 30); } return undefined; }
    if (Math.abs(miss) > 0.14) { this.off += dt; this.on = 0; } else { this.on += dt; this.off = 0; }
    if (this.off > 12) {
      this.off = 0;
      const c = s.cadence !== undefined && target.cadence ? s.cadence / target.cadence - 1 : 0;
      if (Math.abs(c) > 0.1) return this.say(t, c < 0 ? `Aumenta un po' il ritmo, cerca ${target.cadence} ${CADENCE_NAME[this.kind]} al minuto.` : `Rallenta i ${CADENCE_NAME[this.kind] === 'pedalate' ? 'pedali' : CADENCE_NAME[this.kind]}, bastano ${target.cadence} al minuto.`, 'talk', 25, c < 0 ? FIXED.faster : FIXED.slower);
      return this.say(t, miss < 0 ? FIXED.push : target.power && target.cadence ? FIXED.lighter : FIXED.ease, 'talk', 25);
    }
    if (this.on > 40) { this.on = 0; this.praise++; if (this.praise % 2) return this.say(t, PRAISE[(this.praise >> 1) % PRAISE.length], 'thumbs', 30); return this.say(t, TECHNIQUE[this.kind][this.tip++ % 3], 'talk', 30); }
    return undefined;
  }
  private say(t: number, text: string, gesture: Gesture, quiet: number, say?: string): Line { this.silentUntil = t + quiet; return { text, gesture, ...(say ? { say } : {}) }; }
}

const defaultCue = (b: Block) => ({ riscaldamento: 'Riscaldiamoci.', ritmo: 'Trova il ritmo e tienilo.', spinta: 'Adesso si spinge!', recupero: 'Recupera.', salita: 'Si sale.', defaticamento: 'Rallenta piano piano.' })[b.phase];

/** Distance from the main target: −0.2 is 20% under. Undefined when the machine sends nothing that can be compared. */
export function gap(s: Sample, t: Targets): number | undefined {
  if (t.power && s.power !== undefined) return s.power / t.power - 1;
  if (t.speedKmh && s.speedKmh !== undefined) return s.speedKmh / t.speedKmh - 1;
  if (t.cadence && s.cadence !== undefined) return s.cadence / t.cadence - 1;
  return undefined;
}
