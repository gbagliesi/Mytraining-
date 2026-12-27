/** Reads a ZIP without unpacking it in memory: route bundles hold videos of several gigabytes. */
export interface ZipEntry { name: string; size: number; blob(): Promise<Blob> }

export async function readZip(file: Blob): Promise<ZipEntry[]> {
  const view = async (from: number, to: number) => new DataView(await file.slice(from, to).arrayBuffer());
  const bad = () => new Error('Il file ZIP è incompleto o danneggiato.');
  const tailAt = Math.max(0, file.size - 65_557), tail = await view(tailAt, file.size);
  let e = tail.byteLength - 22;
  while (e >= 0 && tail.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw bad();
  let count = tail.getUint16(e + 10, true), size = tail.getUint32(e + 12, true), at = tail.getUint32(e + 16, true);
  if (at === 0xffffffff || count === 0xffff || size === 0xffffffff) { // ZIP64, used above 4 GB
    if (e < 20 || tail.getUint32(e - 20, true) !== 0x07064b50) throw bad();
    const end = Number(tail.getBigUint64(e - 12, true)), z = await view(end, end + 56);
    if (z.byteLength < 56 || z.getUint32(0, true) !== 0x06064b50) throw bad();
    count = Number(z.getBigUint64(32, true)); size = Number(z.getBigUint64(40, true)); at = Number(z.getBigUint64(48, true));
  }
  if (count > 2000 || size > 4e6) throw new Error('Il file ZIP contiene troppi file.');
  const dir = await view(at, at + size), out: ZipEntry[] = [];
  let p = 0;
  for (let i = 0; i < count; i++) {
    if (p + 46 > dir.byteLength || dir.getUint32(p, true) !== 0x02014b50) throw bad();
    const flags = dir.getUint16(p + 8, true), method = dir.getUint16(p + 10, true), n = dir.getUint16(p + 28, true), x = dir.getUint16(p + 30, true), c = dir.getUint16(p + 32, true);
    let packed = dir.getUint32(p + 20, true), full = dir.getUint32(p + 24, true), head = dir.getUint32(p + 42, true);
    if (p + 46 + n + x > dir.byteLength) throw bad();
    const name = new TextDecoder(flags & 0x800 ? 'utf-8' : 'windows-1252').decode(new Uint8Array(dir.buffer, p + 46, n));
    for (let q = p + 46 + n; q + 4 <= p + 46 + n + x; q += 4 + dir.getUint16(q + 2, true)) if (dir.getUint16(q, true) === 1) {
      let r = q + 4; const big = () => { const v = Number(dir.getBigUint64(r, true)); r += 8; return v; };
      if (full === 0xffffffff) full = big(); if (packed === 0xffffffff) packed = big(); if (head === 0xffffffff) head = big();
    }
    p += 46 + n + x + c;
    if (name.endsWith('/')) continue;
    out.push({ name, size: full, async blob() {
      if (flags & 1) throw new Error('Il file ZIP è protetto da password.');
      const h = await view(head, head + 30); if (h.byteLength < 30 || h.getUint32(0, true) !== 0x04034b50) throw bad();
      const from = head + 30 + h.getUint16(26, true) + h.getUint16(28, true), body = file.slice(from, from + packed);
      if (method === 0) return body;
      if (method !== 8) throw new Error('Compressione del file ZIP non supportata.');
      return new Response(body.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob();
    } });
  }
  return out;
}
