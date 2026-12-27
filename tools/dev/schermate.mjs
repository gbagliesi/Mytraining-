// Fotografa l'interfaccia: node tools/dev/schermate.mjs <cartella> <LxA> [url] passo passo …  (serve `npm run dev` o `npm run preview`)
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const [dir, size, url, ...steps] = process.argv.slice(2), [width, height] = size.split('x').map(Number);
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] }), p = await b.newPage({ viewport: { width, height }, hasTouch: width < 1300 });
const seen = new Set(); p.on('console', (m) => { const x = m.text().replace(/0x\w+/, '').slice(0, 400); if (['error', 'warning'].includes(m.type()) && !/Performance|parallel_shader/.test(x) && !seen.has(x)) { seen.add(x); console.log(m.type(), x); } }); p.on('pageerror', (e) => console.log('ERR', e.stack.slice(0, 500)));
await p.goto(url); let n = 0;
// Passi: click:testo  foto:nome  attendi:ms  js:codice  tasto:nome  file:pulsante=percorso,percorso  pronto
for (const s of steps) {
  const [k, ...r] = s.split(':'), v = r.join(':');
  try {
    if (k === 'click') await p.getByRole('button', { name: v }).or(p.getByRole('radio', { name: v })).first().dispatchEvent('click', {}, { timeout: 8000 });
    else if (k === 'file') { const [name, list] = v.split('='), [fc] = await Promise.all([p.waitForEvent('filechooser', { timeout: 8000 }), p.getByRole('button', { name }).first().click()]); await fc.setFiles(list.split(',')); }
    else if (k === 'foto') await p.screenshot({ path: `${dir}/${v || n++}.jpg`, type: 'jpeg', quality: 88, timeout: 60000 });
    else if (k === 'attendi') await p.waitForTimeout(Number(v)); else if (k === 'js') console.log(await p.evaluate(v)); else if (k === 'tasto') await p.keyboard.press(v);
    else if (k === 'sparisce') await p.waitForSelector(v, { timeout: 40000, state: 'detached' });
    else if (k === 'pronto') await p.waitForSelector('.stage[data-ready]', { timeout: 60000, state: 'attached' });
  } catch (e) { console.log('PASSO', s, e.message.slice(0, 300)); }
}
await b.close();
