/**
 * The instancer: HarfBuzz's subset build (harfbuzzjs `harfbuzz-subset.wasm`), called through
 * its raw exports. It pins axes to values (a static font) or narrows them (still variable).
 */
import { withinReach, type Reach } from "./gvar";
import { readTables, writeFont } from "./sfnt";
import { axisRanges, normalizer } from "./variation";

type Exports = {
  memory: WebAssembly.Memory;
  _initialize?: () => void;
  malloc(size: number): number;
  hb_blob_create(data: number, length: number, mode: number, user: number, destroy: number): number;
  hb_blob_get_data(blob: number, length: number): number;
  hb_blob_get_length(blob: number): number;
  hb_face_create(blob: number, index: number): number;
  hb_face_reference_blob(face: number): number;
  hb_subset_input_create_or_fail(): number;
  hb_subset_input_keep_everything(input: number): void;
  hb_subset_input_unicode_set(input: number): number;
  hb_subset_input_glyph_set(input: number): number;
  hb_set_clear(set: number): void;
  hb_set_add(set: number, codepoint: number): void;
  hb_subset_input_get_flags(input: number): number;
  hb_subset_input_set_flags(input: number, flags: number): void;
  hb_subset_input_pin_all_axes_to_default(input: number, face: number): number;
  hb_subset_input_pin_axis_location(input: number, face: number, tag: number, value: number): number;
  hb_subset_input_set_axis_range(input: number, face: number, tag: number, min: number, max: number, def: number): number;
  hb_subset_or_fail(face: number, input: number): number;
};

const BLOB_WRITABLE = 2;
// Writes OVERLAP_SIMPLE on glyphs as fontTools does; without it rasterizers may draw overlaps
// with dropouts (Phase 1 measurement: 4 of 5 fonts lost the flag).
const SET_OVERLAPS_FLAG = 0x10;
// keep_everything turns this on; a font cut to fewer characters should say so in OS/2.
const NO_PRUNE_UNICODE_RANGES = 0x100;

const tagNumber = (t: string) => ((t.charCodeAt(0) << 24) | (t.charCodeAt(1) << 16) | (t.charCodeAt(2) << 8) | t.charCodeAt(3)) >>> 0;

/** Thrown where HarfBuzz has no room for a font's sliders; it would leave them in a font whose letters don't move. */
export class TooLarge extends Error {}

/** The pages of 64 KB HarfBuzz may have for the largest fonts, instead of the 1040 it was built with. */
const MOST = 4096;
/** One axis from end to end, and none of it. */
const WHOLE: Reach = [-16384, 16384], STILL: Reach = [0, 0];

export type Instancer = {
  /**
   * Pins `pins` to values and narrows `ranges`; axes in neither keep their default. With
   * `characters`, only those code points and the glyphs their features reach are kept, and `glyphs` besides.
   */
  instance(
    font: Uint8Array,
    pins: Readonly<Record<string, number>>,
    ranges?: Readonly<Record<string, readonly [number, number]>>,
    characters?: readonly number[] | null,
    glyphs?: readonly number[],
  ): Uint8Array;
};

/** From the wasm file's bytes, or from an instance already made (Vite's `?init` import). */
export async function loadInstancer(wasm: BufferSource | WebAssembly.Instance): Promise<Instancer> {
  const instance = wasm instanceof WebAssembly.Instance ? wasm : (await WebAssembly.instantiate(roomier(wasm), {})).instance;
  const hb = instance.exports as unknown as Exports;
  hb._initialize?.();
  // What one font leaves of the memory in pieces may be too little for the next, so each font is made in it as it was
  // at the start. It grows only for a font that has no room.
  const memory = () => new Uint8Array(hb.memory.buffer), first = memory();
  let used = first.length;
  while (used && !first[used - 1]) used--;
  const start = first.slice(0, used);
  const grown = () => { try { return hb.memory.grow(MOST - hb.memory.buffer.byteLength / 65536) < MOST; } catch { return false; } };

  const make = (font: Uint8Array, pins: Readonly<Record<string, number>>, ranges: Readonly<Record<string, readonly [number, number]>>, characters: readonly number[] | null, glyphs: readonly number[]): Uint8Array => {
    memory().fill(0).set(start);
    const ptr = hb.malloc(font.length);
    if (!ptr) throw new Error("HarfBuzz has no room for the font");
    memory().set(font, ptr);
    const blob = hb.hb_blob_create(ptr, font.length, BLOB_WRITABLE, 0, 0);
    const face = hb.hb_face_create(blob, 0);
    const input = hb.hb_subset_input_create_or_fail();
    if (!input) throw new Error("HarfBuzz could not set up the instance");
    hb.hb_subset_input_keep_everything(input);
    hb.hb_subset_input_set_flags(input, hb.hb_subset_input_get_flags(input) | SET_OVERLAPS_FLAG);
    if (characters) {
      const unicodes = hb.hb_subset_input_unicode_set(input);
      hb.hb_set_clear(unicodes);
      for (const c of characters) hb.hb_set_add(unicodes, c);
      const also = hb.hb_subset_input_glyph_set(input);
      hb.hb_set_clear(also);
      for (const g of glyphs) hb.hb_set_add(also, g);
      hb.hb_subset_input_set_flags(input, hb.hb_subset_input_get_flags(input) & ~NO_PRUNE_UNICODE_RANGES);
    }
    hb.hb_subset_input_pin_all_axes_to_default(input, face);
    for (const [tag, v] of Object.entries(pins)) {
      if (!hb.hb_subset_input_pin_axis_location(input, face, tagNumber(tag), v)) throw new Error(`HarfBuzz refused ${tag} = ${v}`);
    }
    for (const [tag, [lo, hi]] of Object.entries(ranges)) {
      if (!hb.hb_subset_input_set_axis_range(input, face, tagNumber(tag), lo, hi, NaN)) throw new Error(`HarfBuzz refused ${tag} ${lo} to ${hi}`);
    }
    const out = hb.hb_subset_or_fail(face, input);
    if (!out) throw new Error("HarfBuzz could not make the instance");
    const outBlob = hb.hb_face_reference_blob(out);
    const at = hb.hb_blob_get_data(outBlob, 0), length = hb.hb_blob_get_length(outBlob);
    if (!length) throw new Error("HarfBuzz made an empty font");
    const made = memory().slice(at, at + length);
    if (standsStill(made, font, ranges)) throw new TooLarge("HarfBuzz has no room for these sliders");
    return made;
  };
  return {
    instance(whole, pins, ranges = {}, characters = null, glyphs = []) {
      const font = needed(whole, pins, ranges);
      try {
        return make(font, pins, ranges, characters, glyphs);
      } catch (err) {
        if (!grown()) throw err;
        return make(font, pins, ranges, characters, glyphs);
      }
    },
  };
}

/** The program allowed `MOST` pages of memory, where its own most is written in as many bytes; else as it is. */
function roomier(wasm: BufferSource): BufferSource {
  const b = wasm instanceof ArrayBuffer ? new Uint8Array(wasm.slice(0)) : new Uint8Array(wasm.buffer, wasm.byteOffset, wasm.byteLength).slice();
  let at = 8;
  const number = () => { let n = 0, shift = 0, byte; do { byte = b[at++] ?? 0; n |= (byte & 0x7f) << shift; shift += 7; } while (byte & 0x80); return n >>> 0; };
  while (at < b.length) {
    const id = b[at++], end = number() + at;
    // The section of memories: how many, whether the first has a most, its least and its most.
    if (id === 5 && number() === 1 && b[at++] === 1) {
      number();
      const from = at;
      if (number() < MOST && at - from === 2) { b[from] = (MOST & 0x7f) | 0x80; b[from + 1] = MOST >> 7; }
      return b;
    }
    at = end;
  }
  return b;
}

/** The font without the variations that the kept part of its axes never reaches: HarfBuzz unpacks them all at once, and its memory is too small for a large font's. */
function needed(font: Uint8Array, pins: Readonly<Record<string, number>>, ranges: Readonly<Record<string, readonly [number, number]>>): Uint8Array {
  const tables = readTables(font), gvar = tables.get("gvar"), axes = axisRanges(tables);
  if (!gvar || !axes.length) return font;
  const place = normalizer(tables), [low, high] = [0, 1].map((end) => place(Object.fromEntries(axes.map(({ tag, def }) => [tag, ranges[tag]?.[end] ?? pins[tag] ?? def])))) as [number[], number[]];
  // HarfBuzz may round a place to the unit beside it; the default is exact.
  const less = withinReach(gvar, axes.map((_, k): Reach => [low[k]! && low[k]! - 1, high[k]! && high[k]! + 1]));
  return less === gvar ? font : writeFont(font, tables.set("gvar", less));
}

/** Whether a font kept its sliders and lost what they do to its letters. */
function standsStill(made: Uint8Array, font: Uint8Array, ranges: Readonly<Record<string, readonly [number, number]>>): boolean {
  if (!Object.keys(ranges).length || readTables(made).has("gvar")) return false;
  const tables = readTables(font), gvar = tables.get("gvar");
  return !!gvar && withinReach(gvar, axisRanges(tables).map(({ tag }) => (ranges[tag] ? STILL : WHOLE))) !== gvar;
}
