import { beforeEach, describe, expect, it, vi } from "vitest";
import { fontChoices } from "./fontChoices";

const read = (stored: unknown) => (Array.isArray(stored) ? stored.filter((x): x is string => typeof x === "string") : []);

describe("a download's choice of each font", () => {
  let kept: Record<string, string>;
  beforeEach(() => {
    kept = {};
    vi.stubGlobal("localStorage", { getItem: (k: string) => kept[k] ?? null, setItem: (k: string, v: string) => { kept[k] = v; } });
  });

  it("stays when another font's changes, also on the next visit", () => {
    const now = fontChoices("k", read);
    now.set("inter", ["wght"]);
    now.set("lora", []);
    expect([now.of("inter"), now.of("lora")]).toEqual([["wght"], []]);
    const later = fontChoices("k", read);
    expect([later.of("inter"), later.of("lora")]).toEqual([["wght"], []]);
  });

  it("starts from the choice made last", () => {
    const now = fontChoices("k", read);
    expect(now.of("inter")).toEqual([]);
    now.set("lora", ["wght"]);
    expect(now.of("inter")).toEqual(["wght"]);
  });

  it("reads what was one choice for every font, and nothing from a damaged one", () => {
    kept.k = '["opsz"]';
    expect(fontChoices("k", read).of("inter")).toEqual(["opsz"]);
    kept.k = "{";
    expect(fontChoices("k", read).of("inter")).toEqual([]);
  });

  it("forgets the font set longest ago once there are too many", () => {
    const now = fontChoices("k", read);
    for (let i = 0; i <= 200; i++) now.set(`f${i}`, [String(i)]);
    now.set("f200", []);
    const later = fontChoices("k", read);
    expect([later.of("f0"), later.of("f1"), Object.keys((JSON.parse(kept.k!) as { fonts: object }).fonts).length]).toEqual([[], ["1"], 200]);
  });
});
