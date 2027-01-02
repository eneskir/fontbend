import { describe, expect, it } from "vitest";
import { fitOutline, parsePath, parseTransform, readOutline, svgContours } from "./svg";

/** Twice the signed area of TrueType points, curves as their control polygon: negative is clockwise. */
function areas(points: { x: number; y: number }[], ends: number[]): number[] {
  let start = 0;
  return ends.map((end) => {
    const pts = points.slice(start, end + 1);
    start = end + 1;
    return pts.reduce((a, p, i) => { const q = pts[(i + 1) % pts.length]!; return a + p.x * q.y - q.x * p.y; }, 0);
  });
}

describe("SVG drawings as letters", () => {
  it("reads every path command, relative and absolute, closing each subpath", () => {
    const c = parsePath("M0 0h10v10H0z m20 0 l10 0 0 10 -10 0Z M40 0 C40 10 50 10 50 0 S60 -10 60 0 Q70 10 80 0 T100 0 A10 10 0 0 1 120 0z");
    expect(c).toHaveLength(3);
    expect(c[1]!.start).toEqual({ x: 20, y: 0 });
    expect(c[2]!.segs.at(-1)!.to.x).toBeCloseTo(120);
    expect(c[2]!.segs.every((s) => s.kind === "L" || s.kind === "Q")).toBe(true);
    expect(() => parsePath("M0 0 X10")).toThrow();
  });

  it("keeps curves close to the cubic they came from", () => {
    const [c] = parsePath("M0,0 C0,552 448,1000 1000,1000", undefined, 0.5);
    for (const s of c!.segs) {
      if (s.kind !== "Q") continue;
      // Every end point lies on the quarter circle's cubic, so within a unit or so of radius 1000 around (1000, 0).
      expect(Math.abs(Math.hypot(s.to.x - 1000, s.to.y) - 1000)).toBeLessThan(1.5);
    }
  });

  it("applies transforms of groups and shapes, and leaves out what is not a filled shape", () => {
    expect(parseTransform("translate(10 20) scale(2)")).toEqual([2, 0, 0, 2, 10, 20]);
    const svg = `<svg viewBox="0 0 100 100"><g transform="translate(10,0)"><rect x="0" y="0" width="10" height="20"/></g>
      <defs><path d="M0 0h50v50z"/></defs><path d="M0 0h5v5z" fill="none" stroke="#000"/><text>A</text><circle cx="50" cy="50" r="10"/></svg>`;
    const { contours, skipped, box } = svgContours(svg);
    expect(contours).toHaveLength(2);
    expect(contours[0]!.start).toEqual({ x: 10, y: 0 });
    expect(skipped).toBe(2);
    expect(box).toEqual({ x: 0, y: 0, w: 100, h: 100 });
  });

  it("fits the drawing to the cap height on the baseline, ink clockwise and holes the other way", () => {
    // A ring drawn as two same-direction circles, as an even-odd export does.
    const svg = `<svg viewBox="0 0 200 200"><path fill-rule="evenodd" d="M100 0A100 100 0 1 1 100 200A100 100 0 1 1 100 0ZM100 50A50 50 0 1 1 100 150A50 50 0 1 1 100 50Z"/></svg>`;
    const fit = fitOutline(svg, 700)!;
    const g = readOutline(fit.outline.d, 2000)!;
    const ys = g.points.map((p) => p.y), xs = g.points.map((p) => p.x);
    expect(Math.min(...ys)).toBe(0);
    expect(Math.max(...ys)).toBeCloseTo(1400, -1);
    expect(Math.min(...xs)).toBe(100);
    expect(fit.outline.advance).toBe(800);
    const [outer, hole] = areas(g.points, g.ends);
    expect(outer).toBeLessThan(0);
    expect(hole).toBeGreaterThan(0);
    expect(fitOutline("<svg><text>A</text></svg>", 700)).toBeNull();
  });

  it("reads back only outlines it wrote", () => {
    expect(readOutline("M0 0L10 0L10 10Z", 1000)).toEqual({ points: [{ x: 0, y: 0, on: true }, { x: 10, y: 0, on: true }, { x: 10, y: 10, on: true }], ends: [2] });
    for (const bad of ["", "M0 0L10 0", "M0 0C1 1 2 2 3 3Z", "M0.5 0L1 1Z"]) expect(readOutline(bad, 1000)).toBeNull();
  });
});

describe("What an SVG shows", () => {
  const of = (shape: string) => svgContours(`<svg viewBox="0 0 100 100"><g>${shape}</g></svg>`).contours.length;
  it("ends at a number that belongs to no command", () => {
    expect(() => parsePath("M0 0H9V9Z 5 5L1 1")).toThrow();
  });
  it("reads corners that follow a start without a command of their own, and refuses a letter too wide for a font", () => {
    expect(parsePath("M0 0 10 0 10 10Z")).toEqual(parsePath("M0 0L10 0L10 10Z"));
    expect(parsePath("m5 5 10 0 0 10z")).toEqual(parsePath("M5 5L15 5L15 15Z"));
    expect(() => fitOutline('<svg><path d="M0 0L200 0L200 1Z"/></svg>', 700)).toThrow("too wide");
  });
  it("keeps two shapes that overlap solid, and a shape within another as its hole", () => {
    const of = (x: number, y: number, side: number) => { const all = readOutline(fitOutline(`<svg><rect width="10" height="10"/><rect x="${x}" y="${y}" width="${side}" height="${side}"/></svg>`, 700)!.outline.d, 1000)!, turn = (from: number, to: number) => { const p = all.points.slice(from, to); return Math.sign(p.reduce((n, a, i) => { const b = p[(i + 1) % p.length]!; return n + a.x * b.y - b.x * a.y; }, 0)); }; return [turn(0, 4), turn(4, 8)]; };
    expect(of(5, 5, 10)).toEqual([-1, -1]);
    expect(of(2, 2, 4)).toEqual([-1, 1]);
  });
  it("reads lengths in px, and leaves out what can't be seen", () => {
    expect(of('<rect width="50px" height=" 20PX "/>')).toBe(1);
    expect(["opacity='0'", 'style="opacity:0%"', 'fill-opacity="0.0"'].map((a) => of(`<rect width="5" height="5" ${a}/>`))).toEqual([0, 0, 0]);
    expect(of('<g opacity="0"><rect width="5" height="5" opacity="1"/></g>')).toBe(0);
    expect(of('<g fill-opacity="0"><rect width="5" height="5" fill-opacity=".5"/></g>')).toBe(1);
  });

  it("fills a solid shape that comes out of a slanted one, and keeps a hole that touches its edge", () => {
    const turns = (svg: string) => { const { points, ends } = readOutline(fitOutline(svg, 700)!.outline.d, 1000)!; return areas(points, ends).map(Math.sign); };
    expect(turns('<path d="M0 0H100L0 100Z"/><rect x="20" y="20" width="60" height="60"/>')).toEqual([-1, -1]);
    expect(turns('<path d="M0 0H100V100H0ZM0 20H60V80H0Z"/>')).toEqual([-1, 1]);
    expect(turns('<path d="M50 0A50 50 0 1 0 50 100A50 50 0 1 0 50 0ZM50 2A48 48 0 1 0 50 98A48 48 0 1 0 50 2Z"/>')).toEqual([-1, 1]);
  });

  it("leaves out what can't be seen, however that is written, and refuses a letter no font holds", () => {
    const seen = '<rect width="10" height="10"/>', wide = (how: string) => fitOutline(`${seen}<rect x="20" width="50" height="10" ${how}/>`, 700)!.outline.advance;
    for (const how of ['opacity=" 0 "', 'opacity="0e0"', 'fill="#0000"', 'fill="#00000000"', 'style="opacity:1;opacity:0"', 'style="Opacity : 0"']) expect(wide(how), how).toBe(800);
    for (const how of ['opacity="0.5"', 'fill="#000"', 'style="opacity:0;opacity:1"']) expect(wide(how), how).toBeGreaterThan(800);
    expect(() => fitOutline('<rect width="12" height="1"/>', 700)).toThrow("too wide");
    expect(() => fitOutline(`<path d="M0 0${"L10 10L20 0".repeat(75000)}Z"/>`, 700)).toThrow("too many points");
  });

  const H = "M20 10h15v35h30v-35h15v90h-15v-40h-30v40h-15z", alone = fitOutline(`<svg><path d="${H}"/></svg>`, 700)!.outline;
  const fitted = (inner: string, root = "") => fitOutline(`<svg viewBox="0 0 100 110" ${root}>${inner}</svg>`, 700)!.outline;

  it("leaves out a frame that the drawing's style sheet makes invisible", () => {
    const frame = (css: string, marks: string) => fitted(`<defs><style>${css}</style></defs><path class="b" d="${H}"/><rect ${marks} width="100" height="110"/>`);
    for (const [css, marks] of [
      [".a{fill:none;}.b{fill:#000;}", 'class="a"'], ["/* frame */ .b, .a { stroke: red; fill : none } .b{fill:#000}", 'class="x a"'], ["<![CDATA[.a{display:none}]]>", 'class="a"'],
      ["#f{opacity:0}", 'id="f"'], ["rect{fill:none !important}", ""], ["@media print{.b{fill:none}} .a{fill:none}", 'class="a"'], ["rect.a{fill:none}.a{fill:red}", 'class="a" fill="red"'],
    ] as const) expect(frame(css, marks), css).toEqual(alone);
    // Its own style comes first, and a rule for elements inside others is not one for all.
    for (const [css, marks] of [[".a{fill:none}", 'class="a" style="fill:red"'], ["g .a{fill:none}", 'class="a"'], [".a{fill:none}", 'class="ab"']] as const) expect(frame(css, marks), css).not.toEqual(alone);
  });

  it("takes white under a drawing for its paper, and keeps white that is ink or cuts into it", () => {
    for (const white of ["white", "#fff", "#FFFFFF", "rgb(255, 255, 255)", "rgba(255,255,255,1)"]) expect(fitted(`<rect width="100" height="110" fill="${white}"/><path d="${H}" fill="black"/>`, 'fill="none"'), white).toEqual(alone);
    expect(fitted(`<g fill="white"><rect width="100" height="110"/></g><path d="${H}"/>`)).toEqual(alone);
    expect(fitted(`<path d="${H}" fill="white"/>`)).toEqual(alone);
    const ring = (inner: string) => fitted(`<rect width="90" height="90"/><rect x="20" y="20" width="50" height="50" ${inner}/>`);
    expect(ring('fill="white"')).toEqual(ring(""));
    expect(fitted(`<rect width="100" height="110" fill="rgba(255,255,0,1)"/><path d="${H}"/>`)).not.toEqual(alone);
  });
});
