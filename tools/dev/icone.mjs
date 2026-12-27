// Icone e miniature degli scenari: node tools/dev/icone.mjs  (serve `npm run dev`)
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }), svg = readFileSync('public/icone/icona.svg', 'utf8');
const p = await b.newPage();
for (const [f, s, k, flat] of [['180', 180, 1, 1], ['192', 192, 1, 0], ['512', 512, 1, 0], ['512-maschera', 512, 0.78, 1]]) {
  await p.setViewportSize({ width: s, height: s });
  await p.setContent(`<style>body{margin:0;background:${flat ? '#e4482e' : 'transparent'};display:grid;place-items:center;height:100vh}svg{width:${s * k}px}</style>${flat ? svg.replace('rx="112"', '') : svg}`);
  await p.screenshot({ path: `public/icone/${f}.png`, omitBackground: true });
}
// Fire TV: icona con il nome (il televisore non mostra altro) e striscia per Android TV
const mark = '<svg viewBox="70 128 372 250"><path d="M96 352V214l80 96 80-150 80 150 80-96v138" fill="none" stroke="#fff" stroke-width="50" stroke-linejoin="round" stroke-linecap="round"/></svg>', font = 'font:800 78px/1 Archivo Variable,sans-serif;font-stretch:80%;color:#fff';
const face = `@font-face{font-family:"Archivo Variable";src:url(data:font/woff2;base64,${readFileSync('node_modules/@fontsource-variable/archivo/files/archivo-latin-wdth-normal.woff2').toString('base64')}) format("woff2");font-weight:100 900;font-stretch:62% 125%}`;
for (const [f, w, h, style] of [['tv_icon', 512, 512, 'grid-auto-flow:row;gap:44px'], ['banner', 640, 360, 'grid-auto-flow:row;gap:30px']]) {
  await p.setViewportSize({ width: w, height: h });
  await p.setContent(`<style>${face}body{margin:0;height:100vh;background:#e4482e;display:grid;place-content:center;justify-items:center;${style}}svg{width:${w * 0.42}px}b{${font}}</style>${mark}<b>Mytraining</b>`); await p.evaluate(() => document.fonts.ready);
  await p.screenshot({ path: `android/app/src/main/res/drawable-nodpi/${f}.png` });
}
if (process.argv[2] === 'icone') { await b.close(); process.exit(); }
await p.setViewportSize({ width: 960, height: 540 });
for (const [s, q] of [['costa', 'k=bike&d=3300'], ['alpi', 'k=bike&d=900'], ['studio', 'k=bike&v=istruttore']]) {
  await p.goto(`http://localhost:5173/tools/dev/mondo.html?s=${s}&${q}`); await p.evaluate(() => window.ready);
  const url = await p.evaluate(() => { const w = window.w, r = w.composer.render; w.composer.render = () => {}; for (let i = 0; i < 20; i++) w.frame(0.1, { speedKmh: 26, cadence: 80, effort: 0.7 }); w.composer.render = r; w.frame(0.05, { speedKmh: 26, cadence: 80, effort: 0.7 }); return w.canvas.toDataURL('image/webp', 0.84); });
  writeFileSync(`public/scene/${s}.webp`, Buffer.from(url.split(',')[1], 'base64'));
}
await b.close();
