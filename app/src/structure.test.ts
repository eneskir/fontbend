/** Every control follows the few sizes, corners and highlights at the top of styles.css, and none has its own. */
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

const css = new TextDecoder().decode(readFileSync(new URL("./styles.css", import.meta.url))).replace(/[/][*][^]*?[*][/]/g, "");
const rules = [...css.matchAll(/([^{}]+)[{]([^{}]*)[}]/g)].map(([, of, body]) => ({ of: of!.trim().replace(/\s+/g, " "), body: body! }));
const values = (name: RegExp) => rules.flatMap(({ of, body }) =>
  [...body.matchAll(/(?:^|;)\s*([\w-]+)\s*:\s*([^;]+)/g)].filter(([, p]) => name.test(p!)).map(([, , v]) => ({ of, value: v!.trim() })));

test("a corner is one of the three, or none", () => {
  const corners = values(/^border-radius$/);
  expect(corners.length).toBeGreaterThan(40);
  expect(corners.filter(({ of, value }) => !/^((var[(]--(radius|radius-in|radius-out|step)[)]|0|50%|inherit)\s*)+$/.test(value) && !of.includes("scrollbar"))).toEqual([]);
});

test("a control's height is one of the three", () => {
  const control = /button|chip|[.]field$|[.]input$|select$|-tab$|option$|-link$|swatch$|summary$|colour$|slot$|-row$|-head$|-title$|-bar$|-foot$|group$/;
  // What is a picture, text of its own size or a part inside a control.
  const other = /::|status|progress|load-bar|welcome-row|alphabet-slot/;
  const heights = values(/^(min-)?height$/).filter(({ of }) => of.split(", ").some((s) => control.test(s) && !other.test(s)));
  expect(heights.length).toBeGreaterThan(25);
  expect(heights.filter(({ value }) => !/^(0|auto|100%|1px|(calc[(])?var[(]--(control|small|bar)[)]( [+] \dpx[)])?)$/.test(value))).toEqual([]);
});

test("the pointer's highlight is the same everywhere", () => {
  const under = rules.filter(({ of }) => /:hover|:focus-visible/.test(of) && !/:not[(]:hover|scrollbar|::/.test(of))
    .flatMap(({ of, body }) => [...body.matchAll(/background:\s*([^;]+)/g)].map(([, v]) => ({ of, value: v!.trim() })));
  expect(under.length).toBeGreaterThan(15);
  // The start screen's rows turn to ink whole, the line being typed in is no button, and a number lies on the highlight.
  expect(under.filter(({ of, value }) => !value.includes("--hover") && value !== "none" && !/^[.](welcome-row|line[.]is-main|slider-value:is)/.test(of))).toEqual([]);
});

test("the font list covers the sample from the width where the bar would lose Download", () => {
  const main = new TextDecoder().decode(readFileSync(new URL("./main.ts", import.meta.url)));
  const folds = Number(/const narrow = matchMedia\("\(max-width: (\d+)px\)"\)/.exec(main)?.[1]), pushes = Number(/@media [(]width > (\d+)px[)] [{] [.]canvas > [.]stage/.exec(css)?.[1]);
  // At 1001 px beside the open list, Turkish and Indonesian had Download cut off at the edge.
  expect(folds).toBeGreaterThan(1010);
  expect(pushes).toBe(folds);
  expect(css).toMatch(new RegExp(`@media [(]max-width: ${folds}px[)] [{]\\s*[^}]*[.](workspace|drawer)`));
});
