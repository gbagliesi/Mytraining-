// Registra le frasi degli istruttori con Kokoro-82M (Apache 2.0): node tools/assets/voce.mjs <python con kokoro-onnx e soundfile> <cartella del modello>
// Rifà solo le frasi nuove e cancella quelle che non servono più. Il testo viene da script() in src/coach/coach.ts.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'vite';
const [python, model] = process.argv.slice(2), root = new URL('../../', import.meta.url).pathname;
const vite = await createServer({ root, server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' });
const { script } = await vite.ssrLoadModule('/src/coach/coach.ts'), { WORKOUTS, PROFILES } = await vite.ssrLoadModule('/src/core/workouts.ts'); await vite.close();
const all = {}, jobs = [];
for (const [id, name, voice, speed] of [['giulia', 'Giulia', 'if_sara', 1], ['marco', 'Marco', 'im_nicola', 1.04]]) {
  const dir = `${root}public/voci/${id}`; mkdirSync(dir, { recursive: true }); all[id] = {};
  for (const text of script(name, [...WORKOUTS, ...PROFILES])) { const file = `${createHash('sha1').update(`${voice}${speed}${text}`).digest('hex').slice(0, 10)}.mp3`; all[id][text] = file; if (!existsSync(`${dir}/${file}`)) jobs.push({ text, voice, speed, out: `${dir}/${file}` }); }
  const keep = new Set(Object.values(all[id])); for (const f of readdirSync(dir)) if (!keep.has(f)) rmSync(`${dir}/${f}`);
}
writeFileSync(`${root}src/coach/voci.json`, `${JSON.stringify(all, null, 1)}\n`); console.log(`${jobs.length} frasi da registrare`);
if (jobs.length) { const r = spawnSync(python, [`${root}tools/assets/voce.py`, model], { input: JSON.stringify(jobs), stdio: ['pipe', 'inherit', 'inherit'] }); process.exit(r.status ?? 1); }
