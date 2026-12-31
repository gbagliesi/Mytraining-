import { useEffect, useRef, useState } from 'react';
import { isTv, sceneMode } from '../app/tv';
import { FilmedScene } from './FilmedScene';
import type { Tour } from '../core/tour';
import type { Engine } from '../app/engine';
import type { Profile, MachineKind } from '../core/types';
import { filmedTour } from '../world/filmati';
import { isLive, type SceneId } from '../world/scenes';
import type { View } from '../world/views';
import type { World as WorldType } from '../world/world';

/** Set by the running workout; the draw loop reads it every frame without going through React. */
export const stage: { engine?: Engine; world?: WorldType; /** The route, when no 3D world holds it. */ tour?: Tour; onFrame?: (dt: number) => void } = {};
interface Props { scene: SceneId; kind: MachineKind; view: View; profile: Profile; place: 'pieno' | 'riquadro'; titled: boolean; active: boolean; onFail(m: string): void }

/** Owns the canvas and the only animation loop of the app. The loop also runs the workout, so it survives a missing 3D scene. */
export function Stage({ scene, kind, view, profile, place, titled, active, onFail }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null), live = useRef(active), [ready, setReady] = useState(false), [part, setPart] = useState(0), [lost, setLost] = useState(0), [world, setWorld] = useState<WorldType>(), made = useRef<{ world: WorldType; key: string } | undefined>(undefined);
  // A television builds and draws the 3D scene only for the workout: its menus must answer the remote at once.
  const mode = sceneMode(profile.quality, scene), still = mode !== '3d', open = !still && (!isTv || active), [wanted, setWanted] = useState(open); if (open && !wanted) setWanted(true);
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
    if (still || !wanted) return;
    let w: WorldType | undefined, dead = false; const c = canvas.current!;
    const onLost = (e: Event) => { e.preventDefault(); stage.world = undefined; setReady(false); }, onBack = () => setLost((n) => n + 1);
    c.addEventListener('webglcontextlost', onLost); c.addEventListener('webglcontextrestored', onBack);
    void import('../world/world').then(({ World }) => { if (dead) return; try { w = new World(c, isTv ? 'auto' : profile.quality, isTv); setWorld(w); } catch { onFail('Questo dispositivo non riesce a mostrare la scena 3D. Allenamento e statistiche funzionano lo stesso.'); } }).catch(() => onFail('La scena 3D non si è caricata. Controlla la connessione e riapri l\'app.'));
    return () => { dead = true; c.removeEventListener('webglcontextlost', onLost); c.removeEventListener('webglcontextrestored', onBack); w?.dispose(); stage.world = undefined; setWorld(undefined); };
  }, [profile.quality, lost, wanted, still]);
  useEffect(() => {
    if (!world || !open) return; let dead = false; const key = [scene, kind, profile.avatar, profile.coach].join();
    if (made.current?.world === world && made.current.key === key) { stage.world = world; setReady(true); return; }
    made.current = undefined; setReady(false); setPart(0); stage.world = undefined;
    world.load({ scene, kind, avatar: profile.avatar, coach: profile.coach }, (k) => !dead && setPart(k)).then(() => { if (!dead) { made.current = { world, key }; stage.world = world; setReady(true); } }).catch(() => !dead && onFail('Non riesco a caricare lo scenario. Controlla la connessione.'));
    return () => { dead = true; };
  }, [world, open, scene, kind, profile.avatar, profile.coach]);
  useEffect(() => { // the map of the route does not need the 3D scene
    if (!still || !active || place !== 'pieno' || scene === 'studio') return; let dead = false;
    if (!isLive(scene)) { stage.tour = filmedTour(scene); return () => { stage.tour = undefined; }; }
    void Promise.all([import('../world/route'), import('../world/scenes')]).then(([{ Route }, { OUTDOOR }]) => { if (!dead) stage.tour = new Route(OUTDOOR[scene]).tour(); }).catch(() => undefined);
    return () => { dead = true; stage.tour = undefined; };
  }, [still, active, place, scene]);
  useEffect(() => { world?.setView(view); if (world) world.lift = titled ? 0.13 : 0; }, [world, view, titled]);
  return <div className={`stage stage-${place}`} data-ready={(still || (ready && open)) || undefined} aria-hidden="true" style={{ backgroundImage: `url(./scene/${scene}.webp)` }}>{mode === 'filmata' && active && !titled && <FilmedScene scene={scene} kind={kind} avatar={profile.avatar} coach={profile.coach} view={view} boxed={place === 'riquadro'} state={() => stage.engine?.world} metres={() => stage.engine?.roadM} onFail={onFail} />}{!still && <canvas key={`${profile.quality}-${lost}`} ref={canvas} />}{!ready && open && <div className="loading"><i style={{ transform: `scaleX(${0.06 + part * 0.94})` }} /></div>}</div>;
}
