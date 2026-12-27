import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Materials that look the same can share one draw call. Anything with its own shader stays apart. */
function look(m: THREE.Material) {
  const p = m as THREE.MeshPhysicalMaterial; if (!(m instanceof THREE.MeshStandardMaterial) || m.customProgramCacheKey().includes('parquet')) return m.uuid;
  return [m.type, p.color.getHex(), p.roughness, p.metalness, p.clearcoat ?? 0, p.clearcoatRoughness ?? 0, p.side, p.emissive.getHex(), p.emissiveIntensity, p.map?.uuid, p.transparent, p.opacity, p.envMapIntensity].join();
}
/**
 * Joins the parts that never move against each other, to spare the processor hundreds of draw calls. `move` drives the
 * moving parts through their cycle: whatever changes while it does is left alone.
 */
export function compact(root: THREE.Object3D, move?: (phase: number) => void) {
  const meshes: THREE.Mesh[] = []; root.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && !(m as THREE.InstancedMesh).isInstancedMesh && !m.children.length && !Array.isArray(m.material)) meshes.push(m); });
  const at = () => meshes.map((m) => { m.updateMatrix(); return m.matrix.toArray().map((v) => v.toFixed(5)).join() + m.visible; }), first = at(), still = meshes.map(() => true);
  if (move) for (const k of [0.13, 0.29, 0.41, 0.63, 0.87, 1.21, 0]) { move(k); at().forEach((v, i) => { if (v !== first[i]) still[i] = false; }); }
  const sets = new Map<string, THREE.Mesh[]>();
  meshes.forEach((m, i) => { if (!still[i] || !m.visible) return; const k = [m.parent!.uuid, look(m.material as THREE.Material), m.castShadow, m.receiveShadow, m.renderOrder].join('|'); sets.set(k, [...(sets.get(k) ?? []), m]); });
  for (const set of sets.values()) {
    if (set.length < 2) continue;
    const parts = set.map((m) => {
      const g = new THREE.BufferGeometry(), s = m.geometry, n = s.getAttribute('position').count; m.updateMatrix();
      g.setAttribute('position', s.getAttribute('position').clone()); g.setAttribute('normal', s.getAttribute('normal').clone()); g.setAttribute('uv', s.getAttribute('uv')?.clone() ?? new THREE.Float32BufferAttribute(new Float32Array(n * 2), 2));
      g.setIndex(s.index ? s.index.clone() : [...Array(n).keys()]); g.applyMatrix4(m.matrix); return g;
    });
    const all = mergeGeometries(parts); if (!all) continue;
    const one = new THREE.Mesh(all, set[0].material); one.castShadow = set[0].castShadow; one.receiveShadow = set[0].receiveShadow; one.renderOrder = set[0].renderOrder; set[0].parent!.add(one);
    for (const m of set) { m.removeFromParent(); m.geometry.dispose(); if (m.material !== one.material) (m.material as THREE.Material).dispose(); }
  }
}
