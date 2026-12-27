// Fotografa il mondo 3D: node tools/dev/scatta.mjs <cartella> <LxA> "s=costa&k=bike&v=fianco&d=300" ...  (serve `npm run dev`)
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const [dir, size, ...shots] = process.argv.slice(2), [width, height] = size.split('x').map(Number);
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }), p = await b.newPage({ viewport: { width, height } });
const seen = new Set(); p.on('console', (m) => { const x = m.text().replace(/0x\w+/, '').slice(0, 700); if (['error', 'warning'].includes(m.type()) && !/Performance|parallel_shader/.test(x) && !seen.has(x)) { seen.add(x); console.log(m.type(), x); } }); p.on('pageerror', (e) => console.log('ERR', e.stack.slice(0, 600)));
for (const [i, q] of shots.entries()) {
  const t = Date.now(); await p.goto(`http://localhost:5173/tools/dev/mondo.html?${q}`); await p.evaluate(() => window.ready);
  const st = await p.evaluate((o) => { for (let j = 0; j < 24; j++) { const r = window.w.composer.render; if (j < 23) window.w.composer.render = () => {}; window.w.frame(0.1, { speedKmh: o.sp, cadence: o.cad, effort: 0.75 }); window.w.composer.render = r; } return window.w.stats; }, { sp: Number(new URLSearchParams(q).get('sp') ?? 27), cad: Number(new URLSearchParams(q).get('cad') ?? 84) });
  await p.screenshot({ path: `${dir}/${i}.jpg`, quality: 88, type: 'jpeg' }); console.log(q, Date.now() - t, 'ms', JSON.stringify(st));
}
await b.close();
