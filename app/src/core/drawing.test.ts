import { describe, expect, it } from "vitest";
import { drawingNote, NOT_DRAWN, stepDrawing, type Drawing } from "./drawing";

const moved = (drawnMoved: boolean) => ({ type: "settings", wanted: true, drawnMoved }) as const;
const start = () => stepDrawing(NOT_DRAWN, moved(true));
const failed = (final: boolean): Drawing => stepDrawing(start(), { type: "failed", final });

describe("stepDrawing", () => {
  it("starts drawing the first time Serifs or Softness is moved", () => {
    expect(start().kind).toBe("drawing");
    expect(stepDrawing(NOT_DRAWN, { type: "settings", wanted: false, drawnMoved: false })).toBe(NOT_DRAWN);
  });

  it("draws a font once", () => {
    const drawing = start();
    expect(stepDrawing(drawing, moved(true))).toBe(drawing);
    const drawn = stepDrawing(drawing, { type: "done" });
    expect(drawn.kind).toBe("drawn");
    expect(stepDrawing(drawn, moved(true))).toBe(drawn);
  });

  it("makes each start a new drawing, so an answer for an earlier one can be told apart", () => {
    expect(start()).not.toBe(start());
  });

  it("ignores an answer when nothing is being drawn", () => {
    expect(stepDrawing(NOT_DRAWN, { type: "done" })).toBe(NOT_DRAWN);
    const drawn = stepDrawing(start(), { type: "done" });
    expect(stepDrawing(drawn, { type: "failed", final: true })).toBe(drawn);
  });

  it("never tries a font again that could not be drawn", () => {
    const f = failed(true);
    expect(stepDrawing(f, moved(true))).toBe(f);
    expect(stepDrawing(f, moved(false))).toBe(f);
  });

  it("tries again after a passing failure when Serifs or Softness moves, not another slider", () => {
    const f = failed(false);
    expect(stepDrawing(f, moved(false))).toBe(f);
    expect(stepDrawing(f, moved(true)).kind).toBe("drawing");
    expect(stepDrawing(f, { type: "settings", wanted: false, drawnMoved: true })).toBe(f);
  });
});

describe("drawingNote", () => {
  it("says so while drawing, whatever the sliders", () => {
    expect(drawingNote(start(), true)).toBe("drawing");
    expect(drawingNote(start(), false)).toBe("drawing");
  });

  it("names a failure only while Serifs or Softness is still moved", () => {
    expect(drawingNote(failed(true), true)).toBe("failed");
    expect(drawingNote(failed(true), false)).toBeNull();
  });

  it("says nothing before drawing and once drawn", () => {
    expect(drawingNote(NOT_DRAWN, true)).toBeNull();
    expect(drawingNote(stepDrawing(start(), { type: "done" }), true)).toBeNull();
  });
});
