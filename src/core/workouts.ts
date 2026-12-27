import { threshold } from './body';
import type { MachineKind, Profile, Targets } from './types';
import { MACHINE_KINDS } from './types';

export type Difficulty = 'base' | 'intermedio' | 'avanzato' | 'elite';
export const DIFFICULTIES: { id: Difficulty; name: string }[] = [
  { id: 'base', name: 'Base' }, { id: 'intermedio', name: 'Intermedio' }, { id: 'avanzato', name: 'Avanzato' }, { id: 'elite', name: 'Élite' },
];
export type Phase = 'riscaldamento' | 'ritmo' | 'spinta' | 'recupero' | 'salita' | 'defaticamento';
export const PHASE_LABEL: Record<Phase, string> = {
  riscaldamento: 'Riscaldamento', ritmo: 'Ritmo', spinta: 'Spinta', recupero: 'Recupero', salita: 'Salita', defaticamento: 'Defaticamento',
};

export interface Block {
  phase: Phase;
  seconds: number;
  /** Fraction of the personal threshold: 1 = an effort you could hold for about an hour. */
  effort: number;
  /** Multiplier on the usual cadence. */
  cadence?: number;
  /** Resistance as a fraction of the peak, in programmes that follow a profile of levels. */
  level?: number;
  /** Treadmill slope or simulated road grade, in percent. */
  incline?: number;
  /** What the instructor says at the start of the block. */
  cue?: string;
}
export interface Workout {
  id: string;
  title: string;
  summary: string;
  difficulty: Difficulty;
  kinds: MachineKind[];
  blocks: Block[];
  /** No targets: ride as you like, for as long as you like. */
  free?: boolean;
  /** The console's name for a resistance profile (P2, P3…). Its length is chosen by the person. */
  profile?: string;
  /** Id of the installed pack it comes from; undefined for the built-in ones. */
  pack?: string;
}

/** Climbs make no sense on water. */
const UPHILL: MachineKind[] = ['bike', 'treadmill', 'elliptical'];
const m = (min: number) => Math.round(min * 60);
const warm = (min: number, cue?: string): Block => ({ phase: 'riscaldamento', seconds: m(min), effort: 0.5, cadence: 0.92, cue: cue ?? 'Partiamo sciolti. Spalle basse, respiro lungo.' });
const cool = (min: number): Block => ({ phase: 'defaticamento', seconds: m(min), effort: 0.42, cadence: 0.85, cue: 'Il lavoro è fatto. Lascia scendere il respiro, senza fermarti.' });
const rep = (n: number, f: (i: number) => Block[]) => Array.from({ length: n }, (_, i) => f(i)).flat();
const count = ['Prima', 'Seconda', 'Terza', 'Quarta', 'Quinta', 'Sesta', 'Settima', 'Ottava', 'Nona', 'Decima'];

/** The preset programmes of consoles like the skandika Ares: sixteen columns of resistance. The names are the console's, the heights are ours. */
const column = (profile: string, title: string, summary: string, cue: string, levels: number[]): Workout => ({
  id: `profilo-${profile.toLowerCase()}`, profile, title: `${profile} ${title}`, summary, difficulty: 'intermedio', kinds: ['elliptical', 'bike'],
  blocks: levels.map((level, i): Block => ({ phase: i === 0 ? 'riscaldamento' : i === levels.length - 1 ? 'defaticamento' : level >= 0.8 ? 'spinta' : level >= 0.5 ? 'ritmo' : 'recupero', seconds: 75, level, effort: 0.4 + 0.5 * level, ...(i === 0 ? { cue } : {}) })),
});
export const PROFILES: Workout[] = [
  column('P2', 'Steps', 'Gradoni: la resistenza sale a scalini e poi ridiscende.', 'Si sale a gradoni. Tieni la stessa cadenza a ogni scalino.', [0.3, 0.3, 0.45, 0.45, 0.6, 0.6, 0.8, 0.8, 1, 1, 0.8, 0.8, 0.6, 0.6, 0.45, 0.3]),
  column('P3', 'Hill', 'Una sola collina: si sale fino a metà, poi si scende.', 'Una collina sola. La cima è a metà strada.', [0.25, 0.35, 0.45, 0.55, 0.65, 0.75, 0.85, 0.95, 1, 0.95, 0.85, 0.75, 0.6, 0.5, 0.4, 0.3]),
  column('P4', 'Rolling', 'Saliscendi: tre dossi, con un tratto facile tra uno e l\'altro.', 'Saliscendi. Spingi sui dossi e respira nelle discese.', [0.3, 0.5, 0.8, 0.5, 0.35, 0.6, 0.9, 0.6, 0.35, 0.6, 1, 0.6, 0.35, 0.55, 0.4, 0.3]),
  column('P5', 'Valley', 'Una valle: duro all\'inizio e alla fine, facile in mezzo.', 'Si parte e si arriva in alto. In mezzo c\'è la valle per recuperare.', [0.4, 0.8, 1, 0.85, 0.7, 0.55, 0.4, 0.35, 0.35, 0.45, 0.6, 0.75, 0.9, 1, 0.6, 0.3]),
  column('P6', 'Fat Burn', 'Resistenza media e costante, dopo un avvio graduale.', 'Ritmo regolare per tutto il tempo. Devi riuscire a parlare.', [0.3, 0.45, 0.6, 0.65, 0.65, 0.7, 0.65, 0.65, 0.7, 0.65, 0.65, 0.7, 0.65, 0.6, 0.45, 0.3]),
];
/** A profile stretched or shortened to the chosen minutes. Other programmes keep their own length. */
export const sized = (w: Workout, minutes: number): Workout => (w.profile ? { ...w, blocks: w.blocks.map((b) => ({ ...b, seconds: (minutes * 60) / w.blocks.length })) } : w);

export const WORKOUTS: Workout[] = [
  { id: 'libero', title: 'Percorso libero', summary: 'Nessun obiettivo: vai quanto vuoi e fermati quando vuoi.', difficulty: 'base', kinds: MACHINE_KINDS, free: true, blocks: [{ phase: 'ritmo', seconds: 24 * 3600, effort: 0.6, cue: 'Nessun obiettivo oggi. Trova il tuo passo e goditi la strada.' }] },
  { id: 'primo-passo', title: 'Primo passo', summary: 'Prendi confidenza con la macchina e trova il tuo ritmo.', difficulty: 'base', kinds: MACHINE_KINDS, blocks: [
    warm(3), { phase: 'ritmo', seconds: m(4), effort: 0.6, cue: 'Trova un ritmo in cui riesci ancora a parlare.' },
    { phase: 'ritmo', seconds: m(4), effort: 0.66, cue: 'Un filo in più. Guarda avanti, non lo schermo.' }, cool(2)] },
  { id: 'fondo-dolce', title: 'Fondo dolce', summary: 'Venticinque minuti regolari per costruire la base.', difficulty: 'base', kinds: MACHINE_KINDS, blocks: [
    warm(4), { phase: 'ritmo', seconds: m(8), effort: 0.64, cue: 'Ritmo costante: è qui che si costruisce la resistenza.' },
    { phase: 'ritmo', seconds: m(9), effort: 0.68, cue: 'Tieni la stessa cadenza, respira con la pancia.' }, cool(4)] },
  { id: 'onde', title: 'Onde', summary: 'Sei cambi di passo brevi, con recuperi pieni.', difficulty: 'base', kinds: MACHINE_KINDS, blocks: [
    warm(4), ...rep(6, (i) => [
      { phase: 'spinta', seconds: 60, effort: 0.85, cadence: 1.05, cue: `${count[i]} onda: sali per un minuto.` },
      { phase: 'recupero', seconds: 90, effort: 0.52, cadence: 0.9, cue: 'Recupera, lascia andare le gambe.' }]), cool(3)] },
  { id: 'colline', title: 'Colline', summary: 'Quattro salite da tre minuti, sempre più ripide.', difficulty: 'intermedio', kinds: UPHILL, blocks: [
    warm(5), ...rep(4, (i) => [
      { phase: 'salita', seconds: m(3), effort: 0.86 + i * 0.03, cadence: 0.85, incline: 3 + i, cue: `${count[i]} salita, pendenza ${3 + i} per cento. Busto fermo, lavorano le gambe.` },
      { phase: 'recupero', seconds: m(2), effort: 0.55, incline: 0, cue: 'In cima. Sciogli e bevi un sorso.' }]), cool(4)] },
  { id: 'piramide', title: 'Piramide', summary: 'Uno, due, tre, due, un minuto: sale e poi scende.', difficulty: 'intermedio', kinds: MACHINE_KINDS, blocks: [
    warm(5), ...[1, 2, 3, 2, 1].flatMap((k): Block[] => [
      { phase: 'spinta', seconds: m(k), effort: 1.02 - k * 0.03, cadence: 1.03, cue: k === 3 ? 'Tre minuti: è la punta della piramide.' : k === 1 ? 'Un minuto deciso.' : 'Due minuti, controllati.' },
      { phase: 'recupero', seconds: m(Math.max(1, k * 0.75)), effort: 0.54, cue: 'Recupera, il prossimo blocco arriva presto.' }]), cool(4)] },
  { id: 'ritmo-gara', title: 'Ritmo gara', summary: 'Due blocchi da dieci minuti poco sotto la soglia.', difficulty: 'intermedio', kinds: MACHINE_KINDS, blocks: [
    warm(6), { phase: 'ritmo', seconds: m(10), effort: 0.86, cue: 'Dieci minuti sotto soglia. Deve essere impegnativo, non doloroso.' },
    { phase: 'recupero', seconds: m(3), effort: 0.55, cue: 'Tre minuti facili, poi ripetiamo.' },
    { phase: 'ritmo', seconds: m(10), effort: 0.89, cue: 'Secondo blocco. Stesso gesto, stessa calma.' }, cool(5)] },
  { id: 'trenta-trenta', title: 'Trenta trenta', summary: 'Venti scatti da trenta secondi in due serie.', difficulty: 'avanzato', kinds: MACHINE_KINDS, blocks: [
    warm(6), ...rep(2, (s) => [...rep(10, (i): Block[] => [
      { phase: 'spinta', seconds: 30, effort: 1.18, cadence: 1.1, cue: i === 0 ? 'Trenta secondi forti, trenta facili. Via!' : i === 9 ? 'Ultima della serie, dai tutto!' : undefined },
      { phase: 'recupero', seconds: 30, effort: 0.5, cadence: 0.9 }]),
      ...(s === 0 ? [{ phase: 'recupero' as const, seconds: m(4), effort: 0.5, cue: 'Quattro minuti di pausa attiva tra le due serie.' }] : [])]), cool(5)] },
  { id: 'soglia', title: 'Tre per otto', summary: 'Tre blocchi da otto minuti alla tua soglia.', difficulty: 'avanzato', kinds: MACHINE_KINDS, blocks: [
    warm(8), ...rep(3, (i) => [
      { phase: 'spinta', seconds: m(8), effort: 0.99, cue: `${['Primo', 'Secondo', 'Terzo'][i]} blocco in soglia. Trova la fatica giusta e restaci.` },
      { phase: 'recupero', seconds: m(3), effort: 0.52, cue: 'Tre minuti per rimettere il fiato in ordine.' }]), cool(5)] },
  { id: 'passo-alpino', title: 'Passo alpino', summary: 'Una salita unica di ventiquattro minuti, a gradoni.', difficulty: 'elite', kinds: UPHILL, blocks: [
    warm(8), ...rep(4, (i) => [{ phase: 'salita', seconds: m(6), effort: 0.92 + i * 0.03, cadence: 0.84, incline: 5 + i * 1.5, cue: ['Comincia il passo. Parti più piano di quanto vorresti.', 'La strada si alza. Busto fermo, lavorano le gambe.', 'Terzo gradone. Qui si decide la salita.', 'Ultimi sei minuti. La cima si vede.'][i] } satisfies Block]), cool(6)] },
  { id: 'cinque-per-tre', title: 'Cinque per tre', summary: 'Cinque ripetute da tre minuti sopra soglia.', difficulty: 'elite', kinds: MACHINE_KINDS, blocks: [
    warm(10), ...rep(5, (i) => [
      { phase: 'spinta', seconds: m(3), effort: 1.12, cadence: 1.05, cue: `${count[i]} ripetuta. Tre minuti sopra soglia, senza partire a tutta.` },
      { phase: 'recupero', seconds: m(3), effort: 0.48, cadence: 0.88, cue: 'Recupero completo. Sciogli le spalle.' }]), cool(6)] },
];

export const duration = (w: Workout) => w.blocks.reduce((n, b) => n + b.seconds, 0);
export const peakEffort = (w: Workout) => Math.max(...w.blocks.map((b) => b.effort));

export function locate(w: Workout, t: number) {
  let start = 0;
  for (let i = 0; i < w.blocks.length; i++) {
    const b = w.blocks[i];
    if (t < start + b.seconds) return { index: i, block: b, elapsed: t - start, remaining: start + b.seconds - t, next: w.blocks[i + 1] };
    start += b.seconds;
  }
  return undefined;
}

/** What to ask of the person (and of the machine, if it can be driven) in a block. `trim` is the live + / − adjustment. */
export function targetsFor(kind: MachineKind, b: Block, p: Profile, trim = 0): Targets {
  const th = threshold(kind, p), e = b.effort * (1 + trim * 0.05);
  const slope = kind === 'rower' ? 0 : b.incline ?? 0; // water is flat
  const t: Targets = { cadence: Math.round(th.cadence * (b.cadence ?? 1)), incline: slope, resistance: Math.max(0.05, Math.min(1, (b.level !== undefined ? b.level * (0.25 + p.intensity * 0.06) : 0.15 + 0.5 * b.effort * (0.5 + p.intensity / 14)) + trim * 0.05)) }; // one press is about one level on a machine with 24
  if (kind === 'treadmill') {
    // Climbing costs effort, so the belt slows down for the same work.
    t.speedKmh = Math.round((th.speedKmh * e) / (1 + (b.incline ?? 0) * 0.055) * 10) / 10;
    delete t.cadence;
  } else t.power = Math.round(Math.round((th.power * b.effort) / 5) * 5 * (1 + trim * 0.05)); // round figures in the programme, but every press must show
  return t;
}
