import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SCENES, isLive } from './scenes';
import { catchUp, cutout, filmedTour, trackOf, type Track } from './filmati';

const file = (url: string) => url.replace('./', 'public/');
const roads = ['costa', 'alpi', 'sardegna', 'dolomiti', 'lemano'] as const;

describe('mappa dei percorsi filmati', () => {
  it('ogni scena che esiste solo in filmato ha il suo percorso, lungo quanto il filmato', () => {
    for (const { id } of SCENES.filter((s) => s.id !== 'studio' && !isLive(s.id))) {
      const t = filmedTour(id)!, track = JSON.parse(readFileSync(file(trackOf(id)), 'utf8')) as Track; expect(t, id).toBeDefined();
      expect(Math.abs(t.metres - (track.spots.length - 1) * track.every * (14 / 3.6))).toBeLessThan(3);
      const walked = t.plan!.slice(1).reduce((s, p, i) => s + Math.hypot(p.x - t.plan![i].x, p.z - t.plan![i].z), 0); expect(Math.abs(walked / t.metres - 1)).toBeLessThan(0.02);
      expect(t.profile.at(-1)!.d).toBeCloseTo(t.metres);
    }
  });
  it('il filmato recupera i metri dell\'attrezzo per la via più breve', () => {
    expect(catchUp(100, 100 / (14 / 3.6), 476)).toBe(1); expect(catchUp(130, 100 / (14 / 3.6), 476)).toBeCloseTo(1.2); expect(catchUp(80, 100 / (14 / 3.6), 476)).toBeCloseTo(0.8);
    expect(catchUp(476 * 3 + 5, 470 / (14 / 3.6), 476)).toBeCloseTo(1 + 11 / 60);
  });
});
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
