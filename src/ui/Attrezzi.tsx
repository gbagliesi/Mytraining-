import { hub, useApp } from '../app/store';
import { native } from '../ble/native';
import { remembers } from '../ble/transport';
import { isTv } from '../app/tv';
import { CADENCE_UNIT, KIND_LABEL, MACHINE_KINDS } from '../core/types';
import type { LinkState } from '../plugins/hub';
import { useState, useEffect } from 'react';
import { installFile } from './Programmi';
import { Icon } from './icons';
import { Choices, Delete, Version } from './parts';

const apple = /iPad|iPhone/.test(navigator.userAgent) || (/Mac/.test(navigator.platform) && navigator.maxTouchPoints > 1);
const STATE: Record<LinkState, string> = { off: 'Non collegato', waiting: 'Lo aspetto: appena lo sento lo collego da solo', connecting: 'Mi collego…', on: 'Collegato', lost: 'Collegamento perso, riprovo…' };
const FLAG = 'chrome://flags/#enable-web-bluetooth-new-permissions-backend';
const forgets = !native && !apple && typeof navigator !== 'undefined' && !!navigator.bluetooth && !remembers();
export function Attrezzi() {
  const { hub: s, choice, choose, plugins, removePlugin, install, say } = useApp(), [bpm, setBpm] = useState<number>(), [read, setRead] = useState(''), [text, setText] = useState('');
  useEffect(() => { const t = setInterval(() => { setBpm(hub.heartRate()); const d = hub.sample(); setRead(d ? [d.speedKmh !== undefined && `${d.speedKmh.toFixed(1).replace('.', ',')} km/h`, d.cadence !== undefined && `${Math.round(d.cadence)} ${CADENCE_UNIT[choice.kind]}`, d.power !== undefined && `${Math.round(d.power)} W`].filter(Boolean).join(', ') : ''); }, 1000); return () => clearInterval(t); }, [choice.kind]);
  const copy = async () => { const t = hub.report; try { await navigator.clipboard.writeText(t); say('Diagnosi copiata. Incollala nella chat.'); } catch { setText(t); } };
  const busy = s.machine === 'connecting' || s.heart === 'connecting';
  return (
    <main className="page">
      <header className="top"><h1>Attrezzi</h1><Version /></header>
      {!hub.available && <aside className="notice"><b>{apple ? 'Su iPad apri l\'app con Bluefy' : native ? 'Questo dispositivo non ha il Bluetooth' : isTv ? 'Su Fire TV serve l\'app Mytraining' : 'Questo browser non usa il Bluetooth'}</b><p>{apple ? <>Safari e gli altri browser per iPad non parlano con il Bluetooth. <a href="https://apps.apple.com/app/bluefy-web-ble-browser/id1492822055" target="_blank" rel="noreferrer">Bluefy</a> invece sì, ed è gratuito: installalo, apri lì questo indirizzo e collega l'attrezzo.</> : native ? 'Non posso collegare attrezzi e orologio.' : isTv ? 'Il browser della TV non parla con il Bluetooth. L\'app per Fire TV sì: si installa con Downloader.' : 'Apri l\'app con Chrome o Edge, su Android o su computer, per collegare attrezzi e orologio.'} Senza collegamento puoi comunque allenarti seguendo l'istruttore.</p></aside>}
      <div className="devices">
        <section className="device"><header><Icon n={choice.kind} size={34} /><div><h2>{s.machineName ?? 'Il tuo attrezzo'}</h2><p role="status" data-on={s.machine === 'on' || undefined}>{STATE[s.machine]}{s.pluginName && s.machine === 'on' ? ` come ${KIND_LABEL[choice.kind].toLowerCase()} con ${s.pluginName}` : ''}</p></div></header>
          {s.machine === 'on' ? <><p className="reading">{read || 'In attesa di dati: muoviti un poco.'}</p><button type="button" onClick={() => void hub.disconnectMachine(true)}>Scollega</button></> : <>
            <Choices label="Che attrezzo è" value={choice.kind} onPick={(kind) => choose({ kind })} options={MACHINE_KINDS.map((k) => ({ id: k, label: KIND_LABEL[k] }))} />
            {s.machine === 'off' && s.known?.machine && <button type="button" className="main" disabled={!hub.available || busy} onClick={() => void hub.again('machine', choice.kind)}><Icon n="ble" size={20} />Ricollega {s.known.machine}</button>}
            <p>Accendi l'attrezzo e chiudi le altre app che lo usano. Non serve abbinarlo dalle impostazioni del dispositivo.</p>
            <div className="pair"><button type="button" className="main" disabled={!hub.available || busy} onClick={() => void hub.connectMachine(choice.kind)}><Icon n="ble" size={20} />Cerca l'attrezzo</button><button type="button" disabled={!hub.available || busy} onClick={() => void hub.connectMachine(choice.kind, true)}>Mostra tutti i dispositivi</button></div></>}
          {hub.report && !isTv && <button type="button" className="gapped" onClick={() => void copy()}>Copia diagnosi</button>}
          {text && <textarea className="diagnosis" readOnly value={text} aria-label="Diagnosi da copiare" onFocus={(e) => e.target.select()} />}
        </section>
        <section className="device"><header><Icon n="watch" size={34} /><div><h2>{s.heartName ?? 'Pixel Watch o fascia'}</h2><p role="status" data-on={s.heart === 'on' || undefined}>{STATE[s.heart]}</p></div></header>
          {s.heart === 'on' ? <><p className="reading">{bpm ? `${bpm} bpm` : 'In attesa del battito.'}</p><button type="button" onClick={() => hub.disconnectHeart(true)}>Scollega</button></> : <>
            <ol><li>Sul Pixel Watch scorri verso il basso e apri le impostazioni rapide.</li><li>Tocca Fitness connesso, poi Connetti.</li><li>Torna qui, tocca Collega il battito e scegli l'orologio. Se l'orologio chiede conferma, accetta.</li></ol>
            <details className="remember"><summary>Non si collega?</summary><ul><li>Se l'orologio è abbinato dalle impostazioni Bluetooth di questo dispositivo, rimuovilo da lì: altrimenti spesso non compare nell'elenco.</li><li>In Fitness connesso scollega gli altri dispositivi e app: ne accetta due al massimo.</li><li>Accetta la richiesta sia sull'orologio sia qui. Se chiede un codice, è quello sull'orologio.</li><li>Se vedi due Pixel Watch nell'elenco, prova l'altro. Se non basta, riavvia l'orologio.</li></ul></details>
            <p>L'orologio trasmette il battito. I passi vengono dalla macchina o da una stima.</p>
            <div className="pair">{s.heart === 'off' && s.known?.heart && <button type="button" className="main" disabled={!hub.available || busy} onClick={() => void hub.again('heart')}><Icon n="heart" size={20} />Ricollega {s.known.heart}</button>}
              <button type="button" className={s.heart === 'off' && s.known?.heart ? undefined : 'main'} disabled={!hub.available || busy} onClick={() => void hub.connectHeart()}><Icon n="heart" size={20} />Collega il battito</button></div></>}
          {forgets && <details className="remember"><summary>Non voglio sceglierlo ogni volta</summary><p>Chrome dimentica orologio e attrezzo quando chiudi l'app, a meno di attivare una sua impostazione ancora sperimentale. Si fa una volta sola:</p>
            <ol><li><button type="button" onClick={() => void navigator.clipboard.writeText(FLAG).then(() => say('Indirizzo copiato. Incollalo nella barra di Chrome.'), () => say(FLAG))}>Copia l'indirizzo</button> e incollalo nella barra di Chrome: <code>{FLAG}</code></li><li>Accanto alla voce evidenziata scegli Enabled, poi tocca Relaunch.</li><li>Torna qui e collega orologio e attrezzo un'ultima volta.</li></ol>
            <p>Da allora l'app li aspetta all'apertura e li collega da sola quando li sente.</p></details>}
        </section>
      </div>
      <section><header className="row"><h2>Plugin delle macchine</h2><button type="button" onClick={() => void installFile(install, say)}><Icon n="plus" size={20} />Installa plugin</button></header>
        <ul className="rows">{[...plugins.map((p) => ({ ...p, builtin: false, description: p.description ?? '' })), ...hub.plugins.filter((p) => p.builtin)].map((p) => <li key={p.id}><Icon n="ble" /><span><b>{p.name}</b>{p.description}</span>{p.builtin ? <small>incluso</small> : <Delete icon label={`Elimina ${p.name}`} onDelete={() => removePlugin(p.id)} />}</li>)}</ul>
        <p className="quiet after">Un plugin è un file JSON che descrive i messaggi di una macchina e non contiene codice. Per scriverne uno parti dall'<a href="./esempi/plugin-cyclette.json" download>esempio per cyclette</a>.</p></section>
    </main>
  );
}
