import { expect, it } from "vitest";
import { parseCatalog } from "./catalog";
import { setAxis, setDrawing, startEditing } from "./editor";
import { lastRead } from "./lastRead";
import { decodeSettings, encodeSettings } from "./settings";
import data from "../catalog.json";

it("reads a text once as long as it stays the same", () => {
  let n = 0;
  const read = lastRead((text: string) => { n++; return text.length; });
  expect([read("ab"), read("ab"), read("abc"), read("ab"), n]).toEqual([2, 2, 3, 2, 3]);
});

it("writes each state's own drawings into its link", () => {
  const plain = startEditing(parseCatalog(data).fonts.find((f) => f.id === "inter")!), draw = (x: number) => setDrawing(plain, "A", { d: `M0 0L0 700L${x} 700Z`, advance: 600 });
  const states = [plain, draw(300), setAxis(draw(300), "wght", 700), draw(400), plain];
  for (const s of states) {
    const link = encodeSettings(s.settings), back = decodeSettings(link);
    expect(link).toBe(new URLSearchParams(link).toString());
    expect(back.ok && back.settings).toMatchObject({ axes: s.settings.axes, drawings: s.settings.drawings, kerns: s.settings.kerns, formats: s.settings.formats });
  }
});
