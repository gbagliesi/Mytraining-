/** Installable level packs: programmes as plain JSON. */
import type { MachineKind } from './types';
import { MACHINE_KINDS } from './types';
import { type Block, DIFFICULTIES, PHASE_LABEL, type Workout } from './workouts';

export interface LevelPack { type: 'mytraining.levels'; schema: 1; id: string; name: string; version: string; description: string; workouts: Workout[] }

export function checkPack(raw: unknown): LevelPack {
  const fail = (m: string): never => { throw new Error(m); };
  const text = (v: unknown, n: string, max = 80) => (typeof v === 'string' && v.trim() && v.length <= max ? v : fail(`${n}: serve un testo di massimo ${max} caratteri.`));
  const num = (v: unknown, n: string, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? v : fail(`${n}: serve un numero tra ${lo} e ${hi}.`));
  const p = (raw && typeof raw === 'object' ? raw : fail('Il file non contiene un pacchetto.')) as Record<string, unknown>;
  if (p.type !== 'mytraining.levels') fail('Il file non è un pacchetto di livelli di Mytraining.');
  if (p.schema !== 1) fail('Versione del formato non supportata: serve "schema": 1.');
  const id = text(p.id, 'id', 60);
  if (!/^[a-z0-9]+([.-][a-z0-9]+)*$/.test(id)) fail('id: usa minuscole, numeri, punti e trattini.');
  if (!Array.isArray(p.workouts) || !p.workouts.length || p.workouts.length > 100) fail('workouts: servono da 1 a 100 programmi.');
  const workouts = (p.workouts as Record<string, unknown>[]).map((w, i): Workout => {
    const n = `workouts[${i}]`;
    if (!w || typeof w !== 'object') fail(`${n}: non è un programma.`);
    if (!DIFFICULTIES.some((d) => d.id === w.difficulty)) fail(`${n}.difficulty: valori ammessi ${DIFFICULTIES.map((d) => d.id).join(', ')}.`);
    const kinds = w.kinds === undefined ? MACHINE_KINDS : (Array.isArray(w.kinds) && w.kinds.length && w.kinds.every((k) => MACHINE_KINDS.includes(k as MachineKind)) ? (w.kinds as MachineKind[]) : fail(`${n}.kinds: valori ammessi ${MACHINE_KINDS.join(', ')}.`));
    if (!Array.isArray(w.blocks) || !w.blocks.length || w.blocks.length > 200) fail(`${n}.blocks: servono da 1 a 200 blocchi.`);
    const blocks = (w.blocks as Record<string, unknown>[]).map((b, j): Block => {
      const q = `${n}.blocks[${j}]`;
      if (!b || typeof b !== 'object' || !Object.hasOwn(PHASE_LABEL, String(b.phase))) fail(`${q}.phase: valori ammessi ${Object.keys(PHASE_LABEL).join(', ')}.`);
      return {
        phase: b.phase as Block['phase'], seconds: num(b.seconds, `${q}.seconds`, 5, 7200), effort: num(b.effort, `${q}.effort`, 0.2, 1.6),
        ...(b.cadence === undefined ? {} : { cadence: num(b.cadence, `${q}.cadence`, 0.5, 1.5) }),
        ...(b.incline === undefined ? {} : { incline: num(b.incline, `${q}.incline`, 0, 15) }),
        ...(b.cue === undefined ? {} : { cue: text(b.cue, `${q}.cue`, 200) }),
      };
    });
    return { id: `${id}/${text(w.id, `${n}.id`, 60)}`, title: text(w.title, `${n}.title`, 50), summary: text(w.summary, `${n}.summary`, 160), difficulty: w.difficulty as Workout['difficulty'], kinds, blocks, pack: id };
  });
  return { type: 'mytraining.levels', schema: 1, id, name: text(p.name, 'name'), version: text(p.version, 'version', 20), description: text(p.description, 'description', 300), workouts };
}
