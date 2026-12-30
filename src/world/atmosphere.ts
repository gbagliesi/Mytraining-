import * as THREE from 'three';
import type { OutdoorDef } from './scenes';

/** Uniforms shared by the sky, the fog on every material and the water's reflections, so they always agree. */
export const air = {
  uPhoto: { value: null as THREE.Texture | null }, uTurn: { value: 0 },
  uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uTime: { value: 0 }, uFogOn: { value: 0 },
};
/** The photograph covers the sky above the horizon with its sun in the middle, and stores light as c / (1 + c). */
export const SKY = /* glsl */ `
uniform sampler2D uPhoto; uniform vec3 uSunDir; uniform float uTurn;
vec3 skyPhoto(vec3 d, float blur) {
  float turn = (atan(d.z, d.x) - uTurn) * 0.15915494;
  vec3 v = textureLod(uPhoto, vec2(0.5 + turn, clamp(asin(clamp(d.y, 0.0, 1.0)) * 0.63661977, 0.002, 0.998)), blur).rgb;
  return v / max(1.0 - v, 0.08);
}
vec3 skyGradient(vec3 d) { return skyPhoto(d, 5.0); }`;

/** Aerial perspective: every fogged material fades into the sky colour behind it, warmer towards the sun. */
export function installFog(lite = false) {
  const C = THREE.ShaderChunk as Record<string, string>;
  if (C.fog_fragment.includes('fogAmt')) return;
  C.fog_pars_vertex = '#ifdef USE_FOG\n varying vec3 vFogRay;\n#endif';
  C.fog_vertex = '#ifdef USE_FOG\n vFogRay = transpose(mat3(viewMatrix)) * mvPosition.xyz;\n#endif';
  C.fog_pars_fragment = `#ifdef USE_FOG\n uniform vec3 fogColor; varying vec3 vFogRay; uniform float fogDensity; uniform float uFogOn;\n${lite ? 'uniform vec3 uSunDir;' : SKY}\n#endif`;
  C.fog_fragment = `#ifdef USE_FOG
    float fogLen = length(vFogRay);
    vec3 fogDir = vFogRay / max(fogLen, 0.001);
    float fogAmt = 1.0 - exp(-pow(fogDensity * fogLen, 1.35));
    vec3 fogCol = ${lite ? 'fogColor' : 'uFogOn > 0.5 ? skyGradient(vec3(fogDir.x, max(fogDir.y, 0.015), fogDir.z)) : fogColor'};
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
  constructor() {
    super(new THREE.SphereGeometry(1, 48, 32), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { ...air, uGround: { value: new THREE.Color() }, uEnv: { value: 0 } },
      vertexShader: 'varying vec3 vDir; void main(){ vDir = position; vec4 p = projectionMatrix * mat4(mat3(modelViewMatrix)) * vec4(position, 1.0); gl_Position = p.xyww; }',
      fragmentShader: `${SKY}
        varying vec3 vDir; uniform float uEnv; uniform vec3 uGround;
        void main(){
          vec3 d = normalize(vDir), c = skyPhoto(d, 0.0);
          c = mix(c, skyGradient(vec3(d.x, max(d.y, 0.015), d.z)), 1.0 - smoothstep(0.0, 0.05, d.y)); // the far land fades into this same colour
          if (uEnv > 0.5) c = mix(min(c, vec3(3.0)), uGround * (0.35 + 0.65 * max(uSunDir.y, 0.0)), smoothstep(0.02, -0.12, d.y));
          gl_FragColor = vec4(c, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    this.frustumCulled = false; this.renderOrder = 100; // after the land, so that hidden sky is never drawn
  }
  setup(d: OutdoorDef, photo: THREE.Texture) {
    const s = d.sun, c = Math.cos(s.elevation);
    air.uPhoto.value = photo; air.uTurn.value = s.azimuth; air.uSunDir.value.set(Math.cos(s.azimuth) * c, Math.sin(s.elevation), Math.sin(s.azimuth) * c).normalize();
    this.material.uniforms.uGround.value.set(d.soil);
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
