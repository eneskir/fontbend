/**
 * Sets a line of text as a browser does: which glyphs, and where, with the font's kerning, ligatures and local forms.
 * HarfBuzz's shaping build (harfbuzzjs `harfbuzz.wasm`), called through its raw exports; it reads fonts of fixed values.
 */

type Exports = {
  memory: WebAssembly.Memory;
  __wasm_call_ctors(): void;
  malloc(size: number): number;
  free(ptr: number): void;
  hb_blob_create(data: number, length: number, mode: number, user: number, destroy: number): number;
  hb_blob_destroy(blob: number): void;
  hb_face_create(blob: number, index: number): number;
  hb_face_destroy(face: number): void;
  hb_font_create(face: number): number;
  hb_font_destroy(font: number): void;
  hb_buffer_create(): number;
  hb_buffer_destroy(buffer: number): void;
  hb_buffer_add_utf16(buffer: number, text: number, length: number, offset: number, count: number): void;
  hb_buffer_guess_segment_properties(buffer: number): void;
  hb_buffer_set_language(buffer: number, language: number): void;
  hb_buffer_get_length(buffer: number): number;
  hb_buffer_get_glyph_infos(buffer: number, length: number): number;
  hb_buffer_get_glyph_positions(buffer: number, length: number): number;
  hb_language_from_string(text: number, length: number): number;
  hb_shape(font: number, buffer: number, features: number, count: number): void;
};

/** A glyph and its place from the line's start, in font units; `at` is where in the text its letter stands. */
export type Placed = { readonly gid: number; readonly x: number; readonly y: number; readonly at: number };
export type Line = { readonly glyphs: readonly Placed[]; readonly width: number };
/** Lines of a font in a language, as `en`. */
export type Shaper = (font: Uint8Array, lang: string, lines: readonly string[]) => Line[];

const SCRIPTS = [/\p{Script=Latin}/u, /\p{Script=Cyrillic}/u, /\p{Script=Greek}/u, /\p{L}/u];

/** Where the script changes: a font's kerning and ligatures are kept per script. Digits and signs go with the letters before them. */
export function scriptRuns(text: string): { start: number; end: number }[] {
  const runs: { start: number; end: number }[] = [];
  let start = 0, at = 0, now = -1;
  for (const c of text) {
    const script = SCRIPTS.findIndex((s) => s.test(c));
    if (script >= 0 && now >= 0 && script !== now) { runs.push({ start, end: at }); start = at; }
    if (script >= 0) now = script;
    at += c.length;
  }
  if (at > start) runs.push({ start, end: at });
  return runs;
}

const PAGE = 65536;

/** `start` makes the wasm file's instance with the functions it is given (Vite's `?init` import does). */
export async function loadShaper(start: (imports: WebAssembly.Imports) => Promise<WebAssembly.Instance>): Promise<Shaper> {
  let memory: WebAssembly.Memory;
  // What the build asks of its host: more memory, and what to do when it gives up.
  const env = {
    emscripten_resize_heap: (size: number) => {
      try { memory.grow(Math.ceil(((size >>> 0) - memory.buffer.byteLength) / PAGE)); return 1; } catch { return 0; }
    },
    _abort_js: () => { throw new Error("HarfBuzz stopped"); },
    _setitimer_js: () => 0,
    _emscripten_runtime_keepalive_clear: () => {},
  };
  const hb = (await start({ env, wasi_snapshot_preview1: { proc_exit: () => {} } })).exports as unknown as Exports;
  memory = hb.memory;
  hb.__wasm_call_ctors();

  return (bytes, lang, lines) => {
    const data = hb.malloc(bytes.length);
    new Uint8Array(memory.buffer).set(bytes, data);
    const blob = hb.hb_blob_create(data, bytes.length, 1, 0, 0), face = hb.hb_face_create(blob, 0), font = hb.hb_font_create(face);
    const name = hb.malloc(lang.length);
    new Uint8Array(memory.buffer).set(new TextEncoder().encode(lang), name);
    const language = hb.hb_language_from_string(name, lang.length);
    try {
      return lines.map((line) => {
        const glyphs: Placed[] = [], text = hb.malloc(line.length * 2 + 2);
        new Uint16Array(memory.buffer).set(Array.from({ length: line.length }, (_, i) => line.charCodeAt(i)), text / 2);
        let width = 0;
        for (const { start, end } of scriptRuns(line)) {
          const buffer = hb.hb_buffer_create();
          hb.hb_buffer_add_utf16(buffer, text, line.length, start, end - start);
          hb.hb_buffer_guess_segment_properties(buffer);
          hb.hb_buffer_set_language(buffer, language);
          hb.hb_shape(font, buffer, 0, 0);
          const count = hb.hb_buffer_get_length(buffer), infos = hb.hb_buffer_get_glyph_infos(buffer, 0) / 4, places = hb.hb_buffer_get_glyph_positions(buffer, 0) / 4;
          // Each glyph's number and place take five 32-bit words.
          const words = new Int32Array(memory.buffer);
          for (let i = 0; i < count; i++) {
            const at = places + i * 5;
            glyphs.push({ gid: words[infos + i * 5]!, at: words[infos + i * 5 + 2]!, x: width + words[at + 2]!, y: words[at + 3]! });
            width += words[at]!;
          }
          hb.hb_buffer_destroy(buffer);
        }
        hb.free(text);
        return { glyphs, width };
      });
    } finally {
      hb.free(name);
      hb.hb_font_destroy(font);
      hb.hb_face_destroy(face);
      hb.hb_blob_destroy(blob);
      hb.free(data);
    }
  };
}
