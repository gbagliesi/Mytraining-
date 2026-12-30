// Filma le scene per i televisori, che riproducono un video molto meglio di quanto calcolino il 3D. Serve `npm run dev`.
//   strada:     node tools/assets/filma.mjs strada <costa|alpi> [secondi=60] [metro di partenza=300]        
//     Con LEGGERO=1 usa la grafica ridotta in 1280x720 (circa un secondo a immagine); senza, quella alta in Full HD (sei secondi).
//     Usa un solo processore: con PARTE=0/4, PARTE=1/4 e così via si lancia in più copie insieme; se il video manca, si rilancia senza PARTE.
//   tracce:     node tools/assets/filma.mjs tracce <costa|alpi>   (dove cadono avatar e istruttore nel filmato della strada, senza calcolare immagini)
//   istruttore: node tools/assets/filma.mjs istruttore <giulia|marco> <bike|elliptical|treadmill|rower>
// La strada finisce sfumando nel suo inizio; l'istruttore compie un numero intero di cicli. Le velocità sono in src/world/filmati.ts.
// Dalla 0.3.0 l'istruttore dell'app lo calcola Blender: tools/filmati/istruttori.sh.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const [what, a, x, y] = process.argv.slice(2), dir = process.env.CARTELLA ?? 'public/filmati', trace = what === 'tracce', road = what === 'strada' || trace, light = road && (trace || !!process.env.LEGGERO), FPS = road ? 24 : 30, W = light ? 1280 : road ? 1920 : 800, H = light ? 720 : road ? 1080 : 500, kind = road ? 'bike' : x, coach = road ? 'giulia' : a, scene = road ? a : 'studio';
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }), p = await b.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 }); p.on('pageerror', (e) => console.log(e.message));
await p.goto(`http://localhost:${process.env.PORTA ?? 5173}/tools/dev/mondo.html?s=${scene}&k=${kind}&c=${coach}&d=${road ? y ?? 300 : 0}&v=istruttore${light ? '&q=auto&tv=1' : ''}`); await p.evaluate(() => window.ready);
const { ROAD_KMH, RHYTHM } = await p.evaluate(async () => { const m = await import('/src/world/filmati.ts'); return { ROAD_KMH: m.ROAD_KMH, RHYTHM: m.RHYTHM }; });
// The instructor's cadence is 0.985 of the athlete's; an elliptical counts two steps a turn, a runner two steps a stride.
const perTurn = kind === 'elliptical' || kind === 'treadmill' ? 120 : 60, rhythm = RHYTHM[kind], turns = kind === 'rower' ? 2 : 4, n = road ? Math.round(Number(x ?? 60) * FPS) : Math.round((turns * perTurn / rhythm) * FPS), fade = road ? FPS : 8;
await p.evaluate(({ road, light, kmh, cadence, W, H }) => {
  const w = window.w; window.s = { speedKmh: kmh, cadence, effort: 0.7 }; w.speed = kmh; w.cadence = cadence; w.effort = 0.7;
  if (road) {
    if (light) { w.due = () => true; w.renderer.setPixelRatio(1); w.renderer.setSize(W, H, false); } else w.adapt = () => {}; w.me.root.visible = w.coach.root.visible = false;
    const place = w.place.bind(w), c = w.camera; let dir;
    w.place = (dt) => { place(dt); const q = w.me.root.position, h = w.route.heading(w.distance + 9); dir = dir === undefined ? h : dir + Math.atan2(Math.sin(h - dir), Math.cos(h - dir)) * 0.08; c.position.set(q.x, q.y + 1.95, q.z); c.fov = 50; c.updateProjectionMatrix(); c.lookAt(q.x + Math.sin(dir) * 20, q.y + 1.95 - 3.1 + Math.sin(w.route.pitch(w.distance + 12)) * 12, q.z + Math.cos(dir) * 20); };
  }
  if (!road) w.me.root.visible = false;
  const full = (window.s.full = !light), r = full ? w.composer.render : w.renderer.render; if (full) w.composer.render = () => {}; else w.renderer.render = () => {};
  for (let i = 0; i < 60; i++) w.frame(1 / 30, window.s); if (full) w.composer.render = r; else w.renderer.render = r;
}, { road, light, kmh: road ? ROAD_KMH : 20, cadence: road ? 60 : rhythm / 0.985, W, H });
if (trace) {
  const spots = await p.evaluate(({ n, FPS }) => {
    const w = window.w, V = w.camera.position.constructor, rows = [], far = [6.8, 9.8], half = Math.tan(25 * Math.PI / 180); let turn = 0; w.renderer.render = () => {};
    for (let i = 0; i <= n; i++) {
      w.frame(1 / FPS, window.s); if (i < FPS || i % (FPS / 2)) continue; w.camera.updateMatrixWorld(); const row = [], c = w.camera.matrixWorld.elements;
      for (const [d, s] of [[far[0], 1.45], [far[1], -0.35]]) { const q = new V(); w.route.at(w.distance + d, s, q); q.sub(w.camera.position); const x = q.x * c[0] + q.y * c[1] + q.z * c[2], y = q.x * c[4] + q.y * c[5] + q.z * c[6], z = -(q.x * c[8] + q.y * c[9] + q.z * c[10]); row.push(+(0.5 + x / z / half / 2 * 9 / 16).toFixed(4), +(0.5 - y / z / half / 2).toFixed(4)); }
      rows.push(row); const h = w.route.heading(w.distance); turn = Math.atan2(w.sun.position.x - w.sun.target.position.x, w.sun.position.z - w.sun.target.position.z) - h;
    }
    return { focal: +(9 / 16 / half / 2).toFixed(4), far, every: 0.5, spots: rows, sole: Math.round(turn * 180 / Math.PI) };
  }, { n, FPS });
  const { sole, ...rest } = spots; writeFileSync(`${dir}/${scene}.json`, JSON.stringify(rest)); console.log(scene, rest.spots.length, rest.spots[0], rest.spots.at(-1), 'sole a sinistra di', sole, 'gradi'); await b.close(); process.exit(0);
}
const out = `${dir}/${road ? scene : `${coach}-${kind}`}.mp4`, chain = `[0:v]split=3[a][b][c];[a]trim=start_frame=${fade}:end_frame=${n},setpts=PTS-STARTPTS[m];[b]trim=start_frame=${n}:end_frame=${n + fade},setpts=PTS-STARTPTS[t];[c]trim=start_frame=0:end_frame=${fade},setpts=PTS-STARTPTS[h];[t][h]xfade=transition=fade:duration=${fade / FPS}:offset=0[x];[m][x]concat=n=2:v=1[v]`;
// Le immagini restano in una cartella temporanea: se il lavoro si interrompe, rilanciandolo riprende da dove era.
const tmp = `${tmpdir()}/filma-${road ? scene + (light ? '' : '-alta') : `${coach}-${kind}`}`, name = (i) => `${tmp}/${String(i).padStart(5, '0')}.jpg`; mkdirSync(tmp, { recursive: true }); mkdirSync(dir, { recursive: true });
const [part, parts] = (process.env.PARTE ?? '0/1').split('/').map(Number), t0 = Date.now(); let made = 0;
for (let i = 0; i < n + fade; i++) {
  const skip = i % parts !== part || existsSync(name(i)), s = await p.evaluate(({ f, skip }) => {
    const w = window.w, o = window.s.full ? w.composer : w.renderer, r = o.render; if (skip) o.render = () => {};
    w.frame(1 / f, window.s); if (skip) { o.render = r; return ''; } return w.canvas.toDataURL('image/jpeg', 0.95);
  }, { f: FPS, skip });
  if (!skip) { writeFileSync(`${name(i)}.x`, Buffer.from(s.split(',')[1], 'base64')); renameSync(`${name(i)}.x`, name(i)); if (++made % 100 === 0) console.log(out, i + 1, 'di', n + fade, Math.round((Date.now() - t0) / made), 'ms a immagine'); }
}
await b.close();
for (let i = 0; i < n + fade; i++) if (!existsSync(name(i))) { console.log('parte', part, 'pronta: il video lo monta chi finisce per ultimo'); process.exit(0); }
await new Promise((r) => spawn('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(FPS), '-i', `${tmp}/%05d.jpg`, '-filter_complex', chain, '-map', '[v]', '-c:v', 'libx264', '-preset', 'slow', '-crf', road ? '24' : '22', '-maxrate', light || !road ? '3500k' : '5000k', '-bufsize', '10000k', '-pix_fmt', 'yuv420p', '-profile:v', 'main', '-level', '4.0', '-g', '48', '-movflags', '+faststart', out], { stdio: 'inherit' }).on('close', r));
console.log(out, 'fatto', n, 'immagini,', Math.round((Date.now() - t0) / 1000), 's');
