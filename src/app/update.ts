import { registerSW } from 'virtual:pwa-register';
import { isTv } from './tv';

/** What the person sees about a new version: how much of it has arrived (0 to 1), ready to switch to, or lost on the way. */
export type Update = { state: 'scarica'; share: number } | { state: 'pronta'; go(): void } | { state: 'fallita' };
let tell: ((u?: Update) => void) | undefined, now: Update | undefined, worker: ServiceWorkerRegistration | undefined, looked = 0, watched: ServiceWorker | undefined;
const show = (u?: Update) => { now = u; tell?.(u); };

/** Offline copy and updates. A new version waits for the person: it never reloads the page during a workout. */
export function registerApp() {
  if (!('serviceWorker' in navigator)) return;
  // A stick has little memory and storage: no offline copy there (25 MB written while you use the menus), and every start opens the latest version.
  if (isTv) { void navigator.serviceWorker.getRegistrations().then((l) => Promise.all(l.map((r) => r.unregister()))).then(() => caches.keys()).then((l) => Promise.all(l.map((k) => caches.delete(k)))).catch(() => undefined); return; }
  try {
    const go = registerSW({
      onNeedRefresh() { show({ state: 'pronta', go: () => void go(true) }); },
      onRegisteredSW(_, r) { worker = r; looked = Date.now(); if (r) { r.addEventListener('updatefound', () => follow(r)); follow(r); } },
      onRegisterError() { /* no offline copy here: the app still works online */ },
    });
  } catch { /* embedded pages may forbid it */ }
  // An installed app can stay open for days: look again when the person comes back to it.
  document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - looked > 600_000) { looked = Date.now(); worker?.update().catch(() => undefined); } });
}

/** The files a version is made of, as their addresses in the offline copy, read from its own list. */
export const filesOf = (source: string) => [...source.matchAll(/\{url:"([^"]+)",revision:(?:"([^"]+)"|null)\}/g)].map(([, url, rev]) => (rev ? `${url}?__WB_REVISION__=${rev}` : url));

/** Counts the files of the new version as they reach the offline copy. The very first copy is made in silence: there is nothing to update. */
async function follow(r: ServiceWorkerRegistration) {
  const w = r.installing; if (!w || w === watched || !navigator.serviceWorker.controller) return;
  watched = w; show({ state: 'scarica', share: 0 });
  w.addEventListener('statechange', () => { if (w.state === 'redundant' && now?.state === 'scarica') show({ state: 'fallita' }); });
  try {
    const all = filesOf(await (await fetch(w.scriptURL, { cache: 'no-store' })).text()).map((u) => new URL(u, r.scope).href), name = (await caches.keys()).find((k) => k.includes('precache') && k.endsWith(r.scope)); if (!name || !all.length) return;
    const cache = await caches.open(name), missing = async () => { const have = new Set((await cache.keys()).map((q) => q.url)); return all.filter((u) => !have.has(u)).length; }, total = await missing();
    while (w.state === 'installing') { const left = await missing(); if (now?.state === 'scarica') show({ state: 'scarica', share: total ? 1 - left / total : 1 }); await new Promise((f) => setTimeout(f, 400)); }
  } catch { /* the bar stays where it is: the download goes on by itself */ }
}

export const onUpdate = (f: (u?: Update) => void) => { tell = f; f(now); };
export const clearUpdate = () => { tell = undefined; };
/** Asks the site whether there is something newer, and says what it found. Nothing to say when the progress bar already does. */
export async function checkUpdate(): Promise<string | undefined> {
  const mine = `Hai la versione ${__VERSION__}`;
  if (isTv) return `${mine}. Sul televisore l'app apre sempre la più recente: chiudila e riaprila per aggiornarla.`;
  if (now?.state === 'pronta' || now?.state === 'scarica') { tell?.(now); return undefined; }
  if (!worker) return `${mine}. Per cercarne una più recente ricarica la pagina.`;
  try { await worker.update(); } catch { return `${mine}. Senza rete non posso controllare se ce n'è una più recente.`; }
  return worker.installing || worker.waiting ? undefined : `${mine}, la più recente.`;
}
