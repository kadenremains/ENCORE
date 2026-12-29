/**
 * Just enough of a zip reader for a data export: lists what's inside and unpacks one file at a
 * time (straight from disk), so a 20 MB zip holding 270 MB of text never sits in memory whole.
 */
export interface ZipEntry {
  name: string;
  text(): Promise<string>;
}

const BAD = 'That zip couldn’t be read. Try downloading it again, or unzip it and pick the .json files inside.';

export async function listZip(file: Blob): Promise<ZipEntry[]> {
  // the list of files is at the end, found through a marker in the last 64 KB
  const tailAt = Math.max(0, file.size - 65_557);
  const tail = new DataView(await file.slice(tailAt).arrayBuffer());
  let e = tail.byteLength - 22;
  while (e >= 0 && tail.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error(BAD);
  const count = tail.getUint16(e + 10, true);
  const size = tail.getUint32(e + 12, true);
  const at = tail.getUint32(e + 16, true);
  if (at === 0xffffffff || at + size > file.size) throw new Error(BAD);
  const dir = new DataView(await file.slice(at, at + size).arrayBuffer());
  const names = new TextDecoder();
  const out: ZipEntry[] = [];
  let p = 0;
  for (let i = 0; i < count; i++) {
    if (p + 46 > dir.byteLength || dir.getUint32(p, true) !== 0x02014b50) throw new Error(BAD);
    const method = dir.getUint16(p + 10, true);
    const packed = dir.getUint32(p + 20, true);
    const nameLen = dir.getUint16(p + 28, true);
    const local = dir.getUint32(p + 42, true);
    const name = names.decode(new Uint8Array(dir.buffer, p + 46, nameLen));
    p += 46 + nameLen + dir.getUint16(p + 30, true) + dir.getUint16(p + 32, true);
    if (name.endsWith('/')) continue;
    out.push({
      name,
      async text() {
        const head = new DataView(await file.slice(local, local + 30).arrayBuffer());
        if (head.byteLength < 30 || head.getUint32(0, true) !== 0x04034b50) throw new Error(BAD);
        const from = local + 30 + head.getUint16(26, true) + head.getUint16(28, true);
        const data = file.slice(from, from + packed);
        if (method === 0) return data.text();
        if (method !== 8) throw new Error(BAD);
        let unpack: DecompressionStream;
        try {
          unpack = new DecompressionStream('deflate-raw');
        } catch {
          throw new Error('This browser can’t open zips. Unzip it first, then pick the .json files inside.');
        }
        return new Response(data.stream().pipeThrough(unpack)).text();
      },
    });
  }
  return out;
}
