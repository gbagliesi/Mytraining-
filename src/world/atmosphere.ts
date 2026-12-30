import * as THREE from 'three';
import type { OutdoorDef } from './scenes';

/** Uniforms shared by the sky, the fog on every material and the water's reflections, so they always agree. */
export const air = {
  uZenith: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() }, uGlow: { value: new THREE.Color() },
  uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uTime: { value: 0 }, uFogOn: { value: 0 },
};
const SKY = /* glsl */ `
uniform vec3 uZenith, uHorizon, uGlow, uSunDir;
vec3 skyGradient(vec3 d) {
  float y = max(d.y, 0.0);
  vec3 c = mix(uHorizon, uZenith, 1.0 - exp(-y * 3.6));
  c = mix(c, uZenith * 0.72, smoothstep(0.35, 1.0, y) * 0.6);
  float s = max(dot(normalize(vec3(d.x, d.y * 0.6, d.z)), normalize(vec3(uSunDir.x, uSunDir.y * 0.6, uSunDir.z))), 0.0);
  c = mix(c, uGlow, pow(s, 6.0) * 0.42 * (1.0 - y * 0.7));
  return c + uGlow * pow(s, 90.0) * 0.35;
}`;

/** Aerial perspective: every fogged material fades into the sky colour behind it, warmer towards the sun. */
export function installFog() {
  const C = THREE.ShaderChunk as Record<string, string>;
  if (C.fog_fragment.includes('skyGradient')) return;
  C.fog_pars_vertex = '#ifdef USE_FOG\n varying vec3 vFogRay;\n#endif';
  C.fog_vertex = '#ifdef USE_FOG\n vFogRay = transpose(mat3(viewMatrix)) * mvPosition.xyz;\n#endif';
  C.fog_pars_fragment = `#ifdef USE_FOG\n uniform vec3 fogColor; varying vec3 vFogRay; uniform float fogDensity; uniform float uFogOn;\n${SKY}\n#endif`;
  C.fog_fragment = `#ifdef USE_FOG
    float fogLen = length(vFogRay);
    vec3 fogDir = vFogRay / max(fogLen, 0.001);
    float fogAmt = 1.0 - exp(-pow(fogDensity * fogLen, 1.35));
    vec3 fogCol = uFogOn > 0.5 ? skyGradient(vec3(fogDir.x, max(fogDir.y, 0.015), fogDir.z)) : fogColor;
    gl_FragColor.rgb = mix(gl_FragColor.rgb, fogCol, fogAmt);
  #endif`;
}
/** Adds the shared uniforms to a material's program; needed by every material that receives fog. */
export function breathe(m: THREE.Material) {
  if (m.userData.air) return m;
  m.userData.air = true;
  const prev = m.onBeforeCompile, key = prev.toString(); // three keys programs by the hook's source, and every wrapped hook reads the same
  m.customProgramCacheKey = () => key;
  m.onBeforeCompile = (s, r) => { Object.assign(s.uniforms, air); prev.call(m, s, r); };
  return m;
}
export const breatheAll = (o: THREE.Object3D) => o.traverse((n) => { const m = (n as THREE.Mesh).material; if (m) (Array.isArray(m) ? m : [m]).forEach(breathe); });

export class Sky extends THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial> {
  constructor(noise: THREE.Texture) {
    super(new THREE.SphereGeometry(1, 48, 32), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
      uniforms: { ...air, uNoise: { value: noise }, uCover: { value: 0.4 }, uLight: { value: new THREE.Color() }, uDark: { value: new THREE.Color() }, uGround: { value: new THREE.Color() }, uEnv: { value: 0 } },
      vertexShader: 'varying vec3 vDir; void main(){ vDir = position; vec4 p = projectionMatrix * mat4(mat3(modelViewMatrix)) * vec4(position, 1.0); gl_Position = p.xyww; }',
      fragmentShader: `${SKY}
        varying vec3 vDir; uniform sampler2D uNoise; uniform float uCover, uTime, uEnv; uniform vec3 uLight, uDark, uGround;
        float cloud(vec2 p){
          vec2 w = texture2D(uNoise, p * 0.021 + uTime * 0.00008).gb - 0.5;
          p += w * 1.6;
          float n = texture2D(uNoise, p * 0.05 + uTime * 0.00025).r * 0.56 + texture2D(uNoise, p * 0.13 - uTime * 0.0002).g * 0.27 + texture2D(uNoise, p * 0.37).b * 0.13 + texture2D(uNoise, p * 0.9).b * 0.05;
          return n;
        }
        void main(){
          vec3 d = normalize(vDir);
          vec3 c = skyGradient(d);
          if (d.y > 0.004) {
            vec2 p = d.xz / (d.y + 0.09) * 1.35;
            float n = cloud(p), edge = 0.64 - uCover * 0.32;
            float a = smoothstep(edge, edge + 0.15, n);
            float toSun = cloud(p + normalize(uSunDir.xz) * 0.22);
            float lit = clamp(0.62 + (n - toSun) * 5.0, 0.0, 1.0);
            float thick = smoothstep(edge + 0.04, edge + 0.3, n);
            vec3 col = mix(uDark, uLight, lit * (1.0 - thick * 0.42));
            float s = max(dot(d, uSunDir), 0.0);
            col += uGlow * pow(s, 9.0) * (1.0 - thick) * 0.55;
            col = mix(col, uHorizon, exp(-d.y * 7.0) * 0.7);
            // Thin high cirrus behind the main layer.
            float ci = texture2D(uNoise, vec2(p.x * 0.028 + p.y * 0.012, p.y * 0.11) + 0.3).r;
            c = mix(c, uLight, smoothstep(0.55, 0.85, ci) * 0.22 * smoothstep(0.05, 0.35, d.y));
            c = mix(c, col, a * smoothstep(0.012, 0.12, d.y) * 0.94);
          }
          float s = dot(d, uSunDir);
          if (uEnv < 0.5) c += uGlow * (smoothstep(0.99985, 0.99994, s) * 26.0 + pow(max(s, 0.0), 1400.0) * 2.2);
          if (uEnv > 0.5) c = mix(c, uGround * (0.35 + 0.65 * max(uSunDir.y, 0.0)), smoothstep(0.02, -0.12, d.y));
          gl_FragColor = vec4(c, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    this.frustumCulled = false; this.renderOrder = -100;
  }
  setup(d: OutdoorDef) {
    const u = this.material.uniforms, s = d.sun, c = Math.cos(s.elevation);
    air.uZenith.value.set(d.sky.zenith); air.uHorizon.value.set(d.sky.horizon); air.uGlow.value.set(d.sky.glow);
    air.uSunDir.value.set(Math.cos(s.azimuth) * c, Math.sin(s.elevation), Math.sin(s.azimuth) * c).normalize();
    u.uCover.value = d.sky.clouds; u.uLight.value.set(d.sky.cloudLight); u.uDark.value.set(d.sky.cloudDark); u.uGround.value.set(d.sky.ground);
  }
  /** For weak graphics chips: the clouds are painted once on the inside of a cube, which then costs one texture read per pixel. */
  bake(renderer: THREE.WebGLRenderer) {
    const cube = new THREE.WebGLCubeRenderTarget(512, { type: THREE.HalfFloatType }), s = new THREE.Scene(), parent = this.parent, old = this.material;
    s.add(this); new THREE.CubeCamera(0.1, 10, cube).update(renderer, s); s.remove(this); parent?.add(this); old.dispose();
    this.material = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { ...old.uniforms, tSky: { value: cube.texture } }, vertexShader: old.vertexShader,
      fragmentShader: 'varying vec3 vDir; uniform samplerCube tSky; void main(){ gl_FragColor = vec4(textureCube(tSky, vec3(-vDir.x, vDir.yz)).rgb, 1.0);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}',
    });
    this.material.addEventListener('dispose', () => cube.dispose());
    this.renderOrder = 100; // after the land, so that hidden sky is never drawn
  }
  /** Image-based light rendered from this very sky, without the sun disc (the directional light adds it). */
  environment(renderer: THREE.WebGLRenderer) {
    const pm = new THREE.PMREMGenerator(renderer), s = new THREE.Scene(), parent = this.parent;
    s.add(this); this.material.uniforms.uEnv.value = 1;
    const rt = pm.fromScene(s, 0, 0.1, 10);
    this.material.uniforms.uEnv.value = 0; s.remove(this); parent?.add(this); pm.dispose();
    return rt;
  }
}
