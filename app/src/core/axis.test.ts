import { describe, expect, it } from "vitest";
import { breakPast, brokenLetters, clampToReach, DOTP, isBeyond, reach, SERF, SOFT, withSynthetic, type Axis } from "./axis";

// Roboto Flex's weight and slant axes; slant's range ends at its default.
const weight: Axis = { tag: "wght", min: 100, default: 400, max: 1000 };
const slant: Axis = { tag: "slnt", min: -10, default: 0, max: 0 };

describe("reach", () => {
  it("grows each side by half its own span", () => {
    expect(reach(weight)).toEqual({ min: -50, max: 1300 });
  });

  it("lets a side with no range borrow the other side's span", () => {
    expect(reach(slant)).toEqual({ min: -15, max: 5 });
  });
});

describe("withSynthetic", () => {
  it("adds the axes a font lacks after its own, and folds serifs only in a serif font", () => {
    const tags = (axes: readonly Axis[]) => axes.map((a) => `${a.tag} ${a.min}..${a.max}${a.synthetic ? ` ${a.synthetic}` : ""}`);
    expect(tags(withSynthetic([weight], true))).toEqual(["wght 100..1000", "wdth 75..125 map", "slnt -12..0 map", "SERF -100..100 drawn", "SOFT 0..100 drawn", "DOTP 0..1 switch", "DOTG -100..200 dot", "DOTZ 50..200 dot", "DOTS 0..100 dot", "YTUC 75..130 drawn", "YTLC 75..120 drawn", "YTAS 88..130 drawn", "YTDE 60..150 drawn"]);
    expect(withSynthetic([weight], false).find((a) => a.tag === "SERF")).toEqual({ ...SERF, min: 0 });
    const ownSoftness: Axis = { tag: "SOFT", min: 0, default: 0, max: 100 };
    expect(withSynthetic([weight, slant, ownSoftness], true).map((a) => a.tag)).toEqual(["wght", "slnt", "SOFT", "wdth", "SERF", "DOTP", "DOTG", "DOTZ", "DOTS", "YTUC", "YTLC", "YTAS", "YTDE"]);
  });

  it("lets a drawn axis reach only its own ends", () => {
    expect(reach(SOFT)).toEqual({ min: 0, max: 100 });
    expect(clampToReach(SERF, -140)).toBe(-100);
    expect(reach(DOTP)).toEqual({ min: 0, max: 1 });
  });
});

describe("clampToReach", () => {
  it("keeps values inside the reach, past the font's own range too", () => {
    expect(clampToReach(weight, 640)).toBe(640);
    expect(clampToReach(weight, 1200)).toBe(1200);
    expect(clampToReach(slant, 4)).toBe(4);
  });

  it("pulls values outside the reach to the nearest end", () => {
    expect(clampToReach(weight, -400)).toBe(-50);
    expect(clampToReach(weight, 5000)).toBe(1300);
  });
});

describe("isBeyond", () => {
  it("tells values past the font's own range", () => {
    expect([isBeyond(weight, 1000), isBeyond(weight, 1001), isBeyond(slant, 0.5), isBeyond(slant, -10)]).toEqual([false, true, true, false]);
  });
});

describe("breakPast", () => {
  // Fraunces's weight as the catalog measures it: the default is the heaviest, letters break below -66.18 and above 1247.08.
  const fraunces: Axis = { tag: "wght", min: 100, default: 900, max: 900, breaksBelow: -66.18, breaksAbove: 1247.08 };
  it("names the break point a value has passed", () => {
    expect([breakPast(fraunces, 0), breakPast(fraunces, -66.18), breakPast(fraunces, -67), breakPast(fraunces, 1247), breakPast(fraunces, 1248)]).toEqual([null, null, -66.18, null, 1247.08]);
  });
  it("finds none on an axis with no break point", () => {
    expect([breakPast(weight, -50), breakPast(weight, 1300)]).toEqual([null, null]);
  });
});

describe("brokenLetters", () => {
  const axis: Axis = { tag: "wght", min: 100, default: 400, max: 900, breaksBelow: 50, breaksAbove: 1000,
    letters: { below: { x: 20, A: 50, ğ: 50 }, above: { Q: 1000, "7": 1100 } } };
  it("names each letter past the value where it starts to break, in the order of NAMED_LETTERS", () => {
    expect(brokenLetters(axis, 50)).toEqual([]);
    expect(brokenLetters(axis, 49)).toEqual(["A", "ğ"]);
    expect(brokenLetters(axis, 10)).toEqual(["A", "x", "ğ"]);
    expect(brokenLetters(axis, 1000)).toEqual([]);
    expect(brokenLetters(axis, 1050)).toEqual(["Q"]);
    expect(brokenLetters(axis, 1200)).toEqual(["Q", "7"]);
  });
  it("names none inside the range, nor where the catalog names no letter", () => {
    expect(brokenLetters(axis, 400)).toEqual([]);
    const { letters: _, ...unnamed } = axis;
    expect(brokenLetters(unnamed, 10)).toEqual([]);
  });
});
