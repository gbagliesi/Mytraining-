import { native, nativeInfo } from '../ble/native';

/** Italian speech from the device, plus the interval tones. */
let ctx: AudioContext | undefined;
export function unlockAudio() {
  try { ctx ??= new AudioContext(); void ctx.resume(); } catch { /* no audio on this device */ }
  // iOS only allows speech after one utterance started from a tap.
  if ('speechSynthesis' in window) { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; speechSynthesis.speak(u); }
}
export function beep(high = false) {
  if (!ctx) return;
  const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime;
  o.frequency.value = high ? 1046 : 698; o.type = 'sine';
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.16, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + (high ? 0.5 : 0.16));
  o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + 0.6);
}

const FEMALE = /alice|elsa|federica|isabella|paola|emma|female|donna/i, MALE = /luca|diego|cosimo|giuseppe|rocko|male|uomo/i;
function pick(coach: 'giulia' | 'marco') {
  const it = speechSynthesis.getVoices().filter((v) => v.lang.toLowerCase().startsWith('it'));
  const want = coach === 'giulia' ? FEMALE : MALE, best = (v: SpeechSynthesisVoice) => (want.test(v.name) ? 4 : 0) + (/premium|enhanced|natural|neural|google/i.test(v.name) ? 2 : 0) + (v.localService ? 1 : 0);
  return it.sort((a, b) => best(b) - best(a))[0];
}
/** Speaks and reports when the mouth should move. Falls back to reading time when the device has no Italian voice. */
export function speak(text: string, coach: 'giulia' | 'marco', aloud: boolean, talking: (on: boolean) => void) {
  const ms = 700 + text.length * 62;
  let done = false;
  const end = () => { if (!done) { done = true; talking(false); } };
  talking(true);
  if (aloud && native && nativeInfo.voice) { native.ask('say', { text, pitch: coach === 'giulia' ? 1.05 : 0.88 }).then(end, end); setTimeout(end, ms * 2.2); return; }
  if (!aloud || !('speechSynthesis' in window)) { setTimeout(end, ms); return; }
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text), v = pick(coach);
  u.lang = 'it-IT'; if (v) u.voice = v;
  u.pitch = coach === 'giulia' ? 1.05 : 0.92; u.rate = 1.04;
  u.onend = u.onerror = end;
  speechSynthesis.speak(u);
  setTimeout(end, ms * 2.2);
}
export const hush = () => { void native?.ask('hush'); if ('speechSynthesis' in window) speechSynthesis.cancel(); };
