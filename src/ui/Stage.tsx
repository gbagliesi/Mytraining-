import { useEffect, useRef, useState } from 'react';
import { isTv } from '../app/tv';
import type { Engine } from '../app/engine';
import type { Profile, MachineKind } from '../core/types';
import type { SceneId } from '../world/scenes';
import type { View } from '../world/views';
import type { World as WorldType } from '../world/world';

/** Set by the running workout; the draw loop reads it every frame without going through React. */
export const stage: { engine?: Engine; world?: WorldType; onFrame?: (dt: number) => void } = {};
interface Props { scene: SceneId; kind: MachineKind; view: View; profile: Profile; place: 'pieno' | 'riquadro'; titled: boolean; active: boolean; onFail(m: string): void }

/** Owns the canvas and the only animation loop of the app. The loop also runs the workout, so it survives a missing 3D scene. */
export function Stage({ scene, kind, view, profile, place, titled, active, onFail }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null), live = useRef(active), [ready, setReady] = useState(false), [part, setPart] = useState(0), [lost, setLost] = useState(0), [world, setWorld] = useState<WorldType>();
  live.current = active;
  useEffect(() => {
    let raf = 0, last = performance.now();
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick); const dt = Math.min(1, (now - last) / 1000); last = now; if (document.hidden) return;
      stage.engine?.frame(dt); stage.onFrame?.(dt);
      if (live.current) stage.world?.frame(dt, stage.engine?.world ?? { speedKmh: 17, cadence: 66, effort: 0.5 });
    };
    raf = requestAnimationFrame(tick); return () => cancelAnimationFrame(raf);
  }, []);
  useEffect(() => {
    let w: WorldType | undefined, dead = false; const c = canvas.current!;
    const onLost = (e: Event) => { e.preventDefault(); stage.world = undefined; setReady(false); }, onBack = () => setLost((n) => n + 1);
    c.addEventListener('webglcontextlost', onLost); c.addEventListener('webglcontextrestored', onBack);
    void import('../world/world').then(({ World }) => { if (dead) return; try { w = new World(c, profile.quality, isTv); setWorld(w); } catch { onFail('Questo dispositivo non riesce a mostrare la scena 3D. Allenamento e statistiche funzionano lo stesso.'); } }).catch(() => onFail('La scena 3D non si è caricata. Controlla la connessione e riapri l\'app.'));
    return () => { dead = true; c.removeEventListener('webglcontextlost', onLost); c.removeEventListener('webglcontextrestored', onBack); w?.dispose(); stage.world = undefined; setWorld(undefined); };
  }, [profile.quality, lost]);
  useEffect(() => {
    if (!world) return; let dead = false; setReady(false); setPart(0); stage.world = undefined;
    world.load({ scene, kind, avatar: profile.avatar, coach: profile.coach }, (k) => !dead && setPart(k)).then(() => { if (!dead) { stage.world = world; setReady(true); } }).catch(() => !dead && onFail('Non riesco a caricare lo scenario. Controlla la connessione.'));
    return () => { dead = true; };
  }, [world, scene, kind, profile.avatar, profile.coach]);
  useEffect(() => { world?.setView(view); if (world) world.lift = titled ? 0.13 : 0; }, [world, view, titled]);
  return <div className={`stage stage-${place}`} data-ready={ready || undefined} aria-hidden="true" style={{ backgroundImage: `url(./scene/${scene}.webp)` }}><canvas key={`${profile.quality}-${lost}`} ref={canvas} />{!ready && <div className="loading"><i style={{ transform: `scaleX(${0.06 + part * 0.94})` }} /></div>}</div>;
}
