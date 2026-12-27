import { totalXp, useApp } from '../app/store';
import { athleteLevel } from '../core/levels';
import type { SessionRecord } from '../core/session';
import { num } from './format';
import { Dialog } from './parts';
import { Detail, ExportButton } from './Statistiche';

export function Result({ record, saved }: { record: SessionRecord; saved: boolean }) {
  const { showResult, sessions, go } = useApp(), xp = totalXp(sessions), now = athleteLevel(xp), before = athleteLevel(xp - (saved ? record.xp : 0)), close = () => showResult(undefined);
  return (
    <Dialog title={record.completed ? 'Allenamento completato' : 'Allenamento interrotto'} onClose={close} wide>
      {saved ? <p className="gain"><b>+{num(record.xp)} punti</b>{now.level > before.level ? `Sei salito al livello ${now.level}!` : `${num(now.missing)} al livello ${now.level + 1}`}</p> : <p className="gain">{record.source === 'prova' ? 'Era una prova con dati simulati: non entra nelle statistiche.' : 'Meno di un minuto: non è stato salvato.'}</p>}
      <Detail s={record} />
      <div className="pair"><button type="button" className="main" onClick={close}>Fatto</button>{saved && <><ExportButton s={record} /><button type="button" onClick={() => { close(); go('statistiche'); }}>Vai alle statistiche</button></>}</div>
    </Dialog>
  );
}
