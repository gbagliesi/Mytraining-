import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { Textures } from './assets';
import { air, breathe } from './atmosphere';
import { compact } from './compact';

/** Indoor studio: the instructor on a low stage in front of a wide light wall, the athlete facing them. */
export class Studio {
  readonly group = new THREE.Group();
  readonly environment: THREE.Texture;
  private wall: THREE.ShaderMaterial; private room: THREE.WebGLRenderTarget;
  constructor(renderer: THREE.WebGLRenderer, t: Textures) {
    const pm = new THREE.PMREMGenerator(renderer), room = new RoomEnvironment(); this.room = pm.fromScene(room, 0.04); this.environment = this.room.texture; room.dispose(); pm.dispose();
    const g = this.group, std = (p: THREE.MeshStandardMaterialParameters) => breathe(new THREE.MeshStandardMaterial(p)) as THREE.MeshStandardMaterial;
    const add = (geo: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0) => { const q = new THREE.Mesh(geo, m); q.position.set(x, y, z); q.receiveShadow = true; g.add(q); return q; };
    // Oak planks drawn in the shader: long boards, staggered joints, a satin finish.
    const floor = std({ color: 0x7a573a, roughness: 0.4, envMapIntensity: 0.6 }); const airHook = floor.onBeforeCompile; floor.customProgramCacheKey = () => 'parquet';
    floor.onBeforeCompile = (s, r) => {
      airHook.call(floor, s, r); Object.assign(s.uniforms, { tNoise: { value: t.noise } });
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = position;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vW; uniform sampler2D tNoise; float gB;').replace('#include <map_fragment>', `
        vec2 p = vec2(vW.x / 0.16, vW.z / 2.1); float row = floor(p.x); p.y += fract(sin(row * 12.9898) * 43758.5); float id = fract(sin(dot(vec2(row, floor(p.y)), vec2(12.99, 78.23))) * 43758.5);
        float grain = texture2D(tNoise, vec2(vW.x * 1.7 + id * 3.0, vW.z * 0.09 + id)).r * 0.6 + texture2D(tNoise, vec2(vW.x * 6.0, vW.z * 0.22 + id)).g * 0.4;
        vec2 f = fract(p); float aa = fwidth(p.x); float joint = smoothstep(0.0, 0.03 + aa, min(f.x, 1.0 - f.x)) * smoothstep(0.0, 0.004 + fwidth(p.y), min(f.y, 1.0 - f.y));
        gB = joint; diffuseColor.rgb *= (0.62 + 0.75 * grain) * (0.8 + 0.4 * id) * mix(0.35, 1.0, joint);`)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(0.8, 0.30 + 0.25 * texture2D(tNoise, vW.xz * 0.6).b, gB);');
    };
    add(new THREE.PlaneGeometry(18, 18).rotateX(-Math.PI / 2), floor);
    const conc = t.concrete.clone(); conc.repeat.set(3, 1.1); conc.needsUpdate = true; conc.userData = { own: true };
    const wallM = std({ map: conc, color: 0x8b8a88, roughness: 0.92 }), dark = std({ color: 0x1b1d20, roughness: 0.8 });
    add(new THREE.PlaneGeometry(18, 4.6), wallM, 0, 2.3, -4.6); add(new THREE.PlaneGeometry(18, 4.6).rotateY(Math.PI / 2), wallM, -7, 2.3, 0); add(new THREE.PlaneGeometry(18, 4.6).rotateY(-Math.PI / 2), wallM, 7, 2.3, 0); add(new THREE.PlaneGeometry(18, 4.6).rotateY(Math.PI), wallM, 0, 2.3, 8);
    add(new THREE.PlaneGeometry(18, 18).rotateX(Math.PI / 2), dark, 0, 4.4, 0);
    const stage = add(new THREE.CylinderGeometry(2.1, 2.1, 0.14, 96), std({ color: 0x23262a, roughness: 0.5 }), 0, 0.07, 0); stage.castShadow = true;
    const glow = (c: number, k: number) => new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), fog: false });
    add(new THREE.TorusGeometry(2.1, 0.012, 8, 128).rotateX(Math.PI / 2), glow(0xff5a36, 3.2), 0, 0.03, 0);
    // Light wall: a layered dusk that drifts as you cover distance.
    this.wall = new THREE.ShaderMaterial({
      fog: false, uniforms: { uTime: air.uTime, uTravel: { value: 0 }, uEffort: { value: 0.5 }, tNoise: { value: t.noise } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `varying vec2 vUv; uniform float uTime, uTravel, uEffort; uniform sampler2D tNoise;
        float ridge(float x, float s){ return texture2D(tNoise, vec2(x * 0.11 + s, s * 1.7)).r * 0.62 + texture2D(tNoise, vec2(x * 0.43 + s, s * 2.9)).g * 0.27 + texture2D(tNoise, vec2(x * 1.7, s)).b * 0.07; }
        void main(){ vec2 u = vUv; float x = u.x * 2.6; vec2 sun = vec2(1.62, 0.52 );
          vec3 c = mix(vec3(1.0, 0.42, 0.18), vec3(0.10, 0.17, 0.34), smoothstep(0.15, 0.95, u.y)); c = mix(c, vec3(0.90, 0.32, 0.24), exp(-pow((u.y - 0.42) * 5.0, 2.0)) * 0.5);
          float d = length((vec2(x, u.y) - sun) * vec2(1.0, 1.0)); c += vec3(1.0, 0.62, 0.3) * exp(-d * 5.5) * (0.6 + 0.7 * uEffort); c = mix(c, vec3(2.3, 1.55, 0.95), 1.0 - smoothstep(0.115, 0.12, d));
          for (int i = 0; i < 5; i++) { float f = float(i), h = 0.54 - f * 0.105 + (ridge(x * (0.6 + f * 0.2) + uTravel * 0.0004 * (1.0 + f * f), f * 0.21 + 0.1) - 0.42) * (0.75 - f * 0.08); float m = 1.0 - smoothstep(h, h + 0.004, u.y);
            c = mix(c, mix(vec3(0.72, 0.34, 0.30), vec3(0.035, 0.05, 0.075), pow((f + 0.6) / 4.6, 0.75)) * (1.0 + 0.5 * smoothstep(0.1, 0.6, u.y) * (1.0 - f * 0.2)), m); }
          gl_FragColor = vec4(c * 0.95, 1.0); }`,
    });
    add(new THREE.PlaneGeometry(9.6, 3.5), this.wall, 0, 2.25, -4.42); add(new THREE.BoxGeometry(9.8, 3.7, 0.12), dark, 0, 2.25, -4.5);
    for (const x of [-3.4, 3.4]) add(new THREE.BoxGeometry(0.05, 0.03, 8), glow(0xfff0dc, 5), x, 4.32, 0.4);
    for (const x of [-6.93, 6.93]) add(new THREE.BoxGeometry(0.03, 0.03, 12), glow(0xff7a4e, 2.4), x, 0.12, 1);
    // Kit along the side walls gives the room its scale.
    const rack = std({ color: 0x17191c, roughness: 0.45, metalness: 0.6 }), rub = std({ color: 0x222428, roughness: 0.75 }), red = std({ color: 0xc6452f, roughness: 0.6 }), chrome = std({ color: 0xc9ccd0, roughness: 0.22, metalness: 1 });
    for (const s of [-1, 1]) for (let r = 0; r < 3; r++) {
      const bar = add(new THREE.BoxGeometry(0.42, 0.04, 3.4), rack, s * 6.45, 0.38 + r * 0.42, -1.2); bar.castShadow = true;
      for (let i = 0; i < 10; i++) { const z = -2.7 + i * 0.33, rr = 0.062 + 0.006 * ((i >> 1) + (2 - r)); for (const o of [-0.1, 0.1]) { const w = add(new THREE.CylinderGeometry(rr, rr, 0.09, 6).rotateZ(Math.PI / 2), rub, s * 6.45 + o, 0.41 + r * 0.42 + rr, z); w.castShadow = true; } add(new THREE.CylinderGeometry(0.014, 0.014, 0.2, 10).rotateZ(Math.PI / 2), chrome, s * 6.45, 0.41 + r * 0.42 + rr, z); }
    }
    for (const [i, x] of [[0, -5.9], [1, -5.45], [2, 5.7]] as const) { const b = add(new THREE.SphereGeometry(0.3 - i * 0.02, 40, 28), i === 1 ? red : rub, x, 0.3 - i * 0.02, 2.3 + i * 0.4); b.castShadow = true; }
    compact(g);
  }
  dispose() { this.room.dispose(); }
  update(travel: number, effort: number) { this.wall.uniforms.uTravel.value = travel; this.wall.uniforms.uEffort.value += (effort - this.wall.uniforms.uEffort.value) * 0.02; }
}
