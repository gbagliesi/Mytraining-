import { useRef } from 'react';
import { maxHeartRate, ZONES } from '../core/body';
import type { Profile } from '../core/types';
import type { LinkState } from '../plugins/hub';
import { num } from './format';
import { Icon } from './icons';

/** Below or above the goal. The way back in is narrower than the way out, so that the arrow does not flicker at the edge. */
export function side(value: number, goal: number, before: -1 | 0 | 1): -1 | 0 | 1 {
  const off = value / goal - 1, room = before === 0 ? 0.09 : 0.06;
  return off < -room ? -1 : off > room ? 1 : 0;
}
const WORD = { '-1': 'Aumenta', 0: 'Va bene così', 1: 'Rallenta' } as const;

/** A number to keep near its goal: how much, how much is wanted, and which way to go. */
export function Pace({ name, value, unit, goal, digits = 0, moving, words = WORD }: { words?: Record<-1 | 0 | 1, string>; name: string; value: number; unit?: string; goal?: number; digits?: number; moving: boolean }) {
  const was = useRef<-1 | 0 | 1>(0), way = goal ? (was.current = side(value, goal, was.current)) : 0, at = goal ? Math.max(0, Math.min(1, value / goal / 2)) : 0;
  return (
    <div className="vital" data-way={goal && moving ? way : undefined}>
      <span className="vital-name">{name}</span>
      <div className="vital-now"><strong>{num(value, digits)}{unit && <small>{unit}</small>}</strong>
        {goal !== undefined && <div className="aim"><i aria-hidden="true" hidden={!moving}>{way ? <svg viewBox="0 0 24 24"><path d={way < 0 ? 'M12 3 21 13h-5.500v8h-7v-8H3Z' : 'M12 21 3 11h5.500V3h7v8H21Z'} /></svg> : <svg viewBox="0 0 24 24"><path d="M9.500 18.500 3 12l2.400-2.400 4.100 4.100 9.100-9.100L21 7Z" /></svg>}</i><b><small>obiettivo</small>{num(goal, digits)}</b></div>}</div>
      {goal !== undefined && <><div className="scale" aria-hidden="true"><em /><u style={{ left: `${at * 100}%` }} /></div><p>{moving ? words[way] : 'Parti quando vuoi'}</p></>}
    </div>
  );
}

const SENSOR: Record<LinkState, string> = { off: 'Nessun sensore', waiting: 'Aspetto l\'orologio', connecting: 'Mi collego…', on: 'Aspetto il battito', lost: 'Riprovo…' };
/** Heart rate over the five zones. */
export function Heart({ bpm, zone, profile, state, onLink }: { bpm?: number; zone: number; profile: Profile; state: LinkState; onLink?(): void }) {
  const share = bpm ? Math.max(0, Math.min(1, (bpm / maxHeartRate(profile) - 0.5) / 0.5)) : 0, z = ZONES.find((q) => q.n === zone);
  return (
    <div className="vital vital-heart" data-zone={bpm ? zone : undefined}>
      <span className="vital-name">Battito</span>
      <div className="vital-now"><strong>{bpm ? num(bpm) : '–'}<small>al minuto</small></strong><i className="pulse" aria-hidden="true" style={bpm ? { animationDuration: `${60 / bpm}s` } : undefined} data-on={bpm ? true : undefined}><Icon n="heart" solid size={30} /></i></div>
      <div className="scale zones-scale" aria-hidden="true">{ZONES.map((q) => <em key={q.n} data-z={q.n} data-now={q.n === zone || undefined} />)}{bpm && <u style={{ left: `${share * 100}%` }} />}</div>
      <p>{bpm ? (z ? <>Zona {z.n}<span>{z.name.toLowerCase()}</span></> : 'Sotto la zona 1') : onLink && state === 'off' ? <button type="button" onClick={onLink}>Collega</button> : SENSOR[state]}</p>
    </div>
  );
}
