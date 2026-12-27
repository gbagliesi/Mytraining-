import { useEffect, useState } from 'react';
import { type Page, useApp } from '../app/store';
import { clearUpdate, onUpdate } from '../app/update';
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
  const s = useApp(), [update, setUpdate] = useState<() => void>(), film = s.run?.film;
  useEffect(() => { onUpdate((go) => setUpdate(() => go)); return clearUpdate; }, []);
  useEffect(() => { if (!s.toast) return; const t = setTimeout(() => s.say(undefined), 7000); return () => clearTimeout(t); }, [s.toast]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { document.title = s.run ? `${s.run.workout.title}, Mytraining` : 'Mytraining'; }, [s.run]);
  const PageView = { allenati: Allenati, programmi: Programmi, statistiche: Statistiche, attrezzi: Attrezzi, profilo: Profilo }[s.page];
  return (
    <div className={`app ${s.run ? 'app-ride' : `app-${s.page}`} ${film ? 'app-film' : ''}`}>
      <Stage scene={film ? 'studio' : s.choice.scene} kind={s.choice.kind} view={film ? 'istruttore' : s.run ? s.choice.view : 'fianco'} profile={s.profile} place={film ? 'riquadro' : 'pieno'} titled={!s.run} active={!!s.run || (s.page === 'allenati' && !s.result)} onFail={s.say} />
      {s.run ? <Workout key={s.run.workout.id} setup={s.run} /> : <>
        <nav aria-label="Sezioni"><b className="brand" aria-hidden="true">My</b>{NAV.map((n) => <button key={n.id} type="button" aria-current={s.page === n.id ? 'page' : undefined} onClick={() => s.go(n.id)}><Icon n={n.icon} />{n.label}</button>)}</nav>
        <PageView />
      </>}
      {s.result && <Result {...s.result} />}
      <Chooser />
      <div className="toasts" role="status">{s.toast && <p><span>{s.toast}</span><button type="button" className="icon" aria-label="Chiudi il messaggio" onClick={() => s.say(undefined)}><Icon n="close" size={18} /></button></p>}{update && !s.run && <p><span>È pronta una nuova versione.</span><button type="button" onClick={update}>Aggiorna</button></p>}</div>
    </div>
  );
}
