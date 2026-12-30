// Misura il ritardo tra un tasto del telecomando e lo schermo aggiornato: node tools/dev/reattivita.mjs [url] [rallentamento della CPU] (serve `npm run preview`)
// La grafica qui è calcolata dal processore, quindi i numeri servono solo a confrontare due versioni.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const url = process.argv[2] ?? 'http://localhost:4173/?tv=1', slow = Number(process.argv[3] ?? 4);
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] }), c = await b.newContext({ viewport: { width: 1600, height: 900 }, serviceWorkers: 'block' }), p = await c.newPage();
await p.addInitScript(() => { window.lag = []; addEventListener('keydown', (e) => { const t = e.timeStamp; requestAnimationFrame(() => { const m = new MessageChannel(); m.port1.onmessage = () => window.lag.push(performance.now() - t); m.port2.postMessage(0); }); }, true); });
const cdp = await c.newCDPSession(p), rate = (r) => cdp.send('Emulation.setCPUThrottlingRate', { rate: r });
const keys = async (name, list) => { await p.evaluate(() => { window.lag = []; }); const t0 = Date.now(); for (const k of list) { await p.keyboard.press(k); await p.waitForTimeout(120); } await p.waitForFunction((n) => window.lag.length >= n, list.length, { timeout: 25000 }).catch(() => {}); const l = (await p.evaluate(() => window.lag)).sort((a, b) => a - b); console.log(name.padEnd(14), 'mediano', Math.round(l[l.length >> 1]), 'ms, massimo', Math.round(l.at(-1)), 'ms, tasti', l.length, 'in', Date.now() - t0, 'ms'); };
await p.goto(url); await rate(slow); await p.waitForTimeout(6000);
await keys('menu', ['ArrowRight', 'ArrowDown', 'ArrowDown', 'ArrowUp', 'ArrowRight', 'ArrowLeft']);
p.on('console', (m) => m.type() === 'error' && console.log(m.text().slice(0, 600))); const click = (n) => p.getByRole('button', { name: n }).first().dispatchEvent('click', {}, { timeout: 15000 });
let t = Date.now(); await click('Inizia'); await click('Prova senza attrezzo'); await p.waitForSelector('.stage[data-ready]', { timeout: 40000, state: 'attached' }).catch(() => console.log('scena non pronta')); console.log('scena pronta dopo', Date.now() - t, 'ms'); await p.waitForTimeout(4000);
await keys('allenamento', ['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp', 'ArrowRight', 'ArrowLeft']);
if (process.argv[4]) { await rate(1); await p.screenshot({ path: process.argv[4], type: 'jpeg', quality: 85, timeout: 40000 }); }
await b.close();
