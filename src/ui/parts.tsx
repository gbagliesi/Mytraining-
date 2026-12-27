import { type ReactNode, useEffect, useRef, useState } from 'react';
import { useApp } from '../app/store';
import { checkUpdate } from '../app/update';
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
        return <i key={i} title={`${PHASE_LABEL[b.phase]}, ${clock(b.seconds)}`} data-now={now || undefined} style={{ flexGrow: b.seconds, height: `${Math.round(b.level !== undefined ? 6 + b.level * 94 : 18 + Math.min(1, (b.effort - 0.35) / 0.85) * 82)}%` }}>{at !== undefined && <b style={{ width: `${k * 100}%` }} />}</i>;
      })}
    </div>
  );
}
export function Choices<T extends string>({ label, value, options, onPick }: { label: string; value: T; options: { id: T; label: ReactNode; name?: string }[]; onPick(v: T): void }) {
  return <div className="choices" role="radiogroup" aria-label={label}>{options.map((o) => <button key={o.id} type="button" role="radio" aria-checked={o.id === value} aria-label={o.name} onClick={() => onPick(o.id)}>{o.label}</button>)}</div>;
}
/** Deletes only at the second press, within a few seconds. */
export function Delete({ label, icon, onDelete }: { label: string; icon?: boolean; onDelete(): void }) {
  const [sure, setSure] = useState(false);
  useEffect(() => { if (!sure) return; const t = setTimeout(() => setSure(false), 5000); return () => clearTimeout(t); }, [sure]);
  return <button type="button" className={`${icon && !sure ? 'icon' : ''} ${sure ? 'danger' : ''}`} aria-label={sure ? `Conferma: ${label}` : label} onClick={() => (sure ? onDelete() : setSure(true))}>{(!icon || !sure) && <Icon n="bin" size={20} />}{sure ? 'Elimina davvero?' : icon ? null : 'Elimina'}</button>;
}
export const Switch = ({ on, set, children }: { on: boolean; set(v: boolean): void; children: ReactNode }) => <button type="button" role="switch" aria-checked={on} className="switch" onClick={() => set(!on)}><span>{children}</span><i /></button>;

export function Dialog({ title, onClose, children, wide }: { title: string; onClose(): void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!, from = document.activeElement as HTMLElement | null; if (!d.open) d.showModal();
    (d.querySelector<HTMLElement>('.dialog-in > :not(header) :is(button.main, .ways button)') ?? d.querySelector<HTMLElement>('header button'))?.focus({ preventScroll: true });
    // The dialog has already left the page when it closes, so the browser cannot give the focus back by itself.
    return () => { d.close(); setTimeout(() => { if (from?.isConnected && (!document.activeElement || document.activeElement === document.body)) from.focus({ preventScroll: true }); }); };
  }, []);
  return (
    <dialog ref={ref} className={wide ? 'wide' : ''} aria-label={title} onCancel={(e) => { e.preventDefault(); onClose(); }} onClick={(e) => e.target === ref.current && onClose()}>
      <div className="dialog-in"><header><h2>{title}</h2><button type="button" className="icon" aria-label="Chiudi" onClick={onClose}><Icon n="close" /></button></header>{children}</div>
    </dialog>
  );
}

/** The version in use. Tapping it looks for a newer one. */
export function Version() {
  const { say } = useApp();
  return <button type="button" className="version" title="Cerca aggiornamenti" onClick={() => void checkUpdate().then(say)}>Versione {__VERSION__}</button>;
}
