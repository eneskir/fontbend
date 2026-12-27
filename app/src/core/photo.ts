/**
 * A photo's brightness from its file, for the command line, which has no browser to open pictures with: JPEG (baseline
 * and progressive), of which only the brightness is worked out, and PNG.
 */
import type { Gray } from "./handwriting";
import { view } from "./sfnt";

/** `inflate`: zlib's, for PNG. */
export function photoOf(bytes: Uint8Array, inflate: (data: Uint8Array) => Uint8Array): Gray {
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return jpeg(bytes);
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return png(bytes, inflate);
  if (/^ftyp(hei|hev|mif|avif)/.test(String.fromCharCode(...bytes.subarray(4, 12)))) throw new Error("it is a HEIC or AVIF photo; save it as JPEG");
  throw new Error("it is not a JPEG or PNG photo");
}

const DAMAGED = "it is damaged", UNUSUAL = "its colors are not those of a photo; save it as a plain JPEG";
/** The most pixels a photo may have: more than any phone's, and no file that only says it is huge. */
const MOST = 120e6;
const sized = (width: number, height: number) => { if (!width || !height || width * height > MOST) throw new Error(`it says it is ${width} x ${height}`); };

// PNG.

const luma = (r: number, g: number, b: number) => (r * 299 + g * 587 + b * 114) / 1000;

function png(bytes: Uint8Array, inflate: (data: Uint8Array) => Uint8Array): Gray {
  const v = view(bytes), parts: Uint8Array[] = [];
  let width = 0, height = 0, depth = 0, kind = 0, colours: Uint8Array | null = null, clear: Uint8Array | null = null;
  for (let at = 8; at + 12 <= bytes.length;) {
    const length = v.getUint32(at), type = String.fromCharCode(...bytes.subarray(at + 4, at + 8)), data = bytes.subarray(at + 8, at + 8 + length);
    if (type === "IHDR") {
      [width, height, depth, kind] = [v.getUint32(at + 8), v.getUint32(at + 12), data[8]!, data[9]!];
      if (data[12]) throw new Error("it is an interlaced PNG; save it without that");
    } else if (type === "PLTE") colours = data;
    else if (type === "tRNS") clear = data;
    else if (type === "IDAT") parts.push(data);
    at += length + 12;
  }
  sized(width, height);
  const channels = [1, 0, 3, 1, 2, 0, 4][kind] ?? 0, line = Math.ceil((width * channels * depth) / 8), back = Math.max(1, (channels * depth) >> 3);
  const packed = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let to = 0;
  for (const p of parts) { packed.set(p, to); to += p.length; }
  const raw = inflate(packed), out = new Uint8Array(width * height);
  if (!channels || raw.length < (line + 1) * height) throw new Error(DAMAGED);
  let above = new Uint8Array(line);
  for (let y = 0; y < height; y++) {
    const start = y * (line + 1), filter = raw[start]!, row = raw.slice(start + 1, start + 1 + line);
    for (let x = 0; x < line; x++) {
      const left = x >= back ? row[x - back]! : 0, up = above[x]!, corner = x >= back ? above[x - back]! : 0;
      let by = 0;
      if (filter === 1) by = left;
      else if (filter === 2) by = up;
      else if (filter === 3) by = (left + up) >> 1;
      else if (filter === 4) { const p = left + up - corner, a = Math.abs(p - left), b = Math.abs(p - up), c = Math.abs(p - corner); by = a <= b && a <= c ? left : b <= c ? up : corner; }
      row[x] = row[x]! + by;
    }
    above = row;
    for (let x = 0; x < width; x++) {
      /** A channel's value out of 255; a palette's as it is. */
      const part = (c: number) => {
        if (depth === 8) return row[x * channels + c]!;
        if (depth === 16) return row[(x * channels + c) * 2]!;
        const value = (row[(x * depth) >> 3]! >> (8 - depth - ((x * depth) & 7))) & ((1 << depth) - 1);
        return kind === 3 ? value : (value * 255) / ((1 << depth) - 1);
      };
      let light: number, solid = 255;
      if (kind === 3) { const i = part(0); light = luma(colours?.[i * 3] ?? 0, colours?.[i * 3 + 1] ?? 0, colours?.[i * 3 + 2] ?? 0); solid = clear?.[i] ?? 255; }
      else { light = channels > 2 ? luma(part(0), part(1), part(2)) : part(0); if (kind & 4) solid = part(channels - 1); }
      // What shows through is white, as paper.
      out[y * width + x] = Math.round((light * solid + 255 * (255 - solid)) / 255);
    }
  }
  return { width, height, data: out };
}

// JPEG.

/** The places of a block's 64 numbers in the order they are written. */
const ZIGZAG = [0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28, 35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63];

type Part = { readonly id: number; readonly h: number; readonly v: number; readonly table: number; dc: Uint16Array | null; ac: Uint16Array | null; before: number };
type Frame = {
  readonly width: number; readonly height: number; readonly parts: readonly Part[]; readonly progressive: boolean;
  /** Units across and down, each a block or more of every part. */
  readonly across: number; readonly down: number;
  /** The brightness's blocks in a row, and the numbers of them all. */
  readonly row: number; readonly blocks: Int16Array;
};

/** For each 16 bits, the code they start with: its length times 256, and its value. */
function codes(counts: Uint8Array, values: Uint8Array): Uint16Array {
  const table = new Uint16Array(65536);
  let code = 0, k = 0;
  for (let length = 1; length <= 16; length++, code <<= 1) for (let i = 0; i < counts[length - 1]!; i++, code++, k++) {
    const start = code << (16 - length), end = start + (1 << (16 - length));
    if (end > 65536) throw new Error(DAMAGED);
    table.fill((length << 8) | values[k]!, start, end);
  }
  return table;
}

function jpeg(bytes: Uint8Array): Gray {
  const v = view(bytes), quant: Uint16Array[] = [], dc: Uint16Array[] = [], ac: Uint16Array[] = [];
  let frame: Frame | null = null, every = 0;
  for (let at = 2; at + 4 <= bytes.length;) {
    const marker = bytes[at + 1]!;
    if (bytes[at] !== 0xff || marker === 0xff) { at++; continue; }
    if (marker < 2 || (marker >= 0xd0 && marker <= 0xd8)) { at += 2; continue; }
    if (marker === 0xd9) break;
    const end = at + 2 + v.getUint16(at + 2);
    let p = at + 4;
    if (end > bytes.length) throw new Error("it is cut short");
    if (marker === 0xdb) while (p < end) {
      const says = bytes[p++]!, wide = says >> 4, table = new Uint16Array(64);
      for (const place of ZIGZAG) { table[place] = wide ? v.getUint16(p) : bytes[p]!; p += wide ? 2 : 1; }
      quant[says & 15] = table;
    } else if (marker === 0xc4) while (p < end) {
      const says = bytes[p++]!, counts = bytes.subarray(p, p + 16), n = counts.reduce((a, b) => a + b, 0);
      (says >> 4 ? ac : dc)[says & 15] = codes(counts, bytes.subarray(p + 16, p + 16 + n));
      p += 16 + n;
    } else if (marker === 0xdd) every = v.getUint16(p);
    else if (marker <= 0xc2 && marker >= 0xc0) {
      const height = v.getUint16(p + 1), width = v.getUint16(p + 3), count = bytes[p + 5]!;
      if (bytes[p] !== 8 || (count !== 1 && count !== 3)) throw new Error(UNUSUAL);
      sized(width, height);
      const parts = Array.from({ length: count }, (_, i): Part => { const q = p + 6 + 3 * i; return { id: bytes[q]!, h: bytes[q + 1]! >> 4, v: bytes[q + 1]! & 15, table: bytes[q + 2]!, dc: null, ac: null, before: 0 }; });
      // One part alone is written block by block, whatever it says of itself.
      const light = parts[0]!, h = count === 1 ? 1 : light.h, w = count === 1 ? 1 : light.v;
      // The brightness is the part with the most detail in every photo a camera makes.
      if (parts.some((c) => !c.h || !c.v || c.h > light.h || c.v > light.v)) throw new Error(UNUSUAL);
      const across = Math.ceil(width / (8 * h)), down = Math.ceil(height / (8 * w));
      frame = { width, height, parts, progressive: marker === 0xc2, across, down, row: across * h, blocks: new Int16Array(across * h * down * w * 64) };
    } else if (marker > 0xc2 && marker < 0xd0 && marker !== 0xc8 && marker !== 0xcc) throw new Error("it is a rare kind of JPEG; save it as a plain one");
    else if (marker === 0xda) {
      const n = bytes[p]!, parts: Part[] = [];
      for (let i = 0; i < n; i++) {
        const part = frame?.parts.find((c) => c.id === bytes[p + 1 + 2 * i]), tables = bytes[p + 2 + 2 * i]!;
        if (!part) throw new Error(DAMAGED);
        part.dc = dc[tables >> 4] ?? null;
        part.ac = ac[tables & 15] ?? null;
        parts.push(part);
      }
      const q = p + 1 + 2 * n;
      // A scan of color alone is passed over: going on from its start finds the next marker.
      at = frame && parts.includes(frame.parts[0]!) ? scan(bytes, end, frame, parts, every, bytes[q]!, bytes[q + 1]!, bytes[q + 2]! >> 4, bytes[q + 2]! & 15) : end;
      continue;
    }
    at = end;
  }
  const table = frame && quant[frame.parts[0]!.table];
  if (!frame || !table) throw new Error(DAMAGED);
  return lit(frame, table);
}

/** Reads the scan whose numbers start at `at`, and answers where they end. */
function scan(bytes: Uint8Array, at: number, frame: Frame, parts: readonly Part[], every: number, first: number, last: number, high: number, low: number): number {
  let held = 0, bits = 0, run = 0;
  /** At least 17 bits in hand; past the end of the scan they are zeros. */
  const fill = () => {
    while (bits <= 16) {
      const byte = bytes[at] ?? 0, over = at >= bytes.length || (byte === 0xff && bytes[at + 1] !== 0);
      if (!over) at += byte === 0xff ? 2 : 1;
      held = (held << 8) | (over ? 0 : byte);
      bits += 8;
    }
  };
  const take = (n: number): number => { if (!n) return 0; if (bits < n) fill(); bits -= n; return (held >>> bits) & ((1 << n) - 1); };
  const code = (table: Uint16Array | null): number => {
    if (bits < 16) fill();
    const found = table?.[(held >>> (bits - 16)) & 0xffff] ?? 0;
    if (!found) throw new Error(DAMAGED);
    bits -= found >> 8;
    return found & 255;
  };
  const number = (n: number): number => { const x = take(n); return n && x < 1 << (n - 1) ? x - (1 << n) + 1 : x; };

  const one = 1 << low, spare = new Int16Array(64);
  const block = (part: Part, to: Int16Array, o: number): void => {
    if (!frame.progressive) {
      to[o] = part.before += number(code(part.dc));
      for (let k = 1; k < 64; k++) {
        const says = code(part.ac), size = says & 15;
        if (!size) { if (says < 0xf0) return; k += 15; continue; }
        k += says >> 4;
        if (k < 64) to[o + ZIGZAG[k]!] = number(size);
      }
      return;
    }
    if (!first) {
      if (!high) to[o] = (part.before += number(code(part.dc))) * one;
      else if (take(1)) to[o] = to[o]! | one;
      return;
    }
    if (!high) {
      if (run) { run--; return; }
      for (let k = first; k <= last; k++) {
        const says = code(part.ac), size = says & 15, zeros = says >> 4;
        if (!size && zeros < 15) { run = (1 << zeros) + take(zeros) - 1; return; }
        k += zeros;
        if (size && k < 64) to[o + ZIGZAG[k]!] = number(size) * one;
      }
      return;
    }
    // A number that is there already gets its next bit; new ones come between them.
    const finer = (z: number) => { if (take(1) && !(Math.abs(to[z]!) & one)) to[z] = to[z]! + (to[z]! < 0 ? -one : one); };
    let k = first;
    if (!run) for (; k <= last; k++) {
      const says = code(part.ac), size = says & 15;
      let zeros = says >> 4, fresh = 0;
      if (size) fresh = take(1) ? one : -one;
      else if (zeros < 15) { run = (1 << zeros) + take(zeros); break; }
      for (; k <= last; k++) {
        const z = o + ZIGZAG[k]!;
        if (to[z]) finer(z);
        else if (!zeros--) { if (fresh) to[z] = fresh; break; }
      }
    }
    if (!run) return;
    for (; k <= last; k++) { const z = o + ZIGZAG[k]!; if (to[z]) finer(z); }
    run--;
  };

  const light = frame.parts[0]!, alone = parts.length === 1;
  // By itself the brightness goes block by block, without those that only fill the last unit up.
  const across = alone ? Math.ceil(frame.width / 8) : frame.across, down = alone ? Math.ceil(frame.height / 8) : frame.down;
  for (const part of parts) part.before = 0;
  for (let unit = 0; unit < across * down; unit++) {
    if (every && unit && unit % every === 0) {
      held = bits = run = 0;
      for (const part of parts) part.before = 0;
      while (at + 1 < bytes.length && !(bytes[at] === 0xff && bytes[at + 1]! >= 0xd0 && bytes[at + 1]! <= 0xd9)) at++;
      if (at + 1 >= bytes.length || bytes[at + 1] === 0xd9) break;
      at += 2;
    }
    const x = unit % across, y = (unit - x) / across;
    if (alone) { block(light, frame.blocks, (y * frame.row + x) * 64); continue; }
    for (const part of parts) for (let j = 0; j < part.v; j++) for (let i = 0; i < part.h; i++) {
      if (part === light) block(part, frame.blocks, ((y * part.v + j) * frame.row + x * part.h + i) * 64);
      else block(part, spare, 0);
    }
  }
  return at;
}

/** Cosine waves at the eight pixels of a block's side, as strong as the inverse transform wants them. */
const WAVE = Float32Array.from({ length: 64 }, (_, i) => { const x = i >> 3, u = i & 7; return (u ? 0.5 : Math.SQRT1_2 / 2) * Math.cos(((2 * x + 1) * u * Math.PI) / 16); });

/** Every pixel's brightness from the blocks: the inverse cosine transform, along the rows and then down the columns. */
function lit({ width, height, row, blocks }: Frame, table: Uint16Array): Gray {
  const data = new Uint8ClampedArray(width * height), half = new Float32Array(64);
  for (let by = 0; by * 8 < height; by++) for (let bx = 0; bx * 8 < width; bx++) {
    const o = (by * row + bx) * 64, right = Math.min(8, width - bx * 8), foot = Math.min(8, height - by * 8), start = by * 8 * width + bx * 8;
    let flat = true;
    for (let k = 1; k < 64 && flat; k++) flat = !blocks[o + k];
    if (flat) {
      for (let y = 0; y < foot; y++) data.fill((blocks[o]! * table[0]!) / 8 + 128, start + y * width, start + y * width + right);
      continue;
    }
    half.fill(0);
    for (let r = 0; r < 8; r++) for (let u = 0; u < 8; u++) {
      const n = blocks[o + r * 8 + u]! * table[r * 8 + u]!;
      if (n) for (let x = 0; x < 8; x++) half[r * 8 + x] = half[r * 8 + x]! + n * WAVE[x * 8 + u]!;
    }
    for (let y = 0; y < foot; y++) for (let x = 0; x < right; x++) {
      let sum = 128;
      for (let r = 0; r < 8; r++) sum += half[r * 8 + x]! * WAVE[y * 8 + r]!;
      data[start + y * width + x] = sum;
    }
  }
  return { width, height, data: new Uint8Array(data.buffer) };
}
