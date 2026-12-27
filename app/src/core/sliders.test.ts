import { describe, expect, it } from "vitest";
import { reach } from "./axis";
import { parseCatalog } from "./catalog";
import { LANGS, useLang } from "../i18n";
import { BIG_SLIDERS, axisCode, axisLabel, bigSliders, fineStep, fingerHold, flipped, fontAxes, heightAxes, formatDelta, formatValue, nudged, nudgeSize, stepFor, typedValue, type Nudge } from "./sliders";
import data from "../catalog.json";

const fonts = parseCatalog(data).fonts;
const font = (id: string) => fonts.find((f) => f.id === id)!;

describe("big sliders", () => {
  it("are Weight, Width, Slant, Serifs and Softness on every catalog font", () => {
    for (const f of fonts) expect(bigSliders(f).map((s) => s.tag), f.id).toEqual(["wght", "wdth", "slnt", "SERF", "SOFT"]);
  });

  it("use Fraunces's own Softness, and fold serifs only in serif fonts", () => {
    expect(bigSliders(font("fraunces")).find((s) => s.tag === "SOFT")!.axis.synthetic).toBeUndefined();
    const serifs = (id: string) => bigSliders(font(id)).find((s) => s.tag === "SERF")!.axis;
    expect([serifs("literata").min, serifs("montagu-slab").min, serifs("inter").min, serifs("caveat").min]).toEqual([-100, -100, 0, 0]);
    // Past their own ends nothing was drawn, so the slider stops there.
    expect(reach(serifs("literata"))).toEqual({ min: -100, max: 100 });
  });

  it("use the font's own Width and Slant where it has them, and added ones elsewhere", () => {
    const own = (id: string) => bigSliders(font(id)).filter((s) => !s.axis.synthetic).map((s) => s.tag);
    expect(own("roboto-flex")).toEqual(["wght", "wdth", "slnt"]);
    expect(own("recursive")).toEqual(["wght", "slnt"]);
    expect(own("inter")).toEqual(["wght"]);
    expect(fonts.filter((f) => f.axes.some((a) => a.tag === "wdth" && !a.synthetic)).length).toBe(6);
  });

  it("carry the font's own range", () => {
    expect(bigSliders(font("fraunces"))[0]!.axis).toEqual(font("fraunces").axes.find((a) => a.tag === "wght"));
  });

  it("have unique keys and tags", () => {
    expect(new Set(BIG_SLIDERS.map((s) => s.key)).size).toBe(BIG_SLIDERS.length);
    expect(new Set(BIG_SLIDERS.map((s) => s.tag)).size).toBe(BIG_SLIDERS.length);
  });

  it("show Slant as lean to the right: slnt turned around, reach and break points too", () => {
    const axis = { tag: "slnt", min: -15, default: 0, max: 0, breaksBelow: -20 };
    const f = flipped(axis);
    expect(f).toEqual({ tag: "slnt", min: 0, default: 0, max: 15, breaksAbove: 20 });
    expect(reach(f)).toEqual({ min: -reach(axis).max, max: -reach(axis).min });
  });
});

describe("font axes", () => {
  it("list the font's own axes the big sliders don't show", () => {
    expect(fontAxes(font("fraunces")).map((a) => a.tag)).toEqual(["opsz", "WONK"]);
    expect(fontAxes(font("caveat"))).toEqual([]);
  });

  it("name every axis of every catalog font, Roboto Flex's parametric ones by the font's own names", () => {
    expect(fontAxes(font("fraunces")).map((a) => axisLabel(a.tag))).toEqual(["Optical size", "Wonky"]);
    expect(fontAxes(font("roboto-flex")).map((a) => axisLabel(a.tag))).toEqual(["Optical size", "Grade", "Thick stroke", "Thin stroke", "Counter width"]);
    const heights = ["Uppercase height", "Lowercase height", "Ascender height", "Descender depth"];
    expect(heightAxes(font("roboto-flex")).map((a) => axisLabel(a.tag))).toEqual([...heights, "Figure height"]);
    expect(heightAxes(font("fraunces")).map((a) => axisLabel(a.tag))).toEqual(heights);
    for (const lang of LANGS) {
      useLang(lang.code);
      for (const f of fonts) for (const a of [...fontAxes(f), ...heightAxes(f)]) expect(axisLabel(a.tag), `${lang.code} ${f.id} ${a.tag}`).not.toBe(a.tag);
    }
    useLang("en");
  });

  it("show an axis's code only where it has a name of its own", () => {
    expect(axisCode("XOPQ")).toBe("XOPQ");
    expect(axisCode("ZZZZ")).toBeNull();
  });
});

describe("slider numbers", () => {
  it("step finely on short ranges and in whole numbers on long ones", () => {
    expect(stepFor({ tag: "MONO", min: 0, default: 0, max: 1 })).toBe(0.01);
    expect(stepFor({ tag: "slnt", min: -15, default: 0, max: 0 })).toBe(0.1);
    expect(stepFor({ tag: "wght", min: 100, default: 400, max: 900 })).toBe(1);
  });

  it("print values and differences without float noise", () => {
    expect(formatValue(700, 1)).toBe("700");
    expect(formatValue(0.30000000000000004, 0.01)).toBe("0.3");
    expect(formatValue(-7.5, 0.1)).toBe("-7.5");
    expect(formatDelta(700, 400, 1)).toBe("+300");
    expect(formatDelta(75, 100, 1)).toBe("-25");
    expect(formatDelta(0.7, 0.4, 0.01)).toBe("+0.3");
  });
});

describe("an arrow key press", () => {
  const weight = { tag: "wght", min: 100, default: 400, max: 900 };
  const slant = { tag: "slnt", min: -15, default: 0, max: 0 };
  const mono = { tag: "MONO", min: 0, default: 0, max: 1 };
  const press = (axis: typeof weight, value: number, dir: 1 | -1, nudge: Nudge, lo = axis.min, hi = axis.max) =>
    nudged(value, dir * nudgeSize(axis, nudge), lo, hi, fineStep(axis));

  it("moves one unit, ten with Shift and a tenth with Ctrl", () => {
    expect(press(weight, 400, 1, "step")).toBe(401);
    expect(press(weight, 400, -1, "coarse")).toBe(390);
    expect(press(weight, 400, 1, "fine")).toBe(400.1);
    expect(press(slant, -4.7, 1, "step")).toBe(-3.7);
    expect(press(slant, -4.7, -1, "coarse")).toBe(-14.7);
    expect(press(slant, -4.7, 1, "fine")).toBe(-4.6);
  });
  it("moves a tenth on short ranges, all of it with Shift and a hundredth with Ctrl", () => {
    expect(press(mono, 0.5, 1, "step")).toBe(0.6);
    expect(press(mono, 0.5, -1, "coarse")).toBe(0);
    expect(press(mono, 0.5, 1, "fine")).toBe(0.51);
  });
  it("stops at the slider's ends", () => {
    expect(press(weight, 895, 1, "coarse")).toBe(900);
    expect(press(weight, 100.04, -1, "fine")).toBe(100);
    expect(press(weight, 1295, 1, "coarse", -50, 1300)).toBe(1300);
    expect(press(slant, -0.3, 1, "step")).toBe(0);
    expect(Object.is(press(slant, -0.3, 1, "step"), -0)).toBe(false);
  });
  it("adds up without float noise", () => {
    let v = 400;
    for (let i = 0; i < 7; i++) v = press(weight, v, 1, "fine");
    expect(v).toBe(400.7);
    expect(formatValue(v, fineStep(weight))).toBe("400.7");
    expect(formatValue(401, fineStep(weight))).toBe("401");
  });
});

describe("a typed slider number", () => {
  it("reads either decimal mark, a sign and a unit", () => {
    expect(typedValue("650", 100, 1000, 1)).toBe(650);
    expect(typedValue(" 1,5 ", 0, 3, 0.1)).toBe(1.5);
    expect(typedValue("1.5", 0, 3, 0.1)).toBe(1.5);
    expect(typedValue("%85", 50, 150, 1)).toBe(85);
    expect(typedValue("85%", 50, 150, 1)).toBe(85);
    expect(typedValue("−12°", -20, 20, 0.1)).toBe(-12);
    expect(typedValue("+.5", 0, 1, 0.01)).toBe(0.5);
  });
  it("lands on the step grid inside the slider's ends", () => {
    expect(typedValue("650.4", 100, 1000, 1)).toBe(650);
    expect(typedValue("5000", 100, 1300, 1)).toBe(1300);
    expect(typedValue("-5000", -300, 1300, 1)).toBe(-300);
    expect(typedValue("0.123", 0, 1, 0.01)).toBe(0.12);
    expect(typedValue("-0.001", -1, 1, 0.01)).toBe(0);
    expect(Object.is(typedValue("-0.001", -1, 1, 0.01), -0)).toBe(false);
  });
  it("is null for anything that is not a number", () => {
    for (const bad of ["", " ", "abc", "1,2,3", "1.2.3", "--4", "4-", "1e3", "Infinity", "%"]) expect(typedValue(bad, 0, 1000, 1), bad).toBeNull();
  });
});

describe("a finger on a slider", () => {
  const touched = () => { const f = fingerHold(); f.down(100, 100); expect(f.holds(915)).toBe(true); return f; };

  it("changes nothing when it scrolls the page", () => {
    const f = touched();
    f.move(103, 88); f.move(160, 40);
    expect(f.holds(940)).toBe(true);
    expect(f.up()).toBeNull();
  });

  it("sets the number where it is lifted without moving", () => {
    const f = touched();
    f.move(102, 101);
    expect(f.up()).toBe(915);
  });

  it("slides once it goes sideways, and a mouse always does", () => {
    const f = touched();
    f.move(112, 103);
    expect(f.holds(930)).toBe(false);
    expect(f.up()).toBeNull();
    expect(fingerHold().holds(500)).toBe(false);
  });

  it("changes nothing when the browser takes the finger over", () => {
    const f = touched();
    f.cancel();
    expect(f.up()).toBeNull();
  });
});
