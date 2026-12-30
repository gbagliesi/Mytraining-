import { isTv } from '../app/tv';
import { useEffect, useState } from 'react';
import { type Page, useApp } from '../app/store';
import { clearUpdate, onUpdate, type Update } from '../app/update';
import { Allenati } from './Allenati';
import { Attrezzi } from './Attrezzi';
import { Chooser } from './Chooser';
import { Icon, type IconName } from './icons';
import { Profilo } from './Profilo';
import { Programmi } from './Programmi';
import { Result } from './Result';
import { Stage } from './Stage';
import { Statistiche } from './Statistiche';
import { Workout } from './Workout';

const NAV: { id: Page; label: string; icon: IconName }[] = [{ id: 'allenati', label: 'Allenati', icon: 'play' }, { id: 'programmi', label: 'Programmi', icon: 'list' }, { id: 'statistiche', label: 'Statistiche', icon: 'chart' }, { id: 'attrezzi', label: 'Attrezzi', icon: 'ble' }, { id: 'profilo', label: 'Profilo', icon: 'user' }];
export function App() {
  const s = useApp(), [update, setUpdate] = useState<Update>(), film = s.run?.film;
  useEffect(() => { onUpdate(setUpdate); return clearUpdate; }, []);
  useEffect(() => { if (!s.toast) return; const t = setTimeout(() => s.say(undefined), Math.max(7000, s.toast.length * 150)); return () => clearTimeout(t); }, [s.toast]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { document.title = s.run ? `${s.run.workout.title}, Mytraining` : 'Mytraining'; }, [s.run]);
  const PageView = { allenati: Allenati, programmi: Programmi, statistiche: Statistiche, attrezzi: Attrezzi, profilo: Profilo }[s.page];
  return (
    <div className={`app ${s.run ? 'app-ride' : `app-${s.page}`} ${film ? 'app-film' : ''}`}>
      <Stage scene={film ? 'studio' : s.choice.scene} kind={s.choice.kind} view={film ? 'istruttore' : s.run ? s.choice.view : 'fianco'} profile={s.profile} place={film ? 'riquadro' : 'pieno'} titled={!s.run} active={!!s.run || (!isTv && s.page === 'allenati' && !s.result)} onFail={s.say} />
      {s.run ? <Workout key={s.run.workout.id} setup={s.run} /> : <>
        <nav aria-label="Sezioni"><b className="brand" aria-hidden="true">My</b>{NAV.map((n) => <button key={n.id} type="button" aria-current={s.page === n.id ? 'page' : undefined} onClick={() => s.go(n.id)}><Icon n={n.icon} />{n.label}</button>)}</nav>
        <PageView />
      </>}
      {s.result && <Result {...s.result} />}
      <Chooser />
      <div className="toasts" role="status">{s.toast && <p><span>{s.toast}</span><button type="button" className="icon" aria-label="Chiudi il messaggio" onClick={() => s.say(undefined)}><Icon n="close" size={18} /></button></p>}{update && !s.run && (update.state === 'pronta' ? <p><span>È pronta una nuova versione.</span><button type="button" onClick={update.go}>Aggiorna</button></p>
        : update.state === 'scarica' ? <p className="fetching"><span>Scarico la nuova versione<b>{Math.round(update.share * 100)}%</b></span><progress max={1} value={update.share} aria-label="Scaricamento della nuova versione" /></p>
          : <p><span>Lo scaricamento della nuova versione si è interrotto. Riprovo alla prossima apertura.</span><button type="button" className="icon" aria-label="Chiudi il messaggio" onClick={() => setUpdate(undefined)}><Icon n="close" size={18} /></button></p>)}</div>
    </div>
  );
}
