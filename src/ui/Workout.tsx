import { sceneMode } from '../app/tv';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Engine, type Setup } from '../app/engine';
import { hub, keepDraft, useApp } from '../app/store';
import { native } from '../ble/native';
import { CADENCE_UNIT, COUNT_LABEL } from '../core/types';
import type { Tour } from '../core/tour';
import { PHASE_LABEL } from '../core/workouts';
import { type FilmPlayer, openFilm } from '../film/player';
import { roadFilm } from '../world/filmati';
import { FILM_VIEWS, VIEWS } from '../world/views';
import { clock, km, num } from './format';
import { Icon } from './icons';
import { Dialog, Strip } from './parts';
import { stage } from './Stage';
import { TourMap } from './TourMap';
import { Heart, Pace } from './Vitals';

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
  const tour = film ? filmTour : (stage.tour ?? stage.world?.tour), reached = engine.roadM;
  const free = setup.workout.free, k = setup.kind, T = h.targets, L = h.live, manual = setup.source === 'manuale';
  // Without a machine the person follows the instructor: there is a rhythm to aim at, but nothing to compare it with.
  const aim = !free && manual ? (T.speedKmh ? { v: num(T.speedKmh, 1), u: 'km/h' } : T.cadence ? { v: `${T.cadence}`, u: CADENCE_UNIT[k] } : undefined) : undefined, moving = h.status === 'corre', watts = !manual && k !== 'treadmill' && L.power !== undefined;
  const hint = setup.source === 'macchina' && T.power && watts && !hub.link?.capabilities.resistance && !hub.link?.capabilities.power ? 'Regola la resistenza a mano fino a raggiungere i watt.' : k === 'treadmill' && T.speedKmh && setup.source === 'macchina' ? 'La velocità del nastro la cambi tu, dalla macchina.' : undefined;
  // A filmed road has fewer points of view; the studio and the rower have only the instructor.
  const mode = sceneMode(profile.quality, choice.scene), views = mode === '3d' ? VIEWS : VIEWS.filter((v) => FILM_VIEWS.includes(v.id)), turnable = !film && (mode === '3d' || (mode === 'filmata' && setup.kind !== 'rower' && !!roadFilm(choice.scene)));
  const shown = views.some((v) => v.id === choice.view) ? choice.view : 'inseguimento', next = views[(views.findIndex((v) => v.id === shown) + 1) % views.length];
  // With the rhythm right, watts change with the knob, not with the legs.
  const pace = T.cadence && L.cadence ? L.cadence / T.cadence - 1 : 0, load = { '-1': pace < -0.09 ? 'Aumenta' : 'Più resistenza', 0: 'Va bene così', 1: pace > 0.09 ? 'Rallenta' : 'Meno resistenza' } as const;
  const levels = hub.link?.levels, canResist = setup.source === 'macchina' && ble.machine === 'on' && !!hub.link?.capabilities.resistance;
  const trim = (!free || canResist) && <div className="trim" role="group" aria-label={free ? 'Resistenza' : 'Intensità'}><span>{free ? (levels ? 'Livello' : 'Resistenza') : 'Intensità'}</span>
    <button type="button" aria-label={free ? 'Meno resistenza' : 'Meno intenso'} onClick={() => engine.adjust(-1)} disabled={free ? h.resist === 0 : h.trim <= -6}><Icon n="minus" size={22} /></button>
    <output>{free ? (L.resistance !== undefined ? num(L.resistance) : h.resist !== undefined ? `${Math.round(h.resist * 100)}%` : '–') : `${100 + h.trim * 5}%`}</output>
    <button type="button" aria-label={free ? 'Più resistenza' : 'Più intenso'} onClick={() => engine.adjust(1)} disabled={free ? h.resist === 1 : h.trim >= 6}><Icon n="plus" size={22} /></button></div>;
  return (
    <main className={`ride ${film ? 'ride-film' : 'ride-over'}`}>
      {film && <div className="film"><div ref={host} />{trouble && <p role="alert"><b>Il video non parte</b>{trouble} L'allenamento continua lo stesso.</p>}{tap && !trouble && <p><b>Il dispositivo ha fermato il video</b><button type="button" onClick={() => { tap(); setTap(undefined); }}>Avvia il video</button></p>}</div>}
      <div className="hud">
        <header className="now">
          <div className="count"><strong>{clock(free ? h.t : h.remaining)}</strong><div><b>{free ? 'Percorso libero' : h.block && PHASE_LABEL[h.block.phase]}</b><span>{free ? setup.sceneName : h.next ? `poi ${PHASE_LABEL[h.next.phase].toLowerCase()}, ${clock(h.next.seconds)}` : 'ultimo blocco'}</span></div></div>
          <div className="tools">
            {turnable && <button type="button" className="glass icon" aria-label={`Cambia vista: ${next.label}`} title={next.label} onClick={() => choose({ view: next.id })}><Icon n="camera" /></button>}
            {!free && <button type="button" className="glass icon" aria-label="Passa al blocco successivo" onClick={() => engine.skip()} disabled={!h.next}><Icon n="next" /></button>}
            <button type="button" className="glass icon" aria-label="Pausa" onClick={() => engine.pause()}><Icon n="pause" /></button>
          </div>
        </header>
        <p className="line" aria-live="polite">{h.line && <span>{h.line}</span>}</p>
        {tour && <TourMap tour={tour} metres={reached} />}
        <section className="panel">
          <div className="vitals">
            <div className="paces">{!manual && (k === 'treadmill' ? <Pace name="Velocità" value={L.speedKmh ?? 0} unit="km/h" digits={1} goal={free ? undefined : T.speedKmh} moving={moving} /> : <Pace name={`${COUNT_LABEL[k]} al minuto`} value={L.cadence ?? 0} goal={free ? undefined : T.cadence} moving={moving} />)}
            {watts && <Pace name="Potenza" value={L.power!} unit="W" goal={free ? undefined : T.power} moving={moving} words={load} />}
            {aim && <div className="vital"><span className="vital-name">Obiettivo</span><div className="vital-now"><strong>{aim.v}<small>{aim.u}</small></strong></div></div>}</div>
            <Heart bpm={L.heartRate} zone={h.zone} profile={profile} state={ble.heart} onLink={hub.available ? () => void (ble.known?.heart ? hub.again('heart') : hub.connectHeart()) : undefined} />
            {film && trim}
          </div>
          <div className="metrics">
            {!manual && k !== 'treadmill' && <Metric n="Velocità" v={num(L.speedKmh ?? 0, 1)} u="km/h" />}
            {!manual && k === 'treadmill' && <Metric n="Passi/min" v={num(L.cadence ?? 0)} u="" />}
            {!manual && <Metric n="Distanza" v={km(h.distanceM)} u="km" />}
            {!manual && !!h.grade && <Metric n="Pendenza" v={num(h.grade, 1)} u="%" />}
            {!free && setup.source === 'macchina' && L.resistance !== undefined && <Metric n="Livello" v={num(L.resistance)} u={levels ? `di ${levels}` : ''} />}
            <Metric n={COUNT_LABEL[k]} v={num(h.count)} u={h.countEstimated ? 'stima' : 'totali'} />
            <Metric n="Energia (stima)" v={num(h.kcal)} u="kcal" />
          </div>
          {hint && <p className="hint">{hint}</p>}
          {setup.source === 'prova' && <label className="drive">Quanto spingi (simulato)<input type="range" min="0.4" max="1.4" step="0.05" value={h.drive} onChange={(e) => engine.setDrive(Number(e.target.value))} /></label>}
          <div className="course"><Strip w={setup.workout} at={h.t} tone="chalk" />{!free && <span>{clock(h.t)} di {clock(h.total)}</span>}{!film && trim}</div>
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
