import { locateOnTrack } from '../core/film';
import { type Film, videoOf } from './library';

/** Plays footage at the rider's speed. `metres` is the distance ridden; the picture follows it, never the other way round. */
export interface FilmPlayer { drive(metres: number, kmh: number): void; dispose(): void }

class FilePlayer implements FilmPlayer {
  private busy = false;
  private refused = 0;
  constructor(private v: HTMLVideoElement, private url: string, private film: Film, private blocked: () => void) {}
  drive(metres: number, kmh: number) {
    const v = this.v, at = locateOnTrack(this.film.track, metres), ahead = v.currentTime - at.t;
    if (v.seeking || v.readyState < 2) return;
    if (Math.abs(ahead) > 6) { v.currentTime = at.t; return; }
    const want = kmh / 3.6 / Math.max(0.6, at.speed);
    if (kmh < 0.6 || want < 0.05 || (ahead > 1.2 && want < 0.3)) { if (!v.paused) v.pause(); return; }
    // Small errors are absorbed by playing slightly faster or slower, which nobody sees; jumping would be visible.
    const rate = Math.max(0.2, Math.min(4, want * (1 - Math.max(-0.35, Math.min(0.35, ahead * 0.3)))));
    if (Math.abs(rate - v.playbackRate) > 0.02) { try { v.playbackRate = rate; } catch { v.playbackRate = Math.max(0.5, Math.min(2, rate)); } }
    if (v.paused && !this.busy) { this.busy = true; v.play().then(() => { this.refused = 0; }, (e: Error) => { if (e.name === 'NotAllowedError' && ++this.refused === 5) this.blocked(); }).finally(() => { this.busy = false; }); }
  }
  dispose() { this.v.pause(); this.v.removeAttribute('src'); this.v.load(); this.v.remove(); URL.revokeObjectURL(this.url); }
}

interface Yt { playVideo(): void; pauseVideo(): void; setPlaybackRate(r: number): void; getAvailablePlaybackRates(): number[]; getPlayerState(): number; destroy(): void }
type YtApi = { Player: new (el: HTMLElement, o: object) => Yt };
let api: Promise<YtApi> | undefined;
const youtubeApi = () => (api ??= new Promise<YtApi>((ok, no) => {
  const w = window as unknown as { YT?: YtApi; onYouTubeIframeAPIReady?: () => void };
  if (w.YT?.Player) { ok(w.YT); return; }
  const fail = () => { api = undefined; no(new Error('YouTube non risponde. Serve una connessione a Internet.')); }, t = setTimeout(fail, 15_000);
  w.onYouTubeIframeAPIReady = () => { clearTimeout(t); ok(w.YT!); };
  const s = document.createElement('script'); s.src = 'https://www.youtube.com/iframe_api'; s.onerror = () => { clearTimeout(t); fail(); }; document.head.append(s);
}));
/** The official player, untouched: only its speed follows the rider, in the steps it offers. */
class YoutubePlayer implements FilmPlayer {
  private rate = 0; private still = 0;
  constructor(private p: Yt, private kmhFilmed: number) {}
  drive(_m: number, kmh: number) {
    const state = this.p.getPlayerState?.();
    if (kmh < 0.6) { if (state === 1 && ++this.still > 90) this.p.pauseVideo(); return; }
    this.still = 0; if (state === 2 || state === 5 || state === -1) this.p.playVideo();
    const steps = this.p.getAvailablePlaybackRates?.() ?? [1], want = kmh / this.kmhFilmed, best = steps.reduce((a, b) => (Math.abs(Math.log(b / want)) < Math.abs(Math.log(a / want)) ? b : a), 1);
    if (best !== this.rate) { this.rate = best; this.p.setPlaybackRate(best); }
  }
  dispose() { this.p.destroy(); }
}

export async function openFilm(film: Film, host: HTMLElement, onError: (m: string) => void, onBlocked: (play: () => void) => void): Promise<FilmPlayer> {
  if (film.youtube) {
    const yt = await youtubeApi(), el = document.createElement('div'); host.append(el);
    return new Promise((ok) => {
      const p = new yt.Player(el, { videoId: film.youtube, width: '100%', height: '100%', playerVars: { playsinline: 1, rel: 0, mute: 1, loop: 1, playlist: film.youtube, origin: location.origin },
        events: { onReady: () => ok(new YoutubePlayer(p, (film.track.metres / film.track.seconds) * 3.6)), onError: (e: { data: number }) => onError(e.data === 101 || e.data === 150 ? 'L\'autore di questo video non permette di usarlo fuori da YouTube.' : 'YouTube non riesce ad aprire questo video.') } });
    });
  }
  const blob = await videoOf(film.id); if (!blob) throw new Error('Il video non è più su questo dispositivo. Importalo di nuovo.');
  const v = document.createElement('video'), url = URL.createObjectURL(blob);
  v.muted = true; v.playsInline = true; v.preload = 'auto'; v.disableRemotePlayback = true; v.setAttribute('aria-label', film.title); v.src = url;
  v.onerror = () => onError('Il video si è interrotto: il dispositivo non riesce a leggerlo.'); host.append(v);
  return new FilePlayer(v, url, film, () => onBlocked(() => void v.play().catch(() => undefined)));
}
