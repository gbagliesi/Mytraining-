/** A long film cut into pieces (tools/filmati/pezzi.sh): they are glued one after the other into a single player, lap after lap, so that nothing stops where one ends.
 * Where the browser has no Media Source (older iPhones) the same playlist is given to the player, which knows how to read it. */
export interface Piece { url: string; start: number; seconds: number }
export interface Playlist { head: string; codec: string; seconds: number; pieces: Piece[] }

export function readPlaylist(text: string, url: string): Playlist {
  const at = (name: string) => url.slice(0, url.lastIndexOf('/') + 1) + name, pieces: Piece[] = []; let head = '', long = 0, seconds = 0;
  for (const line of text.split(/\r?\n/)) {
    const map = /^#EXT-X-MAP:URI="([^"]+)"/.exec(line), inf = /^#EXTINF:([\d.]+)/.exec(line);
    if (map) head = at(map[1]); else if (inf) long = Number(inf[1]); else if (line && !line.startsWith('#')) { pieces.push({ url: at(line), start: seconds, seconds: long }); seconds += long; }
  }
  if (!head || !pieces.length || !(seconds > 0)) throw new Error('elenco del filmato non valido');
  return { head, codec: 'avc1.640029', seconds, pieces };
}

const AHEAD = 26, BEHIND = 8;
interface Source extends MediaSource { streaming?: boolean }
type SourceKind = { new (): Source; isTypeSupported(type: string): boolean };

/** Starts feeding a player and says how to stop. */
export function playLaps(video: HTMLVideoElement, url: string, onFail: (why: string) => void): () => void {
  const w = window as unknown as { MediaSource?: SourceKind; ManagedMediaSource?: SourceKind }, Kind = w.MediaSource ?? w.ManagedMediaSource, stop = new AbortController(); let object = '', timer = 0;
  const fail = (e: unknown) => { if (!stop.signal.aborted) { stop.abort(); clearInterval(timer); onFail(e instanceof Error ? e.message.slice(0, 60) : String(e)); } };
  /** A piece may fail to arrive on a poor network: a few tries before giving up. */
  const get = async (u: string) => { for (let n = 0; ; n++) { try { const r = await fetch(u, { signal: stop.signal }); if (!r.ok) throw new Error(`pezzo ${r.status}`); return await r.arrayBuffer(); } catch (e) { if (stop.signal.aborted || n > 5) throw e; await new Promise((ok) => setTimeout(ok, 1000 * 2 ** n)); } } };
  const run = async () => {
    const list = readPlaylist(new TextDecoder().decode(await get(url)), url), type = `video/mp4; codecs="${list.codec}"`; if (stop.signal.aborted) return;
    if (!Kind?.isTypeSupported(type)) { video.loop = true; video.src = url; return; }
    const source = new Kind(); object = URL.createObjectURL(source); if (Kind === w.ManagedMediaSource) video.disableRemotePlayback = true; video.src = object;
    await new Promise((ok) => source.addEventListener('sourceopen', ok, { once: true })); const buffer = source.addSourceBuffer(type), head = await get(list.head);
    const settle = (act: () => void) => new Promise<void>((ok, no) => { const done = () => { off(); ok(); }, bad = () => { off(); no(new Error('pezzo illeggibile')); }, off = () => { buffer.removeEventListener('updateend', done); buffer.removeEventListener('error', bad); }; buffer.addEventListener('updateend', done); buffer.addEventListener('error', bad); try { act(); } catch (e) { off(); no(e as Error); } });
    await settle(() => buffer.appendBuffer(head)); let lap = 0, next = 0, busy = false;
    const step = async () => {
      if (busy || stop.signal.aborted) return; busy = true;
      try {
        while (!stop.signal.aborted && lap * list.seconds + list.pieces[next].start < video.currentTime + AHEAD) {
          const data = await get(list.pieces[next].url); if (stop.signal.aborted) return;
          buffer.timestampOffset = lap * list.seconds; await settle(() => buffer.appendBuffer(data)); if (++next === list.pieces.length) { next = 0; lap++; }
          // The first image may sit a few hundredths after zero, and a player waits for ever in front of a hole.
          if (buffer.buffered.length && video.currentTime < buffer.buffered.start(0)) video.currentTime = buffer.buffered.start(0) + 0.01;
        }
        const old = video.currentTime - BEHIND; if (buffer.buffered.length && buffer.buffered.start(0) < old - 8) await settle(() => buffer.remove(0, old));
      } finally { busy = false; }
    };
    await step(); if (!stop.signal.aborted) timer = window.setInterval(() => { step().catch(fail); }, 1000);
  };
  run().catch(fail);
  return () => { stop.abort(); clearInterval(timer); if (object) { video.removeAttribute('src'); video.load(); URL.revokeObjectURL(object); } };
}
