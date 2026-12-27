import { registerSW } from 'virtual:pwa-register';
let tell: ((go: () => void) => void) | undefined, waiting: (() => void) | undefined, worker: ServiceWorkerRegistration | undefined, looked = 0;
/** Offline copy and updates. A new version waits for the person: it never reloads the page during a workout. */
export function registerApp() {
  if (!('serviceWorker' in navigator)) return;
  try { const go = registerSW({ onNeedRefresh() { waiting = () => void go(true); tell?.(waiting); }, onRegisteredSW(_, r) { worker = r; looked = Date.now(); }, onRegisterError() { /* no offline copy here: the app still works online */ } }); } catch { /* embedded pages may forbid it */ }
  // An installed app can stay open for days: look again when the person comes back to it.
  document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - looked > 600_000) { looked = Date.now(); worker?.update().catch(() => undefined); } });
}
export const onUpdate = (f: (go: () => void) => void) => { tell = f; if (waiting) f(waiting); };
export const clearUpdate = () => { tell = undefined; };
/** Asks the site whether there is something newer, and says what it found. */
export async function checkUpdate(): Promise<string> {
  const mine = `Hai la versione ${__VERSION__}`;
  if (waiting) { tell?.(waiting); return `${mine}. Ce n'è una più recente: tocca Aggiorna.`; }
  if (!worker) return `${mine}. Per cercarne una più recente ricarica la pagina.`;
  try { await worker.update(); } catch { return `${mine}. Senza rete non posso controllare se ce n'è una più recente.`; }
  return worker.installing || worker.waiting ? `${mine}. Ce n'è una più recente: la scarico, poi tocca Aggiorna.` : `${mine}, la più recente.`;
}
