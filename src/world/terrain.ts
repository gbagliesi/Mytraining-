import * as THREE from 'three';
import { air, breathe } from './atmosphere';
import { clamp, mix, rng, smooth } from './noise';
import { heightPolar } from './route';
import type { OutdoorDef } from './scenes';
import type { Textures } from './assets';

const SECTORS = 32;

/** Distances from the road at which terrain rows sit: dense beside it, wider further away. */
function rows(limit: number, half: number) {
  const out = [half * 0.5, half, half + 0.7, half + 1.6]; let d = half + 1.6, step = 1.1;
  while (d < limit) { step = Math.min(step * 1.105, limit / 26); d += step; out.push(Math.min(d, limit)); }
  return out;
}

/**
 * Terrain and water as one polar grid that follows the road: fine where the camera travels, coarse on the horizon,
 * with no level-of-detail popping. The whole thing is static, split into sectors for culling.
 */
/** `lite` replaces blended layers, relief and wall joints with single texture reads: for the graphics chip of a streaming stick. */
export function buildTerrain(def: OutdoorDef, tex: Textures, detail: number, lite = false) {
  const along = Math.round(1536 * detail), offs = [...rows(def.inner, def.roadHalf).reverse().map((v) => -v), 0, ...rows(def.outer, def.roadHalf)];
  const W = offs.length, n = (along + 1) * W;
  const pos = new Float32Array(n * 3), info = new Float32Array(n * 2);
  for (let i = 0; i <= along; i++) {
    const a = ((i % along) / along) * Math.PI * 2, rr = def.radius(a), ca = Math.cos(a), sa = Math.sin(a);
    for (let j = 0; j < W; j++) {
      // Inner rows are squeezed so that they never cross the centre where the road comes closer to it.
      const o = offs[j] < 0 ? offs[j] * Math.min(1, (rr - 25) / def.inner) : offs[j], r = rr + o, x = ca * r, z = sa * r, k = i * W + j;
      const h = heightPolar(def, r, a, x, z);
      pos[k * 3] = x; pos[k * 3 + 1] = h; pos[k * 3 + 2] = z; info[k * 2] = Math.abs(o); info[k * 2 + 1] = h;
    }
  }
  const idx = new Uint32Array(along * (W - 1) * 6); let q = 0;
  for (let i = 0; i < along; i++) for (let j = 0; j < W - 1; j++) { const a = i * W + j, b = a + 1, c = a + W, d = c + 1; idx[q++] = a; idx[q++] = c; idx[q++] = b; idx[q++] = b; idx[q++] = c; idx[q++] = d; }
  const full = new THREE.BufferGeometry();
  full.setAttribute('position', new THREE.BufferAttribute(pos, 3)); full.setAttribute('aInfo', new THREE.BufferAttribute(info, 2)); full.setIndex(new THREE.BufferAttribute(idx, 1));
  full.computeVertexNormals();
  const nor = full.getAttribute('normal') as THREE.BufferAttribute;
  for (let j = 0; j < W; j++) { // close the seam where the loop meets itself
    const a = j, b = along * W + j, v = new THREE.Vector3(nor.getX(a) + nor.getX(b), nor.getY(a) + nor.getY(b), nor.getZ(a) + nor.getZ(b)).normalize();
    nor.setXYZ(a, v.x, v.y, v.z); nor.setXYZ(b, v.x, v.y, v.z);
  }

  const group = new THREE.Group(), land = groundMaterial(def, tex, lite), sea = waterMaterial(def, tex, lite);
  const per = along / SECTORS, stride = (W - 1) * 6, water = new THREE.Group();
  for (let s = 0; s < SECTORS; s++) {
    const from = Math.round(s * per), to = Math.round((s + 1) * per);
    const slice = idx.subarray(from * stride, to * stride);
    const g = new THREE.BufferGeometry();
    for (const k of ['position', 'normal', 'aInfo']) g.setAttribute(k, full.getAttribute(k));
    g.setIndex(new THREE.BufferAttribute(slice, 1)); bounds(g, pos, slice);
    const m = new THREE.Mesh(g, land); m.receiveShadow = true; m.name = 'terreno'; group.add(m);
    // Water reuses the grid: only the triangles with at least one corner near or under the surface.
    const wet: number[] = [];
    for (let t = 0; t < slice.length; t += 3) if (Math.min(pos[slice[t] * 3 + 1], pos[slice[t + 1] * 3 + 1], pos[slice[t + 2] * 3 + 1]) < 0.6) wet.push(slice[t], slice[t + 1], slice[t + 2]);
    if (wet.length) { const w = new THREE.BufferGeometry(); w.setAttribute('position', full.getAttribute('position')); w.setIndex(new THREE.BufferAttribute(new Uint32Array(wet), 1)); bounds(w, pos, wet); const wm = new THREE.Mesh(w, sea); wm.renderOrder = 2; water.add(wm); }
  }
  if (def.waterSide > 0) { const far = new THREE.Mesh(new THREE.RingGeometry(def.radius(0) + def.outer * 0.86, 16000, 96, 6).rotateX(-Math.PI / 2).translate(0, -30, 0), sea); far.frustumCulled = false; far.renderOrder = 1; water.add(far); }
  else { const c = new THREE.Mesh(new THREE.CircleGeometry(70, 32).rotateX(-Math.PI / 2).translate(0, -30, 0), sea); c.renderOrder = 2; water.add(c); }
  group.add(water);
  return group;
}

function bounds(g: THREE.BufferGeometry, pos: Float32Array, idx: ArrayLike<number>) {
  const b = new THREE.Box3(), v = new THREE.Vector3();
  for (let i = 0; i < idx.length; i += 7) b.expandByPoint(v.fromArray(pos, idx[i] * 3));
  g.boundingSphere = b.expandByScalar(12).getBoundingSphere(new THREE.Sphere());
}

function groundMaterial(def: OutdoorDef, t: Textures, lite: boolean) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.96, metalness: 0 }), T = def.terrain; if (lite) m.defines = { ...m.defines, LITE: 1 };
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, {
      tGrass: { value: t.grass }, tDirt: { value: t.dirt }, tRock: { value: t.rock }, tRockN: { value: t.rockN }, tDirtN: { value: t.dirtN }, tSand: { value: t.sand }, tNoise: { value: t.noise },
      uGrassTint: { value: new THREE.Color(T.grassTint).multiplyScalar(2.1) }, uRockTint: { value: new THREE.Color(T.rockTint) }, uP: { value: new THREE.Vector4(T.dry, T.snow, T.sand, T.strata) }, uHalf: { value: def.roadHalf },
    });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aInfo; varying vec2 vInfo; varying vec3 vW; varying vec3 vWN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvInfo = aInfo; vW = position; vWN = normal;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec2 vInfo; varying vec3 vW; varying vec3 vWN; uniform sampler2D tGrass,tDirt,tRock,tRockN,tDirtN,tSand,tNoise; uniform vec3 uGrassTint,uRockTint; uniform vec4 uP; uniform float uHalf;
      float gRock; float gSoft; float gNear;
      #ifdef LITE
      vec3 two(sampler2D t, vec2 p, float near){ return texture2D(t, p * mix(0.173, 1.0, step(0.5, near))).rgb; }
      vec3 tri(sampler2D t, vec3 p, vec3 w){ return texture2D(t, w.y > 0.5 ? p.xz : w.x > w.z ? p.zy : p.xy).rgb; }
      #else
      vec3 two(sampler2D t, vec2 p, float near){ vec3 a = texture2D(t, p).rgb; vec3 b = texture2D(t, p * 0.173 + 0.37).rgb; return mix(b, a * 0.55 + a * b / max(dot(b, vec3(0.333)), 0.05) * 0.45, near); }
      vec3 tri(sampler2D t, vec3 p, vec3 w){ return texture2D(t, p.zy).rgb * w.x + texture2D(t, p.xz).rgb * w.y + texture2D(t, p.xy).rgb * w.z; }
      #endif`)
      .replace('#include <map_fragment>', `
        float dist = length(vW - cameraPosition); gNear = exp(-dist * 0.012);
        vec3 N = normalize(vWN); float slope = 1.0 - N.y; float h = vInfo.y, d = vInfo.x;
        vec3 big = texture2D(tNoise, vW.xz * 0.0021).rgb, mid = texture2D(tNoise, vW.xz * 0.017).rgb, fine;
        #ifdef LITE
        fine = mid.brg;
        #else
        fine = texture2D(tNoise, vW.xz * 0.11).rgb;
        #endif
        vec3 grass = two(tGrass, vW.xz * 0.34, gNear) * uGrassTint;
        vec3 straw = vec3(0.40, 0.325, 0.175) * (0.6 + 0.8 * fine.g) ;
        grass = mix(grass, straw, clamp(uP.x + (big.g - 0.5) * 1.5 + (mid.r - 0.5) * 1.1, 0.0, 1.0) * 0.82);
        grass *= 0.72 + 0.56 * mid.b;
        vec3 dirt = two(tDirt, vW.xz * 0.27, gNear) * vec3(2.5, 2.35, 2.1);
        vec3 w3 = pow(abs(N), vec3(5.0)); w3 /= w3.x + w3.y + w3.z;
        #ifdef LITE
        vec3 rock = tri(tRock, vW * 0.017 + 0.3, w3) * uRockTint;
        #else
        // Three sizes of the same stone, none a multiple of another: a mountain seen whole must not show the tile.
        vec3 bend = vec3(texture2D(tNoise, vW.xz * 0.0011).rg, texture2D(tNoise, vW.zy * 0.0013).r) * 9.0;
        vec3 rock = mix(mix(tri(tRock, vW * 0.0043 + bend * 0.05, w3), tri(tRock, vW * 0.017 + 0.3 + bend * 0.12, w3), 0.3 + 0.35 * gNear), tri(tRock, vW * 0.12, w3), 0.12 + 0.5 * gNear) * uRockTint;
        rock *= 0.82 + 0.36 * texture2D(tNoise, vW.xz * 0.0021 + vW.y * 0.0009).g;
        #endif
        float band = texture2D(tNoise, vec2(vW.x * 0.0006 + vW.z * 0.0004, h * 0.011 + big.r * 0.12)).r;
        rock *= mix(1.0, 0.62 + 0.8 * band, uP.w);
        vec3 sand = two(tSand, vW.xz * 0.21, gNear) * 0.92;
        float soil = smoothstep(0.6, 0.72, mid.g + (fine.r - 0.5) * 0.35);
        float r0 = smoothstep(0.20, 0.42, slope + (fine.b - 0.5) * 0.16 + (mid.r - 0.5) * 0.16);
        vec3 c = mix(grass, dirt, soil * 0.65);
        float shoulder = 1.0 - smoothstep(uHalf + 0.5, uHalf + 2.1, d + (fine.g - 0.5) * 2.2);
        c = mix(c, mix(dirt, sand * 0.82, 0.55), shoulder * 0.9);
        float snowy = smoothstep(uP.y - 90.0, uP.y + 120.0, h + (mid.r - 0.5) * 260.0) * (1.0 - smoothstep(0.30, 0.52, slope));
        // Above the tree line pastures thin out into scree.
        float scree = smoothstep(uP.y * 0.62, uP.y * 0.95, h + (mid.g - 0.5) * 160.0);
        c = mix(c, rock * 0.92, max(r0, scree * 0.85));
        float beach = 1.0 - smoothstep(uP.z * 0.5, uP.z, h + (fine.r - 0.5) * 1.4);
        c = mix(c, sand, beach * (1.0 - r0 * 0.85));
        float wet = 1.0 - smoothstep(0.05, 0.55, h + (fine.g - 0.5) * 0.4);
        c *= mix(1.0, 0.56, wet);
        c = mix(c, vec3(0.92, 0.95, 1.0), snowy);
        gRock = max(r0, scree) * (1.0 - snowy); gSoft = snowy + wet;
        diffuseColor.rgb = c;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(roughness, 0.45, clamp(gSoft, 0.0, 1.0) * 0.7);')
      .replace('#include <normal_fragment_maps>', lite ? '' : `
        { vec3 wn = N;
          vec3 nr = tri(tRockN, vW * 0.12, w3) * 2.0 - 1.0; vec3 nb = tri(tRockN, vW * 0.017 + 0.3, w3) * 2.0 - 1.0;
          vec3 nd = texture2D(tDirtN, vW.xz * 0.5).rgb * 2.0 - 1.0;
          vec3 k = mix(vec3(nd.x, 0.0, -nd.y) * 0.5 * gNear, vec3(nr.x, nr.y * 0.5, -nr.y) * 0.75 * (0.25 + gNear) + vec3(nb.x, nb.y * 0.5, -nb.y) * 0.9, gRock);
          normal = normalize((viewMatrix * vec4(normalize(wn + k), 0.0)).xyz); }`);
  };
  return breathe(m) as THREE.MeshStandardMaterial;
}

function waterMaterial(def: OutdoorDef, t: Textures, lite: boolean) {
  const w = def.water;
  return new THREE.ShaderMaterial({
    transparent: true, fog: false, depthWrite: false,
    uniforms: { ...air, tN: { value: t.waterN }, tNoise: { value: t.noise }, uDeep: { value: new THREE.Color(w.deep) }, uShallow: { value: new THREE.Color(w.shallow) }, uClear: { value: w.clarity }, uWaves: { value: w.waves }, uSunCol: { value: new THREE.Color(def.sun.color) }, uFog: { value: def.fog } },
    vertexShader: `varying vec3 vW; varying float vDepth; uniform float uTime, uWaves;
      void main(){ vDepth = -position.y; vec3 p = vec3(position.x, 0.0, position.z);
        float d = distance(p.xz, cameraPosition.xz), k = uWaves * smoothstep(0.0, 6.0, vDepth) * (1.0 - smoothstep(60.0, 500.0, d));
        p.y += k * (0.16 * sin(p.x * 0.16 + uTime * 1.1) + 0.12 * sin(p.z * 0.23 - uTime * 1.35 + p.x * 0.05));
        vW = p; gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); }`,
    fragmentShader: `uniform vec3 uZenith, uHorizon, uGlow, uSunDir; ${''}
      vec3 skyGradient(vec3 d) { float y = max(d.y, 0.0); vec3 c = mix(uHorizon, uZenith, 1.0 - exp(-y * 3.6)); c = mix(c, uZenith * 0.72, smoothstep(0.35, 1.0, y) * 0.6); float s = max(dot(normalize(vec3(d.x, d.y * 0.6, d.z)), normalize(vec3(uSunDir.x, uSunDir.y * 0.6, uSunDir.z))), 0.0); c = mix(c, uGlow, pow(s, 6.0) * 0.42 * (1.0 - y * 0.7)); return c + uGlow * pow(s, 90.0) * 0.35; }
      varying vec3 vW; varying float vDepth; uniform sampler2D tN, tNoise; uniform float uTime, uClear, uWaves, uFog; uniform vec3 uDeep, uShallow, uSunCol;
      void main(){
        if (vDepth < -0.25) discard;
        vec3 toCam = cameraPosition - vW; float dist = length(toCam); vec3 V = toCam / dist;
        vec2 p = vW.xz; float t = uTime;
        vec3 a = texture2D(tN, p * 0.055 + vec2(t * 0.012, t * 0.007)).rgb, b = texture2D(tN, p * 0.021 - vec2(t * 0.006, -t * 0.009)).rgb, c = ${lite ? 'vec3(0.5)' : 'texture2D(tN, p * 0.17 + vec2(-t * 0.021, t * 0.026)).rgb'}, e = ${lite ? 'b.grb' : 'texture2D(tN, p * 0.0042 + t * 0.0011).rgb'};
        float nearK = exp(-dist * 0.006);
        vec2 n2 = ((a.xy - 0.5) * 0.9 + (b.xy - 0.5) * 1.0 + (c.xy - 0.5) * 0.8 * nearK + (e.xy - 0.5) * 0.9) * mix(0.34, 0.55, uWaves) * mix(0.35, 1.0, exp(-dist * 0.0018));
        vec3 N = normalize(vec3(n2.x, 1.0, n2.y));
        float cosv = max(dot(N, V), 0.02), F = 0.02 + 0.98 * pow(1.0 - cosv, 5.0); F = min(F, 0.72 + 0.2 * exp(-dist * 0.002));
        vec3 R = reflect(-V, N); R.y = abs(R.y) + 0.02;
        vec3 sky = skyGradient(normalize(R));
        float depth = max(vDepth, 0.0), k = 1.0 - exp(-depth / uClear);
        vec3 body = mix(uShallow, uDeep, k) * (0.35 + 0.75 * max(uSunDir.y, 0.1)) + uShallow * 0.16 * pow(max(dot(V, -uSunDir) * 0.5 + 0.5, 0.0), 3.0);
        body *= 0.86 + 0.28 * texture2D(tNoise, p * 0.0017 + t * 0.0003).r;
        vec3 H = normalize(V + uSunDir); float nh = max(dot(N, H), 0.0);
        float spark = pow(nh, 600.0) * 3.2 + pow(nh, 120.0) * 0.12;
        vec3 col = mix(body, sky, F) + uSunCol * min(spark, 1.6) * (0.12 + 0.6 * F);
        float fn = texture2D(tNoise, p * 0.06 + t * 0.01).b * 0.6 + texture2D(tNoise, p * 0.23 - t * 0.02).b * 0.4;
        float swash = sin(depth * 5.0 - t * 1.1 + fn * 5.0) * 0.5 + 0.5;
        float foam = (1.0 - smoothstep(0.0, 0.28 + 0.75 * uWaves, depth + (fn - 0.5) * 1.1)) * (0.35 + 0.65 * swash) * smoothstep(0.36, 0.62, fn) * uWaves;
        float cap = smoothstep(0.735, 0.80, texture2D(tNoise, p * 0.013 + t * 0.004).b * 0.55 + fn * 0.45) * smoothstep(8.0, 20.0, depth) * uWaves * 0.55;
        col = mix(col, vec3(0.93, 0.95, 0.95) * (0.55 + 0.5 * uSunCol), clamp(foam + cap, 0.0, 0.92));
        float alpha = clamp(smoothstep(-0.02, 0.10, vDepth) * (0.30 + 0.72 * (1.0 - exp(-depth / (uClear * 0.36)))) + F * 0.4 + foam, 0.0, 1.0);
        float fa = 1.0 - exp(-pow(uFog * dist, 1.35));
        col = mix(col, skyGradient(normalize(vec3(-V.x, 0.015, -V.z))), fa); alpha = mix(alpha, 1.0, fa);
        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

/** Asphalt ribbon with painted lines, worn edges and patches. */
export function buildRoad(def: OutdoorDef, t: Textures, length: number, lite = false) {
  const n = 2200, half = def.roadHalf, cols = [-half, -half * 0.5, 0, half * 0.5, half], g = new THREE.BufferGeometry(), pos: number[] = [], uv: number[] = [], idx: number[] = [], nor: number[] = [];
  let s = 0, px = 0, pz = 0;
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2, r = def.radius(a), x = Math.cos(a) * r, z = Math.sin(a) * r; if (i) s += Math.hypot(x - px, z - pz); px = x; pz = z;
    const e = 0.001, r2 = def.radius(a + e), tx = Math.cos(a + e) * r2 - x, tz = Math.sin(a + e) * r2 - z, l = Math.hypot(tx, tz);
    for (const c of cols) { pos.push(x - (tz / l) * c, def.roadHeight(a) + 0.05 - (c * c) / (half * half) * 0.035, z + (tx / l) * c); uv.push(c, s); nor.push(0, 1, 0); }
    if (i < n) for (let j = 0; j < 4; j++) { const q = i * 5 + j; idx.push(q, q + 5, q + 1, q + 1, q + 5, q + 6); }
  }
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx);
  // Winding depends on the direction of travel: make sure the road faces up.
  const v = (i: number) => new THREE.Vector3().fromArray(pos, idx[i] * 3); if (v(1).sub(v(0)).cross(v(2).sub(v(0))).y < 0) { for (let i = 0; i < idx.length; i += 3) [idx[i], idx[i + 1]] = [idx[i + 1], idx[i]]; g.setIndex(idx); }
  const m = new THREE.MeshStandardMaterial({ roughness: 0.86, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), dash = length / Math.round(length / 9);
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { tA: { value: t.asphalt }, tAN: { value: t.asphaltN }, tNoise: { value: t.noise }, uHalf: { value: half }, uDash: { value: dash } });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vR; varying vec3 vW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvR = uv; vW = position;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vR; varying vec3 vW; uniform sampler2D tA, tAN, tNoise; uniform float uHalf, uDash; float gPaint;')
      .replace('#include <map_fragment>', `
        vec3 A = texture2D(tA, vW.xz * 0.42).rgb, big = texture2D(tNoise, vW.xz * 0.035).rgb, fine = ${lite ? 'big.gbr' : 'texture2D(tNoise, vW.xz * 0.9).rgb'};
        vec3 c = pow(A, vec3(1.05)) * vec3(1.0, 1.0, 1.0) * (0.93 + 0.2 * big.r) * 1.5;
        float ax = abs(vR.x); // tyre tracks polish the surface, the crown stays darker
        c *= 1.0 + 0.10 * exp(-pow((ax - uHalf * 0.5) * 2.4, 2.0));
        ${lite ? '' : 'c = mix(c, c * 0.72, smoothstep(0.70, 0.72, texture2D(tNoise, vW.xz * vec2(0.013, 0.017) + 0.2).g) * 0.6);'}
        float aa = fwidth(vR.x) + 0.004;
        float edge = 1.0 - smoothstep(0.055, 0.055 + aa, abs(ax - uHalf + 0.32));
        float mid = (1.0 - smoothstep(0.055, 0.055 + aa, ax)) * step(fract(vR.y / uDash), 0.5);
        gPaint = max(edge, mid) * smoothstep(0.22, 0.5, fine.r * 0.6 + big.b * 0.6);
        c = mix(c, vec3(0.72, 0.71, 0.67), gPaint * 0.9);
        c = mix(c, vec3(0.30, 0.25, 0.18), smoothstep(uHalf - 0.28, uHalf, ax + (fine.g - 0.5) * 0.35) * 0.75);
        diffuseColor.rgb = c;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(0.88, 0.6, gPaint);')
      .replace('#include <normal_fragment_maps>', lite ? '' : '{ vec3 q = texture2D(tAN, vW.xz * 0.42).rgb * 2.0 - 1.0; normal = normalize((viewMatrix * vec4(normalize(vec3(q.x, 1.1, -q.y)), 0.0)).xyz); }');
  };
  const mesh = new THREE.Mesh(g, breathe(m)); mesh.receiveShadow = true; mesh.frustumCulled = false; mesh.name = 'strada';
  return mesh;
}

/** Dry-stone parapet on the sea side where the drop is steep, or mountain delineator posts. */
export function buildRoadside(def: OutdoorDef, t: Textures, lite = false) {
  const g = new THREE.Group(), r = rng(5);
  if (def.id === 'costa') {
    const pos: number[] = [], uv: number[] = [], idx: number[] = [], n = 1500, prof = [[0, -0.6], [0, 0.52], [0.05, 0.6], [0.37, 0.6], [0.42, 0.52], [0.42, -1.4]]; let on = false, s = 0;
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * Math.PI * 2, rad = def.radius(a) + def.roadHalf + 1.15, drop = def.roadHeight(a) - heightPolar(def, rad + 14, a, Math.cos(a) * (rad + 14), Math.sin(a) * (rad + 14));
      s += (rad * Math.PI * 2) / n; const want = drop > 3.4;
      const base = pos.length / 3;
      for (const [o, y] of prof) { const q = rad + o + (r() - 0.5) * 0.02; pos.push(Math.cos(a) * q, def.roadHeight(a) + y + (r() - 0.5) * 0.035, Math.sin(a) * q); uv.push(s, y + o); }
      if (want && on) for (let j = 0; j < 5; j++) { const p = base - 6 + j; idx.push(p, p + 1, p + 6, p + 1, p + 7, p + 6); }
      on = want;
    }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setIndex(idx); geo.computeVertexNormals();
    const m = new THREE.MeshStandardMaterial({ color: 0xd8c6a6, roughness: 0.95, side: THREE.DoubleSide });
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, { tR: { value: t.rock }, tNoise: { value: t.noise } });
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vS;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvS = uv;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec2 vS; uniform sampler2D tR, tNoise;
        vec2 h2(vec2 p){ return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453); }`)
        .replace('#include <map_fragment>', lite ? 'vec2 p = vS * vec2(3.1, 5.2); p.x += floor(p.y) * 0.37; vec2 f = abs(fract(p) - 0.5); diffuseColor.rgb *= texture2D(tR, vS * 0.6 + h2(floor(p))).rgb * (0.75 + 0.6 * h2(floor(p)).x) * mix(1.25, 0.4, smoothstep(0.38, 0.5, max(f.x, f.y)));' : `
          vec2 p = vS * vec2(3.1, 5.2); p.x += floor(p.y) * 0.37; vec2 ip = floor(p), f = fract(p); float d1 = 9.0, d2 = 9.0; vec2 id = ip;
          for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 o = vec2(float(x), float(y)); vec2 q = o + 0.5 + (h2(ip + o) - 0.5) * 0.75 - f; float d = dot(q, q); if (d < d1) { d2 = d1; d1 = d; id = ip + o; } else if (d < d2) d2 = d; }
          float gapK = smoothstep(0.015, 0.09, sqrt(d2) - sqrt(d1)); vec3 st = texture2D(tR, vS * 0.6 + h2(id)).rgb;
          diffuseColor.rgb *= st * (0.75 + 0.6 * h2(id).x) * mix(0.28, 1.25, gapK);`);
    };
    const w = new THREE.Mesh(geo, breathe(m)); w.castShadow = w.receiveShadow = true; g.add(w);
  } else {
    const count = 110, body = new THREE.CylinderGeometry(0.05, 0.06, 1.05, 8).translate(0, 0.45, 0), mesh = new THREE.InstancedMesh(body, breathe(new THREE.MeshStandardMaterial({ color: 0xf0efe9, roughness: 0.6 })), count * 2), cap = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.056, 0.056, 0.2, 8).translate(0, 0.78, 0), breathe(new THREE.MeshStandardMaterial({ color: 0x1b1b1c, roughness: 0.6 })), count * 2), o = new THREE.Object3D();
    for (let i = 0; i < count * 2; i++) { const a = ((i >> 1) / count) * Math.PI * 2, q = def.radius(a) + (i & 1 ? 1 : -1) * (def.roadHalf + 0.75); o.position.set(Math.cos(a) * q, def.roadHeight(a), Math.sin(a) * q); o.rotation.set((r() - 0.5) * 0.08, 0, (r() - 0.5) * 0.08); o.updateMatrix(); mesh.setMatrixAt(i, o.matrix); cap.setMatrixAt(i, o.matrix); }
    mesh.castShadow = true; g.add(mesh, cap);
  }
  return g;
}

/** Hazy islands on the horizon. */
export function farIslands() {
  const g = new THREE.Group(), r = rng(21), m = breathe(new THREE.MeshStandardMaterial({ color: 0x6d7550, roughness: 1 }));
  for (const [a, dist, size, height] of [[0.6, 5200, 900, 260], [2.35, 7000, 1500, 420], [3.9, 6000, 1100, 300], [5.3, 4600, 520, 150]]) {
    const geo = new THREE.PlaneGeometry(size * 2, size * 1.2, 48, 24).rotateX(-Math.PI / 2), p = geo.getAttribute('position'), k = r() * 50;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i) / size, z = p.getZ(i) / (size * 0.6), f = clamp(1 - (x * x + z * z)); p.setY(i, f ** 0.8 * height * mix(0.5, 1.25, smooth(-0.5, 0.6, Math.sin(x * 5 + k) * 0.4 + Math.sin(x * 11 + z * 4 + k * 2) * 0.25)) - 8); }
    geo.computeVertexNormals(); const q = new THREE.Mesh(geo, m); q.position.set(Math.cos(a) * dist, 0, Math.sin(a) * dist); q.rotation.y = -a + Math.PI / 2; g.add(q);
  }
  return g;
}
