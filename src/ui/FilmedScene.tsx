import { useEffect, useRef, useState } from 'react';
import type { MachineKind } from '../core/types';
import { coachSheets, ROAD_KMH, roadFilm, SHEET, turnsPerSecond } from '../world/filmati';
import { isTv } from '../app/tv';
import type { SceneId } from '../world/scenes';

/** Plays, pauses and paces a silent film. Small changes of pace are ignored: each one costs the player a hiccup. */
function pace(v: HTMLVideoElement | null, rate: number) {
  if (!v) return;
  if (rate < 0.08) { if (!v.paused) v.pause(); return; }
  const want = Math.max(0.3, Math.min(2.5, rate)); if (Math.abs(want / v.playbackRate - 1) > 0.07) v.playbackRate = want;
  if (v.paused) void v.play().catch(() => undefined);
}

/** The scene as a film, for televisions and for whoever prefers it: a road that runs at the athlete's speed, and the instructor who keeps the athlete's rhythm. */
export function FilmedScene({ scene, kind, coach, boxed, state, onFail }: { scene: SceneId; kind: MachineKind; coach: string; boxed: boolean; state(): { speedKmh: number; cadence: number } | undefined; onFail(m: string): void }) {
  const road = useRef<HTMLVideoElement>(null), person = useRef<HTMLCanvasElement>(null), url = boxed || kind === 'rower' ? undefined : roadFilm(scene), [bad, setBad] = useState<string[]>([]), [seen, setSeen] = useState(false), sheets = coachSheets(kind, coach, isTv), sheet = sheets.urls[0], { width, height } = sheets;
  /** The still picture takes over, and the screen says why: a television has no console to look at. */
  const giveUp = (why: string) => { if (!url) return; setBad((l) => [...l, url]); onFail(`Il filmato della strada non parte su questo dispositivo (${why}). Resta l'immagine ferma.`); };
  useEffect(() => {
    let speed = 0, stuck = 0, at = -1;
    const t = setInterval(() => { speed += ((state()?.speedKmh ?? 0) - speed) * 0.5; const v = road.current, rate = speed / ROAD_KMH; pace(v, rate);
      if (!v || rate < 0.08 || document.hidden || v.currentTime !== at) { stuck = 0; at = v?.currentTime ?? -1; } else if (++stuck === 50) giveUp(`fermo, stato ${v.readyState}, rete ${v.networkState}`); }, 400);
    return () => clearInterval(t);
  }, [kind, url]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const imgs = sheets.urls.map(() => new Image()), tries = [0, 0, 0, 0], retry: number[] = []; let raf = 0, last = 0, turn = 0, rhythm = 0, drawn = -1, here = 0; setSeen(false);
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick); const dt = Math.min(0.2, (now - last) / 1000); if (dt < 0.03) return; last = now;
      rhythm += ((state()?.cadence ?? 0) - rhythm) * Math.min(1, dt * 3); if (rhythm < 2) rhythm = 0;
      turn = (turn + turnsPerSecond(kind, rhythm) * dt) % 1; const f = Math.floor(turn * SHEET.frames) % SHEET.frames; if (f === drawn) return; drawn = f;
      const { columns, each } = SHEET, k = f % each; person.current?.getContext('2d')?.drawImage(imgs[Math.floor(f / each)], (k % columns) * width, Math.floor(k / columns) * height, width, height, 0, 0, width, height);
    };
    imgs.forEach((img, i) => {
      const url = sheets.urls[i]; img.onload = () => { if (++here === imgs.length) { setSeen(true); raf = requestAnimationFrame(tick); } };
      img.onerror = () => { if (++tries[i] < 4) retry.push(window.setTimeout(() => { img.src = `${url}?${tries[i]}`; }, 2000 * tries[i])); }; img.src = url;
    });
    return () => { cancelAnimationFrame(raf); retry.forEach(clearTimeout); for (const img of imgs) img.onload = img.onerror = null; };
  }, [sheet]); // eslint-disable-line react-hooks/exhaustive-deps
  return <>
    {url && !bad.includes(url) && <video key={url} ref={road} className="film-road" src={url} loop muted playsInline preload="auto" disablePictureInPicture onError={(e) => giveUp(`errore ${e.currentTarget.error?.code ?? 0} ${(e.currentTarget.error?.message ?? '').slice(0, 60)}`.trim())} />}
    <canvas key={sheet} ref={person} className={boxed || kind === 'rower' || scene === 'studio' ? 'film-road' : 'film-coach'} width={width} height={height} hidden={!seen} />
  </>;
}
