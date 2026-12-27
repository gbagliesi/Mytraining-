import { stage } from '../ui/Stage';
import { useApp } from './store';

/** What "Back" means here: close the dialog, pause the workout, return to the first page. False when there is nowhere to go. */
export function goBack(): boolean {
  const open = [...document.querySelectorAll('dialog[open]')].at(-1), s = useApp.getState();
  if (open) { open.dispatchEvent(new Event('cancel', { cancelable: true })); return true; }
  if (s.run) { stage.engine?.pause(); return true; }
  if (s.page !== 'allenati') { s.go('allenati'); return true; }
  return false;
}
/** Keeps the system Back button (Android gesture, Fire TV remote) from leaving the app in the middle of a workout. */
export function installBack() {
  (window as unknown as { mytrainingBack: () => boolean }).mytrainingBack = goBack; // called by the Fire TV app
  const guard = () => history.pushState({ guard: true }, '');
  if (!history.state?.guard) guard();
  useApp.subscribe((s, old) => { if (s.run && !old.run && !history.state?.guard) guard(); });
  window.addEventListener('popstate', () => { if (goBack()) guard(); else history.back(); });
}
