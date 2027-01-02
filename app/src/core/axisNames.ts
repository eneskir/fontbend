/**
 * What the axes Fontbend adds are called inside a variable font: their names in fvar, the weights design apps
 * list as styles, and the same in STAT, which Windows and design apps read to name a style.
 */
import { addNames } from "./names";
import { view } from "./sfnt";

/** What each usual weight is called in a font; the same in every language, as type names are. */
export const WEIGHT_NAMES: Readonly<Record<number, string>> = { 100: "Thin", 200: "ExtraLight", 300: "Light", 400: "Regular", 500: "Medium", 600: "SemiBold", 700: "Bold", 800: "ExtraBold", 900: "Black" };
export const WEIGHTS: readonly number[] = Object.keys(WEIGHT_NAMES).map(Number);

/** What a style of this weight is called: "Thin", "Italic", "Black Italic"; undefined between the named weights. */
export const styleName = (weight: number, lean: boolean): string | undefined => {
  const name = WEIGHT_NAMES[weight];
  return !lean || !name ? name : weight === 400 ? "Italic" : `${name} Italic`;
};

const AXIS_NAMES: Readonly<Record<string, string>> = { wght: "Weight", SERF: "Serifs", SOFT: "Softness", YTUC: "Uppercase Height", YTLC: "Lowercase Height", YTAS: "Ascender Height", YTDE: "Descender Depth" };
const ONE = 65536;

/**
 * Names the `added` axes the font still varies along, in place. A Weight among them gets a named style at each of
 * `weights` it reaches; a font whose own styles are listed already keeps that list.
 */
export function nameAxes(tables: Map<string, Uint8Array>, added: readonly string[], weights: readonly number[] = WEIGHTS, lean = false): void {
  const fvar = tables.get("fvar")!, v = view(fvar), axesAt = v.getUint16(4), axisSize = v.getUint16(10);
  const axes = Array.from({ length: v.getUint16(8) }, (_, i) => {
    const at = axesAt + i * axisSize;
    return { tag: String.fromCharCode(...fvar.subarray(at, at + 4)), min: v.getInt32(at + 4) / ONE, base: v.getInt32(at + 8), max: v.getInt32(at + 12) / ONE, name: at + 18 };
  });
  const own = axes.filter((a) => added.includes(a.tag) && AXIS_NAMES[a.tag]);
  if (!own.length) return;
  const wght = v.getUint16(12) === 0 ? own.find((a) => a.tag === "wght") : undefined;
  const stops = wght ? weights.filter((w) => w >= wght.min && w <= wght.max) : [];
  const { name, ids } = addNames(tables.get("name")!, [...own.map((a) => AXIS_NAMES[a.tag]!), ...stops.map((w) => styleName(w, lean)!)]);
  const styles = ids.slice(own.length);
  tables.set("name", name);

  const size = stops.length ? 4 + axes.length * 4 : v.getUint16(14), at = axesAt + axes.length * axisSize;
  const out = new Uint8Array(stops.length ? at + stops.length * size : fvar.length), w = view(out);
  out.set(stops.length ? fvar.subarray(0, at) : fvar);
  own.forEach((a, i) => w.setUint16(a.name, ids[i]!));
  if (stops.length) { w.setUint16(12, stops.length); w.setUint16(14, size); }
  stops.forEach((stop, i) => {
    w.setUint16(at + i * size, styles[i]!);
    axes.forEach((a, k) => w.setInt32(at + i * size + 4 + k * 4, a === wght ? stop * ONE : a.base));
  });
  tables.set("fvar", out);
  tables.set("STAT", withAxes(tables.get("STAT"), own.map((a, i) => ({ tag: a.tag, name: ids[i]!, stops: a === wght ? stops.map((stop, k) => ({ at: stop, name: styles[k]! })) : [] })), styles[stops.indexOf(400)] ?? 2));
}

type StatAxis = { readonly tag: string; readonly name: number; readonly stops: readonly { readonly at: number; readonly name: number }[] };

/** STAT with `added` axes and what their stops are called. `plain`: the name of a style with nothing to say, in a font that had no STAT; Regular goes unsaid beside other names. */
function withAxes(stat: Uint8Array | undefined, added: readonly StatAxis[], plain: number): Uint8Array {
  const v = stat && view(stat), axisSize = v ? v.getUint16(4) : 8, count = v ? v.getUint16(6) : 0, axesAt = v ? v.getUint32(8) : 0;
  const values = v ? v.getUint16(12) : 0, valuesAt = v ? v.getUint32(14) : 0;
  const stops = added.flatMap((a, i) => a.stops.map((s) => ({ ...s, axis: count + i })));
  const axes = 20, offsets = axes + (count + added.length) * axisSize, listed = values + stops.length;
  // The old values keep their bytes after the longer list of offsets, which counts from its own start.
  const old = v && values ? stat!.subarray(valuesAt + values * 2) : new Uint8Array(0), kept = offsets + listed * 2, fresh = kept + old.length + (old.length % 2);
  const out = new Uint8Array(fresh + stops.length * 12), w = view(out);
  w.setUint16(0, 1); w.setUint16(2, v ? Math.max(1, v.getUint16(2)) : 1); w.setUint16(4, axisSize); w.setUint16(6, count + added.length); w.setUint32(8, axes);
  w.setUint16(12, listed); w.setUint32(14, listed ? offsets : 0);
  w.setUint16(18, v && v.getUint16(2) >= 1 ? v.getUint16(18) : plain);
  if (stat) out.set(stat.subarray(axesAt, axesAt + count * axisSize), axes);
  added.forEach((a, i) => {
    const at = axes + (count + i) * axisSize;
    out.set([...a.tag].map((c) => c.charCodeAt(0)), at);
    w.setUint16(at + 4, a.name); w.setUint16(at + 6, count + i);
  });
  for (let i = 0; i < values; i++) w.setUint16(offsets + i * 2, v!.getUint16(valuesAt + i * 2) + stops.length * 2);
  out.set(old, kept);
  stops.forEach((s, i) => {
    const at = fresh + i * 12;
    w.setUint16(offsets + (values + i) * 2, at - offsets);
    w.setUint16(at, 1); w.setUint16(at + 2, s.axis); w.setUint16(at + 4, s.at === 400 ? 2 : 0); w.setUint16(at + 6, s.name); w.setInt32(at + 8, s.at * ONE);
  });
  return out;
}

/** `fvar` with its named weights known by this font's name, no longer by the PostScript names of the font it came from. */
export function ownInstances(fvar: Uint8Array): Uint8Array {
  const out = fvar.slice(), v = view(out), axes = v.getUint16(8), size = v.getUint16(14), start = v.getUint16(4) + axes * v.getUint16(10);
  if (size === 6 + 4 * axes) for (let i = 1; i <= v.getUint16(12); i++) v.setUint16(start + i * size - 2, 0xffff);
  return out;
}
