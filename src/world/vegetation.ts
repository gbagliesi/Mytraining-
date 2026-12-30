import * as THREE from 'three';
import atlas from './atlas.json';
import { breathe } from './atmosphere';
import { loadModel, type Textures } from './assets';
import { mix, noise2, rng } from './noise';
import { heightAt, heightPolar } from './route';
import type { OutdoorDef, Species } from './scenes';

const SPECIES = Object.keys(atlas) as Species[];
const NEAR = 56, NEAR_BUSH = 26, MAX_NEAR = 44, CHUNK = 14, REACH = 5;
/** Switched on by tools/assets/filma.mjs before the scene is built: full models, grass and shadows reach so far that nothing is seen coming in. Far too heavy to play live. */
export const film = { on: false };
const DITHER = 'float dith = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));';

const LEAF: Partial<Record<Species, [number, number, number]>> = { cypress: [0.34, 0.4, 0.42], umbrella: [0.62, 0.68, 0.6], olive: [0.8, 0.82, 0.86], oak: [0.72, 0.74, 0.7], bush: [0.75, 0.78, 0.7] };
const reach = (sp: number) => (film.on ? (SPECIES[sp] === 'bush' ? 150 : 230) : SPECIES[sp] === 'bush' ? NEAR_BUSH : NEAR);

interface Tree { x: number; y: number; z: number; s: number; rot: number; sp: number }

const WIND = /* glsl */ `
  float sway = sin(uTime * 1.5 + instanceMatrix[3].x * 0.31 + instanceMatrix[3].z * 0.23) + 0.5 * sin(uTime * 3.7 + instanceMatrix[3].x);`;

/** Trees as billboards far away and as full models close by; grass, flowers and stones along the road. */
export class Vegetation {
  readonly group = new THREE.Group();
  private trees: Tree[] = [];
  private cells!: THREE.InstancedBufferAttribute;
  private near: { leaves: THREE.InstancedMesh; branches: THREE.InstancedMesh }[] = [];
  private seen = new THREE.Vector3(1e9, 0, 0);
  private chunks = new Map<number, THREE.InstancedMesh[]>();
  private pool: THREE.InstancedMesh[][] = [];
  private kinds: { name: string; geo: THREE.BufferGeometry; mat: THREE.Material; count: number; scale: number }[] = [];
  private chunkCount: number;

  static async build(def: OutdoorDef, tex: Textures, detail: number) {
    const v = new Vegetation(def, detail);
    v.plant(detail); v.group.add(v.billboards(tex));
    await Promise.all([v.loadTrees(), v.loadGround()]);
    return v;
  }
  private around: number; private most = film.on ? 700 : MAX_NEAR;
  private constructor(private def: OutdoorDef, private detail: number) { this.around = film.on ? 15 : detail < 0.3 ? Math.ceil(REACH * 0.6) : REACH; this.chunkCount = Math.round((def.radius(0) * Math.PI * 2) / CHUNK); }

  private plant(detail: number) {
    const { def } = this, r = rng(77), T = def.trees, want = Math.round(T.count * mix(0.55, 1, detail)), v = new THREE.Vector3();
    for (let tries = 0; this.trees.length < want && tries < want * 14; tries++) {
      const a = r() * Math.PI * 2, near = r() < 0.34, side = r() < 0.5 ? -1 : 1;
      const off = side * (near ? 7 + 55 * r() ** 1.3 : 30 + T.spread * r() ** 1.35), rad = def.radius(a) + off;
      if (rad < 20) continue;
      const x = Math.cos(a) * rad, z = Math.sin(a) * rad, d = Math.abs(off), h = heightPolar(def, rad, a, x, z);
      if (r() > T.density(x, z, h, d)) continue;
      const hx = heightAt(def, x + 2, z) - h, hz = heightAt(def, x, z + 2) - h; v.set(-hx, 2, -hz).normalize();
      if (v.y < 0.74) continue;
      const sp = T.pick(r(), h, d); if (!sp) continue;
      const clear = sp === 'bush' ? 5 : sp === 'cypress' ? 6.5 : 9.5; if (d < clear) continue;
      this.trees.push({ x, y: h - 0.12, z, s: mix(0.72, 1.28, r()) * (sp === 'bush' ? 1.15 : 1), rot: r() * 6.28, sp: SPECIES.indexOf(sp) });
    }
  }

  private billboards(tex: Textures) {
    const n = this.trees.length, g = new THREE.InstancedBufferGeometry(), q = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
    g.index = q.index; for (const k of ['position', 'normal', 'uv']) g.setAttribute(k, q.getAttribute(k));
    const pos = new Float32Array(n * 4), cell = new Float32Array(n * 4), r = rng(3);
    this.trees.forEach((t, i) => { const c = atlas[SPECIES[t.sp]]; pos.set([t.x, t.y, t.z, c.size * t.s], i * 4); cell.set([c.x, c.y, r(), reach(t.sp)], i * 4); });
    g.setAttribute('iPos', new THREE.InstancedBufferAttribute(pos, 4)); this.cells = new THREE.InstancedBufferAttribute(cell, 4); g.setAttribute('iCell', this.cells); g.instanceCount = n;
    const m = new THREE.MeshStandardMaterial({ map: tex.atlas, roughness: 1, envMapIntensity: 2.1, alphaTest: 0.42, side: THREE.DoubleSide, alphaToCoverage: true });
    m.onBeforeCompile = (s) => {
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 iPos; attribute vec4 iCell; varying float vRnd; varying float vUp; varying float vFar;')
        .replace('#include <beginnormal_vertex>', `
          vec3 toC = cameraPosition - iPos.xyz; float dC = length(toC.xz); vec2 fw = toC.xz / max(dC, 0.01); vec3 rt = vec3(fw.y, 0.0, -fw.x);
          vec3 objectNormal = normalize(vec3(fw.x, 0.0, fw.y) * 0.55 + rt * position.x * 1.7 + vec3(0.0, 0.35 + position.y * 0.6, 0.0));`)
        .replace('#include <begin_vertex>', `
          float flip = fract(iCell.z * 7.0) > 0.5 ? -1.0 : 1.0; float w = iPos.w; vRnd = iCell.z; vUp = position.y; vFar = dC - iCell.w;
          vec3 transformed = iPos.xyz + rt * position.x * w * flip + vec3(0.0, position.y * w, 0.0);`)
        .replace('#include <uv_vertex>', 'vMapUv = (vec2(iCell.x, 1.0 - iCell.y) + vec2(clamp(uv.x, 0.006, 0.994), clamp(uv.y, 0.004, 0.996))) * vec2(0.25, 0.5);');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vRnd; varying float vUp; varying float vFar;')
        .replace('#include <map_fragment>', `
          // Hand over to the full model with a dithered fade, so nothing pops.
          ${DITHER}
          if (dith > smoothstep(-13.0, -4.0, vFar)) discard;
          #include <map_fragment>
          diffuseColor.rgb *= mix(vec3(1.0, 1.12, 0.95), vec3(1.45, 1.4, 0.98), vRnd) * mix(0.7, 1.35, vUp);`)
        .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
          reflectedLight.indirectDiffuse += diffuseColor.rgb * mix(vec3(0.16, 0.20, 0.23), vec3(0.38, 0.38, 0.30), vUp);`) // a crown is lit all round: its far side is never black
        .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;'); // a mirrored card is not a back face
    };
    const mesh = new THREE.Mesh(g, breathe(m)); mesh.frustumCulled = false; mesh.name = 'alberi lontani'; return mesh;
  }

  private async loadTrees() {
    const { scene } = await loadModel('trees'); scene.updateMatrixWorld(true);
    for (const [sp0, sp] of SPECIES.entries()) {
      const [branches, leaves] = (['branches', 'leaves'] as const).map((part) => {
        const src = scene.getObjectByName(`${sp}_${part}`) as THREE.Mesh, geo = floatGeometry(src);
        const m = (src.material as THREE.MeshStandardMaterial).clone();
        if (part === 'leaves') {
          m.alphaTest = 0.4; m.alphaToCoverage = true; m.envMapIntensity = 1.1; m.color.multiply(new THREE.Color(...(LEAF[sp] ?? [0.8, 0.8, 0.8]))); // the models are brighter than their own pictures seen from afar
          m.onBeforeCompile = (s) => {
            s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;')
              .replace('#include <begin_vertex>', `#include <begin_vertex>\n${WIND}\n transformed += vec3(0.6, 0.12, 0.4) * sway * 0.035 * length(position.xz + position.y * 0.1);`);
            // Light passing through leaves when the sun is behind them.
            s.fragmentShader = s.fragmentShader
              .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
                { vec3 sv = normalize((viewMatrix * vec4(uSunDir, 0.0)).xyz); float back = pow(max(dot(-normalize(vViewPosition), sv), 0.0), 3.0);
                  reflectedLight.directDiffuse += diffuseColor.rgb * (0.04 + 0.4 * back) * vec3(1.05, 1.0, 0.6); }`);
          };
        }
        // The other half of the hand-over: the model fills exactly the points that its picture gives up.
        const leafy = m.onBeforeCompile, tag = `${part}-${SPECIES[sp0] === 'bush'}`, edge = reach(sp0);
        m.onBeforeCompile = (s, r) => {
          leafy.call(m, s, r);
          s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying float vFar;').replace('#include <begin_vertex>', `#include <begin_vertex>\n vFar = distance(instanceMatrix[3].xz, cameraPosition.xz) - ${edge.toFixed(1)};`);
          s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vFar;').replace('#include <map_fragment>', `${DITHER}\n if (dith <= smoothstep(-13.0, -4.0, vFar)) discard;\n#include <map_fragment>`);
        };
        breathe(m); m.customProgramCacheKey = () => `albero-${tag}`;
        const mesh = new THREE.InstancedMesh(geo, m, this.most); mesh.count = 0; mesh.castShadow = part === 'branches' || this.detail > 0.3; mesh.receiveShadow = true; mesh.frustumCulled = false; this.group.add(mesh); return mesh;
      });
      this.near.push({ branches, leaves });
    }
  }

  private async loadGround() {
    const D = this.def, G = D.grass, k = this.detail;
    const flowers = D.id === 'alpi' ? ['flower_white', 'flower_blue', 'flower_yellow'] : ['flower_yellow', 'flower_white'];
    const names = ['grass', 'rock1', 'rock2', 'rock3', ...flowers], loaded = await Promise.all(names.map((n) => loadModel(n)));
    loaded.forEach(({ scene }, i) => {
      scene.updateMatrixWorld(true);
      scene.traverse((o) => {
        const src = o as THREE.Mesh; if (!src.isMesh) return;
        const geo = floatGeometry(src), m = (src.material as THREE.MeshStandardMaterial).clone(), grass = i === 0;
        geo.computeBoundingBox(); const b = geo.boundingBox!;
        if (grass) {
          m.transparent = false; m.alphaTest = 0.32; m.alphaToCoverage = true; m.depthWrite = true; m.roughness = 1; m.color.set(0xffffff);
          m.onBeforeCompile = (s) => {
            s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime; varying float vG;')
              .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(0.0, 1.0, 0.0);')
              .replace('#include <begin_vertex>', `#include <begin_vertex>\n vG = clamp(position.y / ${b.max.y.toFixed(2)}, 0.0, 1.0); ${WIND}
                float fadeD = distance(instanceMatrix[3].xyz, cameraPosition); transformed *= 1.0 - smoothstep(${(CHUNK * this.around * 0.62).toFixed(1)}, ${(CHUNK * this.around * 0.92).toFixed(1)}, fadeD);
                transformed.xz += vec2(0.7, 0.45) * sway * 0.10 * vG * vG;`);
            s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vG;')
              .replace('#include <map_fragment>', '#include <map_fragment>\n diffuseColor.rgb = vec3(0.55 + 0.5 * dot(diffuseColor.rgb, vec3(0.333))) * mix(0.7, 1.7, vG);')
              .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n normal = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);');
          };
        } else if (names[i].startsWith('rock')) { m.color.set(D.terrain.rockTint).multiplyScalar(D.id === 'costa' ? 4 : 2); m.metalness = 0; m.metalnessMap = null; }
        breathe(m);
        const size = grass ? G.height / b.max.y : names[i].startsWith('rock') ? 0.32 / (b.max.y - b.min.y) : 0.4 / 1.7;
        this.kinds.push({ name: names[i], geo, mat: m, scale: size, count: Math.round((grass ? 900 * G.density : names[i].startsWith('rock') ? 4 : 9) * k) });
      });
    });
  }

  private fillChunk(i: number) {
    const set = this.pool.pop() ?? this.kinds.map((k) => { const m = new THREE.InstancedMesh(k.geo, k.mat, Math.max(1, k.count)); m.receiveShadow = true; m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, k.count) * 3), 3); return m; });
    const { def } = this, o = new THREE.Object3D(), c = new THREE.Color(), c2 = new THREE.Color(), id = ((i % this.chunkCount) + this.chunkCount) % this.chunkCount, step = (Math.PI * 2) / this.chunkCount;
    set.forEach((m, k) => {
      const K = this.kinds[k], grass = K.name === 'grass', rock = K.name.startsWith('rock'), seedKey = [...K.name].reduce((s, ch) => s + ch.charCodeAt(0), 0), r = rng(id * 131 + seedKey * 7); let n = 0;
      for (let q = 0; q < K.count; q++) {
        const a = (id + r()) * step, side = r() < 0.5 ? -1 : 1, d = def.roadHalf + (grass ? 0.75 : rock ? 1.8 : 1.4) + (grass ? 22 * r() ** 1.9 : 20 * r() ** 1.3), rad = def.radius(a) + side * d, x = Math.cos(a) * rad, z = Math.sin(a) * rad, y = heightPolar(def, rad, a, x, z);
        const patch = noise2(x * 0.09, z * 0.09), rnd = r(), rot = r() * 6.28, sc = r();
        if (y < def.terrain.sand * 0.9 || (grass && patch < -0.8 + 0.45 * rnd) || (!grass && !rock && patch < 0.05)) continue;
        if (def.id === 'costa' && side > 0 && d < def.roadHalf + 2.1) continue; // the parapet stands here
        o.position.set(x, y - (rock ? 0.06 : 0.03), z); o.rotation.set(rock ? rnd * 0.6 : (rnd - 0.5) * 0.24, rot, 0);
        const s = K.scale * (rock ? mix(0.35, 2.1, sc ** 2.4) : mix(0.55, 1.3, sc) * (grass ? mix(0.5, 1.1, Math.min(1, d / 9)) : 1)); o.scale.set(s * (grass ? 1.25 : 1), s, s * (grass ? 1.25 : 1)); o.updateMatrix(); m.setMatrixAt(n, o.matrix);
        if (grass) { const cs = def.grass.colors, w = (patch * 0.5 + 0.5) * (cs.length - 1.01), ci = Math.max(0, Math.floor(w)); c.set(cs[ci]).lerp(c2.set(cs[ci + 1]), w - ci).multiplyScalar(mix(0.75, 1.2, rnd)); } else c.setScalar(mix(0.8, 1.1, rnd));
        m.setColorAt(n++, c);
      }
      m.count = n; m.instanceMatrix.needsUpdate = true; m.instanceColor!.needsUpdate = true; m.castShadow = rock; m.computeBoundingSphere(); this.group.add(m);
    });
    this.chunks.set(i, set);
  }

  /** Call every frame with the camera position; work happens only when it has moved enough. `budget` limits new chunks per call. */
  update(cam: THREE.Vector3, budget = 1) {
    if (film.on) budget = 99;
    const at = Math.floor(((Math.atan2(cam.z, cam.x) + Math.PI * 2) % (Math.PI * 2)) / ((Math.PI * 2) / this.chunkCount)), wanted = new Set<number>();
    for (let i = 0; i <= this.around; i++) for (const s of [1, -1]) wanted.add((at + i * s + this.chunkCount) % this.chunkCount);
    for (const [k, set] of this.chunks) if (!wanted.has(k)) { set.forEach((m) => m.removeFromParent()); this.chunks.delete(k); this.pool.push(set); }
    for (const k of wanted) if (!this.chunks.has(k)) { if (budget-- <= 0) break; this.fillChunk(k); }

    if (cam.distanceToSquared(this.seen) < 9) return;
    this.seen.copy(cam);
    const o = new THREE.Object3D(), counts = SPECIES.map(() => 0), limit = film.on ? this.most : Math.round(mix(3, MAX_NEAR, this.detail ** 1.5));
    const close = this.trees.map((t, k) => [(t.x - cam.x) ** 2 + (t.z - cam.z) ** 2, t, k] as const).filter(([d, t]) => d < reach(t.sp) ** 2).sort((a, b) => a[0] - b[0]);
    // A tree that gets no full model keeps its picture, however close it is.
    for (const [, t, k] of close) {
      const i = counts[t.sp], full = i < limit, w = full ? reach(t.sp) : -1000; if (this.cells.getW(k) !== w) { this.cells.setW(k, w); this.cells.needsUpdate = true; } if (!full) continue; counts[t.sp]++;
      o.position.set(t.x, t.y, t.z); o.rotation.y = t.rot; o.scale.setScalar(t.s); o.updateMatrix(); this.near[t.sp].leaves.setMatrixAt(i, o.matrix); this.near[t.sp].branches.setMatrixAt(i, o.matrix);
    }
    this.near.forEach((n, i) => { for (const m of [n.leaves, n.branches]) { m.count = counts[i]; m.visible = counts[i] > 0; m.instanceMatrix.needsUpdate = true; } });
  }
  dispose() { this.group.traverse((o) => { if ((o as THREE.InstancedMesh).isInstancedMesh) (o as THREE.InstancedMesh).dispose(); }); this.pool.flat().forEach((m) => m.dispose()); }
}

/** Unpacks quantized attributes into metres, so that shaders can work in the model's real size. */
function floatGeometry(src: THREE.Mesh) {
  const g = new THREE.BufferGeometry(); g.setIndex(src.geometry.index);
  for (const k of ['position', 'normal', 'uv']) { const a = src.geometry.getAttribute(k); if (!a) continue; const f = new Float32Array(a.count * a.itemSize); for (let i = 0; i < a.count; i++) for (let j = 0; j < a.itemSize; j++) f[i * a.itemSize + j] = a.getComponent(i, j); g.setAttribute(k, new THREE.BufferAttribute(f, a.itemSize)); }
  g.applyMatrix4(src.matrixWorld); return g;
}
