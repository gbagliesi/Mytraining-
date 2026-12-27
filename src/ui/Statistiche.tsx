import { useMemo, useState } from 'react';
import { native } from '../ble/native';
import { totalXp, useApp } from '../app/store';
import { athleteLevel } from '../core/levels';
import type { SessionRecord } from '../core/session';
import { toTcx } from '../core/session';
import { CADENCE_UNIT, COUNT_LABEL, KIND_LABEL, MACHINE_KINDS, type MachineKind } from '../core/types';
import { type Bar, Bars, Trace, ZoneBars } from './charts';
import { day, giveFile, km, minutes, num } from './format';
import { Icon } from './icons';
import { Choices, Delete, Dialog } from './parts';
import { sample } from './sample';

type Span = '30' | '84' | '365';
const start = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
/** Minutes per day for a month, per week for longer spans. Dates are local and follow daylight saving. */
function buckets(list: SessionRecord[], span: Span): Bar[] {
  const today = start(new Date()), out: (Bar & { from: Date; to: Date })[] = [], fmt = (d: Date) => d.toLocaleDateString('it-IT', { day: 'numeric', month: 'short' });
  if (span === '30') for (let i = 29; i >= 0; i--) { const from = new Date(today); from.setDate(from.getDate() - i); const to = new Date(from); to.setDate(to.getDate() + 1); out.push({ key: `${+from}`, label: fmt(from), full: from.toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' }), value: 0, from, to }); }
  else { const mon = new Date(today); mon.setDate(mon.getDate() - ((mon.getDay() + 6) % 7)); for (let i = (span === '84' ? 12 : 52) - 1; i >= 0; i--) { const from = new Date(mon); from.setDate(from.getDate() - i * 7); const to = new Date(from); to.setDate(to.getDate() + 7); out.push({ key: `${+from}`, label: fmt(from), full: `Settimana dal ${fmt(from)}`, value: 0, from, to }); } }
  for (const s of list) { const t = Date.parse(s.startedAt), b = out.find((o) => t >= +o.from && t < +o.to); if (b) b.value += s.seconds / 60; }
  return out;
}
export function Statistiche() {
  const app = useApp(), [demo, setDemo] = useState(false), [span, setSpan] = useState<Span>('30'), [kind, setKind] = useState<MachineKind | 'tutti'>('tutti'), [open, setOpen] = useState<SessionRecord>();
  const all = useMemo(() => (demo ? sample() : app.sessions), [demo, app.sessions]), bars = useMemo(() => buckets(all.filter((s) => kind === 'tutti' || s.kind === kind), span), [all, kind, span]);
  const from = Number(bars[0].key), list = all.filter((s) => (kind === 'tutti' || s.kind === kind) && Date.parse(s.startedAt) >= from), sum = (f: (s: SessionRecord) => number) => list.reduce((n, s) => n + f(s), 0), lv = athleteLevel(totalXp(all));
  const zones = list.reduce((z, s) => z.map((v, i) => v + (s.zones[i] ?? 0)), [0, 0, 0, 0, 0, 0]), steps = sum((s) => (s.kind === 'treadmill' || s.kind === 'elliptical' ? s.count : 0));
  if (!app.sessions.length && !demo) return <main className="page"><header className="top"><h1>Statistiche</h1></header><div className="empty"><h2>Qui troverai i tuoi allenamenti</h2><p>Tempo, distanza, passi, battito e calorie si sommano dal primo allenamento completato.</p><div className="pair"><button type="button" className="main" onClick={() => app.go('allenati')}>Scegli un allenamento</button><button type="button" onClick={() => setDemo(true)}>Guarda un esempio</button></div></div></main>;
  return (
    <main className="page">
      <header className="top"><h1>Statistiche</h1>{demo && <p className="demo">Dati di esempio, non tuoi <button type="button" onClick={() => setDemo(false)}>Chiudi</button></p>}</header>
      <section className="level"><strong>{lv.level}</strong><div><b>Livello {lv.level}, {lv.tier.toLowerCase()}</b><progress value={lv.progress} aria-label="Progresso verso il prossimo livello" /><span>{num(lv.missing)} punti al livello {lv.level + 1}</span></div></section>
      <div className="filters"><Choices label="Periodo" value={span} onPick={(v) => setSpan(v)} options={[{ id: '30' as Span, label: '30 giorni' }, { id: '84' as Span, label: '12 settimane' }, { id: '365' as Span, label: 'Un anno' }]} /><Choices label="Attrezzo" value={kind} onPick={(v) => setKind(v)} options={[{ id: 'tutti' as MachineKind | 'tutti', label: 'Tutti' }, ...MACHINE_KINDS.filter((k) => all.some((s) => s.kind === k)).map((k) => ({ id: k, label: KIND_LABEL[k] }))]} /></div>
      <dl className="tiles"><Tile n="Allenamenti" v={num(list.length)} /><Tile n="Tempo" v={minutes(sum((s) => s.seconds))} /><Tile n="Distanza" v={`${km(sum((s) => s.distanceM))} km`} /><Tile n="Passi (stima)" v={num(steps)} /><Tile n="Salita (stima)" v={`${num(sum((s) => s.climbM))} m`} /><Tile n="Energia (stima)" v={`${num(sum((s) => s.kcal))} kcal`} /></dl>
      <div className="duo"><Bars title={span === '30' ? 'Minuti al giorno' : 'Minuti a settimana'} unit="min" data={bars} /><ZoneBars zones={zones} /></div>
      <section><h2>Allenamenti</h2>{list.length ? <div className="scroll"><table className="history"><thead><tr><th>Quando</th><th>Programma</th><th>Attrezzo</th><th>Tempo</th><th>Distanza</th><th>Battito</th><th>Energia</th></tr></thead><tbody>{list.map((s) => <tr key={s.id}><td>{day(s.startedAt)}</td><td><button type="button" onClick={() => setOpen(s)}>{s.title}</button></td><td>{KIND_LABEL[s.kind]}</td><td>{minutes(s.seconds)}</td><td>{s.distanceM ? `${km(s.distanceM)} km` : '–'}</td><td>{s.avgHr || '–'}</td><td>{num(s.kcal)} kcal</td></tr>)}</tbody></table></div> : <p className="quiet">Nessun allenamento in questo periodo.</p>}</section>
      {open && <Dialog title={open.title} onClose={() => setOpen(undefined)} wide><Detail s={open} /><div className="pair"><ExportButton s={open} />{!demo && <Delete label={`Elimina ${open.title}`} onDelete={async () => { await app.removeSession(open.id); setOpen(undefined); app.say('Allenamento eliminato.'); }} />}</div></Dialog>}
    </main>
  );
}
/** The television app has nowhere to put a file. */
export const ExportButton = ({ s }: { s: SessionRecord }) => native ? null : <button type="button" onClick={() => void giveFile(`mytraining-${s.startedAt.slice(0, 10)}-${s.id.slice(-4)}.tcx`, 'application/vnd.garmin.tcx+xml', toTcx(s))}><Icon n="share" size={20} />Esporta per Strava o Garmin</button>;
const Tile = ({ n, v }: { n: string; v: string }) => <div><dt>{n}</dt><dd>{v}</dd></div>;
export function Detail({ s }: { s: SessionRecord }) {
  return <><p className="quiet">{new Date(s.startedAt).toLocaleString('it-IT', { dateStyle: 'long', timeStyle: 'short' })}, {s.scene}{s.completed ? '' : ', interrotto prima della fine'}{s.source === 'manuale' ? ', senza attrezzo collegato' : ''}</p>
    <dl className="tiles"><Tile n="Tempo" v={minutes(s.seconds)} />{s.distanceM > 0 && <Tile n="Distanza" v={`${km(s.distanceM)} km`} />}<Tile n={s.countEstimated ? `${COUNT_LABEL[s.kind]} (stima)` : COUNT_LABEL[s.kind]} v={num(s.count)} /><Tile n="Energia (stima)" v={`${num(s.kcal)} kcal`} />{s.avgPower > 0 && <Tile n="Potenza media" v={`${s.avgPower} W`} />}{s.avgHr > 0 && <Tile n="Battito medio" v={`${s.avgHr} bpm`} />}{s.avgCadence > 0 && s.source !== 'manuale' && <Tile n="Cadenza media" v={`${s.avgCadence} ${CADENCE_UNIT[s.kind]}`} />}{s.accuracy > 0 && <Tile n="Tempo in obiettivo" v={`${Math.round(s.accuracy * 100)}%`} />}</dl>
    {s.maxHr > 0 && <Trace s={s} get={(p) => p.h} unit="bpm" title="Battito" />}{s.maxPower > 0 && <Trace s={s} get={(p) => p.w} unit="W" title="Potenza" />}{s.distanceM > 0 && <Trace s={s} get={(p) => p.v} unit="km/h" title="Velocità" digits={1} />}{s.maxHr > 0 && <ZoneBars zones={s.zones} />}</>;
}
