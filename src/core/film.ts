/** Real footage: links each second of a video to a place on the road, so that it can play at the rider's speed. */

/** `t` seconds of video, `d` metres along the route, `e` elevation in metres. All three never decrease in order; `t` and `d` strictly grow. */
export interface TrackPoint { t: number; d: number; e?: number }
export interface Track { points: TrackPoint[]; seconds: number; metres: number; climb: number }

const MAX_SPEED = 32; // m/s: a faster jump is a cut in the footage, not a descent

function build(raw: TrackPoint[]): Track {
  const points: TrackPoint[] = []; let lost = 0;
  for (const p of raw) {
    if (![p.t, p.d].every(Number.isFinite)) continue;
    const last = points.at(-1);
    if (!last) { points.push({ ...p, d: 0 }); lost = p.d; continue; }
    let d = p.d - lost;
    if (p.t <= last.t) continue;
    if ((d - last.d) / (p.t - last.t) > MAX_SPEED) { lost += d - last.d; d = last.d; }
    // Standing still (a traffic light) must not freeze the map from distance to time.
    points.push({ t: p.t, d: Math.max(d, last.d + (p.t - last.t) * 0.05), e: p.e !== undefined && Number.isFinite(p.e) ? p.e : last.e });
  }
  if (points.length < 2) throw new Error('Il tracciato non ha abbastanza punti.');
  smooth(points);
  let climb = 0, low = points[0].e;
  for (const { e } of points) if (e !== undefined && low !== undefined) { if (e > low + 2) { climb += e - low; low = e; } else if (e < low) low = e; }
  return { points, seconds: points.at(-1)!.t - points[0].t, metres: points.at(-1)!.d, climb: Math.round(climb) };
}
/** GPS height is noisy: average it over about 60 m, or slopes would jump by tens of percent. */
function smooth(p: TrackPoint[]) {
  if (p.some((q) => q.e === undefined)) { const first = p.find((q) => q.e !== undefined)?.e; if (first === undefined) return; p.forEach((q) => (q.e ??= first)); }
  const src = p.map((q) => q.e!); let a = 0, b = 0, sum = 0;
  p.forEach((q) => { while (b < p.length && p[b].d <= q.d + 30) sum += src[b++]; while (p[a].d < q.d - 30) sum -= src[a++]; q.e = sum / (b - a); });
}

const rad = Math.PI / 180;
function metresBetween(a: { lat: number; lon: number }, b: { lat: number; lon: number }) {
  const s = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lon - a.lon) * rad) / 2) ** 2;
  return 12_742_000 * Math.asin(Math.min(1, Math.sqrt(s)));
}

/** Reads a GPX. When it has no usable times, the speed is taken as constant over the length of the video. */
export function trackFromGpx(xml: string, videoSeconds: number, offset = 0): Track {
  const at: { lat: number; lon: number; e?: number; time?: number }[] = [];
  for (const m of xml.matchAll(/<(?:\w+:)?(?:trkpt|rtept)\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?(?:trkpt|rtept)>)/g)) {
    const lat = Number(attr(m[1], 'lat')), lon = Number(attr(m[1], 'lon')); if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180) || attr(m[1], 'lat') === undefined) continue;
    const e = tag(m[2] ?? '', 'ele'), time = Date.parse(tag(m[2] ?? '', 'time') ?? '');
    at.push({ lat, lon, e: e === undefined ? undefined : Number(e), time: Number.isFinite(time) ? time / 1000 : undefined });
  }
  if (at.length < 2) throw new Error('Il file GPX non contiene un tracciato.');
  let d = 0; const dist = at.map((p, i) => (d += i ? metresBetween(at[i - 1], p) : 0));
  const timed = at.every((p) => p.time !== undefined) && at.at(-1)!.time! > at[0].time! + 5;
  const raw = at.map((p, i) => ({ t: timed ? p.time! - at[0].time! - offset : (dist[i] / d) * videoSeconds, d: dist[i], e: p.e }));
  return build(raw.filter((p) => p.t >= 0 && p.t <= videoSeconds + 1));
}

export interface RouteFile { title?: string; video: string; gpx?: string; framerate: number; seconds?: number; mappings: { frame: number; distance: number }[]; altitudes: { d: number; e: number }[] }
/** Reads the route files used by Incyclist (`gpx-import`) and by the older Kettler format. */
export function parseRouteXml(xml: string): RouteFile {
  const body = xml.replace(/<!--[\s\S]*?-->/g, ''), video = tag(body, 'video-file-path') ?? '', framerate = Number(tag(body, 'framerate') ?? 30) || 30;
  if (!video) throw new Error('Il file XML non descrive un percorso video.');
  const start = Number(tag(body, 'start-frame') ?? 0) || 0, end = Number(tag(body, 'end-frame')), dur = Number(tag(body, 'duration'));
  const mappings: RouteFile['mappings'] = []; let prev = { frame: start, distance: 0, dpf: undefined as number | undefined };
  for (const m of body.matchAll(/<mapping\b([^>]*?)\/?>/g)) {
    const n = (k: string) => { const v = attr(m[1], k); return v === undefined ? undefined : Number(v); };
    const frame = n('frame') ?? start, distance = n('distance') ?? prev.distance + (prev.dpf ?? 0) * (frame - prev.frame);
    mappings.push({ frame, distance }); prev = { frame, distance, dpf: n('dpf') };
  }
  if (prev.dpf && end > prev.frame) mappings.push({ frame: end, distance: prev.distance + prev.dpf * (end - prev.frame) });
  const altitudes = [...body.matchAll(/<altitude\b([^>]*?)\/?>/g)].map((m) => ({ d: Number(attr(m[1], 'distance')), e: Number(attr(m[1], 'height')) })).filter((a) => Number.isFinite(a.d) && Number.isFinite(a.e));
  const title = tag(body, 'title'), clean = title?.replace(/<(\w+)[^>]*>([\s\S]*?)<\/\1>[\s\S]*/, '$2').trim();
  return { title: clean || tag(body, 'name'), video, gpx: tag(body, 'gpx-file-path'), framerate, seconds: end > 0 ? end / framerate : dur > 0 ? dur : undefined, mappings, altitudes };
}
export function trackFromRoute(r: RouteFile, videoSeconds: number, gpx?: string): Track {
  if (r.mappings.length > 1) {
    let i = 0; const h = r.altitudes.sort((a, b) => a.d - b.d);
    const height = (d: number) => { if (!h.length) return undefined; while (i < h.length - 2 && h[i + 1].d < d) i++; const a = h[i], b = h[i + 1] ?? a; return b.d > a.d ? a.e + ((b.e - a.e) * Math.max(0, Math.min(1, (d - a.d) / (b.d - a.d)))) : a.e; };
    const raw: TrackPoint[] = [];
    r.mappings.forEach((m, k) => { const n = r.mappings[k + 1]; raw.push({ t: m.frame / r.framerate, d: m.distance, e: height(m.distance) }); if (n) for (let d = m.distance + 25; d < n.distance; d += 25) raw.push({ t: (m.frame + ((n.frame - m.frame) * (d - m.distance)) / (n.distance - m.distance)) / r.framerate, d, e: height(d) }); });
    return build(raw);
  }
  if (!gpx) throw new Error('Manca il file GPX del percorso.');
  return trackFromGpx(gpx, r.seconds ?? videoSeconds);
}
/** Footage without a track: assume it was filmed at a steady speed. */
export const steadyTrack = (seconds: number, kmh: number): Track => ({ points: [{ t: 0, d: 0 }, { t: seconds, d: (seconds * kmh) / 3.6 }], seconds, metres: (seconds * kmh) / 3.6, climb: 0 });

/** Where the footage is after `d` metres: second of video, filming speed in m/s, slope in percent. */
export function locateOnTrack(k: Track, d: number) {
  const p = k.points, x = ((d % k.metres) + k.metres) % k.metres;
  let lo = 0, hi = p.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (p[m].d <= x) lo = m; else hi = m; }
  const a = p[lo], b = p[hi], u = (x - a.d) / (b.d - a.d);
  let i = lo, j = hi; while (i > 0 && x - p[i].d < 25) i--; while (j < p.length - 1 && p[j].d - x < 25) j++;
  const run = p[j].d - p[i].d, grade = p[i].e !== undefined && p[j].e !== undefined && run > 5 ? (100 * (p[j].e! - p[i].e!)) / run : 0;
  return { t: a.t + (b.t - a.t) * u, speed: (p[j].d - p[i].d) / (p[j].t - p[i].t), grade: Math.max(-20, Math.min(20, grade)), x, lap: Math.floor(d / k.metres) };
}
export function youtubeId(text: string): string | undefined {
  const s = text.trim(); if (/^[\w-]{11}$/.test(s)) return s;
  try { const u = new URL(/^https?:/i.test(s) ? s : `https://${s}`), h = u.hostname.replace(/^(www|m|music)\./, ''); const id = h === 'youtu.be' ? u.pathname.slice(1) : h === 'youtube.com' || h === 'youtube-nocookie.com' ? u.searchParams.get('v') ?? u.pathname.match(/^\/(?:embed|shorts|live)\/([\w-]{11})/)?.[1] : undefined; return id && /^[\w-]{11}$/.test(id.slice(0, 11)) && id.length === 11 ? id : undefined; } catch { return undefined; }
}

const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const plain = (s: string) => s.replace(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/, '$1').replace(/&(amp|lt|gt|quot|apos);/g, (_, k: string) => ENT[k]).trim();
const tag = (s: string, n: string) => { const m = s.match(new RegExp(`<(?:\\w+:)?${n}\\b[^>]*>([\\s\\S]*?)</(?:\\w+:)?${n}>`)); return m ? plain(m[1]) : undefined; };
const attr = (s: string, n: string) => { const m = s.match(new RegExp(`(?:^|\\s)${n}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`)); return m ? plain(m[1] ?? m[2]) : undefined; };
