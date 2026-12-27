import { type ReactNode, useEffect, useRef } from 'react';
import { duration, PHASE_LABEL, type Workout } from '../core/workouts';
import { clock } from './format';
import { Icon } from './icons';

/** The shape of a workout: width is time, height is effort. `at` marks the present. */
export function Strip({ w, at, tone = 'ink' }: { w: Workout; at?: number; tone?: 'ink' | 'chalk' }) {
  const total = duration(w); let x = 0;
  if (w.free) return <div className={`strip strip-${tone} strip-free`} aria-hidden="true" />;
  return (
    <div className={`strip strip-${tone} ${w.blocks.length > 20 ? 'strip-dense' : ''}`} role="img" aria-label={`${w.blocks.length} blocchi, ${clock(total)} in tutto`}>
      {w.blocks.map((b, i) => {
        const from = x; x += b.seconds; const now = at !== undefined && at >= from && at < x, k = at === undefined ? 0 : Math.max(0, Math.min(1, (at - from) / b.seconds));
        return <i key={i} title={`${PHASE_LABEL[b.phase]}, ${clock(b.seconds)}`} data-now={now || undefined} style={{ flexGrow: b.seconds, height: `${Math.round(18 + Math.min(1, (b.effort - 0.35) / 0.85) * 82)}%` }}>{at !== undefined && <b style={{ width: `${k * 100}%` }} />}</i>;
      })}
    </div>
  );
}
export function Choices<T extends string>({ label, value, options, onPick }: { label: string; value: T; options: { id: T; label: ReactNode; name?: string }[]; onPick(v: T): void }) {
  return <div className="choices" role="radiogroup" aria-label={label}>{options.map((o) => <button key={o.id} type="button" role="radio" aria-checked={o.id === value} aria-label={o.name} onClick={() => onPick(o.id)}>{o.label}</button>)}</div>;
}
export const Switch = ({ on, set, children }: { on: boolean; set(v: boolean): void; children: ReactNode }) => <button type="button" role="switch" aria-checked={on} className="switch" onClick={() => set(!on)}><span>{children}</span><i /></button>;

export function Dialog({ title, onClose, children, wide }: { title: string; onClose(): void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current!; if (!d.open) d.showModal(); (d.querySelector<HTMLElement>('.dialog-in > :not(header) :is(button, input)') ?? d).focus({ preventScroll: true }); return () => d.close(); }, []);
  return (
    <dialog ref={ref} className={wide ? 'wide' : ''} aria-label={title} onCancel={(e) => { e.preventDefault(); onClose(); }} onClick={(e) => e.target === ref.current && onClose()}>
      <div className="dialog-in"><header><h2>{title}</h2><button type="button" className="icon" aria-label="Chiudi" onClick={onClose}><Icon n="close" /></button></header>{children}</div>
    </dialog>
  );
}
