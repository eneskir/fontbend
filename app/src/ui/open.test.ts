import { describe, expect, it } from "vitest";
import { together } from "./open";

const file = (name: string, text = "x") => new File([text], name);

describe("several files chosen at once", () => {
  it("all go on, in the order they came", async () => {
    expect((await together([file("a.ttf"), file("b.otf"), file("c.woff2")])).map((f) => f.name)).toEqual(["a.ttf", "b.otf", "c.woff2"]);
    expect(await together([])).toEqual([]);
  });
  it("are one file where a Type 1 font brings its pairs", async () => {
    const [one, ...rest] = await together([file("a.afm"), file("a.pfb")]);
    expect(one!.name).toBe("a.pfb");
    expect(rest).toEqual([]);
    expect(new Uint8Array(await one!.arrayBuffer()).slice(0, 2)).toEqual(new Uint8Array([0x50, 0x4b]));
  });
});
