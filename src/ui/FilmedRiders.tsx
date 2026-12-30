import { useEffect, useRef } from 'react';
import { isTv } from '../app/tv';
import type { MachineKind } from '../core/types';
import { CUTOUT, cutout, trackOf, turnsPerSecond, type Track } from '../world/filmati';
import type { SceneId } from '../world/scenes';

/** The athlete and the instructor inside a filmed road. Two small canvases follow the points of the road they ride on, so nothing the size of the screen is redrawn. */
export function FilmedRiders({ scene, kind, avatar, coach, video, cadence }: { scene: SceneId; kind: MachineKind; avatar: string; coach: string; video(): HTMLVideoElement | null; cadence(): number }) {
  const canvases = [useRef<HTMLCanvasElement>(null), useRef<HTMLCanvasElement>(null)], cuts = [avatar, coach].map((who) => cutout(scene, kind, who, isTv));
  useEffect(() => {
    if (!cuts[0] || !cuts[1]) return;
    let raf = 0, last = 0, rhythm = 0, track: Track | undefined, film: HTMLVideoElement | undefined, dead = false; const imgs = cuts.map((c) => { const i = new Image(); i.src = c!.url; return i; }), turn = [0, 0.37], drawn = [-1, -1], retry: number[] = [], at: number[] = [];
    const load = (n: number) => { fetch(trackOf(scene)).then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status))))).then((t: Track) => { track = t; }).catch(() => { if (!dead && n < 4) retry.push(window.setTimeout(() => load(n + 1), 2000 * n)); }); }; load(1);
    imgs.forEach((img, i) => { let n = 0; img.onerror = () => { if (++n < 4) retry.push(window.setTimeout(() => { img.src = `${cuts[i]!.url}?${n}`; }, 2000 * n)); }; });
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick); const dt = Math.min(0.2, (now - last) / 1000); if (dt < 0.03) return; last = now;
      const v = video(); if (!track || !v || !v.videoWidth || !imgs.every((i) => i.complete && i.naturalWidth)) return;
      rhythm += (cadence() - rhythm) * Math.min(1, dt * 3); if (rhythm < 2) rhythm = 0;
      // The film covers its box: this is the size it really has, and how much of it is cut away.
      const bw = v.clientWidth, bh = v.clientHeight, W = Math.max(bw, bh * (v.videoWidth / v.videoHeight)), H = W * (v.videoHeight / v.videoWidth), oy = (bh - H) / 2;
      const t = Math.min(v.currentTime / track.every, track.spots.length - 1), a = track.spots[Math.floor(t)], b = track.spots[Math.min(track.spots.length - 1, Math.floor(t) + 1)], k = t % 1, jump = !at.length;
      for (let i = 0; i < 4; i++) { const want = a[i] + (b[i] - a[i]) * k; at[i] = jump ? want : at[i] + (want - at[i]) * Math.min(1, dt * 6); }
      // On a tall screen most of the film falls outside: keep the two riders in the middle.
      const ox = Math.min(0, Math.max(bw - W, bw / 2 - ((at[0] + at[2]) / 2) * W)); if (W > bw + 1) { film = v; v.style.objectPosition = `${ox.toFixed(1)}px 50%`; }
      canvases.forEach((ref, i) => {
        const c = ref.current, cut = cuts[i]!, img = imgs[i]; if (!c) return;
        const w = (cut.metres * track!.focal * W) / track!.far[i], cw = img.naturalWidth / CUTOUT.columns, ch = img.naturalHeight / CUTOUT.rows, h = (w * ch) / cw, x = ox + at[i * 2] * W - (cut.mirrored ? 1 - cut.x : cut.x) * w, y = oy + at[i * 2 + 1] * H - cut.y * h;
        if (c.width !== cw) { c.width = cw; c.height = ch; drawn[i] = -1; }
        c.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) scale(${(w / cw).toFixed(4)})`; c.style.opacity = '1';
        turn[i] = (turn[i] + turnsPerSecond(kind, rhythm) * (i ? 0.985 : 1) * dt) % 1; const f = Math.floor(turn[i] * CUTOUT.frames) % CUTOUT.frames; if (f === drawn[i]) return; drawn[i] = f;
        const g = c.getContext('2d'); if (!g) return; g.setTransform(cut.mirrored ? -1 : 1, 0, 0, 1, cut.mirrored ? cw : 0, 0); g.clearRect(0, 0, cw, ch); g.drawImage(img, (f % CUTOUT.columns) * cw, Math.floor(f / CUTOUT.columns) * ch, cw, ch, 0, 0, cw, ch);
      });
    };
    raf = requestAnimationFrame(tick); return () => { dead = true; if (film) film.style.objectPosition = ''; cancelAnimationFrame(raf); retry.forEach(clearTimeout); for (const i of imgs) i.onerror = null; };
  }, [scene, kind, avatar, coach]); // eslint-disable-line react-hooks/exhaustive-deps
  // The instructor rides ahead, so the athlete is drawn over them.
  return <><canvas ref={canvases[1]} className="film-rider" /><canvas ref={canvases[0]} className="film-rider" /></>;
}
