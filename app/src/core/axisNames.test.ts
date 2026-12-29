import { expect, it } from "vitest";
import { nameAxes, ownInstances } from "./axisNames";
import { blankFont } from "./blank";
import { inter } from "./fixtures";
import { readNames } from "./names";
import { STRAIGHT, withNewAxes } from "./newaxes";
import { seedVariable } from "./seed";
import { readTables, tagAt, view } from "./sfnt";

const axis = (tag: string, min: number, base: number, max: number) => ({ tag, min, default: base, max });
/** The font with axes added as core/synth adds them, then named. */
function named(font: Uint8Array, axes: ReturnType<typeof axis>[], ...rest: [weights?: readonly number[], lean?: boolean]) {
  const tables = withNewAxes(readTables(font), axes, axes.map(() => STRAIGHT));
  nameAxes(tables, axes.map((a) => a.tag), ...rest);
  return tables;
}
function read(tables: Map<string, Uint8Array>) {
  const names = readNames(tables.get("name")!), text = (id: number) => names.find((r) => r.id === id)?.text;
  const fvar = tables.get("fvar")!, f = view(fvar), n = f.getUint16(8), first = f.getUint16(4), at = first + n * 20, size = f.getUint16(14);
  const stat = tables.get("STAT")!, s = view(stat), axesAt = s.getUint32(8), values = s.getUint32(14), wide = s.getUint16(4);
  const tags = Array.from({ length: s.getUint16(6) }, (_, i) => tagAt(stat, axesAt + i * wide));
  return {
    axes: Array.from({ length: n }, (_, i) => [tagAt(fvar, first + i * 20), text(f.getUint16(first + i * 20 + 18))]),
    styles: Array.from({ length: f.getUint16(12) }, (_, i) => [text(f.getUint16(at + i * size)), ...Array.from({ length: n }, (_, k) => f.getInt32(at + i * size + 4 + k * 4) / 65536)]),
    stat: tags.map((tag, i) => [tag, text(s.getUint16(axesAt + i * wide + 4))]),
    values: Array.from({ length: s.getUint16(12) }, (_, i) => { const v = values + s.getUint16(values + i * 2); return [s.getUint16(v), tags[s.getUint16(v + 2)], text(s.getUint16(v + 6)), s.getInt32(v + 8) / 65536]; }),
  };
}

it("names a drawn Weight and lists its weights as styles, the other axes at rest", () => {
  const font = read(named(seedVariable(blankFont()), [axis("wght", 350, 400, 800), axis("SERF", 0, 0, 100)]));
  expect(font.axes).toEqual([["wght", "Weight"], ["SERF", "Serifs"]]);
  expect(font.styles).toEqual([["Regular", 400, 0], ["Medium", 500, 0], ["SemiBold", 600, 0], ["Bold", 700, 0], ["ExtraBold", 800, 0]]);
  expect(font.stat).toEqual(font.axes);
  expect(font.values).toEqual([400, 500, 600, 700, 800].map((w, i) => [1, "wght", font.styles[i]![0], w]));
});

it("calls the styles of a leaning font italic", () => {
  expect(read(named(seedVariable(blankFont()), [axis("wght", 100, 400, 900)], [400, 700], true)).styles.map((s) => s[0])).toEqual(["Italic", "Bold Italic"]);
});

it("keeps a font's own axes, styles and their names", () => {
  const before = read(new Map(readTables(inter))), after = read(named(inter, [axis("SERF", 0, 0, 100), axis("SOFT", 0, 0, 100)]));
  expect(after.axes).toEqual([...before.axes, ["SERF", "Serifs"], ["SOFT", "Softness"]]);
  expect(after.styles).toEqual(before.styles.map((s) => [...s, 0, 0]));
  expect(after.stat).toEqual([...before.stat, ["SERF", "Serifs"], ["SOFT", "Softness"]]);
  expect(after.values).toEqual(before.values);
  expect(after.values.length).toBeGreaterThan(3);
});

it("leaves a font alone when no added axis is left in it", () => {
  const tables = new Map(readTables(inter)), was = [...tables.values()];
  nameAxes(tables, ["SERF", "wght"].slice(0, 1));
  expect([...tables.values()]).toEqual(was);
});

it("gives named weights no PostScript name of the font they came from", () => {
  const fvar = readTables(inter).get("fvar")!, own = ownInstances(fvar), v = view(own), axes = v.getUint16(8), size = v.getUint16(14), start = v.getUint16(4) + axes * v.getUint16(10);
  expect(own).toHaveLength(fvar.length);
  if (size === 6 + 4 * axes) for (let i = 1; i <= v.getUint16(12); i++) expect(v.getUint16(start + i * size - 2)).toBe(0xffff);
  else expect(own).toEqual(fvar);
});
