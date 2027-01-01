import { expect, it } from "vitest";
import { sized, sizeOf, sizesIn } from "./sizes";
import { drawnLetter, readSource, writeSource } from "./source";

it("reads sums of numbers and sizes", () => {
  const sizes = sizesIn({ S: 108, B: 90, x: 520, inner: "x-B*2" });
  expect(["S", "x-B", "-S", "x*.5+S", "2*S-B-10", "inner", "S*-1"].map((t) => sizeOf(t, sizes))).toEqual([108, 430, -108, 368, 116, 340, -108]);
  expect(sized("ring S,B,12 0,0/S*2,x 300,x/68~62 (S,2 3,B+1) @S", sizes)).toBe("ring 108,90,12 0,0/216,520 300,520/68~62 (108,2 3,91) @S");
  expect(sized("cut M0 0L10 0V5Z", sizes)).toBe("cut M0 0L10 0V5Z");
});

it("says which name or sum it can't read", () => {
  expect(() => sized("0,y 10,10 20,0", sizesIn({ x: 1 }))).toThrow('there is no size "y"');
  expect(() => sizeOf("4/2", sizesIn())).toThrow('"4/2" is no number');
  expect(() => sizesIn({ a: "b", b: 1 })).toThrow('sizes: a: "b" has to be written before it');
  expect(() => sizesIn({ a: "b" })).toThrow('sizes: a: there is no size "b"');
  expect(() => sizesIn({ cut: 3 })).toThrow('"cut" can\'t be a name');
  expect(() => readSource('{ "sizes": { "S": 100 }, "letters": { "I": { "sides": ["S*.5", "T"], "shapes": ["stroke S 0,0 0,700"] } } }')).toThrow('I: there is no size "T"');
});

it("draws a letter with them, and the file keeps their names", () => {
  const text = '{ "name": "Trial", "sizes": { "S": 100, "side": "S*.5" }, "letters": { "I": { "sides": ["side", "side-10"], "shapes": ["stroke S,80 0,0 0,700"] } } }', source = readSource(text);
  expect(drawnLetter(source, "I")).toMatchObject({ advance: 190, shapes: [{ nodes: [{ x: 50, y: 0 }, { x: 50, y: 700 }, { x: 150, y: 700 }, { x: 150, y: 0 }] }] });
  expect(readSource(writeSource(source))).toEqual(source);
  expect(writeSource(source)).toContain('"I": { "sides": ["side", "side-10"], "shapes": ["stroke S,80 0,0 0,700"] }');
});

it("may be called level, upright or to, though a stroke has these words too", () => {
  const sizes = sizesIn({ upright: 90, level: 70, to: 30 });
  expect(sized("stroke upright,level level to to,to 0,upright 300,level", sizes)).toBe("stroke 90,70 level to 30,30 0,90 300,70");
  expect(sized("stroke upright upright 0,0 300,300", sizes)).toBe("stroke 90 upright 0,0 300,300");
});

it("distinguishes a thickness named to from the taper command after it", () => {
  const sizes = sizesIn({ to: 80 });
  expect(sized("stroke to level 0,0 100,500", sizes)).toBe("stroke 80 level 0,0 100,500");
  expect(sized("stroke to to 40 0,0 100,500", sizes)).toBe("stroke 80 to 40 0,0 100,500");
});

it("keeps previously readable trailing decimal points on part transforms", () => {
  const read = (transform: string) => drawnLetter(readSource(JSON.stringify({
    parts: { stem: "0,0 0,700 100,700 100,0" },
    letters: { I: { advance: 440, shapes: ["@stem " + transform] } },
  })), "I");
  expect(read("220.,.5 90.%,110.% -30.deg")).toEqual(read("220,0.5 90%,110% -30deg"));
});
