/**
 * Room for glyphs after a font's own: every table that counts glyphs grown (maxp, hmtx with all advances written out,
 * hhea, post), and those that list every glyph and would be short dropped: hdmx, LTSH, the vertical metrics.
 * gvar and HVAR are the caller's, as is what the new glyphs draw (newaxes' writeGlyphs, into `grown`).
 */
import { advanceOffset, lsbOffset } from "./newaxes";
import { view } from "./sfnt";

const DROPPED = ["hdmx", "LTSH", "vhea", "vmtx", "VVAR", "VORG", "DSIG"];

/** `tables` with a glyph for each of `names`, still empty: `grown` to write their outlines from, `out` the font so far. */
export function moreGlyphs(tables: ReadonlyMap<string, Uint8Array>, names: readonly string[]): { grown: Map<string, Uint8Array>; out: Map<string, Uint8Array> } {
  const need = (tag: string) => tables.get(tag) ?? (() => { throw new Error(`moreGlyphs: no ${tag} table`); })();
  const count = view(need("maxp")).getUint16(4), total = count + names.length;
  if (total > 0xffff) throw new Error("moreGlyphs: too many glyphs");
  const hhea = need("hhea").slice(), hmtx = need("hmtx"), maxp = need("maxp").slice();
  const full = new Uint8Array(total * 4), fv = view(full);
  for (let g = 0; g < count; g++) {
    fv.setUint16(g * 4, view(hmtx).getUint16(advanceOffset(need("hhea"), g)));
    fv.setInt16(g * 4 + 2, view(hmtx).getInt16(lsbOffset(need("hhea"), g)));
  }
  view(hhea).setUint16(34, total);
  view(maxp).setUint16(4, total);
  const grown = new Map(tables).set("hhea", hhea).set("hmtx", full).set("maxp", maxp);
  const out = new Map(tables).set("hhea", hhea), post = tables.get("post");
  if (post) out.set("post", namedPost(post, names));
  for (const tag of DROPPED) out.delete(tag);
  return { grown, out };
}

/** The post table with a name for each added glyph, so every other glyph keeps its own; a table without names stays without. */
function namedPost(post: Uint8Array, added: readonly string[]): Uint8Array {
  const v = view(post);
  if (v.getUint32(0) !== 0x00020000) {
    const bare = post.slice(0, 32);
    view(bare).setUint32(0, 0x00030000);
    return bare;
  }
  const count = v.getUint16(32), textAt = 34 + count * 2;
  let own = 0, end = textAt;
  while (end < post.length && end + 1 + post[end]! <= post.length) { end += 1 + post[end]!; own++; }
  const names = added.map((name) => new TextEncoder().encode(name));
  const out = new Uint8Array(end + added.length * 2 + names.reduce((n, x) => n + 1 + x.length, 0)), w = view(out);
  out.set(post.subarray(0, textAt));
  w.setUint16(32, count + added.length);
  // The first 258 numbers are the standard names every such table shares.
  added.forEach((_, i) => w.setUint16(textAt + i * 2, 258 + own + i));
  let at = textAt + added.length * 2;
  out.set(post.subarray(textAt, end), at);
  at += end - textAt;
  for (const n of names) { out[at] = n.length; out.set(n, at + 1); at += 1 + n.length; }
  return out;
}
