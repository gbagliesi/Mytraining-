import { deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { locateOnTrack, parseRouteXml, steadyTrack, trackFromGpx, trackFromRoute, youtubeId } from '../src/core/film';
import { readZip } from '../src/core/zip';

const gpx = (n: number, step: number, time?: (i: number) => number, ele: (i: number) => number = () => 100) =>
  `<gpx><trk><trkseg>${Array.from({ length: n }, (_, i) => `<trkpt lat="${45 + (i * step) / 111_195}" lon="7"><ele>${ele(i)}</ele>${time ? `<time>${new Date(1.7e12 + time(i) * 1000).toISOString()}</time>` : ''}</trkpt>`).join('')}</trkseg></trk></gpx>`;

describe('riprese reali', () => {
  it('lega i metri ai secondi del video con i tempi del GPX', () => {
    const k = trackFromGpx(gpx(101, 10, (i) => i * 2), 200); // 5 m/s
    expect(k.metres).toBeGreaterThan(995); expect(k.metres).toBeLessThan(1005);
    const at = locateOnTrack(k, 500); expect(at.t).toBeCloseTo(100, 0); expect(at.speed).toBeCloseTo(5, 1);
    expect(locateOnTrack(k, k.metres + 100).lap).toBe(1); expect(locateOnTrack(k, k.metres + 100).t).toBeCloseTo(20, 0);
  });
  it('senza tempi usa una velocità costante sulla durata del video', () => expect(locateOnTrack(trackFromGpx(gpx(101, 10), 250), 500).t).toBeCloseTo(125, 0));
  it('calcola pendenza e dislivello', () => {
    const k = trackFromGpx(gpx(101, 10, (i) => i * 2, (i) => 100 + i * 0.6), 200);
    expect(locateOnTrack(k, 500).grade).toBeCloseTo(6, 0); expect(k.climb).toBeGreaterThan(50); expect(k.climb).toBeLessThanOrEqual(60);
  });
  it('una sosta al semaforo non blocca la mappa e un taglio non aggiunge strada', () => {
    const stop = trackFromGpx(gpx(101, 10, (i) => i * 2 + (i > 50 ? 60 : 0)), 300); expect(locateOnTrack(stop, 900).t).toBeGreaterThan(200);
    const cut = `<gpx>${[0, 10, 20, 2020, 2030].map((m, i) => `<trkpt lat="${45 + m / 111_195}" lon="7"><time>${new Date(1.7e12 + i * 2000).toISOString()}</time></trkpt>`).join('')}</gpx>`;
    expect(trackFromGpx(cut, 10).metres).toBeLessThan(40);
  });
  it('legge i file percorso con GPX e con mappature', () => {
    const a = parseRouteXml('<gpx-import><name>FR_Prova</name><title><it>Prova &amp; strada</it><en>Test</en></title><video-file-path>a.mp4</video-file-path><gpx-file-path>a.gpx</gpx-file-path><framerate>30</framerate><end-frame>6000</end-frame></gpx-import>');
    expect(a).toMatchObject({ title: 'Prova & strada', video: 'a.mp4', gpx: 'a.gpx', seconds: 200 });
    const b = parseRouteXml('<kwt><name>X</name><video-file-path>b.mp4</video-file-path><framerate>25</framerate><mappings><mapping distance="0" dpf="0.2" frame="0"/><mapping distance="500" frame="2500"/><mapping distance="700" frame="3000"/></mappings><altitudes><altitude distance="0" height="10"/><altitude distance="700" height="45"/></altitudes></kwt>');
    const k = trackFromRoute(b, 120); expect(locateOnTrack(k, 250).t).toBeCloseTo(50, 0); expect(locateOnTrack(k, 600).speed).toBeCloseTo(10, 0); expect(locateOnTrack(k, 300).grade).toBeCloseTo(5, 0);
  });
  it('spiega i file sbagliati', () => { expect(() => trackFromGpx('<gpx/>', 100)).toThrow(/tracciato/); expect(() => parseRouteXml('<a/>')).toThrow(/percorso video/); });
  it('riconosce i link di YouTube e rifiuta gli altri', () => {
    for (const u of ['https://www.youtube.com/watch?v=OIW4rOCUJuM&t=3', 'https://youtu.be/OIW4rOCUJuM?si=x', 'https://m.youtube.com/shorts/OIW4rOCUJuM', 'OIW4rOCUJuM']) expect(youtubeId(u)).toBe('OIW4rOCUJuM');
    for (const u of ['https://evil.example/watch?v=OIW4rOCUJuM', 'https://youtu.be/', 'javascript:alert(1)', '']) expect(youtubeId(u)).toBeUndefined();
  });
  it('video senza tracciato: velocità di ripresa fissa', () => expect(locateOnTrack(steadyTrack(600, 18), 50).t).toBeCloseTo(10, 5));
});

function zip(files: [string, Buffer, boolean][]) {
  const out: Buffer[] = [], dir: Buffer[] = []; let at = 0;
  for (const [name, data, pack] of files) {
    const n = Buffer.from(name), body = pack ? deflateRawSync(data) : data, h = Buffer.alloc(30), c = Buffer.alloc(46);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(pack ? 8 : 0, 8); h.writeUInt16LE(n.length, 26);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(pack ? 8 : 0, 10); c.writeUInt32LE(body.length, 20); c.writeUInt32LE(data.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(at, 42);
    out.push(h, n, body); dir.push(c, n); at += 30 + n.length + body.length;
  }
  const d = Buffer.concat(dir), e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(files.length, 10); e.writeUInt32LE(d.length, 12); e.writeUInt32LE(at, 16);
  return new Blob([Buffer.concat([...out, d, e])]);
}
describe('zip', () => {
  it('estrae file compressi e non', async () => {
    const z = await readZip(zip([['p/a.gpx', Buffer.from('ciao '.repeat(200)), true], ['p/v.mp4', Buffer.from([1, 2, 3]), false]]));
    expect(z.map((e) => [e.name, e.size])).toEqual([['p/a.gpx', 1000], ['p/v.mp4', 3]]);
    expect(await (await z[0].blob()).text()).toBe('ciao '.repeat(200)); expect([...new Uint8Array(await (await z[1].blob()).arrayBuffer())]).toEqual([1, 2, 3]);
  });
  it('segnala un file rotto', async () => { await expect(readZip(new Blob(['non sono uno zip, davvero']))).rejects.toThrow(/danneggiato/); });
});
