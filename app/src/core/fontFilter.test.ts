import { describe, expect, it } from "vitest";
import catalog from "../catalog.json";
import { parseCatalog } from "./catalog";
import { FONT_FILTERS, fontFilters } from "./fontFilter";

const fonts = parseCatalog(catalog).fonts;
const font = (id: string) => fonts.find((f) => f.id === id)!;

describe("font filters", () => {
  it("names what a font can do beyond Weight", () => {
    expect(fontFilters(font("roboto-flex"))).toEqual(["wdth", "opsz", "slnt", "own"]);
    expect(fontFilters(font("fraunces"))).toEqual(["opsz", "own"]);
    expect(fontFilters(font("nunito"))).toEqual([]);
  });

  it("finds the fonts that may be sold: Fontbend's own", () => {
    expect(fontFilters({ ...font("nunito"), own: true })).toEqual(["sell"]);
  });

  it("finds fonts for every filter in the catalog, counted from its axes", () => {
    const count = (f: (typeof FONT_FILTERS)[number]) => fonts.filter((x) => fontFilters(x).includes(f)).length;
    // Own axes: Roboto Flex, Recursive, Commissioner, Geologica, Science Gothic, Fraunces, Shantell Sans, Sono.
    expect(FONT_FILTERS.map(count)).toEqual([0, 6, 9, 5, 8]);
  });
});
