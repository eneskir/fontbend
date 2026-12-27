/**
 * The axes Fontbend draws on the font on show, Serifs, Softness and the heights: the preview draws them in a worker
 * the first time one moves, once per font. A start is a new object each time, so an answer can tell whether it still
 * belongs to the current drawing.
 */
export type Drawing =
  | { readonly kind: "idle" }
  | { readonly kind: "drawing" }
  | { readonly kind: "drawn" }
  /** `final` when the font itself could not be drawn, so trying again won't help. */
  | { readonly kind: "failed"; readonly final: boolean };

export type DrawingEvent =
  /** The settings were read: `wanted` while a drawn axis is moved, `drawnMoved` when this change moved one. */
  | { readonly type: "settings"; readonly wanted: boolean; readonly drawnMoved: boolean }
  | { readonly type: "done" }
  | { readonly type: "failed"; readonly final: boolean };

export const NOT_DRAWN: Drawing = { kind: "idle" };

export function stepDrawing(d: Drawing, e: DrawingEvent): Drawing {
  switch (e.type) {
    case "settings": {
      // A failure that wasn't the font's (the file didn't arrive) is tried again when Serifs or Softness moves.
      const start = e.wanted && (d.kind === "idle" || (d.kind === "failed" && !d.final && e.drawnMoved));
      return start ? { kind: "drawing" } : d;
    }
    case "done":
      return d.kind === "drawing" ? { kind: "drawn" } : d;
    case "failed":
      return d.kind === "drawing" ? { kind: "failed", final: e.final } : d;
  }
}

/** What the status line says about drawing: while it runs, and after a failure while Serifs or Softness is still moved. */
export function drawingNote(d: Drawing, wanted: boolean): "drawing" | "failed" | null {
  if (d.kind === "drawing") return "drawing";
  return d.kind === "failed" && wanted ? "failed" : null;
}
