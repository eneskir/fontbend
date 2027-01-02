import { describe, expect, it } from "vitest";
import { standing } from "./lineOrder";

const seen = (text: string) => standing([...text]).map((s) => s.c).join("");

describe("a line's letters from left to right", () => {
  it("leaves a line that runs left to right as it is", () => {
    expect(seen("Sphinx (1, 2) of")).toBe("Sphinx (1, 2) of");
  });

  it("turns Hebrew words, and the space between them, around", () => {
    expect(seen("אבג")).toBe("גבא");
    expect(seen("אב גד")).toBe("דג בא");
  });

  it("turns only the Hebrew in a line with Latin letters", () => {
    expect(seen("ab אבג cd")).toBe("ab גבא cd");
    expect(seen("אב, ab")).toBe("בא, ab");
  });

  it("keeps a number's figures in order, and brackets around their words", () => {
    expect(seen("אב 12.5 גד")).toBe("דג 12.5 בא");
    expect(seen("א(ב)ג")).toBe("ג(ב)א");
  });

  it("keeps a mark after its letter", () => {
    expect(seen("בָּא")).toBe("אבָּ");
  });
});
