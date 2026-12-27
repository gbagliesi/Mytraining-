import { useState } from 'react';
import { useApp } from '../app/store';
import { addYoutube, importFilm, listFilms, removeFilm } from '../film/library';
import { minutes, num, pickFiles } from './format';
import { Icon } from './icons';
import { Dialog } from './parts';

export function FilmDialog({ onClose }: { onClose(): void }) {
  const { films, setFilms, choose, choice } = useApp(), [busy, setBusy] = useState(''), [error, setError] = useState(''), [link, setLink] = useState(''), [title, setTitle] = useState(''), [kmh, setKmh] = useState(20);
  const add = async (job: () => Promise<{ id: string }>) => {
    setError(''); setBusy('Leggo i file…');
    try { const f = await job(); setFilms(await listFilms()); choose({ filmId: f.id }); onClose(); }
    catch (e) { setError((e as DOMException).name === 'QuotaExceededError' ? 'Non c\'è abbastanza spazio su questo dispositivo per il video.' : e instanceof Error ? e.message : 'Importazione non riuscita.'); }
    setBusy('');
  };
  return (
    <Dialog title="Riprese reali" onClose={onClose} wide>
      <div className="films">
        <section><h3>Da un file</h3><p>Scegli il file ZIP di un percorso, oppure un video insieme al suo GPX. Il video scorre alla tua velocità e resta solo su questo dispositivo.</p>
          <button type="button" className="main" disabled={!!busy} onClick={async () => { const f = await pickFiles('', true); if (f.length) void add(() => importFilm(f, setBusy)); }}>{busy || 'Scegli i file'}</button>
          <h4>Dove trovarne di gratuiti</h4>
          <p>Fred Van Gestel pubblica 23 percorsi in bici tra Francia e Germania, con licenza CC BY-NC-SA 4.0: uso libero ma non commerciale. <a href="https://cycling.vangestel.online/indoor/videos/" target="_blank" rel="noreferrer">Apri i percorsi di Van Gestel</a>. Su iPad scegli quelli in H.264: Menée 1, 2 e 3 e Col de Pennes.</p></section>
        <section><h3>Da YouTube</h3><p>Il video resta nel lettore di YouTube, serve Internet e la velocità cambia a scatti. Va bene anche per corsa e camminata.</p>
          <form onSubmit={(e) => { e.preventDefault(); void add(() => addYoutube(link, title, kmh)); }}>
            <label>Link del video<input required inputMode="url" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://www.youtube.com/watch?v=…" /></label>
            <label>Nome<input value={title} maxLength={60} onChange={(e) => setTitle(e.target.value)} placeholder="Giro del lago" /></label>
            <label>Velocità di chi ha filmato, km/h<input type="number" min="2" max="60" value={kmh} onChange={(e) => setKmh(Math.max(2, Math.min(60, Number(e.target.value) || 20)))} /></label>
            <button className="main" disabled={!!busy}>Aggiungi il video</button></form></section>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {films.length > 0 && <ul className="rows">{films.map((f) => <li key={f.id}><Icon n="film" /><span><b>{f.title}</b>{f.youtube ? 'YouTube' : `${minutes(f.seconds)}, ${num(f.track.metres / 1000, 1)} km${f.track.climb ? `, ${f.track.climb} m di salita` : ''}${f.tracked ? '' : ', senza tracciato'}${f.size ? `, ${num(f.size / 1e9, 1)} GB` : ''}`}</span><button type="button" className="icon" aria-label={`Elimina ${f.title}`} onClick={async () => { if (choice.filmId === f.id) choose({ filmId: undefined }); await removeFilm(f.id); setFilms(await listFilms()); }}><Icon n="bin" /></button></li>)}</ul>}
    </Dialog>
  );
}
