import { describe, expect, it } from "vitest";
import { listStep } from "./dom";

describe("a list's arrow keys", () => {
  it("go to the next and the previous item and stop at the ends", () => {
    expect(listStep("ArrowDown", 0, 20)).toBe(1);
    expect(listStep("ArrowUp", 5, 20)).toBe(4);
    expect(listStep("ArrowDown", 19, 20)).toBe(19);
    expect(listStep("ArrowUp", 0, 20)).toBe(0);
  });

  it("reach the first and the last item with Home and End", () => {
    expect(listStep("Home", 7, 20)).toBe(0);
    expect(listStep("End", 7, 20)).toBe(19);
  });

  it("leave every other key alone", () => {
    for (const key of ["ArrowLeft", "ArrowRight", "Tab", "Enter", " ", "a"]) expect(listStep(key, 3, 20), key).toBeNull();
  });
});
