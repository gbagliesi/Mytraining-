import { useEffect, useState } from 'react';
import { create } from 'zustand';
import type { Found, OpenChooser } from '../ble/native';
import { Icon } from './icons';
import { Dialog } from './parts';

interface Request { list: Found[]; problem?: string; pick(id: string): void; cancel(): void }
const useChooser = create<{ now?: Request }>(() => ({}));
/** Opens the list of nearby devices inside the television app. */
export const openChooser: OpenChooser = (pick, cancel) => {
  useChooser.getState().now?.cancel(); useChooser.setState({ now: { list: [], pick, cancel } });
  return { show: (list, problem) => useChooser.setState((s) => (s.now ? { now: { ...s.now, list, problem } } : s)), hide: () => useChooser.setState({ now: undefined }) };
};
export function Chooser() {
  const now = useChooser((s) => s.now), open = !!now, [late, setLate] = useState(false);
  useEffect(() => { setLate(false); if (!open) return; const t = setTimeout(() => setLate(true), 12_000); return () => clearTimeout(t); }, [open]);
  const any = !!now?.list.length;
  useEffect(() => { if (any && document.activeElement?.matches('[data-cancel], dialog header button')) document.querySelector<HTMLElement>('dialog[open] .ways button')?.focus(); }, [any]); // on a remote, OK should pick, not cancel
  if (!now) return null;
  return (
    <Dialog title="Scegli il dispositivo" onClose={now.cancel}>
      {now.problem ? <p className="error" role="alert">{now.problem}</p> : <p role="status">{now.list.length ? 'I più vicini sono in alto.' : late ? 'Ancora niente. Controlla che sia acceso e che nessun\'altra app lo stia usando. Se cerchi un attrezzo, prova con Mostra tutti i dispositivi. Su alcune TV serve anche la posizione attiva nelle impostazioni.' : 'Sto cercando…'}</p>}
      <div className="ways">{now.list.slice(0, 12).map((d) => <button key={d.id} type="button" onClick={() => now.pick(d.id)}><Icon n="ble" size={26} /><span><b>{d.name || 'Senza nome'}</b>{d.name ? (d.rssi > -65 ? 'Vicino' : d.rssi > -82 ? 'A media distanza' : 'Lontano') : d.id}</span></button>)}</div>
      <div className="pair"><button type="button" data-cancel onClick={now.cancel}>Annulla</button></div>
    </Dialog>
  );
}
