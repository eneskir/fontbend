/**
 * A ZIP archive of a few files, deflated with the browser's own CompressionStream, so the
 * download needs no library. Each file is stored as is when deflating does not make it smaller.
 */

export type ZipEntry = { readonly name: string; readonly bytes: Uint8Array };

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

async function deflate(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new CompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** MS-DOS date and time, in local time as unzip tools show it; seconds in steps of two. */
function dosTime(d: Date): { time: number; date: number } {
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
    date: ((Math.max(1980, d.getFullYear()) - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

const UTF8_NAMES = 0x0800;

export async function makeZip(entries: readonly ZipEntry[], when = new Date()): Promise<Uint8Array> {
  const { time, date } = dosTime(when);
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const e of entries) {
    const name = new TextEncoder().encode(e.name);
    const packed = await deflate(e.bytes);
    const stored = packed.length >= e.bytes.length;
    const data = stored ? e.bytes : packed;
    const crc = crc32(e.bytes);
    const fields = (v: DataView, at: number) => {
      v.setUint16(at, 20, true); // version needed: 2.0
      v.setUint16(at + 2, UTF8_NAMES, true);
      v.setUint16(at + 4, stored ? 0 : 8, true);
      v.setUint16(at + 6, time, true);
      v.setUint16(at + 8, date, true);
      v.setUint32(at + 10, crc, true);
      v.setUint32(at + 14, data.length, true);
      v.setUint32(at + 18, e.bytes.length, true);
      v.setUint16(at + 22, name.length, true);
    };
    const local = new Uint8Array(30 + name.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    fields(lv, 4);
    local.set(name, 30);
    const head = new Uint8Array(46 + name.length);
    const cv = new DataView(head.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true); // made by: 2.0
    fields(cv, 6);
    cv.setUint32(42, offset, true);
    head.set(name, 46);
    parts.push(local, data);
    central.push(head);
    offset += local.length + data.length;
  }
  const size = central.reduce((n, c) => n + c.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, size, true);
  ev.setUint32(16, offset, true);
  const all = [...parts, ...central, end];
  const out = new Uint8Array(all.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of all) { out.set(p, at); at += p.length; }
  return out;
}

/** The most a zip may unpack to: ten times the largest font source seen. */
const UNPACKED_MAX = 300 * 1024 * 1024;

/** A zip's files by name; folders are left out. Throws when it is damaged, locked or unpacks to more than a font source needs. */
export async function readZip(zip: Uint8Array): Promise<Map<string, Uint8Array>> {
  const v = new DataView(zip.buffer, zip.byteOffset, zip.byteLength), out = new Map<string, Uint8Array>();
  // The end record sits last, before a comment of up to 65,535 bytes.
  let end = zip.length - 22;
  while (end >= 0 && end >= zip.length - 22 - 0xffff && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0 || v.getUint32(end, true) !== 0x06054b50) throw new Error("a zip without an end record");
  const count = v.getUint16(end + 10, true);
  let at = v.getUint32(end + 16, true), room = UNPACKED_MAX;
  for (let i = 0; i < count; i++) {
    if (v.getUint32(at, true) !== 0x02014b50) throw new Error("a zip with a damaged directory");
    const flags = v.getUint16(at + 8, true), method = v.getUint16(at + 10, true), packed = v.getUint32(at + 20, true), size = v.getUint32(at + 24, true), named = v.getUint16(at + 28, true);
    const name = new TextDecoder().decode(zip.subarray(at + 46, at + 46 + named)).replaceAll(String.fromCharCode(92), "/"), local = v.getUint32(at + 42, true), sum = v.getUint32(at + 16, true);
    at += 46 + named + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
    if (name.endsWith("/")) continue;
    if (flags & 1) throw new Error("a zip with a password");
    if (method !== 0 && method !== 8) throw new Error(`a zip packed in a way of its own (${method})`);
    room -= size;
    if (room < 0) throw new Error("a zip that unpacks to more than a font needs");
    const from = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true), data = zip.subarray(from, from + packed);
    const bytes = method === 0 ? data : await inflated(data, size);
    if (bytes.length !== size) throw new Error(`a zip with ${name} cut short`);
    if (crc32(bytes) !== sum) throw new Error(`a zip with ${name} damaged`);
    out.set(name, bytes);
  }
  return out;
}

/** Deflated data unpacked, stopping as soon as it runs past the length the zip declares. */
async function inflated(data: Uint8Array, length: number): Promise<Uint8Array> {
  const reader = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader(), out = new Uint8Array(length);
  let at = 0;
  for (let r = await reader.read(); !r.done; r = await reader.read()) {
    if (at + r.value.length > length) { await reader.cancel(); throw new Error("a zip that unpacks past its declared length"); }
    out.set(r.value, at);
    at += r.value.length;
  }
  return at === length ? out : out.subarray(0, at);
}
