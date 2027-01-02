import { describe, expect, it } from "vitest";
import { fitText, GROUNDS, INKS, SHAPES, type Measure } from "./picture";

/** A font whose letters are all half an em wide, ink from the start of the line to its end. */
const plain: Measure = (line) => ({ width: line.length / 2, left: 0, right: line.length / 2, up: 0.7, down: 0.2 });
const box = { width: 1000, height: 1000 };

describe("the text of a picture", () => {
  it("fills the width with one short word and leaves it whole", () => {
    const set = fitText("abcd", box, plain, null)!;
    expect(set.size).toBe(500);
    expect(set.lines.map((l) => l.text)).toEqual(["abcd"]);
  });

  it("keeps as many spaces between words as were typed", () => {
    expect(fitText("a   b", box, plain, null)!.lines.map((l) => l.text)).toEqual(["a   b"]);
    expect(fitText("one two   three", box, plain, null)!.lines.map((l) => l.text)).toEqual(["one", "two   three"]);
    // Words too many for one line are set as any others.
    expect(fitText("ab   ".repeat(100), box, plain, null)!.lines.every((l) => !l.text.includes("  "))).toBe(true);
  });

  it("keeps every word and stays inside the box", () => {
    for (const text of ["a", "Pijamalı hasta yağız şoföre çabucak güvendi.", "bir\niki üç\n\ndört", "x".repeat(120), "ab ".repeat(100)]) {
      const set = fitText(text, box, plain, null)!;
      expect(set.lines.map((l) => l.text).join(" ")).toBe(text.split(/\s+/u).filter(Boolean).join(" "));
      expect(set.ink.right).toBeLessThanOrEqual(box.width);
      expect(set.ink.bottom).toBeLessThanOrEqual(box.height);
      expect(set.ink.top).toBeGreaterThanOrEqual(0);
    }
  });

  it("is the largest size: one more would not fit", () => {
    const set = fitText("one two three four", box, plain, null)!;
    const lines = set.lines.length;
    const over = { width: (box.width / (set.size + 1)) * set.size, height: (box.height / (set.size + 1)) * set.size };
    const smaller = fitText("one two three four", over, plain, null)!;
    expect(smaller.size).toBeLessThan(set.size);
    expect(lines).toBeGreaterThan(1);
  });

  it("breaks where the user broke the line", () => {
    expect(fitText("a\nb", box, plain, null)!.lines.map((l) => l.text)).toEqual(["a", "b"]);
  });

  it("keeps the user's lines whole, unless that makes them small", () => {
    const lines = (text: string) => fitText(text, box, plain, null)!.lines.map((l) => l.text);
    expect(lines("Ayşe\nve Ali ile")).toEqual(["Ayşe", "ve Ali ile"]);
    expect(lines(`Title\n${"word ".repeat(30)}`).length).toBeGreaterThan(2);
  });

  it("parts lines whose marks would meet, and takes the user's line height as it is", () => {
    const tall: Measure = (line) => ({ ...plain(line), up: 1, down: 0.4 });
    const step = (s: NonNullable<ReturnType<typeof fitText>>) => (s.lines[1]!.y - s.lines[0]!.y) / s.size;
    expect(step(fitText("a\nb", box, plain, null)!)).toBeCloseTo(1.06);
    expect(step(fitText("a\nb", box, tall, null)!)).toBeCloseTo(1.45);
    expect(step(fitText("a\nb", box, tall, 90)!)).toBeCloseTo(0.9);
  });

  it("has nothing to set for an empty text", () => {
    expect(fitText(" \n ", box, plain, null)).toBeNull();
  });
});

describe("the colours of a picture", () => {
  const light = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)) as [number, number, number];
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  it("read at 4.5:1 or better on every ground", () => {
    for (const g of GROUNDS) {
      if (g.color === null) continue;
      const [a, b] = [light(g.color), light(INKS[g.ink])].sort((x, y) => y - x) as [number, number];
      expect((a + 0.05) / (b + 0.05), g.id).toBeGreaterThanOrEqual(4.5);
    }
  });
  it("leave room for the text in every shape", () => {
    for (const s of SHAPES) expect(s.height - s.pad.top - s.pad.bottom).toBeGreaterThan(s.height / 2);
  });
});
