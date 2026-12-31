import { useEffect, useRef } from 'react';
import { isTv } from '../app/tv';
import type { MachineKind } from '../core/types';
import { CUTOUT, cutout, lightFor, sunOf, trackOf, turnsPerSecond, type Cutout, type Track } from '../world/filmati';
import type { SceneId } from '../world/scenes';

/** One set of pictures of a rider, drawn under one light, on its own small canvas. */
interface Look { light: string; cut: Cutout; img: HTMLImageElement; canvas: HTMLCanvasElement; drawn: number }
interface Rider { who: string; box: HTMLElement; now?: Look; old?: Look; since: number; loading?: string; turn: number }

/** The athlete and the instructor inside a filmed road. Small canvases follow the points of the road they ride on, so nothing the size of the screen is redrawn.
 * Around a ring the sun turns: then the pictures drawn under the next light fade in over the ones in use. */
export function FilmedRiders({ scene, kind, avatar, coach, video, cadence }: { scene: SceneId; kind: MachineKind; avatar: string; coach: string; video(): HTMLVideoElement | null; cadence(): number }) {
  const me = useRef<HTMLDivElement>(null), other = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let raf = 0, last = 0, rhythm = 0, track: Track | undefined, film: HTMLVideoElement | undefined, dead = false; const retry: number[] = [], at: number[] = [];
    const riders: Rider[] = [{ who: avatar, box: me.current!, since: 0, turn: 0 }, { who: coach, box: other.current!, since: 0, turn: 0.37 }];
    const load = (n: number) => { fetch(trackOf(scene)).then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status))))).then((t: Track) => { track = t; }).catch(() => { if (!dead && n < 4) retry.push(window.setTimeout(() => load(n + 1), 2000 * n)); }); }; load(1);
    const dress = (r: Rider, light: string, n = 1) => {
      const cut = cutout(light, kind, r.who, isTv); if (!cut) return; r.loading = light; const img = new Image(); img.src = n > 1 ? `${cut.url}?${n}` : cut.url;
      img.decode().then(() => {
        if (dead) return; r.old?.canvas.remove(); const canvas = document.createElement('canvas'); canvas.className = 'film-rider'; canvas.width = img.naturalWidth / CUTOUT.columns; canvas.height = img.naturalHeight / CUTOUT.rows;
        r.box.append(canvas); r.old = r.now; r.now = { light, cut, img, canvas, drawn: -1 }; r.since = performance.now(); r.loading = undefined;
      }).catch(() => { if (!dead) retry.push(window.setTimeout(() => { if (n < 4) dress(r, light, n + 1); else r.loading = undefined; }, 2000 * n)); });
    };
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick); const dt = Math.min(0.2, (now - last) / 1000); if (dt < 0.03) return; last = now;
      const v = video(); if (!track || !v || !v.videoWidth) return; const { spots, every, far, focal } = track, lap = track.lap;
      rhythm += (cadence() - rhythm) * Math.min(1, dt * 3); if (rhythm < 2) rhythm = 0;
      // The film covers its box: this is the size it really has, and how much of it is cut away.
      const bw = v.clientWidth, bh = v.clientHeight, W = Math.max(bw, bh * (v.videoWidth / v.videoHeight)), H = W * (v.videoHeight / v.videoWidth), oy = (bh - H) / 2;
      const t = lap ? (v.currentTime % lap) / every : Math.min(v.currentTime / every, spots.length - 1), i0 = Math.min(spots.length - 1, Math.floor(t)), a = spots[i0], b = spots[i0 + 1] ?? (lap ? spots[0] : a), k = Math.min(1, t - i0), jump = !at.length;
      for (let i = 0; i < 4; i++) { const want = a[i] + (b[i] - a[i]) * k; at[i] = jump ? want : at[i] + (want - at[i]) * Math.min(1, dt * 6); }
      // On a tall screen most of the film falls outside: keep the two riders in the middle.
      const ox = Math.min(0, Math.max(bw - W, bw / 2 - ((at[0] + at[2]) / 2) * W)); if (W > bw + 1) { film = v; v.style.objectPosition = `${ox.toFixed(1)}px 50%`; }
      riders.forEach((r, i) => {
        const light = lightFor(track!.sun?.[i0] ?? sunOf(scene), r.now?.light); if (light !== r.now?.light && !r.loading) dress(r, light);
        r.turn = (r.turn + turnsPerSecond(kind, rhythm) * (i ? 0.985 : 1) * dt) % 1; const f = Math.floor(r.turn * CUTOUT.frames) % CUTOUT.frames, fade = Math.max(0, Math.min(1, (now - r.since) / 900));
        if (r.old && fade === 1) { r.old.canvas.remove(); r.old = undefined; }
        for (const l of [r.old, r.now]) {
          if (!l) continue; const { cut, img, canvas: c } = l, cw = c.width, ch = c.height, w = (cut.metres * focal * W) / far[i], h = (w * ch) / cw, x = ox + at[i * 2] * W - (cut.mirrored ? 1 - cut.x : cut.x) * w, y = oy + at[i * 2 + 1] * H - cut.y * h;
          c.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) scale(${(w / cw).toFixed(4)})`; c.style.opacity = l === r.now ? fade.toFixed(2) : '1'; if (f === l.drawn) continue; l.drawn = f;
          const g = c.getContext('2d'); if (!g) continue; g.setTransform(cut.mirrored ? -1 : 1, 0, 0, 1, cut.mirrored ? cw : 0, 0); g.clearRect(0, 0, cw, ch); g.drawImage(img, (f % CUTOUT.columns) * cw, Math.floor(f / CUTOUT.columns) * ch, cw, ch, 0, 0, cw, ch);
        }
      });
    };
    raf = requestAnimationFrame(tick); return () => { dead = true; if (film) film.style.objectPosition = ''; cancelAnimationFrame(raf); retry.forEach(clearTimeout); for (const r of riders) { r.now?.canvas.remove(); r.old?.canvas.remove(); } };
  }, [scene, kind, avatar, coach]); // eslint-disable-line react-hooks/exhaustive-deps
  // The instructor rides ahead, so the athlete is drawn over them.
  return <><div ref={other} className="film-people" /><div ref={me} className="film-people" /></>;
}
