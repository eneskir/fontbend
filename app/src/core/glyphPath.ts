import { outline, segments } from "./glyf";

/** A glyph's outline as an SVG path in font units, y up; empty for a glyph that draws nothing. */
export function glyphPath(tables: Map<string, Uint8Array>, gid: number): string {
  const glyph = outline(tables, gid);
  if (!glyph) return "";
  return segments(glyph).filter((c) => c.length).map((c) => `M${c[0]!.x0} ${c[0]!.y0}${c.map((s) => (s.cx === null ? `L${s.x1} ${s.y1}` : `Q${s.cx} ${s.cy} ${s.x1} ${s.y1}`)).join("")}Z`).join("");
}
