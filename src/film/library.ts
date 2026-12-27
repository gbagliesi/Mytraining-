import { parseRouteXml, steadyTrack, type Track, trackFromGpx, trackFromRoute, youtubeId } from '../core/film';
import { films as store } from '../core/storage';
import { readZip } from '../core/zip';

export interface Film { id: string; title: string; credit?: string; seconds: number; track: Track; tracked: boolean; addedAt: string; youtube?: string; size?: number }
export interface FilmFile { film: Film; video?: Blob }

const memory = new Map<string, Blob>();
const base = (p: string) => p.split(/[\\/]/).pop()!.toLowerCase();
const VIDEO = /\.(mp4|m4v|mov|webm|mkv)$/i;

/** Accepts a ZIP bundle, or a video with its GPX and XML picked together. */
export async function importFilm(files: File[], note: (s: string) => void): Promise<Film> {
  let parts: { name: string; blob(limit?: number): Promise<Blob> }[] = [];
  for (const f of files) parts = parts.concat(/\.zip$/i.test(f.name) ? await readZip(f) : [{ name: f.name, blob: async () => f }]);
  parts = parts.filter((p) => !/(^|\/)(__MACOSX|\._)/.test(p.name));
  const text = async (p?: { blob(limit?: number): Promise<Blob> }) => { if (!p) return undefined; const b = await p.blob(80e6); if (b.size > 80e6) throw new Error('Il tracciato è troppo grande.'); return b.text(); };
  let route: ReturnType<typeof parseRouteXml> | undefined;
  for (const p of parts.filter((q) => /\.xml$/i.test(q.name))) { try { route = parseRouteXml((await text(p))!); break; } catch { /* another XML in the bundle */ } }
  const videos = parts.filter((p) => VIDEO.test(p.name)), video = (route && videos.find((p) => base(p.name) === base(route.video))) ?? videos.find((p) => !/trailer|preview/i.test(p.name));
  if (!video) throw new Error(parts.some((p) => /\.avi$/i.test(p.name)) ? 'I video AVI non si aprono nel browser. Convertilo in MP4 (H.264).' : 'Non trovo un video. Scegli il file ZIP del percorso, oppure il video insieme al suo GPX.');
  const gpxs = parts.filter((p) => /\.gpx$/i.test(p.name)), gpxPart = (route?.gpx && gpxs.find((p) => base(p.name) === base(route.gpx!))) || gpxs[0];
  note('Apro il video…');
  let blob = await video.blob(); if (!blob.type.startsWith('video/')) blob = blob.slice(0, blob.size, /\.webm$/i.test(video.name) ? 'video/webm' : 'video/mp4');
  const seconds = await probe(blob), gpx = await text(gpxPart || undefined);
  const track = route ? trackFromRoute(route, seconds, gpx) : gpx ? trackFromGpx(gpx, seconds) : steadyTrack(seconds, 22);
  const film: Film = { id: crypto.randomUUID(), title: (route?.title ?? video.name.split('/').pop()!.replace(VIDEO, '').replace(/[_]+/g, ' ')).slice(0, 80), seconds, track, tracked: !!(route || gpx), addedAt: new Date().toISOString(), size: blob.size };
  note('Salvo il percorso su questo dispositivo…');
  memory.set(film.id, blob);
  await store.put({ film, video: blob });
  return film;
}
/** Reads the length and proves that this device can decode the picture. */
function probe(blob: Blob): Promise<number> {
  return new Promise((ok, no) => {
    const v = document.createElement('video'), url = URL.createObjectURL(blob); v.muted = true; v.playsInline = true; v.preload = 'auto';
    const end = (e?: Error) => { clearTimeout(t); const s = v.duration, w = v.videoWidth; v.removeAttribute('src'); v.load(); URL.revokeObjectURL(url); if (e) no(e); else if (!w || !Number.isFinite(s) || s < 10) no(new Error('Questo dispositivo non mostra le immagini del video. Se è in AV1 serve la versione H.264.')); else ok(s); };
    const t = setTimeout(() => end(new Error('Il video non risponde. Il file potrebbe essere incompleto.')), 30_000);
    v.onloadeddata = () => end(); v.onerror = () => end(new Error('Questo dispositivo non legge il formato del video. Molti percorsi sono in AV1, che diversi iPad non aprono: serve la versione H.264.'));
    v.src = url;
  });
}
export async function addYoutube(link: string, title: string, kmh: number): Promise<Film> {
  const youtube = youtubeId(link); if (!youtube) throw new Error('Il link non sembra un video di YouTube.');
  const film: Film = { id: crypto.randomUUID(), title: title.trim() || 'Video YouTube', credit: 'YouTube', seconds: 3600, track: steadyTrack(3600, kmh), tracked: false, addedAt: new Date().toISOString(), youtube };
  await store.put({ film }); return film;
}
export const listFilms = async () => (await store.all()).map((f) => f.film).sort((a, b) => b.addedAt.localeCompare(a.addedAt));
export const videoOf = async (id: string) => memory.get(id) ?? (await store.get(id))?.video;
export async function removeFilm(id: string) { memory.delete(id); await store.remove(id); }
