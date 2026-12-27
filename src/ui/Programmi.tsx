import { useState } from 'react';
import { allWorkouts, useApp } from '../app/store';
import { KIND_LABEL } from '../core/types';
import { DIFFICULTIES, duration, PHASE_LABEL, sized, type Workout } from '../core/workouts';
import { clock, minutes, pickFiles } from './format';
import { Icon } from './icons';
import { Delete, Dialog, Strip } from './parts';

export async function installFile(install: (raw: unknown) => string, say: (t: string) => void) {
  const [f] = await pickFiles('.json,application/json'); if (!f) return;
  if (f.size > 2e6) { say('Il file è troppo grande per essere un plugin o un pacchetto di livelli.'); return; }
  let raw: unknown; try { raw = JSON.parse(await f.text()); } catch { say('Il file è rovinato o non è del tipo giusto: non ho installato nulla.'); return; }
  try { say(install(raw)); } catch (e) { say(`Il file ha un errore e non ho installato nulla. Dettaglio per chi l'ha scritto: ${(e as Error).message}`); }
}
export function Programmi() {
  const { packs, removePack, install, say, choose, go, choice } = useApp(), [open, setOpen] = useState<Workout>(), all = allWorkouts(packs).filter((w) => !w.free).map((w) => sized(w, choice.minutes)), card = (w: Workout) => <button key={w.id} type="button" className="card" onClick={() => setOpen(w)}><Strip w={w} /><b>{w.title}</b><span>{w.summary}</span><small>{w.profile ? 'Durata a scelta' : minutes(duration(w))}{w.pack ? `, da ${packs.find((p) => p.id === w.pack)?.name}` : ''}</small></button>;
  return (
    <main className="page">
      <header className="top"><h1>Programmi</h1><button type="button" onClick={() => void installFile(install, say)}><Icon n="plus" size={20} />Installa livelli</button></header>
      {DIFFICULTIES.map((d) => { const list = all.filter((w) => !w.profile && w.difficulty === d.id); return list.length > 0 && <section key={d.id}><h2>{d.name}</h2><div className="cards">{list.map(card)}</div></section>; })}
      <section><h2>Profili di resistenza</h2><p className="quiet">Come i programmi della console: la macchina cambia da sola la resistenza, colonna per colonna. La durata si sceglie in Allenati, la durezza con l'intensità personale.</p><div className="cards">{all.filter((w) => w.profile).map(card)}</div></section>
      <section><h2>Pacchetti installati</h2>
        {packs.length ? <ul className="rows">{packs.map((p) => <li key={p.id}><Icon n="list" /><span><b>{p.name} {p.version}</b>{p.description}</span><Delete icon label={`Elimina ${p.name}`} onDelete={() => removePack(p.id)} /></li>)}</ul> : <p className="quiet">Un pacchetto è un file JSON con nuovi programmi. Puoi scriverne uno partendo dall'<a href="./esempi/livelli-dolomiti.json" download>esempio Dolomiti</a>, poi installarlo con il pulsante in alto.</p>}</section>
      {open && <Dialog title={open.title} onClose={() => setOpen(undefined)}><p>{open.summary}</p><Strip w={open} /><ol className="blocks">{open.blocks.map((b, i) => <li key={i}><b>{PHASE_LABEL[b.phase]}</b><span>{clock(b.seconds)}</span><span>{Math.round((b.level ?? b.effort) * 100)}{b.level !== undefined ? '% della resistenza massima' : '% della soglia'}{b.incline ? `, pendenza ${b.incline}%` : ''}</span></li>)}</ol><p className="quiet">Adatto a: {open.kinds.map((k) => KIND_LABEL[k].toLowerCase()).join(', ')}.</p><button type="button" className="main" onClick={() => { choose({ workoutId: open.id, kind: open.kinds.includes(choice.kind) ? choice.kind : open.kinds[0] }); go('allenati'); }}>Scegli questo programma</button></Dialog>}
    </main>
  );
}
