import { isTv } from '../app/tv';
import { native } from '../ble/native';
import { useApp } from '../app/store';
import { maxHeartRate, threshold } from '../core/body';
import type { SessionRecord } from '../core/session';
import { giveFile, pickFiles } from './format';
import { Choices, Switch, Version } from './parts';
import { useState } from 'react';

const Num = ({ label, unit, value, lo, hi, set }: { label: string; unit: string; value: number; lo: number; hi: number; set(v: number): void }) => {
  const [t, setT] = useState(String(value)), ok = Number(t) >= lo && Number(t) <= hi;
  return <label>{label}<span className="field"><input type="number" inputMode="numeric" min={lo} max={hi} value={t} aria-invalid={!ok} onChange={(e) => { setT(e.target.value); const v = Number(e.target.value); if (v >= lo && v <= hi) set(v); }} onBlur={() => !ok && setT(String(value))} />{unit}</span>{!ok && <em>Da {lo} a {hi}</em>}</label>;
};
/** Backups come from outside: keep only records with the expected shape. */
const isRecord = (r: unknown): r is SessionRecord => { const s = r as SessionRecord; return !!s && typeof s.id === 'string' && typeof s.title === 'string' && typeof s.startedAt === 'string' && Number.isFinite(Date.parse(s.startedAt)) && typeof s.scene === 'string' && typeof s.source === 'string' && typeof s.completed === 'boolean' && Number.isFinite(s.avgSpeed) && ['bike', 'treadmill', 'elliptical', 'rower'].includes(s.kind) && (['seconds', 'distanceM', 'climbM', 'count', 'kcal', 'avgPower', 'maxPower', 'avgHr', 'maxHr', 'avgCadence', 'xp', 'accuracy'] as const).every((k) => Number.isFinite(s[k]) && s[k] >= 0) && Array.isArray(s.zones) && s.zones.length === 6 && s.zones.every(Number.isFinite) && Array.isArray(s.points) && s.points.every((p) => p && [p.t, p.v, p.c, p.w, p.h, p.d].every(Number.isFinite)); };
export function Profilo() {
  const { profile: p, setProfile: set, sessions, importSessions, say } = useApp(), th = threshold('bike', p);
  const restore = async () => { const [f] = await pickFiles('.json,application/json'); if (!f) return; try { const d = JSON.parse(await f.text()) as { type?: string; sessions?: unknown[] }; if (d.type !== 'mytraining.backup' || !Array.isArray(d.sessions)) throw new Error(); const good = d.sessions.filter(isRecord).map((s) => ({ ...s, startedAt: new Date(s.startedAt).toISOString() })), n = await importSessions(good); say(`${n} allenamenti aggiunti${good.length < d.sessions.length ? `, ${d.sessions.length - good.length} scartati perché non validi` : ''}.`); } catch { say('Il file non è una copia di Mytraining.'); } };
  return (
    <main className="page">
      <header className="top"><h1>Profilo</h1></header>
      <div className="forms">
        <section><h2>Tu</h2><p>Servono per calorie, zone di battito e obiettivi. Restano su questo dispositivo.</p>
          <label>Nome<input value={p.name} maxLength={30} autoComplete="given-name" onChange={(e) => set({ name: e.target.value })} /></label>
          <div className="grid"><Num label="Peso" unit="kg" value={p.weightKg} lo={30} hi={250} set={(weightKg) => set({ weightKg })} /><Num label="Altezza" unit="cm" value={p.heightCm} lo={120} hi={220} set={(heightCm) => set({ heightCm })} /><Num label="Anno di nascita" unit="" value={p.birthYear} lo={new Date().getFullYear() - 100} hi={new Date().getFullYear() - 10} set={(birthYear) => set({ birthYear })} /></div>
          <h3>Formula per calorie e soglie</h3><Choices label="Formula" value={p.sex} onPick={(sex) => set({ sex })} options={[{ id: 'f', label: 'Femminile' }, { id: 'm', label: 'Maschile' }]} />
          <label className="slider">Intensità personale <output>{p.intensity} su 10</output><input type="range" min="1" max="10" value={p.intensity} onChange={(e) => set({ intensity: Number(e.target.value) })} /></label>
          <p className="quiet">Stime attuali: battito massimo {maxHeartRate(p)}, soglia in bici {th.power} W. Se un programma è troppo duro, abbassa l'intensità. Prima di iniziare con sforzi intensi senti il tuo medico.</p></section>
        <section><h2>Istruttore e scena</h2>
          <h3>Istruttore</h3><Choices label="Istruttore" value={p.coach} onPick={(coach) => set({ coach })} options={[{ id: 'giulia', label: 'Giulia' }, { id: 'marco', label: 'Marco' }]} />
          <h3>Il tuo personaggio</h3><Choices label="Il tuo personaggio" value={p.avatar} onPick={(avatar) => set({ avatar })} options={[{ id: 'atleta_f', label: 'Donna' }, { id: 'atleta_m', label: 'Uomo' }]} />
          <h3>Qualità grafica</h3><Choices label="Qualità grafica" value={isTv && (['media', 'bassa', 'filmata'].includes(p.quality)) ? 'auto' : p.quality} onPick={(quality) => set({ quality })} options={isTv ? [{ id: 'auto', label: 'Filmata' }, { id: 'ferma', label: 'Ferma' }, { id: 'alta', label: '3D, lenta' }] : [{ id: 'auto', label: 'Automatica' }, { id: 'alta', label: 'Alta' }, { id: 'media', label: 'Media' }, { id: 'bassa', label: 'Bassa' }, { id: 'filmata', label: 'Filmata' }, { id: 'ferma', label: 'Ferma', name: 'Immagine ferma' }]} />
          <Switch on={p.voice} set={(voice) => set({ voice })}>Voce dell'istruttore</Switch><Switch on={p.sound} set={(sound) => set({ sound })}>Segnali prima di ogni blocco</Switch></section>
        <section><h2>I tuoi dati</h2>{native ? <p>Gli allenamenti fatti sulla TV restano sulla TV. Per averli su tablet o telefono, allenati da lì.</p> : <><p>Gli allenamenti sono salvati solo qui. Se cambi dispositivo o cancelli i dati del browser si perdono: salva una copia ogni tanto.</p>
          <div className="pair"><button type="button" disabled={!sessions.length} onClick={() => void giveFile(`mytraining-copia-${new Date().toISOString().slice(0, 10)}.json`, 'application/json', JSON.stringify({ type: 'mytraining.backup', schema: 1, sessions }))}>Salva una copia</button><button type="button" onClick={() => void restore()}>Ripristina una copia</button></div></>}
          <h3>Informazioni</h3><p><Version /></p><p className="quiet">Personaggi: ara3d (MIT) e MakeHuman (CC0). Movimenti: mocap.cs.cmu.edu, realizzato con fondi NSF EIA-0196217. Alberi e rocce: ez-tree (MIT). Piante e materiali dei filmati: Poly Haven (CC0). Rilievi dei filmati: Terrain Tiles (Mapzen), con dati Copernicus EU-DEM. Foto aeree delle Dolomiti: Provincia autonoma di Bolzano, ortofoto 2023 (CC BY 4.0), modificate. Foto aeree del Lemano: SWISSIMAGE, © swisstopo, modificate. Cieli: Poly Haven (CC0). Voce: Kokoro-82M (Apache 2.0). Carattere: Archivo (OFL). <a href="./licenze.txt" target="_blank" rel="noreferrer">Tutte le licenze</a>.</p></section>
      </div>
    </main>
  );
}
