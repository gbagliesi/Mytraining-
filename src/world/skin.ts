import * as THREE from 'three';

const NOISE = /* glsl */ `
varying vec3 vRest;
float hash3(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float vnoise(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash3(i), hash3(i + vec3(1,0,0)), f.x), mix(hash3(i + vec3(0,1,0)), hash3(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash3(i + vec3(0,0,1)), hash3(i + vec3(1,0,1)), f.x), mix(hash3(i + vec3(0,1,1)), hash3(i + vec3(1,1,1)), f.x), f.y), f.z);
}
/** Bends the normal along a height given in metres. */
vec3 relief(vec3 n, float h) {
  vec3 dx = dFdx(vViewPosition), dy = dFdy(vViewPosition), a = cross(dy, n), b = cross(n, dx); float det = dot(dx, a);
  vec3 g = sign(det) * (dFdx(h) * a + dFdy(h) * b); return normalize(abs(det) * n + g);
}`;
const NEAR = 'float px = length(fwidth(vRest));';

/**
 * What separates a person from a mannequin up close: light that bleeds red through the skin at the edge of a shadow,
 * pores and uneven colour, folds and weave in the cloth. `metres` turns the mesh's own units into metres.
 */
export function lifelike(m: THREE.MeshStandardMaterial, metres: number) {
  const skin = m.name === 'Skin', cloth = /Outfit|shorts fabric|Singlet rib/.test(m.name), hair = m.name === 'Hair'; if (!skin && !cloth && !hair) return;
  const prev = m.onBeforeCompile;
  m.customProgramCacheKey = () => `persona-${skin ? 'pelle' : cloth ? 'tessuto' : 'capelli'}`;
  m.onBeforeCompile = (s, r) => {
    prev.call(m, s, r); s.uniforms.uMetres = { value: metres };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vRest; uniform float uMetres;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = position * uMetres;');
    let f = s.fragmentShader.replace('#include <common>', `#include <common>\n`).replace('#include <clipping_planes_pars_fragment>', `#include <clipping_planes_pars_fragment>\n${NOISE}`);
    if (skin) {
      f = f.replace('#include <map_fragment>', '#include <map_fragment>\n{ float b = vnoise(vRest * 26.0) * 0.6 + vnoise(vRest * 70.0) * 0.4; diffuseColor.rgb *= mix(vec3(1.05, 1.04, 1.03), vec3(0.98, 0.84, 0.79), smoothstep(0.3, 0.85, b)); }')
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor * (0.50 + 0.28 * vnoise(vRest * 180.0)), 0.36, 0.85);')
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n{ ${NEAR} float k = 1.0 - smoothstep(0.0006, 0.0022, px); if (k > 0.0) normal = normalize(mix(normal, relief(normal, (vnoise(vRest * 900.0) + vnoise(vRest * 420.0)) * 0.00016), k)); }`)
        // Each colour wraps around the body by a different amount: red travels furthest under the skin.
        .replace('#include <lights_physical_pars_fragment>', THREE.ShaderChunk.lights_physical_pars_fragment.replace('reflectedLight.directDiffuse += irradiance * diffuseBRDF * ( 1.0 - F );',
          'vec3 wrapBy = vec3(0.32, 0.11, 0.05); vec3 bled = clamp((vec3(dot(geometryNormal, directLight.direction)) + wrapBy) / ((1.0 + wrapBy) * (1.0 + wrapBy)), 0.0, 1.0);\n\treflectedLight.directDiffuse += bled * directLight.color * diffuseBRDF * ( 1.0 - F );'));
    } else if (cloth) {
      f = f.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n{ ${NEAR} float fold = vnoise(vec3(vRest.xz * 13.0, vRest.y * 26.0)) + 0.5 * vnoise(vRest * vec3(34.0, 60.0, 34.0)); float k = 1.0 - smoothstep(0.0008, 0.0025, px); float weave = sin(vRest.x * 2600.0 + vRest.y * 2600.0) * sin(vRest.y * 2600.0 - vRest.z * 2600.0); normal = relief(normal, fold * 0.0052 + weave * 0.00009 * k); }`)
        .replace('#include <opaque_fragment>', 'outgoingLight += diffuseColor.rgb * pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 3.0) * (reflectedLight.indirectDiffuse + reflectedLight.directDiffuse) * 0.9;\n#include <opaque_fragment>');
    } else {
      f = f.replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb *= 0.72 + 0.6 * vnoise(vec3(vMapUv.x * 520.0, vMapUv.y * 9.0, 0.0));').replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = 0.46 + 0.3 * vnoise(vec3(vMapUv.x * 520.0, vMapUv.y * 9.0, 3.0));');
    }
    s.fragmentShader = f;
  };
}
