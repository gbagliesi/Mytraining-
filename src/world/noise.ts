/** Deterministic noise and random numbers: the same scene is identical on every device. */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const P = new Uint8Array(512), G = new Float32Array(512);
{ const r = rng(1234), p = Array.from({ length: 256 }, (_, i) => i); for (let i = 255; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; }
  for (let i = 0; i < 512; i++) { P[i] = p[i & 255]; G[i] = (P[i] / 255) * Math.PI * 2; } }
const GX = G.map(Math.cos), GY = G.map(Math.sin);
/** Gradient noise, about −1..1. */
export function noise2(x: number, y: number) {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, X = xi & 255, Y = yi & 255;
  const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10), v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  const a = P[X] + Y, b = P[X + 1] + Y;
  const d = (h: number, dx: number, dy: number) => GX[h] * dx + GY[h] * dy;
  const n0 = d(P[a & 511], fx, fy), n1 = d(P[b & 511], fx - 1, fy), n2 = d(P[(a + 1) & 511], fx, fy - 1), n3 = d(P[(b + 1) & 511], fx - 1, fy - 1);
  return 1.5 * (n0 + u * (n1 - n0) + v * (n2 - n0 + u * (n0 - n1 - n2 + n3)));
}
export function fbm(x: number, y: number, oct = 4, gain = 0.5) { let s = 0, a = 1, n = 0; for (let i = 0; i < oct; i++) { s += a * noise2(x, y); n += a; a *= gain; x = x * 2.03 + 17.1; y = y * 2.03 - 9.7; } return s / n; }
/** Ridged noise 0..1: sharp crests, for mountains. */
export function ridged(x: number, y: number, oct = 5) { let s = 0, a = 1, n = 0, w = 1; for (let i = 0; i < oct; i++) { const r = 1 - Math.abs(noise2(x, y)); const v = r * r * w; s += a * v; n += a; w = Math.min(1, v * 1.6); a *= 0.5; x = x * 2.1 + 31.7; y = y * 2.1 + 11.3; } return s / n; }
export const clamp = (x: number, a = 0, b = 1) => Math.max(a, Math.min(b, x));
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
