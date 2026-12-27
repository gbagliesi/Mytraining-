import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Engine, type Setup } from '../app/engine';
import { hub, keepDraft, useApp } from '../app/store';
import { native } from '../ble/native';
import { ZONES } from '../core/body';
import { CADENCE_UNIT, COUNT_LABEL } from '../core/types';
import type { Tour } from '../core/tour';
import { PHASE_LABEL } from '../core/workouts';
import { type FilmPlayer, openFilm } from '../film/player';
import { VIEWS } from '../world/views';
import { clock, km, num } from './format';
import { Icon } from './icons';
import { Dialog, Strip } from './parts';
import { stage } from './Stage';
import { TourMap } from './TourMap';

export function Workout({ setup }: { setup: Setup }) {
  const { profile, stop, showResult, addSession, say, choice, choose, hub: ble } = useApp(), film = setup.film, [quit, setQuit] = useState(false), [trouble, setTrouble] = useState(''), [tap, setTap] = useState<() => void>(), host = useRef<HTMLDivElement>(null), player = useRef<FilmPlayer>(undefined);
  const engine = useMemo(() => new Engine(setup, profile, hub, {
    gesture: (g, s) => stage.world?.coachSays(g, s),
    snapshot: keepDraft,
    ended: (record) => {
      const keep = setup.source !== 'prova' && record.seconds >= 60;
      if (setup.source !== 'prova') keepDraft(keep ? record : null); // cleared only once the workout is safely stored
      if (keep) addSession(record).then(() => keepDraft(null), () => say('Non sono riuscito a salvare l\'allenamento. Ne tengo una copia e riprovo alla prossima apertura.'));
      setTimeout(() => { showResult({ record, saved: keep }); stop(); }, record.completed ? 4500 : 0);
    },
  }), []); // eslint-disable-line react-hooks/exhaustive-deps -- one engine per workout
  const h = useSyncExternalStore(engine.subscribe, engine.snapshot);

  useEffect(() => {
    stage.world?.restart(); stage.engine = engine;
    stage.onFrame = () => player.current?.drive(engine.roadM, engine.world.speedKmh);
    let lock: WakeLockSentinel | undefined, gone = false;
    const awake = () => { void native?.ask('awake', { on: true }); if (!document.hidden) navigator.wakeLock?.request('screen').then((l) => { if (gone) void l.release(); else lock = l; }).catch(() => undefined); };
    const hidden = () => { if (document.hidden) engine.pause(); else awake(); };
    const key = (e: KeyboardEvent) => { const el = e.target as HTMLElement, media = e.key === 'MediaPlayPause' || e.key === 'MediaPlay' || e.key === 'MediaPause'; if (!media && (el.closest('input,dialog,button') || !(e.code === 'Space' || (e.key === 'Enter' && document.activeElement === document.body)))) return; e.preventDefault(); if (engine.hud.status === 'pausa') { setQuit(false); engine.resume(); } else engine.pause(); };
    awake(); document.addEventListener('visibilitychange', hidden); window.addEventListener('keydown', key);
    return () => { gone = true; void native?.ask('awake', { on: false }); void lock?.release(); document.removeEventListener('visibilitychange', hidden); window.removeEventListener('keydown', key); stage.engine = undefined; stage.onFrame = undefined; engine.dispose(); };
  }, [engine]);
  useEffect(() => {
    if (!film || !host.current) return; let dead = false;
    openFilm(film, host.current, setTrouble, (play) => setTap(() => play)).then((p) => { if (dead) p.dispose(); else player.current = p; }).catch((e: Error) => !dead && setTrouble(e.message));
    return () => { dead = true; player.current?.dispose(); player.current = undefined; };
  }, [film]);

  const filmTour = useMemo<Tour | undefined>(() => film?.tracked ? { metres: film.track.metres, loop: false, profile: thin(film.track.points) } : undefined, [film]);
  const tour = film ? filmTour : stage.world?.tour, reached = engine.roadM;
  const free = setup.workout.free, k = setup.kind, T = h.targets, L = h.live, manual = setup.source === 'manuale', zone = ZONES.find((z) => z.n === h.zone);
  const goal = free ? undefined : T.power ? { v: `${T.power}`, u: 'W' } : T.speedKmh ? { v: num(T.speedKmh, 1), u: 'km/h' } : T.cadence ? { v: `${T.cadence}`, u: CADENCE_UNIT[k] } : undefined;
  const hint = setup.source === 'macchina' && T.power && !hub.link?.capabilities.resistance && !hub.link?.capabilities.power ? 'Regola la resistenza a mano fino a raggiungere i watt.' : k === 'treadmill' && goal && setup.source === 'macchina' ? 'La velocità del nastro la cambi tu, dalla macchina.' : undefined;
  const tell = manual || free || h.status !== 'corre' || h.miss === undefined ? undefined : h.miss < -0.1 ? 'Spingi un po\' di più' : h.miss > 0.1 ? 'Stai andando oltre' : 'In linea';
  const next = VIEWS[(VIEWS.findIndex((v) => v.id === choice.view) + 1) % VIEWS.length];
  const least = free ? -4 : -6, most = free ? 15 : 6;
  const trim = <div className="trim" role="group" aria-label={free ? 'Resistenza' : 'Intensità'}><span>{free ? 'Resistenza' : 'Intensità'}</span>
    <button type="button" aria-label={free ? 'Meno resistenza' : 'Meno intenso'} onClick={() => engine.adjust(-1)} disabled={h.trim <= least}><Icon n="minus" size={22} /></button>
    <output>{free ? (L.resistance !== undefined ? num(L.resistance) : '–') : `${100 + h.trim * 5}%`}</output>
    <button type="button" aria-label={free ? 'Più resistenza' : 'Più intenso'} onClick={() => engine.adjust(1)} disabled={h.trim >= most}><Icon n="plus" size={22} /></button></div>;
  return (
    <main className={`ride ${film ? 'ride-film' : ''}`}>
      {film && <div className="film"><div ref={host} />{trouble && <p role="alert"><b>Il video non parte</b>{trouble} L'allenamento continua lo stesso.</p>}{tap && !trouble && <p><b>Il dispositivo ha fermato il video</b><button type="button" onClick={() => { tap(); setTap(undefined); }}>Avvia il video</button></p>}</div>}
      <div className="hud">
        <header className="now">
          <div className="count"><strong>{clock(free ? h.t : h.remaining)}</strong><div><b>{free ? 'Percorso libero' : h.block && PHASE_LABEL[h.block.phase]}</b><span>{free ? setup.sceneName : h.next ? `poi ${PHASE_LABEL[h.next.phase].toLowerCase()}, ${clock(h.next.seconds)}` : 'ultimo blocco'}</span></div></div>
          <div className="tools">
            {!film && <button type="button" className="glass icon" aria-label={`Cambia vista: ${next.label}`} title={next.label} onClick={() => choose({ view: next.id })}><Icon n="camera" /></button>}
            {!free && <button type="button" className="glass icon" aria-label="Passa al blocco successivo" onClick={() => engine.skip()} disabled={!h.next}><Icon n="next" /></button>}
            <button type="button" className="glass icon" aria-label="Pausa" onClick={() => engine.pause()}><Icon n="pause" /></button>
          </div>
        </header>
        <p className="line" aria-live="polite">{h.line && <span>{h.line}</span>}</p>
        {tour && <TourMap tour={tour} metres={reached} />}
        <section className="panel">
          <div className="metrics">
            {goal && <div className="metric goal"><span>Obiettivo</span><strong>{goal.v}<small>{goal.u}</small></strong><em>{tell ?? (T.cadence && T.power ? `${T.cadence} ${CADENCE_UNIT[k]}` : '')}</em>
              {trim}</div>}
            {free && setup.source === 'macchina' && ble.machine === 'on' && hub.link?.capabilities.resistance && <div className="metric goal only">{trim}</div>}
            {!manual && L.power !== undefined && k !== 'treadmill' && <Metric n="Potenza" v={num(L.power)} u="W" />}
            {!manual && <Metric n="Velocità" v={num(L.speedKmh ?? 0, 1)} u="km/h" />}
            {!manual && <Metric n={`${COUNT_LABEL[k]}/min`} v={num(L.cadence ?? 0)} u="" />}
            <Metric n="Battito" v={L.heartRate ? num(L.heartRate) : '–'} u="bpm" note={zone ? `Zona ${zone.n}, ${zone.name.toLowerCase()}` : undefined} />
            {!manual && <Metric n="Distanza" v={km(h.distanceM)} u="km" note={h.grade ? `Pendenza ${num(h.grade, 1)}%` : undefined} />}
            {!free && setup.source === 'macchina' && L.resistance !== undefined && <Metric n="Resistenza" v={num(L.resistance)} u="" />}
            <Metric n={COUNT_LABEL[k]} v={num(h.count)} u={h.countEstimated ? 'stima' : 'totali'} />
            <Metric n="Energia (stima)" v={num(h.kcal)} u="kcal" />
          </div>
          {hint && <p className="hint">{hint}</p>}
          {setup.source === 'prova' && <label className="drive">Quanto spingi (simulato)<input type="range" min="0.4" max="1.4" step="0.05" value={h.drive} onChange={(e) => engine.setDrive(Number(e.target.value))} /></label>}
          <div className="course"><Strip w={setup.workout} at={h.t} tone="chalk" />{!free && <span>{clock(h.t)} di {clock(h.total)}</span>}</div>
        </section>
      </div>
      {film?.youtube ? null : film?.credit && <small className="credit">{film.credit}</small>}
      {h.status === 'attesa' && <div className="banner" role="status"><b>{setup.source === 'macchina' && ble.machine === 'off' ? 'Attrezzo scollegato' : ble.machine === 'lost' ? 'Collegamento perso, riprovo…' : h.t > 0 ? 'Riparti quando vuoi' : 'Comincia a muoverti'}</b><span>{setup.source === 'macchina' && ble.machine === 'off' ? 'Il tempo è fermo e quello che hai fatto è al sicuro.' : ble.machine === 'lost' ? 'Il tempo è fermo. Resta vicino all\'attrezzo.' : 'Il tempo parte da solo con il primo movimento.'}</span>{ble.machine === 'off' && <button type="button" onClick={() => void (ble.known?.machine ? hub.again('machine', k) : hub.connectMachine(k))}>Ricollega</button>}<button type="button" onClick={() => setQuit(true)}>Esci</button></div>}
      {h.status === 'pausa' && !quit && <Dialog title="In pausa" onClose={() => engine.resume()}><p className="big">{clock(h.trained)}</p><div className="pair"><button type="button" className="main" onClick={() => engine.resume()}>Riprendi</button><button type="button" onClick={() => setQuit(true)}>Termina</button></div></Dialog>}
      {quit && <Dialog title="Terminare l'allenamento?" onClose={() => { setQuit(false); engine.resume(); }}><p>{setup.source === 'prova' ? 'La prova non viene salvata.' : engine.recorder.seconds < 60 ? 'Ti sei allenato meno di un minuto: non viene salvato.' : 'Quello che hai fatto finora viene salvato.'}</p><div className="pair"><button type="button" className="main" onClick={() => { setQuit(false); engine.finish(false); }}>Termina</button><button type="button" onClick={() => { setQuit(false); engine.resume(); }}>Continua</button></div></Dialog>}
    </main>
  );
}
const Metric = ({ n, v, u, note }: { n: string; v: string; u: string; note?: string }) => <div className="metric"><span>{n}</span><strong>{v}<small>{u}</small></strong>{note && <em>{note}</em>}</div>;
/** About 150 heights are enough for a drawing; footage may carry thousands. */
const thin = (p: { d: number; e?: number }[]) => { const step = Math.max(1, Math.floor(p.length / 150)); return p.filter((q, i) => q.e !== undefined && (i % step === 0 || i === p.length - 1)).map((q) => ({ d: q.d, e: q.e! })); };
