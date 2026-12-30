import * as THREE from 'three';
import { compact } from './compact';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import type { Gesture } from '../coach/coach';
import type { MachineKind, Profile } from '../core/types';
import { loadSky, loadTextures } from './assets';
import { air, installFog, Sky } from './atmosphere';
import { Human } from './human';
import { indoorRig, outdoorRig, type Rig } from './machines';
import { clamp, mix, smooth } from './noise';
import { heightAt, Route } from './route';
import { isLive, OUTDOOR, type OutdoorDef, type SceneId } from './scenes';
import { Studio } from './studio';
import { buildRoad, buildRoadside, buildTerrain, farIslands } from './terrain';
import { film, Vegetation } from './vegetation';
import type { View } from './views';

export interface WorldSetup { scene: SceneId; kind: MachineKind; avatar: Profile['avatar']; coach: Profile['coach'] }
export interface WorldState { speedKmh: number; cadence: number; effort: number }
type Tier = 'alta' | 'media' | 'bassa' | 'tv';
const TIERS: Record<Tier, { ratio: number; samples: number; shadow: number; detail: number; bloom: boolean }> = {
  alta: { ratio: 2, samples: 4, shadow: 2048, detail: 1, bloom: true },
  media: { ratio: 1.4, samples: 4, shadow: 1536, detail: 0.7, bloom: true },
  bassa: { ratio: 1, samples: 2, shadow: 1024, detail: 0.45, bloom: false },
  // About 540 lines, one shadow map of modest size, drawn straight to the screen (there multisampling is almost free on such chips): what a streaming stick can fill.
  tv: { ratio: 1, samples: 4, shadow: 512, detail: 0.25, bloom: false },
};
/** Half the width of the ground that receives shadows, in metres. */
const span = () => (film.on ? 110 : 30);
/** Beyond this many pixels nobody sees the difference, and a large iPad would run out of memory. */
const MAX_PIXELS = 3.5e6;

/** AgX keeps highlights natural but flat; this adds back contrast and colour, as a colourist would. */
function installGrade() {
  const C = THREE.ShaderChunk as Record<string, string>;
  C.tonemapping_pars_fragment = C.tonemapping_pars_fragment.replace('vec3 CustomToneMapping( vec3 color ) { return color; }', `vec3 CustomToneMapping( vec3 color ) {
    vec3 c = AgXToneMapping(color); float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
    c = max(mix(vec3(l), c, 1.28), 0.0); return clamp(0.2 * pow(c / 0.2, vec3(1.2)), 0.0, 1.0); }`);
}

interface Actor { human: Human; rig?: Rig; root: THREE.Group; phase: number; side: number; ahead: number; /** Cadence units per crank turn: ellipticals count steps, two per turn. */ perTurn: number }

/** The 3D scene. The app feeds it speed, cadence and effort; it knows nothing about Bluetooth or workouts. */
export class World {
  readonly renderer: THREE.WebGLRenderer;
  view: View = 'inseguimento';
  distance = 0;
  /** Fraction of the height by which the picture moves up, to leave room for a title below. */
  lift = 0;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(46, 1, 0.08, 22000);
  private composer: EffectComposer; private bloom: UnrealBloomPass;
  private sun = new THREE.DirectionalLight(0xffffff, 4);
  private tier: Tier; private ratio: number; private auto: boolean; private lite: boolean;
  private def?: OutdoorDef; private route?: Route; private veg?: Vegetation; private studio?: Studio; private sky?: Sky; private envTarget?: THREE.WebGLRenderTarget;
  private me?: Actor; private coach?: Actor;
  private orbit = { yaw: 0, pitch: 0, idle: 0, held: false };
  private pos = new THREE.Vector3(); private target = new THREE.Vector3(); private snap = true;
  private time = 0; private slow = 0; private fast = 0; private speed = 0; private cadence = 0; private effort = 0.5; private reach = 0; private reachGoal = 0; private speaking = 0; private glance = 0;
  private grace = 5; private mean = 1 / 60; private tried?: { ratio: number; mean: number }; private capped = false; private failed = { ratio: Infinity, at: -1e9 }; private clock = 0;
  private owed = 0; private sentAt = 0; private next = 0; private cost = 33; private drawn = 0; private fence?: WebGLSync;
  private cleanup: (() => void)[] = []; private ticket = 0;

  constructor(readonly canvas: HTMLCanvasElement, quality: Profile['quality'], tv = false) {
    installFog(tv && quality === 'auto'); installGrade();
    const r = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: tv && quality === 'auto', powerPreference: 'high-performance' })); r.info.autoReset = false; // several passes make one frame
    this.auto = quality === 'auto';
    const weak = (navigator.hardwareConcurrency ?? 4) <= 4 || ((navigator as { deviceMemory?: number }).deviceMemory ?? 8) <= 3;
    this.tier = quality === 'auto' ? (tv ? 'tv' : weak ? 'media' : 'alta') : quality === 'ferma' || quality === 'filmata' ? 'bassa' : quality; this.lite = this.tier === 'tv';
    this.ratio = this.ceiling();
    r.toneMapping = THREE.CustomToneMapping; r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap;
    const q = TIERS[this.tier];
    this.composer = new EffectComposer(r, new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: this.lite ? 0 : q.samples }));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.14, 0.5, 1.4); this.bloom.enabled = q.bloom;
    this.composer.addPass(new RenderPass(this.scene, this.camera)); this.composer.addPass(this.bloom); this.composer.addPass(new OutputPass());
    const s = this.sun; s.castShadow = true; s.shadow.mapSize.setScalar(q.shadow); s.shadow.bias = -0.0004; s.shadow.normalBias = 0.035;
    Object.assign(s.shadow.camera, { left: -span(), right: span(), top: span(), bottom: -span(), near: 1, far: film.on ? 600 : 260 });
    this.controls(); this.resize();
    const ro = new ResizeObserver(() => this.resize()); ro.observe(canvas); this.cleanup.push(() => ro.disconnect());
  }

  /** Builds a scene. A newer call wins over one still loading. */
  async load(o: WorldSetup, progress: (k: number) => void = () => {}) {
    const ticket = ++this.ticket, tex = await loadTextures(Math.min(8, this.renderer.capabilities.getMaxAnisotropy())); progress(0.35);
    const [me, coach] = await Promise.all([Human.load(o.avatar, !this.lite), Human.load(o.coach, !this.lite)]); progress(0.6);
    if (ticket !== this.ticket) return;
    const def = isLive(o.scene) ? OUTDOOR[o.scene] : undefined, detail = TIERS[this.tier].detail;
    const [veg, photo] = def ? await Promise.all([Vegetation.build(def, tex, detail), loadSky(def.id)]) : []; progress(0.85);
    if (ticket !== this.ticket) { veg?.dispose(); return; }
    this.clear();
    const S = this.scene, water = o.kind === 'rower';
    if (def) {
      air.uFogOn.value = 1; this.def = def; this.veg = veg;
      const sky = (this.sky = new Sky()); S.add(sky); sky.setup(def, photo!);
      this.envTarget = sky.environment(this.renderer); S.environment = this.envTarget.texture; S.environmentIntensity = def.env;
      if (this.lite) { S.environment = null; S.add(new THREE.HemisphereLight(0xc4d8ee, def.soil, 2.1)); } // looking up the light of the sky costs more than all the rest
      S.fog = new THREE.FogExp2(0xb4d3ea, def.fog);
      if (this.lite) { air.uFogOn.value = 0; (S.fog as THREE.FogExp2).color.setRGB(0.45, 0.52, 0.66); } // one colour for the haze, instead of the sky behind every pixel
      const road = new Route(def); this.route = water ? new Route(def, (a) => def.rowOffset(a), true) : road;
      S.add(buildTerrain(def, tex, this.tier === 'tv' ? 0.4 : mix(0.6, 1, detail), this.lite), buildRoad(def, tex, road.length, this.lite), buildRoadside(def, tex, this.lite), veg!.group); if (def.id === 'costa') S.add(farIslands());
      this.sun.color.set(def.sun.color); this.sun.intensity = def.sun.intensity; this.renderer.toneMappingExposure = def.exposure;
    } else {
      air.uFogOn.value = 0; const st = (this.studio = new Studio(this.renderer, tex)); S.add(st.group); S.environment = st.environment; S.environmentIntensity = 0.26; S.fog = new THREE.FogExp2(0x15181b, 0.012); S.background = new THREE.Color(0x0c0e10);
      this.sun.color.set(0xffe8cf); this.sun.intensity = 5; this.renderer.toneMappingExposure = 1.2;
      const lights = [[0xff7a4e, 13, -4.6, 2.6, -3], [0x7fa8ff, 13, 4.8, 3.1, -2.6], [0xfff1dd, 14, 0, 3.6, 4.4]].map(([c, i, x, y, z]) => { const l = new THREE.PointLight(c, i, 14, 1.8); l.position.set(x, y, z); return l; }); S.add(...lights);
    }
    S.add(this.sun, this.sun.target);
    const make = (human: Human, color: number, side: number, ahead: number): Actor => {
      const rig = def ? outdoorRig(o.kind, human.dims, color) : indoorRig(o.kind, human.dims, color), root = new THREE.Group();
      if (def && o.kind === 'bike') human.wearHelmet(color);
      root.add(human.root); if (rig) root.add(rig.object);
      if (rig && !rig.pose) human.root.position.y = (rig as { deck?: number }).deck ?? 0;
      if (rig) compact(rig.object, (k) => { rig.update(k, k * 3, 0.5); });
      S.add(root); return { human, rig, root, phase: ahead * 0.13, side, ahead, perTurn: o.kind === 'elliptical' ? 120 : 60 };
    };
    const wide = water ? 7 : def ? def.roadHalf * 0.42 : 0;
    this.me = make(me, 0xe4482e, wide, 0); this.coach = make(coach, 0x20707a, water ? -1.5 : def ? -def.roadHalf * 0.3 : 0, water ? 4 : 2.1);
    if (this.tier === 'tv') for (const a of [this.me, this.coach]) a.human.model.traverse((x) => { const q = x as THREE.Mesh; if (q.isMesh && (q.geometry.boundingSphere ?? (q.geometry.computeBoundingSphere(), q.geometry.boundingSphere!)).radius < 0.2) q.castShadow = false; }); // eyes, hair and the like
    // Without multisampling, coverage would draw the pale fringe of every leaf as a solid pixel.
    if (!TIERS[this.tier].samples) S.traverse((x) => { const m = (x as THREE.Mesh).material; for (const y of Array.isArray(m) ? m : m ? [m] : []) if (y.alphaToCoverage) { y.alphaToCoverage = false; y.alphaTest = 0.5; y.needsUpdate = true; } });
    if (this.lite) S.traverse((x) => { const m = (x as THREE.Mesh).material; for (const y of Array.isArray(m) ? m : m ? [m] : []) { const f = y as THREE.MeshPhysicalMaterial; if (f.isMeshPhysicalMaterial) { f.clearcoat = f.sheen = 0; f.needsUpdate = true; } } });
    this.snap = true; this.time = 0; this.place(0);
    if (veg) for (let i = 0; i < 3; i++) veg.update(this.camera.position, 20);
    await this.renderer.compileAsync(S, this.camera); this.grace = 5; progress(1);
  }

  private clear() {
    this.veg?.dispose(); this.studio?.dispose(); this.me?.human.dispose(); this.coach?.human.dispose(); this.envTarget?.dispose(); this.sky?.material.dispose();
    this.scene.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && !(m as unknown as THREE.SkinnedMesh).isSkinnedMesh) { m.geometry.dispose(); (Array.isArray(m.material) ? m.material : [m.material]).forEach((x) => { const t = (x as THREE.MeshStandardMaterial).map; if (t?.userData.own) t.dispose(); x.dispose(); }); } });
    this.scene.clear(); this.scene.background = null; this.def = this.route = this.veg = this.studio = this.sky = this.envTarget = undefined;
  }

  /** Advances and draws one frame. */
  frame(dt: number, s: WorldState) {
    if (!this.me) return;
    if (this.lite) { this.owed += dt; if (!this.due()) return; dt = this.owed; this.owed = 0; } else this.adapt(dt);
    dt = Math.min(dt, this.lite ? 0.25 : 0.1); this.time += dt; air.uTime.value = this.time;
    const ease = 1 - Math.exp(-dt * 2.6);
    this.speed += (s.speedKmh - this.speed) * ease; this.cadence += (s.cadence - this.cadence) * (1 - Math.exp(-dt * 7)); /* legs show a delay at once */ this.effort += (s.effort - this.effort) * ease;
    if (this.speed < 0.05) this.speed = 0; if (this.cadence < 1) this.cadence = 0;
    this.distance += (this.speed / 3.6) * dt; this.speaking = Math.max(0, this.speaking - dt);
    this.reach += (this.reachGoal - this.reach) * (1 - Math.exp(-dt * 5)); if (this.reachGoal && this.speaking <= 0) this.reachGoal = 0;
    this.place(dt); this.studio?.update(this.effort); this.veg?.update(this.camera.position);
    this.renderer.info.reset(); if (!this.lite) { this.composer.render(dt); return; }
    const gl = this.renderer.getContext() as WebGL2RenderingContext; this.sentAt = performance.now();
    this.renderer.render(this.scene, this.camera); this.fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) ?? undefined; gl.flush();
  }

  /**
   * On a television the remote comes first. A new picture starts only when the chip has finished the previous one, after a
   * pause that grows with its cost, so a key press never waits behind a queue of frames. The cost also sets the resolution.
   */
  private due() {
    const now = performance.now();
    if (this.fence) {
      const gl = this.renderer.getContext() as WebGL2RenderingContext;
      if (now - this.sentAt < 2000 && gl.getSyncParameter(this.fence, gl.SYNC_STATUS) !== gl.SIGNALED) return false;
      gl.deleteSync(this.fence); this.fence = undefined; const cost = now - this.sentAt; this.next = Math.max(this.sentAt + 32, now + Math.min(60, cost * 0.4));
      if (this.grace-- <= 0) {
        this.cost += (Math.min(cost, 250) - this.cost) * 0.1; const max = this.ceiling();
        if (++this.drawn > 24 && this.cost > 45 && this.ratio > max * 0.55) { this.failed = { ratio: this.ratio, at: now }; this.ratio = Math.max(max * 0.5, this.ratio * 0.85); this.drawn = 0; this.resize(); }
        else if (this.drawn > 300 && this.cost < 24 && this.ratio * 1.1 <= (now - this.failed.at < 3e5 ? Math.min(max, this.failed.ratio * 0.95) : max)) { this.ratio *= 1.1; this.drawn = 0; this.resize(); }
      }
    }
    return now >= this.next;
  }

  private place(dt: number) {
    const { me, coach, route } = this; if (!me || !coach) return;
    this.glance += dt;
    const base = this.distance;
    for (const a of [me, coach]) {
      const isCoach = a === coach, rate = this.cadence * (isCoach ? 0.985 : 1), pose = a.rig?.pose;
      a.phase += (rate / a.perTurn) * dt;
      const travel = base + a.ahead;
      if (route) {
        route.at(travel, a.side, a.root.position); a.root.rotation.set(0, 0, 0); a.root.rotation.order = 'YXZ';
        const h = route.heading(travel), turn = Math.atan2(Math.sin(route.heading(travel + 5) - h), Math.cos(route.heading(travel + 5) - h));
        const water = route.onWater; a.root.rotation.y = h + (water ? Math.PI : 0); a.root.rotation.x = water ? 0.006 * Math.sin(this.time * 1.1) : pose ? -route.pitch(travel) : 0;
        if (water) { const p = a.root.position, w = this.def!.water.waves * smooth(0, 6, -heightAt(this.def!, p.x, p.z)); p.y = 0.03 + w * (0.16 * Math.sin(p.x * 0.16 + this.time * 1.1) + 0.12 * Math.sin(p.z * 0.23 - this.time * 1.35 + p.x * 0.05)); /* the same waves as the water shader */ a.root.rotation.z = 0.012 * Math.sin(this.time * 0.9 + a.side); } else if (pose) a.root.rotation.z = -clamp((this.speed / 3.6) ** 2 * (turn / 5) / 9.81, -0.3, 0.3);
      } else { a.root.position.set(0, isCoach ? 0.14 : 0, isCoach ? 0 : 4.1); a.root.rotation.y = isCoach ? 0 : Math.PI; }
      a.root.updateMatrixWorld(true);
      a.rig?.update(a.phase, base, this.effort);
      const other = isCoach ? me : coach, look = isCoach ? (this.speaking > 0 || this.glance % 11 < 2 ? 1 : 0) : this.speaking > 0.8 && this.view !== 'soggettiva' ? 1 : 0;
      a.human.talking = isCoach && this.speaking > 0.15;
      a.human.lookAt(look && route ? other.human.head(new THREE.Vector3()) : isCoach && !route ? this.camera.position : undefined);
      if (pose) a.human.pose(pose(a.phase, isCoach ? 0.7 : this.effort, this.time + a.ahead, isCoach ? this.reach : 0), dt);
      else a.human.gait(dt, this.speed, this.cadence || this.speed * 14);
    }
    this.aimCamera(dt);
    const p = me.root.position, dir = this.studio ? new THREE.Vector3(-0.45, 1, 0.62).normalize() : air.uSunDir.value, texel = (span() * 2) / this.sun.shadow.mapSize.x, c = this.studio ? new THREE.Vector3(0, 0, 1.6) : p.clone().lerp(this.camera.position, 0.2);
    c.set(Math.round(c.x / texel) * texel, Math.round(c.y / texel) * texel, Math.round(c.z / texel) * texel); this.sun.target.position.copy(c); this.sun.position.copy(c).addScaledVector(dir, 120); this.sun.target.updateMatrixWorld();
  }

  private aimCamera(dt: number) {
    const me = this.me!, co = this.coach!, o = this.orbit, cam = this.camera, water = !!this.route?.onWater, tall = cam.aspect < 0.8, slim = clamp(0.74 / cam.aspect, 1, 1.55); // a phone held upright sees little to the sides
    if (!o.held) { o.idle += dt; if (o.idle > 5) { const k = 1 - Math.exp(-dt * 1.2); o.yaw -= o.yaw * k; o.pitch -= o.pitch * k; } }
    const want = new THREE.Vector3(), look = new THREE.Vector3(), head = me.human.head(new THREE.Vector3());
    const v = this.view; let fov = tall ? 58 : 44;
    if (this.studio) {
      const c = new THREE.Vector3(0, 1.22, 0); let r = tall ? 4.3 : 3.7, yaw = 0.42, h = 0.35;
      if (v === 'inseguimento') { r = tall ? 7.4 : 6.6; yaw = 0.3; h = 0.95; c.set(0.1, 1.1, 1.6); } else if (v === 'fianco') { r = 5.8; yaw = 1.1; h = 0.45; c.set(0, 1.0, 2); }
      if (v === 'soggettiva') { want.copy(head).add(new THREE.Vector3(0, 0.03, -0.1)); look.set(Math.sin(o.yaw) * 3, 1.25 - o.pitch * 2, 0); fov = 52; }
      else { yaw += o.yaw; const e = clamp(h / r + o.pitch, -0.12, 1); want.set(c.x + Math.sin(yaw) * r * Math.cos(e), c.y + Math.sin(e) * r, c.z + Math.cos(yaw) * r * Math.cos(e)); want.x = clamp(want.x, -6.6, 6.6); want.z = clamp(want.z, -4, 7.8); look.copy(c); }
    } else if (this.route) {
      const rt = this.route, s = this.distance, heading = rt.heading(s + (water ? 0 : 2)), at = (fwd: number, right: number, up: number, out: THREE.Vector3) => { const c = Math.cos(heading), n = Math.sin(heading); return out.copy(me.root.position).add(new THREE.Vector3(n * fwd - c * right, up, c * fwd + n * right)); };
      if (v === 'soggettiva') {
        want.copy(head).add(at(0.16, 0, 0.05, new THREE.Vector3()).sub(me.root.position)); const y = heading - o.yaw; look.copy(want).add(new THREE.Vector3(Math.sin(y) * 10, -(water ? 1.2 : 2.9) - o.pitch * 9 + Math.sin(rt.pitch(s + 6)) * 10, Math.cos(y) * 10)); fov = tall ? 72 : 64;
      } else {
        const k = water ? 1.75 : 1; let centre: THREE.Vector3, r: number, yaw: number, e: number;
        const mid = co.root.position.clone().add(me.root.position).multiplyScalar(0.5);
        if (v === 'inseguimento') { centre = at(water ? 1.5 : 2.2, water ? -2 : -0.35, 1.18, new THREE.Vector3()); r = (tall ? 6.6 * slim : 6.4) * k; yaw = Math.PI - 0.16; e = 0.13; }
        else if (v === 'fianco') { centre = mid.setY(mid.y + 1.0); r = (tall ? 5.6 * slim : 4.9) * k; yaw = -1.95; e = 0.07; }
        else { centre = co.root.position.clone(); centre.y += 1.12; r = (tall ? 4.4 : 3.5) * (water ? 1.6 : 1); yaw = water ? 0.5 + Math.PI : 0.5; e = 0.05; } // rowers face backwards
        yaw += heading - o.yaw; e = clamp(e + o.pitch, -0.08, 1.2);
        want.set(centre.x + Math.sin(yaw) * Math.cos(e) * r, centre.y + Math.sin(e) * r, centre.z + Math.cos(yaw) * Math.cos(e) * r); look.copy(centre);
      }
      const floor = Math.max(heightAt(this.def!, want.x, want.z), 0) + 0.35; if (want.y < floor) want.y = floor;
    }
    // The camera follows position rigidly along the road and eases only its offset, so speed never makes it lag.
    const anchor = this.studio ? new THREE.Vector3() : me.root.position, off = want.sub(anchor), lo = look.sub(anchor), k = this.snap || v === 'soggettiva' ? 1 : 1 - Math.exp(-dt * 4.5);
    this.pos.lerp(off, k); this.target.lerp(lo, k); this.snap = false;
    cam.position.copy(anchor).add(this.pos); if (v !== 'soggettiva') cam.position.y += Math.sin(this.time * 0.7) * 0.012;
    cam.lookAt(this.target.clone().add(anchor)); if (Math.abs(cam.fov - fov) > 0.01) { cam.fov += (fov - cam.fov) * Math.max(k, 0.08); cam.updateProjectionMatrix(); }
    if (this.lift) { const w = this.canvas.clientWidth, h = this.canvas.clientHeight; cam.setViewOffset(w, h, 0, h * this.lift, w, h); } else if (cam.view?.enabled) cam.clearViewOffset();
    me.human.model.visible = v !== 'soggettiva' || !!me.rig?.pose; me.human.hideHead(v === 'soggettiva');
  }

  /** The instructor says something: gesture, moving lips, a look towards the athlete. */
  coachSays(g: Gesture, seconds: number) {
    this.speaking = seconds; const c = this.coach; if (!c || seconds <= 0) return;
    if (c.rig?.pose) this.reachGoal = g === 'talk' ? 0 : 1; else if (this.speed < 1) c.human.play(g);
  }
  /** Back to the start of the route. */
  /** Drawn once per scenario. The studio has no road. */
  get tour() { return this.route && (this.tours.get(this.route) ?? this.tours.set(this.route, this.route.tour()).get(this.route)); }
  private tours = new WeakMap<Route, ReturnType<Route['tour']>>();
  restart() { this.distance = 0; this.snap = true; if (this.veg && this.me) { this.place(0); this.veg.update(this.camera.position, 20); } }
  setView(v: View) { this.view = v; this.orbit.yaw = this.orbit.pitch = 0; }
  get stats() { return { tier: this.tier, ratio: this.ratio, calls: this.renderer.info.render.calls, triangles: this.renderer.info.render.triangles }; }

  private ceiling() {
    const t = TIERS[this.tier], w = Math.max(320, this.canvas.clientWidth), h = Math.max(200, this.canvas.clientHeight);
    return this.tier === 'tv' ? Math.min(devicePixelRatio, 1120 / Math.max(480, w)) : Math.min(devicePixelRatio, t.ratio, Math.sqrt(MAX_PIXELS / (w * h)));
  }
  /**
   * Holds the frame rate by trading resolution first, then bloom. A resolution that proved too much is not tried again for
   * five minutes, and a display that never goes above 30 Hz (a tablet saving battery) is recognised instead of fought.
   */
  private adapt(dt: number) {
    this.clock += dt;
    if (!this.auto || document.hidden || this.grace-- > 0) return;
    dt = Math.min(dt, 0.25); this.mean += (dt - this.mean) * 0.05;
    const max = this.ceiling(), floor = Math.min(0.75, max * 0.6), at30 = (v: number) => v > 0.031 && v < 0.0355;
    if (dt > (this.capped ? 1 / 26 : 1 / 38)) { this.slow += dt; this.fast = 0; } else { this.slow = Math.max(0, this.slow - dt * 0.7); if (dt < (this.capped ? 1 / 28 : 1 / 55)) this.fast += dt; }
    if (this.capped && this.mean < 1 / 50) { this.capped = false; this.tried = undefined; }
    if (this.slow > 1.6) {
      this.slow = 0;
      if (this.tried && at30(this.tried.mean) && at30(this.mean)) { this.capped = true; this.ratio = this.tried.ratio; this.tried = undefined; this.resize(); return; }
      if (this.ratio > floor + 0.01) { this.tried = { ratio: this.ratio, mean: this.mean }; this.failed = { ratio: this.ratio, at: this.clock }; this.ratio = Math.max(floor, this.ratio * 0.84); this.resize(); }
      else if (this.bloom.enabled) { this.bloom.enabled = false; this.failed = { ratio: this.ratio, at: this.clock }; }
    } else if (this.fast > 25) {
      this.fast = 0; this.tried = undefined; const wait = this.clock - this.failed.at < 300, top = wait ? Math.min(max, this.failed.ratio * 0.95) : max;
      if (!this.bloom.enabled && TIERS[this.tier].bloom && !wait) this.bloom.enabled = true;
      else if (this.ratio * 1.05 < top) { this.ratio = Math.min(top, this.ratio * 1.1); this.resize(); }
    }
  }
  resize() {
    const w = this.canvas.clientWidth || 2, h = this.canvas.clientHeight || 2; this.ratio = Math.min(this.ratio, this.ceiling()); this.renderer.setPixelRatio(this.ratio); this.renderer.setSize(w, h, false); if (!this.lite) { this.composer.setPixelRatio(this.ratio); this.composer.setSize(w, h); }
    this.bloom.resolution.set(w / 2, h / 2); this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }
  private controls() {
    const c = this.canvas, o = this.orbit; let x = 0, y = 0; c.style.touchAction = 'none';
    const down = (e: PointerEvent) => { o.held = true; x = e.clientX; y = e.clientY; c.setPointerCapture(e.pointerId); }, move = (e: PointerEvent) => { if (!o.held) return; o.yaw -= (e.clientX - x) * 0.006; o.pitch = clamp(o.pitch + (e.clientY - y) * 0.004, -0.25, 1); x = e.clientX; y = e.clientY; o.idle = 0; }, up = () => { o.held = false; o.idle = 0; };
    c.addEventListener('pointerdown', down); c.addEventListener('pointermove', move); c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up);
  }
  dispose() { this.ticket++; this.cleanup.forEach((f) => f()); this.clear(); this.composer.dispose(); this.renderer.dispose(); this.renderer.forceContextLoss(); } // shared textures keep the renderer reachable: without this every change of quality would keep a whole context
}
