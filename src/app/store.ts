import { create } from 'zustand';
import { checkPack, type LevelPack } from '../core/packs';
import type { SessionRecord } from '../core/session';
import { load, save, sessions as db } from '../core/storage';
import { DEFAULT_PROFILE, MACHINE_KINDS, type MachineKind, type Profile } from '../core/types';
import { PROFILES, type Workout, WORKOUTS } from '../core/workouts';
import { type Film, listFilms } from '../film/library';
import { checkDescriptor, type MachineDescriptor } from '../plugins/descriptor';
import { native, nativeInfo, nativeReady, nativeTransport } from '../ble/native';
import { openChooser } from '../ui/Chooser';
import { DeviceHub, type HubState, type Saved } from '../plugins/hub';
import { PLACES } from '../world/filmati';
import type { SceneId } from '../world/scenes';
import type { View } from '../world/views';
import type { Setup } from './engine';

export type Page = 'allenati' | 'programmi' | 'statistiche' | 'attrezzi' | 'profilo';
interface Choice { kind: MachineKind; workoutId: string; scene: SceneId; filmId?: string; view: View; /** Length of the resistance profiles. */ minutes: number }
interface State {
  page: Page; go(p: Page): void;
  profile: Profile; setProfile(p: Partial<Profile>): void;
  choice: Choice; choose(c: Partial<Choice>): void;
  packs: LevelPack[]; plugins: MachineDescriptor[]; install(raw: unknown): string; removePack(id: string): void; removePlugin(id: string): void;
  sessions: SessionRecord[]; ready: boolean; addSession(r: SessionRecord): Promise<void>; removeSession(id: string): Promise<void>; importSessions(r: SessionRecord[]): Promise<number>;
  films: Film[]; setFilms(f: Film[]): void;
  hub: HubState;
  run?: Setup; start(s: Setup): void; stop(): void;
  result?: { record: SessionRecord; saved: boolean }; showResult(r?: { record: SessionRecord; saved: boolean }): void;
  toast?: string; say(t?: string): void;
}

/** Stored data may come from an older version or a damaged profile: anything invalid falls back to its default. */
function readProfile(): Profile {
  const p = { ...DEFAULT_PROFILE, ...load<Partial<Profile>>('profile', {}) }, n = (v: number, lo: number, hi: number, d: number) => (Number.isFinite(v) && v >= lo && v <= hi ? v : d), y = new Date().getFullYear();
  return { ...p, name: String(p.name).slice(0, 30), weightKg: n(p.weightKg, 30, 250, 72), heightCm: n(p.heightCm, 120, 220, 174), birthYear: n(p.birthYear, y - 100, y - 10, 1980), intensity: n(p.intensity, 1, 10, 4) };
}
const valid = <T,>(list: unknown, check: (x: unknown) => T): T[] => (Array.isArray(list) ? list : []).flatMap((x) => { try { return [check(x)]; } catch { return []; } });
// Installed programme ids carry their pack's name already; strip it so that the same check can run again.
const stripped = (p: LevelPack) => ({ ...p, workouts: p.workouts.map((w) => ({ ...w, id: w.id.startsWith(`${p.id}/`) ? w.id.slice(p.id.length + 1) : w.id })) });

const FIRST: Choice = { kind: 'bike', workoutId: 'primo-passo', scene: 'costa', view: 'inseguimento', minutes: 20 };
export const useApp = create<State>((set, get) => ({
  page: 'allenati', go: (page) => set({ page }),
  profile: readProfile(), setProfile: (p) => { const profile = { ...get().profile, ...p }; save('profile', profile); set({ profile }); },
  choice: ((c) => ({ ...c, kind: MACHINE_KINDS.includes(c.kind) ? c.kind : 'bike', scene: PLACES.some((p) => p.id === c.scene) ? c.scene : 'costa', minutes: Number.isFinite(c.minutes) ? Math.max(5, Math.min(90, c.minutes)) : 20 }))({ ...FIRST, ...load<Partial<Choice>>('choice', {}) }),
  choose: (c) => { const choice = { ...get().choice, ...c }; save('choice', choice); set({ choice }); },
  packs: valid(load('packs', []), (p) => checkPack(stripped(p as LevelPack))), plugins: valid(load('plugins', []), checkDescriptor),
  install: (raw) => {
    if ((raw as { type?: string })?.type === 'mytraining.machine') {
      const d = checkDescriptor(raw), plugins = [...get().plugins.filter((p) => p.id !== d.id), d]; save('plugins', plugins); hub.setInstalled(plugins); set({ plugins }); return `Plugin «${d.name}» installato.`;
    }
    const p = checkPack(raw), packs = [...get().packs.filter((q) => q.id !== p.id), p]; save('packs', packs.map(stripped)); set({ packs }); return `Livelli «${p.name}» installati: ${p.workouts.length} programmi.`;
  },
  removePack: (id) => { const packs = get().packs.filter((p) => p.id !== id); save('packs', packs.map(stripped)); set({ packs }); },
  removePlugin: (id) => { const plugins = get().plugins.filter((p) => p.id !== id); save('plugins', plugins); hub.setInstalled(plugins); set({ plugins }); },
  sessions: [], ready: false,
  addSession: async (r) => { await db.put(r); set({ sessions: [r, ...get().sessions.filter((x) => x.id !== r.id)].sort((a, b) => b.startedAt.localeCompare(a.startedAt)) }); },
  removeSession: async (id) => { await db.remove(id); set({ sessions: get().sessions.filter((s) => s.id !== id) }); },
  importSessions: async (list) => { const have = new Set(get().sessions.map((s) => s.id)), fresh = list.filter((s) => !have.has(s.id) && !!have.add(s.id)); for (const r of fresh) await db.put(r); set({ sessions: [...get().sessions, ...fresh].sort((a, b) => b.startedAt.localeCompare(a.startedAt)) }); return fresh.length; },
  films: [], setFilms: (films) => set({ films }),
  hub: { machine: 'off', heart: 'off' },
  start: (run) => set({ run, result: undefined }), stop: () => set({ run: undefined }),
  showResult: (result) => set({ result }),
  say: (toast) => set({ toast }),
}));

export const hub = new DeviceHub((s) => { useApp.setState({ hub: s }); if (s.error) useApp.setState({ toast: s.error }); else if (s.machine === 'connecting') useApp.setState({ toast: undefined }); }, native && { ...nativeTransport(native, openChooser), available: () => nativeInfo.bluetooth }, { load: () => load<Saved[]>('dispositivi', []), save: (s) => save('dispositivi', s), notes: (l) => { if (l) save('diario', l); return l ?? load<string[]>('diario', []); } });
hub.setInstalled(useApp.getState().plugins);

export const allWorkouts = (packs: LevelPack[]): Workout[] => [...WORKOUTS, ...PROFILES, ...packs.flatMap((p) => p.workouts)];
export const totalXp = (s: SessionRecord[]) => s.reduce((n, r) => n + r.xp, 0);

interface Draft { at: number; record: SessionRecord }
/** Keeps a copy of the workout under way, for a crash or a dead battery. */
export const keepDraft = (record: SessionRecord | null) => save('inCorso', record && ({ at: Date.now(), record } satisfies Draft));
async function recover() {
  const draft = load<Draft | null>('inCorso', null), r = draft?.record;
  if (!r?.id || !(r.seconds >= 60)) return;
  // A fresh copy may belong to a workout still running in another tab, which rewrites it every ten seconds.
  if (Date.now() - draft!.at < 12_000) { setTimeout(() => { if (load<Draft | null>('inCorso', null)?.at === draft!.at) void recover(); }, 12_000); return; }
  try { await db.put(r); keepDraft(null); useApp.setState((s) => ({ sessions: [r, ...s.sessions.filter((x) => x.id !== r.id)], toast: 'Ho recuperato l\'allenamento interrotto: lo trovi nelle statistiche.' })); } catch { /* storage refused: the copy stays for the next start */ }
}
/** Loads history and closes a workout that a crash or a dead battery left open. */
export async function boot() {
  const awake = () => { if (hub.available && !document.hidden) void hub.awake(useApp.getState().choice.kind); };
  void nativeReady.then(() => { if (native) useApp.setState({ hub: { ...hub.state } }); awake(); }); // the page learns whether this device has Bluetooth
  document.addEventListener('visibilitychange', awake);
  useApp.subscribe((s, old) => { if (s.choice.kind !== old.choice.kind && !s.run) awake(); });
  await recover();
  try { useApp.setState({ sessions: await db.all(), films: await listFilms() }); } catch { useApp.setState({ toast: 'Questo browser non permette di salvare dati: gli allenamenti si perdono alla chiusura.' }); }
  useApp.setState({ ready: true });
  void navigator.storage?.persist?.().catch(() => false);
}
