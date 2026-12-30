import { useEffect, useRef, useState } from 'react';
import type { MachineKind } from '../core/types';
import { coachFilm, RHYTHM, ROAD_KMH, roadFilm } from '../world/filmati';
import type { SceneId } from '../world/scenes';

/** Plays, pauses and paces a silent film. Small changes of pace are ignored: each one costs the player a hiccup. */
function pace(v: HTMLVideoElement | null, rate: number) {
  if (!v) return;
  if (rate < 0.08) { if (!v.paused) v.pause(); return; }
  const want = Math.max(0.3, Math.min(2.5, rate)); if (Math.abs(want / v.playbackRate - 1) > 0.07) v.playbackRate = want;
  if (v.paused) void v.play().catch(() => undefined);
}

/** The scene on a television: a filmed road that runs at the athlete's speed, and the instructor who keeps the athlete's rhythm. */
export function TvFilm({ scene, kind, coach, boxed, state }: { scene: SceneId; kind: MachineKind; coach: string; boxed: boolean; state(): { speedKmh: number; cadence: number } | undefined }) {
  const road = useRef<HTMLVideoElement>(null), person = useRef<HTMLVideoElement>(null), url = boxed || kind === 'rower' ? undefined : roadFilm(scene), [bad, setBad] = useState<string[]>([]);
  useEffect(() => {
    let speed = 0, rhythm = 0;
    const t = setInterval(() => { const s = state(); speed += ((s?.speedKmh ?? 0) - speed) * 0.5; rhythm += ((s?.cadence ?? 0) - rhythm) * 0.5; pace(road.current, speed / ROAD_KMH); pace(person.current, rhythm / RHYTHM[kind]); }, 400);
    return () => clearInterval(t);
  }, [kind]); // eslint-disable-line react-hooks/exhaustive-deps
  const film = (ref: typeof road, src: string, name: string) => !bad.includes(src) && <video key={src} ref={ref} className={name} src={src} loop muted playsInline preload="auto" disablePictureInPicture onError={() => setBad((l) => [...l, src])} />;
  return <>{url && film(road, url, 'film-road')}{film(person, coachFilm(kind, coach), url ? 'film-coach' : 'film-road')}</>;
}
