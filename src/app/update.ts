import { registerSW } from 'virtual:pwa-register';
let tell: ((go: () => void) => void) | undefined, waiting: (() => void) | undefined;
/** Offline copy and updates. A new version waits for the person: it never reloads the page during a workout. */
export function registerApp() {
  if (!('serviceWorker' in navigator)) return;
  try { const go = registerSW({ onNeedRefresh() { waiting = () => void go(true); tell?.(waiting); }, onRegisterError() { /* no offline copy here: the app still works online */ } }); } catch { /* embedded pages may forbid it */ }
}
export const onUpdate = (f: (go: () => void) => void) => { tell = f; if (waiting) f(waiting); };
export const clearUpdate = () => { tell = undefined; };
