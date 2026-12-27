import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Engine, type Setup } from '../app/engine';
import { hub, useApp } from '../app/store';
import { native } from '../ble/native';
import { ZONES } from '../core/body';
import { save } from '../core/storage';
import { CADENCE_UNIT, COUNT_LABEL } from '../core/types';
import { PHASE_LABEL } from '../core/workouts';
import { type FilmPlayer, openFilm } from '../film/player';
import { VIEWS } from '../world/views';
import { clock, km, num } from './format';
import { Icon } from './icons';
import { Dialog, Strip } from './parts';
import { stage } from './Stage';

export function Workout({ setup }: { setup: Setup }) {
  const { profile, stop, showResult, addSession, say, choice, choose, hub: ble } = useApp(), film = setup.film, [quit, setQuit] = useState(false), host = useRef<HTMLDivElement>(null), player = useRef<FilmPlayer>(undefined);
  const engine = useMemo(() => new Engine(setup, profile, hub, {
    gesture: (g, s) => stage.world?.coachSays(g, s),
    snapshot: (r) => save('inCorso', r),
    ended: (record) => {
      const keep = setup.source !== 'prova' && record.seconds >= 60; save('inCorso', null);
      if (keep) addSession(record).catch(() => say('Non sono riuscito a salvare l\'allenamento su questo dispositivo.'));
      setTimeout(() => { showResult({ record, saved: keep }); stop(); }, record.completed ? 4500 : 0);
    },
  }), []); // eslint-disable-line react-hooks/exhaustive-deps -- one engine per workout
  const h = useSyncExternalStore(engine.subscribe, engine.snapshot);

  useEffect(() => {
    stage.world?.restart(); stage.engine = engine;
    stage.onFrame = () => player.current?.drive(engine.recorder.distanceM + 0, engine.world.speedKmh);
    let lock: WakeLockSentinel | undefined, gone = false;
    const awake = () => { void native?.ask('awake', { on: true }); if (!document.hidden) navigator.wakeLock?.request('screen').then((l) => { if (gone) void l.release(); else lock = l; }).catch(() => undefined); };
    const hidden = () => { if (document.hidden) engine.pause(); else awake(); };
    const key = (e: KeyboardEvent) => { if ((e.target as HTMLElement).closest('input,dialog')) return; if (e.code === 'Space' || e.key === 'MediaPlayPause' || (e.key === 'Enter' && document.activeElement === document.body)) { e.preventDefault(); if (engine.hud.status === 'pausa') engine.resume(); else engine.pause(); } };
    awake(); document.addEventListener('visibilitychange', hidden); window.addEventListener('keydown', key);
    return () => { gone = true; void native?.ask('awake', { on: false }); void lock?.release(); document.removeEventListener('visibilitychange', hidden); window.removeEventListener('keydown', key); stage.engine = undefined; stage.onFrame = undefined; engine.dispose(); };
  }, [engine]);
  useEffect(() => {
    if (!film || !host.current) return; let dead = false;
    openFilm(film, host.current, (m) => say(m)).then((p) => { if (dead) p.dispose(); else player.current = p; }).catch((e: Error) => say(e.message));
    return () => { dead = true; player.current?.dispose(); player.current = undefined; };
  }, [film, say]);

  const free = setup.workout.free, k = setup.kind, T = h.targets, L = h.live, manual = setup.source === 'manuale', zone = ZONES.find((z) => z.n === h.zone);
  const goal = free ? undefined : T.power ? { v: `${T.power}`, u: 'W' } : T.speedKmh ? { v: num(T.speedKmh, 1), u: 'km/h' } : undefined;
  const hint = setup.source === 'macchina' && T.power && !hub.link?.capabilities.resistance && !hub.link?.capabilities.power ? 'Regola la resistenza a mano fino a raggiungere i watt.' : k === 'treadmill' && goal && setup.source === 'macchina' ? 'La velocità del nastro la cambi tu, dalla macchina.' : undefined;
  const tell = manual || free || h.status !== 'corre' ? undefined : h.miss < -0.1 ? 'Spingi un po\' di più' : h.miss > 0.1 ? 'Stai andando oltre' : 'Sei a obiettivo';
  const next = VIEWS[(VIEWS.findIndex((v) => v.id === choice.view) + 1) % VIEWS.length];
  return (
    <main className={`ride ${film ? 'ride-film' : ''}`}>
      {film && <div className="film" ref={host} />}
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
        <section className="panel">
          <div className="metrics">
            {goal && <div className="metric goal"><span>Obiettivo</span><strong>{goal.v}<small>{goal.u}</small></strong><em>{tell ?? (T.cadence ? `${T.cadence} ${CADENCE_UNIT[k]}` : '')}</em>
              <div className="trim"><button type="button" aria-label="Meno intenso" onClick={() => engine.adjust(-1)} disabled={h.trim <= -6}><Icon n="minus" size={20} /></button><button type="button" aria-label="Più intenso" onClick={() => engine.adjust(1)} disabled={h.trim >= 6}><Icon n="plus" size={20} /></button></div></div>}
            {!manual && L.power !== undefined && k !== 'treadmill' && <Metric n="Potenza" v={num(L.power)} u="W" />}
            {!manual && <Metric n="Velocità" v={num(L.speedKmh ?? 0, 1)} u="km/h" />}
            {!manual && <Metric n="Cadenza" v={num(L.cadence ?? 0)} u={CADENCE_UNIT[k]} />}
            <Metric n="Battito" v={L.heartRate ? num(L.heartRate) : '–'} u="bpm" note={zone ? `Zona ${zone.n}, ${zone.name.toLowerCase()}` : undefined} />
            {!manual && <Metric n="Distanza" v={km(h.distanceM)} u="km" note={h.grade ? `Pendenza ${num(h.grade, 1)}%` : undefined} />}
            <Metric n={COUNT_LABEL[k]} v={num(h.count)} u={h.countEstimated ? 'stimati' : ''} />
            <Metric n="Energia" v={num(h.kcal)} u="kcal" />
          </div>
          {hint && <p className="hint">{hint}</p>}
          {setup.source === 'prova' && <label className="drive">Quanto spingi (simulato)<input type="range" min="0.4" max="1.4" step="0.05" value={h.drive} onChange={(e) => engine.setDrive(Number(e.target.value))} /></label>}
          <div className="course"><Strip w={setup.workout} at={h.t} tone="chalk" />{!free && <span>{clock(h.t)} di {clock(h.total)}</span>}</div>
        </section>
      </div>
      {film?.youtube ? null : film?.credit && <small className="credit">{film.credit}</small>}
      {h.status === 'attesa' && <div className="banner" role="status"><b>{ble.machine === 'lost' ? 'Collegamento perso, riprovo…' : h.t > 0 ? 'Riparti quando vuoi' : 'Comincia a muoverti'}</b><span>{ble.machine === 'lost' ? 'Il tempo è fermo. Resta vicino all\'attrezzo.' : 'Il tempo parte da solo con il primo movimento.'}</span><button type="button" onClick={() => setQuit(true)}>Esci</button></div>}
      {h.status === 'pausa' && !quit && <Dialog title="In pausa" onClose={() => engine.resume()}><p className="big">{clock(h.t)}</p><div className="pair"><button type="button" className="main" onClick={() => engine.resume()}>Riprendi</button><button type="button" onClick={() => setQuit(true)}>Termina</button></div></Dialog>}
      {quit && <Dialog title="Terminare l'allenamento?" onClose={() => setQuit(false)}><p>{setup.source === 'prova' ? 'La prova non viene salvata.' : h.t < 60 ? 'Meno di un minuto: non viene salvato.' : 'Quello che hai fatto finora viene salvato.'}</p><div className="pair"><button type="button" className="main" onClick={() => { setQuit(false); engine.finish(false); }}>Termina</button><button type="button" onClick={() => setQuit(false)}>Continua</button></div></Dialog>}
    </main>
  );
}
const Metric = ({ n, v, u, note }: { n: string; v: string; u: string; note?: string }) => <div className="metric"><span>{n}</span><strong>{v}<small>{u}</small></strong>{note && <em>{note}</em>}</div>;
