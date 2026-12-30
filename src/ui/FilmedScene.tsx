import { useEffect, useRef, useState } from 'react';
import type { MachineKind } from '../core/types';
import { coachSheet, ROAD_KMH, roadFilm, SHEET, turnsPerSecond } from '../world/filmati';
import type { SceneId } from '../world/scenes';

/** Plays, pauses and paces a silent film. Small changes of pace are ignored: each one costs the player a hiccup. */
function pace(v: HTMLVideoElement | null, rate: number) {
  if (!v) return;
  if (rate < 0.08) { if (!v.paused) v.pause(); return; }
  const want = Math.max(0.3, Math.min(2.5, rate)); if (Math.abs(want / v.playbackRate - 1) > 0.07) v.playbackRate = want;
  if (v.paused) void v.play().catch(() => undefined);
}

/** The scene as a film, for televisions and for whoever prefers it: a road that runs at the athlete's speed, and the instructor who keeps the athlete's rhythm. */
export function FilmedScene({ scene, kind, coach, boxed, state }: { scene: SceneId; kind: MachineKind; coach: string; boxed: boolean; state(): { speedKmh: number; cadence: number } | undefined }) {
  const road = useRef<HTMLVideoElement>(null), person = useRef<HTMLCanvasElement>(null), url = boxed || kind === 'rower' ? undefined : roadFilm(scene), [bad, setBad] = useState<string[]>([]), [seen, setSeen] = useState(false), sheet = coachSheet(kind, coach);
  useEffect(() => {
    let speed = 0;
    const t = setInterval(() => { speed += ((state()?.speedKmh ?? 0) - speed) * 0.5; pace(road.current, speed / ROAD_KMH); }, 400);
    return () => clearInterval(t);
  }, [kind]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const img = new Image(); let raf = 0, last = 0, turn = 0, rhythm = 0, drawn = -1, tries = 0, retry = 0; setSeen(false);
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick); const dt = Math.min(0.2, (now - last) / 1000); if (dt < 0.03) return; last = now;
      rhythm += ((state()?.cadence ?? 0) - rhythm) * Math.min(1, dt * 3); if (rhythm < 2) rhythm = 0;
      turn = (turn + turnsPerSecond(kind, rhythm) * dt) % 1; const f = Math.floor(turn * SHEET.frames) % SHEET.frames; if (f === drawn) return; drawn = f;
      const { columns, width, height } = SHEET; person.current?.getContext('2d')?.drawImage(img, (f % columns) * width, Math.floor(f / columns) * height, width, height, 0, 0, width, height);
    };
    img.onload = () => { setSeen(true); raf = requestAnimationFrame(tick); };
    img.onerror = () => { if (++tries < 4) retry = window.setTimeout(() => { img.src = `${sheet}?${tries}`; }, 2000 * tries); };
    img.src = sheet; return () => { cancelAnimationFrame(raf); clearTimeout(retry); img.onload = img.onerror = null; };
  }, [sheet]); // eslint-disable-line react-hooks/exhaustive-deps
  return <>
    {url && !bad.includes(url) && <video key={url} ref={road} className="film-road" src={url} loop muted playsInline preload="auto" disablePictureInPicture onError={() => setBad((l) => [...l, url])} />}
    <canvas key={sheet} ref={person} className={url ? 'film-coach' : 'film-road'} width={SHEET.width} height={SHEET.height} hidden={!seen} />
  </>;
}
