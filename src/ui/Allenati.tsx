import { useState } from 'react';
import { allWorkouts, hub, useApp } from '../app/store';
import type { Source } from '../app/engine';
import { KIND_LABEL, MACHINE_KINDS } from '../core/types';
import { DIFFICULTIES, duration, sized } from '../core/workouts';
import { unlockAudio } from '../coach/voice';
import { PLACES } from '../world/filmati';
import { FilmDialog } from './Films';
import { minutes } from './format';
import { Icon } from './icons';
import { Choices, Dialog, Strip, Version } from './parts';

export function Allenati() {
  const { choice, choose, packs, films, hub: ble, start, go, profile, setProfile } = useApp(), [ask, setAsk] = useState(false), [adding, setAdding] = useState(false);
  const list = allWorkouts(packs).filter((w) => w.kinds.includes(choice.kind)).map((w) => sized(w, choice.minutes)), w = list.find((x) => x.id === choice.workoutId) ?? list[1], film = films.find((f) => f.id === choice.filmId), diff = DIFFICULTIES.find((d) => d.id === w.difficulty)!.name;
  const linked = ble.machine === 'on' && hub.link?.kind === choice.kind;
  const begin = (source: Source) => { unlockAudio(); setAsk(false); start({ workout: w, kind: choice.kind, source, film, sceneName: film?.title ?? PLACES.find((s) => s.id === choice.scene)!.name }); };
  return (
    <main className="home">
      <Version />
      <div className="billboard"><h1>{w.title}</h1><p>{w.free ? 'Durata libera' : `${minutes(duration(w))}, livello ${diff.toLowerCase()}`}</p><Strip w={w} tone="chalk" /></div>
      <section className="sheet" aria-label="Prepara l'allenamento">
        <div className="sheet-in">
          <Choices label="Attrezzo" value={choice.kind} onPick={(kind) => choose({ kind })} options={MACHINE_KINDS.map((k) => ({ id: k, name: KIND_LABEL[k], label: <><Icon n={k} size={26} /><span>{KIND_LABEL[k]}</span></> }))} />
          <h2>Dove</h2>
          <div className="places">
            {PLACES.map((s) => <button key={s.id} type="button" aria-pressed={!film && choice.scene === s.id} onClick={() => choose({ scene: s.id, filmId: undefined })}><img src={`./scene/${s.id}.webp`} alt="" /><span><b>{s.name}</b>{s.place}</span></button>)}
            {films.map((f) => <button key={f.id} type="button" aria-pressed={film?.id === f.id} onClick={() => choose({ filmId: f.id })}><em><Icon n="film" size={30} /></em><span><b>{f.title}</b>{f.youtube ? 'Video YouTube' : `Ripresa reale, ${minutes(f.seconds)}`}</span></button>)}
            <button type="button" className="add" onClick={() => setAdding(true)}><Icon n="plus" size={26} /><span><b>Ripresa reale</b>Aggiungi un video in soggettiva</span></button>
          </div>
          <h2>Programma</h2>
          <div className="programmes">
            {list.map((x) => <button key={x.id} type="button" aria-pressed={x.id === w.id} onClick={() => choose({ workoutId: x.id })}><b>{x.title}</b><small>{x.free ? 'libero' : minutes(duration(x))}</small><Strip w={x} /></button>)}
          </div>
          {w.profile && <label className="slider">Durata del profilo <output>{choice.minutes} min</output><input type="range" min="5" max="90" step="5" value={choice.minutes} onChange={(e) => choose({ minutes: Number(e.target.value) })} /></label>}
          <label className="slider">Intensità personale <output>{profile.intensity} su 10</output><input type="range" min="1" max="10" value={profile.intensity} onChange={(e) => setProfile({ intensity: Number(e.target.value) })} /></label>
        </div>
        <footer><p className="link-state">{linked ? <><i className="ok" />{ble.machineName}</> : <><i />{ble.machine === 'waiting' ? `Aspetto ${ble.machineName}` : 'Nessun attrezzo collegato'}</>}{ble.heart === 'on' ? <span><i className="ok" />Battito</span> : ble.heart === 'waiting' && <span><i />Aspetto il battito</span>}</p>
          <button type="button" className="go" data-first onClick={() => (linked ? begin('macchina') : setAsk(true))}><Icon n="play" solid />Inizia</button></footer>
      </section>
      {ask && <Dialog title="Come vuoi allenarti?" onClose={() => setAsk(false)}>
        <div className="ways">
          <button type="button" onClick={() => go('attrezzi')}><Icon n="ble" size={28} /><span><b>Collega l'attrezzo</b>Velocità, ritmo e watt arrivano dalla macchina.</span></button>
          <button type="button" onClick={() => begin('manuale')}><Icon n={choice.kind} size={28} /><span><b>Senza collegamento</b>Segui l'istruttore a ritmo. Tempo, battito e calorie si salvano, la distanza no.</span></button>
          <button type="button" onClick={() => begin('prova')}><Icon n="play" size={28} /><span><b>Prova senza attrezzo</b>L'app simula l'allenamento, per vedere come funziona. Non entra nelle statistiche.</span></button>
        </div></Dialog>}
      {adding && <FilmDialog onClose={() => setAdding(false)} />}
    </main>
  );
}
