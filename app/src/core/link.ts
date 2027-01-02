/**
 * A share link carries one font's settings after the # (core/settings), so they never reach a
 * server. Opening one starts the editor at those settings and says what came through.
 */
import { clampToReach } from "./axis";
import { BLANK_SHA256 } from "./blank";
import type { CatalogFont } from "./catalog";
import { keepWeight, startEditing, type EditorState } from "./editor";
import { mixedFont } from "./mixing";
import { scriptDonors, type Script } from "./scripts";
import { italicFont } from "./italic";
import { decodeSettings, encodeSettings, type AxisSetting } from "./settings";

export type Opened =
  /** Everything opened as shared; `changes` counts what differs from the font as designed. */
  | { readonly kind: "shared"; readonly changes: number }
  /** Opened, but these axis tags were left out: the font no longer has them, or can't keep them as a range. */
  | { readonly kind: "older"; readonly skipped: readonly string[] }
  /** Made by a later Fontbend than this page; the first catalog font opened as designed. */
  | { readonly kind: "newer" }
  /** For a font file that isn't open on this page; the first catalog font opened as designed. */
  | { readonly kind: "noFile" }
  /** Nothing could be read; the first catalog font opened as designed. `reason` is for the console. */
  | { readonly kind: "damaged"; readonly reason: string };

/** The ids of the catalog and library fonts a link draws from; none for a link that can't be read. */
export function linkFonts(text: string): string[] {
  const decoded = decodeSettings(text);
  if (!decoded.ok) return [];
  const { source, mix, living, scripts } = decoded.settings;
  return [...new Set([...(source.kind === "catalog" ? [source.id] : []), ...Object.values(mix), ...(living?.kind === "font" ? [living.from] : []), ...Object.values(scripts)])];
}

/** The text after the # that opens `state`'s settings. */
export const linkText = (state: EditorState): string => encodeSettings(state.settings);

/** The editor state a link opens, and what to tell the user about it. `fonts` is the catalog, first font first, then any font files open on this page. */
export function openLink(fonts: readonly CatalogFont[], text: string): { readonly state: EditorState; readonly opened: Opened } {
  const instead = (opened: Opened) => ({ state: startEditing(fonts[0]!), opened });
  const damaged = (reason: string) => instead({ kind: "damaged", reason });
  const decoded = decodeSettings(text);
  if (!decoded.ok) {
    // Versions count up from 1; a higher one is a page that has not caught up yet, not a broken link.
    const version = Number(new URLSearchParams(text).get("v"));
    return Number.isInteger(version) && version > 1 ? instead({ kind: "newer" }) : damaged(decoded.error);
  }
  const s = decoded.settings;
  const source = s.source;
  const font = source.kind === "catalog" ? fonts.find((f) => !f.local && f.id === source.id) : fonts.find((f) => f.local?.sha256 === source.sha256);
  if (!font) return source.kind === "catalog" ? damaged(`no font ${source.id}`) : instead({ kind: "noFile" });

  const axes: Record<string, AxisSetting> = {}, skipped: string[] = [];
  for (const [tag, value] of Object.entries(s.axes)) {
    const axis = font.axes.find((a) => a.tag === tag);
    // An axis the outlines are stretched along can't stay a slider; one drawn at each master can (core/family).
    if (!axis || (typeof value !== "number" && axis.synthetic && axis.synthetic !== "drawn")) { skipped.push(tag); continue; }
    const [lo, hi] = (typeof value === "number" ? [value, value] : value).map((n) => clampToReach(axis, n)) as [number, number];
    const v = lo === hi ? lo : [lo, hi] as const;
    // As setAxis does: a value at the default is no change.
    if (v !== axis.default) axes[tag] = v;
  }
  // Letters from a font no longer in the catalog stay the font's own.
  const mix: Record<string, string> = {}, missingMix: Record<string, string> = {};
  for (const [c, from] of Object.entries(s.mix)) {
    if (fonts.some((f) => !f.local && f.id === from)) mix[c] = from;
    else { missingMix[c] = from; skipped.push(`${c}:${from}`); }
  }
  // The font's own italic, where it still has one.
  const italic = s.italic ? italicFont(font) : null;
  if (s.italic && !italic) skipped.push("it");
  const kit = font.local?.sha256 === BLANK_SHA256 ? s.kit : null;
  if (s.kit && !kit) skipped.push("kit");
  const other = s.living?.kind === "font" ? s.living.from : null, living = other && !fonts.some((f) => !f.local && f.id === other) ? null : s.living;
  if (s.living && !living) skipped.push(`live:${other}`);
  const scripts = Object.fromEntries(Object.entries(s.scripts).filter(([script, from]) => from !== font.id && scriptDonors(font, script as Script, fonts, false).some((f) => f.id === from)));
  for (const [script, from] of Object.entries(s.scripts)) if (!(script in scripts) || kit) skipped.push(`add:${script}.${from}`);
  const state = keepWeight({ ...startEditing(mixedFont(italic ?? font, mix, fonts, { ...s, kit, living, scripts })), settings: { ...s, kit, living, scripts: kit ? {} : scripts, axes, mix, ...(Object.keys(missingMix).length && { missingMix }), italic: italic !== null } });
  return { state, opened: skipped.length ? { kind: "older", skipped } : { kind: "shared", changes: Object.keys(axes).length + s.options.length + (s.tracking ? 1 : 0) + (s.wordSpacing ? 1 : 0) + (s.leading === null ? 0 : 1) + Object.keys(mix).length + [s.tweaks, s.drawings, s.kerns].reduce((n, own) => n + Object.keys(own).length, 0) + (s.effect ? 1 : 0) + (living ? 1 : 0) + (s.coding ? 1 : 0) + (s.fill ? 1 : 0) + (s.figures ? 1 : 0) + (s.oneWidth ? 1 : 0) + Object.keys(scripts).length + (s.level ? 1 : 0) + (s.pairing.even && !kit ? 1 : 0) + (kit ? 1 : 0) } };
}
