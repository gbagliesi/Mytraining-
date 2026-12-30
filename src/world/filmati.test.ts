import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { cutout, trackOf, type Track } from './filmati';

const file = (url: string) => url.replace('./', 'public/');
const roads = ['costa', 'alpi', 'sardegna', 'dolomiti', 'lemano'] as const;

describe('persone nella strada filmata', () => {
  it('ogni strada ha la traccia di avatar e istruttore, dentro l\'immagine', () => {
    for (const scene of roads) {
      const t = JSON.parse(readFileSync(file(trackOf(scene)), 'utf8')) as Track;
      expect(t.spots.length).toBeGreaterThan(100); expect(t.far[0]).toBeLessThan(t.far[1]);
      for (const s of t.spots) for (const v of s) expect(v > 0.2 && v < 0.9).toBe(true);
    }
  });
  it('ogni persona ha il suo foglio per ogni macchina e luce, anche per la TV', () => {
    for (const scene of roads) for (const kind of ['bike', 'elliptical', 'treadmill'] as const) for (const who of ['atleta_m', 'atleta_f', 'giulia', 'marco']) for (const small of [false, true]) {
      const c = cutout(scene, kind, who, small); expect(c, `${who} ${kind} ${scene}`).toBeDefined(); expect(existsSync(file(c!.url)), c!.url).toBe(true);
    }
    expect(cutout('costa', 'rower', 'marco', false)).toBeUndefined();
  });
});
