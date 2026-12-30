import { native, nativeInfo } from '../ble/native';
import recordings from './voci.json';

/** The instructors' recorded sentences, speech from the device for anything else, and the interval tones. */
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
let playing: AudioBufferSourceNode | undefined, turn = 0;
/** Plays the recording of a sentence. False when there is none or it cannot be heard, so that the device's own voice speaks instead. */
async function play(text: string, coach: 'giulia' | 'marco', end: () => void): Promise<boolean> {
  const file = (recordings as Record<string, Record<string, string>>)[coach][text], mine = ++turn; if (!file || !ctx) return false;
  try {
    if (ctx.state !== 'running') await Promise.race([ctx.resume(), new Promise((r) => setTimeout(r, 400))]);
    if (ctx.state !== 'running') return mine !== turn;
    const r = await fetch(`./voci/${coach}/${file}`); if (!r.ok) return mine !== turn;
    const buffer = await ctx.decodeAudioData(await r.arrayBuffer()); if (mine !== turn) return true; // hushed or overtaken while loading
    const s = (playing = ctx.createBufferSource()); s.buffer = buffer; s.connect(ctx.destination); s.onended = end; s.start(); return true;
  } catch { return mine !== turn; } // never answer for a sentence that has been hushed
}
function silence() { turn++; const s = playing; playing = undefined; try { s?.stop(); } catch { /* it had not started */ } if ('speechSynthesis' in window) speechSynthesis.cancel(); }

/** Speaks and reports when the mouth should move. Falls back to reading time when the device has no Italian voice. */
export function speak(text: string, coach: 'giulia' | 'marco', aloud: boolean, talking: (on: boolean) => void) {
  const ms = 700 + text.length * 62;
  let done = false;
  const end = () => { if (!done) { done = true; talking(false); } };
  talking(true); silence();
  if (!aloud) { setTimeout(end, ms); return; }
  setTimeout(end, ms * 2.2);
  void play(text, coach, end).then((heard) => { if (!heard && !done) synth(text, coach, ms, end); });
}
function synth(text: string, coach: 'giulia' | 'marco', ms: number, end: () => void) {
  if (native && nativeInfo.voice) { native.ask('say', { text, pitch: coach === 'giulia' ? 1.05 : 0.88 }).then(end, end); return; }
  if (!('speechSynthesis' in window)) { setTimeout(end, ms); return; }
  const u = new SpeechSynthesisUtterance(text), v = pick(coach);
  u.lang = 'it-IT'; if (v) u.voice = v;
  u.pitch = coach === 'giulia' ? 1.05 : 0.92; u.rate = 1.04;
  u.onend = u.onerror = end;
  speechSynthesis.speak(u);
}
export const hush = () => { void native?.ask('hush'); silence(); };
