// Esporta l'istruttore sulla sua macchina, fotogramma per fotogramma, per calcolarlo con Blender (istruttore.py). Serve `npm run dev`.
//   node tools/filmati/posa.mjs <giulia|marco|atleta_f|atleta_m> <bike|elliptical|treadmill|rower> <cartella> [strada]
//   Con `strada` esporta chi pedala o corre all'aperto, con la bici da strada, per metterlo dentro i filmati.
// Scrive posa.json (maglie, materiali) e posa.bin (indici, uv e 24 pose che si chiudono su sé stesse).
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const [coach, kind, dir, where] = process.argv.slice(2), road = where === 'strada', athlete = coach.startsWith('atleta'), N = 24, BLEND = 5;
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }), p = await b.newPage({ viewport: { width: 320, height: 200 } }); p.on('pageerror', (e) => console.log(e.message));
await p.goto(`http://localhost:${process.env.PORTA ?? 5173}/tools/dev/mondo.html?s=${road ? 'costa' : 'studio'}&k=${kind}&${athlete ? 'a' : 'c'}=${coach}&d=300&v=istruttore`); await p.evaluate(() => window.ready);
const r = await p.evaluate(async ({ kind, N, BLEND, road, athlete }) => {
  const { RHYTHM } = await import('/src/world/filmati.ts'), w = window.w, rhythm = RHYTHM[kind], perTurn = kind === 'elliptical' || kind === 'treadmill' ? 120 : 60, dt = perTurn / rhythm / N, s = { speedKmh: 9.5, cadence: rhythm / 0.985, effort: 0.7 };
  w.speed = s.speedKmh; w.cadence = s.cadence; w.effort = 0.7; const who = athlete ? w.me : w.coach; (athlete ? w.coach : w.me).root.visible = false; w.adapt = () => {}; w.composer.render = () => {}; w.renderer.render = () => {};
  const steps = Math.ceil(4 / dt / N) * N; for (let i = 0; i < steps; i++) w.frame(dt, s);
  const root = who.root, home = root.matrixWorld.clone(), V = w.camera.position.clone().constructor, v = new V(), meshes = [];
  root.traverse((o) => { if (o.isMesh && o.visible && !o.isInstancedMesh) { let q = o, ok = true; while (q) { ok = ok && q.visible; q = q.parent; } if (ok) meshes.push(o); } });
  const info = [], stat = [], parts = [], push = (a) => { parts.push(new Uint8Array(a.buffer, a.byteOffset, a.byteLength)); };
  for (const m of meshes) {
    const g = m.geometry, n = g.attributes.position.count, idx = g.index ? Uint32Array.from(g.index.array) : Uint32Array.from({ length: n }, (_, i) => i), uv = new Float32Array(n * 2), at = g.attributes.uv, t = m.material, c = g.attributes.color;
    if (at) for (let i = 0; i < n; i++) { v.set(at.getX(i), at.getY(i), 0); uv[2 * i] = v.x; uv[2 * i + 1] = v.y; }
    const col = c ? Float32Array.from({ length: n }, (_, i) => c.getX(i)) : undefined;
    info.push({ skinned: !!m.isSkinnedMesh, name: m.name, verts: n, index: idx.length, uv: !!at, col: !!c, material: { name: t.name, color: t.color?.toArray(), roughness: t.roughness, metalness: t.metalness, clearcoat: t.clearcoat, map: t.map?.name ?? null, mapped: !!t.map, normalMap: t.normalMap?.name ?? null, emissive: t.emissive?.toArray().map((x) => x * t.emissiveIntensity), side: t.side, opacity: t.opacity, alphaTest: t.alphaTest } });
    push(idx); push(uv); if (col) push(col);
  }
  const poses = []; let same = [];
  for (let f = 0; f < N + BLEND; f++) {
    w.glance = 5; w.frame(dt, s); w.scene.updateMatrixWorld(true); if (road) home.copy(root.matrixWorld).invert(); else home.identity();
    poses.push(meshes.map((m) => {
      const n = m.geometry.attributes.position.count, a = new Float32Array(n * 3), d = m.morphTargetDictionary; if (d) { m.morphTargetInfluences[d.mouthSmile] = 0.3; m.morphTargetInfluences[d.jawOpen] = 0.04; m.morphTargetInfluences[d.eyeBlinkLeft] = m.morphTargetInfluences[d.eyeBlinkRight] = 0; }
      for (let i = 0; i < n; i++) { if (m.isSkinnedMesh || m.morphTargetInfluences) m.getVertexPosition(i, v); else v.fromBufferAttribute(m.geometry.attributes.position, i); v.applyMatrix4(m.matrixWorld).applyMatrix4(home); a[3 * i] = v.x; a[3 * i + 1] = v.y; a[3 * i + 2] = v.z; }
      return a;
    }));
  }
  // The turn closes on itself: the last poses drift towards those that came one turn earlier.
  // A flywheel turns more than the pedals: half way between two angles it would look smaller, so it keeps its own pace.
  const spins = poses[0].map((a, i) => a.some((v, j) => Math.abs(v - poses[N][i][j]) > 0.03));
  for (let k = 0; k < BLEND; k++) { const q = (k + 1) / (BLEND + 1); poses[k].forEach((a, i) => { const z = poses[N + k][i]; if (!meshes[i].isSkinnedMesh && spins[i]) return; for (let j = 0; j < a.length; j++) a[j] = z[j] + (a[j] - z[j]) * q; }); }
  for (let f = 0; f < N; f++) for (const a of poses[f]) push(a);
  let bin = ''; for (const u of parts) for (let i = 0; i < u.length; i += 32768) bin += String.fromCharCode(...u.subarray(i, i + 32768));
  return { info, bin: btoa(bin), camera: w.camera.position.toArray(), jump: Math.max(...poses[0].map((a, i) => { let q = 0; for (let j = 0; j < a.length; j++) q = Math.max(q, Math.abs(a[j] - poses[N][i][j])); return q; })) };
}, { kind, N, BLEND, road, athlete });
await b.close(); mkdirSync(dir, { recursive: true }); writeFileSync(`${dir}/posa.bin`, Buffer.from(r.bin, 'base64')); writeFileSync(`${dir}/posa.json`, JSON.stringify({ frames: N, coach, kind, road, meshes: r.info }));
console.log(coach, kind, r.info.length, 'maglie, salto di chiusura', r.jump.toFixed(4), 'camera', r.camera.map((x) => x.toFixed(2)).join());
