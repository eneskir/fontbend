/**
 * Everything the user chose for one font. Share links and My fonts store it as text, so the
 * text carries a version: a link made today must still open after the model grows.
 */
import { ID, TAG } from "./catalog";
import { readMix, mixText, type Mix } from "./mixing";
import { readTweaks, tweakText, type Tweaks } from "./tweak";
import { kitText, readKit, type Kit } from "./kit";
import { drawingsText, readDrawings, type Drawings } from "./draw";
import { homesText, readHomes, type Homes } from "./drawnWeight";
import { lastRead } from "./lastRead";
import { kernText, readKerns, type Kerns, type Pairing } from "./kern";
import { effectText, readEffect, type Effect } from "./effects";
import { codingText, readCoding, type Coding } from "./coding";
import { readScripts, scriptsText, type Scripts } from "./scripts";
import { livingText, readLiving, type Living } from "./living";
import { OPTION } from "./options";
import type { About } from "./about";
import type { Marks } from "./marks";
import { LEADING, TRACKING, WORD_SPACING } from "./spacing";
import { SUBSETS, SUBSET_TEXT_MAX, type Subset } from "./subsets";

export type AxisSetting = number | readonly [min: number, max: number];

export type FontSettings = {
  readonly schemaVersion: 1;
  /** A catalog font by id, or the user's own file by the SHA-256 of its bytes. */
  readonly source: { readonly kind: "catalog"; readonly id: string } | { readonly kind: "local"; readonly sha256: string };
  /** Axes left out keep the font's default. A range keeps the axis variable. */
  readonly axes: Readonly<Record<string, AxisSetting>>;
  /** The letter options made the default (core/options), by feature tag, sorted. */
  readonly options: readonly string[];
  /** Letter spacing in thousandths of an em, 0 for the font's own (core/spacing). */
  readonly tracking: number;
  /** Word spacing in thousandths of an em, added to the font's own space; 0 for the font's own. */
  readonly wordSpacing: number;
  /** Line height in hundredths of an em, null for the font's own. */
  readonly leading: number | null;
  /** Letters taken from other catalog fonts (core/mixing). */
  readonly mix: Mix;
  /** Borrowed letters kept for when their fonts are available again. */
  readonly missingMix?: Mix;
  /** Drawn from the font's own italic file (core/italic). */
  readonly italic: boolean;
  /** Single letters made bigger, wider, moved or spaced (core/tweak). */
  readonly tweaks: Tweaks;
  /** The numbers an alphabet is put together from (core/kit), on the blank alphabet only; null for none. */
  readonly kit: Kit | null;
  /** The user's own drawings as letters and symbols (core/draw). */
  readonly drawings: Drawings;
  /** The room between pairs of characters, added to the font's own kerning (core/kern). */
  readonly kerns: Kerns;
  /** How far those pairs reach, and whether every pair is evened out. */
  /** The Weight each drawn letter was drawn beside, from which the others are drawn (core/drawnWeight); one without stays as drawn. */
  readonly homes: Homes;
  readonly pairing: Pairing;
  /** Letters that change as they repeat (core/living), null for none. */
  readonly living: Living | null;
  /** Signs that join and marks for a terminal (core/coding), null for none. */
  readonly coding: Coding | null;
  /** Letters and signs the font lacks, built from its own (core/fill). */
  readonly fill: boolean;
  /** Figures as wide as each other, for tables (core/figures). */
  readonly figures: boolean;
  /** Every letter as wide as the next, as for code (core/oneWidth). */
  readonly oneWidth: boolean;
  /** Alphabets the font lacks, and the catalog font each comes from (core/scripts). */
  readonly scripts: Scripts;
  /** Lines as tall on every system, with text in their middle (core/spacing). */
  readonly level: boolean;
  /** The effect drawn into every letter (core/effects), null for none. */
  readonly effect: Effect | null;
  readonly subset: Subset;
  /** The text whose characters the "text" set keeps; empty for any other set. */
  readonly subsetText: string;
  readonly formats: readonly (typeof FORMATS)[number][];
  /** Notes and locks for an AI (core/marks), which no link and no made font holds. */
  readonly marks?: Marks;
  /** Who made it and how it may be used (core/about), where the font says so itself; no link holds it. */
  readonly about?: About;
};

/** How the letters look beside the axes: options, spacing, line height and the effect, which the download writes in. */
export type Look = Pick<FontSettings, "options" | "tracking" | "wordSpacing" | "leading" | "effect"> & { readonly level?: boolean };
export const lookOf = (s: FontSettings): Look => ({ options: s.options, tracking: s.tracking, wordSpacing: s.wordSpacing, leading: s.leading, level: s.level, effect: s.effect });

export type Decoded = { readonly ok: true; readonly settings: FontSettings } | { readonly ok: false; readonly error: string };

const NUMBER = "-?\\d+(?:\\.\\d+)?";
const VALUE = new RegExp(`^(${NUMBER})(?:\\.\\.(${NUMBER}))?$`);
export const FORMATS = ["ttf", "woff2", "otf", "ufo", "line"] as const;
const RESERVED = new Set(["v", "f", "it", "opt", "trk", "wsp", "lh", "mix", "kit", "tw", "dr", "dw", "kn", "kg", "live", "code", "fill", "tf", "mono", "add", "lvl", "fx", "sub", "subt", "out"]);
/** Stands before an axis of a font whose name is one of the keys. */
const AXIS = "axis.";
/** The link's key for the axis `tag`. */
export const axisField = (tag: string): string => (RESERVED.has(tag) ? AXIS + tag : tag);
const WHOLE = /^-?\d+$/;

const drawingsOf = lastRead(readDrawings);
/** The drawings' field as it stands in a link, made once: every step of a slider makes a link of the same ones. */
let escaped: { readonly of: FontSettings["drawings"]; readonly text: string } | null = null;
function drawingsField(of: FontSettings["drawings"]): string {
  if (escaped?.of !== of) { const dr = drawingsText(of); escaped = { of, text: dr && `&${new URLSearchParams({ dr })}` }; }
  return escaped.text;
}

/** Short, readable text for a link, keys sorted: v=1&f=inter&wdth=75..120&wght=640&opt=cv11%2Css01&trk=20&lh=140&mix=fraunces.ag&sub=western&out=ttf%2Cwoff2 */
export function encodeSettings(s: FontSettings): string {
  let p = new URLSearchParams();
  p.set("v", String(s.schemaVersion));
  p.set("f", s.source.kind === "catalog" ? s.source.id : `local:${s.source.sha256}`);
  if (s.italic) p.set("it", "1");
  for (const tag of Object.keys(s.axes).sort()) {
    const v = s.axes[tag]!;
    p.set(axisField(tag), typeof v === "number" ? String(v) : `${v[0]}..${v[1]}`);
  }
  if (s.options.length) p.set("opt", s.options.join(","));
  if (s.tracking) p.set("trk", String(s.tracking));
  if (s.wordSpacing) p.set("wsp", String(s.wordSpacing));
  if (s.leading !== null) p.set("lh", String(s.leading));
  const put = (key: string, text: string) => { if (text) p.set(key, text); };
  put("mix", mixText(s.missingMix ? { ...s.missingMix, ...s.mix } : s.mix));
  if (s.kit) p.set("kit", kitText(s.kit));
  put("tw", tweakText(s.tweaks));
  const first = `${p}${drawingsField(s.drawings)}`;
  p = new URLSearchParams();
  put("dw", homesText(s.homes, s.drawings));
  put("kn", kernText(s.kerns));
  put("kg", (s.pairing.accents ? (p.has("kn") ? "a" : "") : p.has("kn") ? "" : "n") + (s.pairing.even ? "e" : ""));
  if (s.living) p.set("live", livingText(s.living));
  if (s.coding) p.set("code", codingText(s.coding));
  if (s.fill) p.set("fill", "1");
  if (s.figures) p.set("tf", "1");
  if (s.oneWidth) p.set("mono", "1");
  put("add", scriptsText(s.scripts));
  if (s.level) p.set("lvl", "1");
  if (s.effect) p.set("fx", effectText(s.effect));
  p.set("sub", s.subset);
  if (s.subset === "text") p.set("subt", s.subsetText);
  p.set("out", s.formats.join(","));
  return `${first}&${p}`;
}

/** Reads text from a link or from history. Anything it does not understand is an error, never a guess. */
export function decodeSettings(text: string): Decoded {
  const p = new URLSearchParams(text);
  const err = (error: string): Decoded => ({ ok: false, error });
  if (p.get("v") !== "1") return err(`unsupported version ${p.get("v") ?? "(none)"}`);

  for (const key of RESERVED) if (p.getAll(key).length > 1) return err(`${key} given twice`);

  const f = p.get("f") ?? "";
  const local = /^local:([0-9a-f]{64})$/.exec(f);
  const source = local ? { kind: "local" as const, sha256: local[1]! }
    : ID.test(f) ? { kind: "catalog" as const, id: f } : undefined;
  if (!source) return err(`bad font ${JSON.stringify(f)}`);

  const axes: Record<string, AxisSetting> = {};
  for (const [field, raw] of p) {
    if (RESERVED.has(field)) continue;
    const own = field.startsWith(AXIS) ? field.slice(AXIS.length) : "", key = RESERVED.has(own) ? own : field;
    const m = VALUE.exec(raw);
    if (!TAG.test(key) || !m) return err(`bad axis ${key}=${raw}`);
    if (key in axes) return err(`axis ${key} given twice`);
    // As text again, a number this long or this small would be written in a way the reader refuses.
    const [lo, hi] = [m[1]!, m[2]].map((n) => (n === undefined ? undefined : Number(Number(n).toFixed(6)))) as [number, number | undefined];
    if ([lo, hi ?? 0].some((n) => !(Math.abs(n) < 1e15))) return err(`bad axis ${key}`);
    if (hi !== undefined && hi < lo) return err(`axis ${key} range runs backwards`);
    axes[key] = hi === undefined ? lo : [lo, hi];
  }

  const opt = p.get("opt");
  const options = opt === null ? [] : opt.split(",");
  if (!options.every((o) => OPTION.test(o)) || new Set(options).size !== options.length) return err(`bad options ${opt}`);

  const whole = (key: string, range: { min: number; max: number }) => {
    const raw = p.get(key);
    if (raw === null) return null;
    const n = Number(raw);
    return WHOLE.test(raw) && n >= range.min && n <= range.max ? n : undefined;
  };
  const tracking = whole("trk", TRACKING), wordSpacing = whole("wsp", WORD_SPACING), leading = whole("lh", LEADING);
  if (tracking === undefined || tracking === 0) {
    if (tracking !== null) return err(`bad spacing ${p.get("trk")}`);
  }
  if (wordSpacing === undefined || wordSpacing === 0) return err(`bad word spacing ${p.get("wsp")}`);
  if (leading === undefined) return err(`bad line height ${p.get("lh")}`);

  const it = p.get("it");
  if (it !== null && it !== "1") return err(`bad italic ${it}`);

  const mix = readMix(p.get("mix") ?? "");
  if (!mix) return err(`bad mix ${p.get("mix")}`);

  const tweaks = readTweaks(p.get("tw") ?? "");
  if (!tweaks) return err(`bad letter changes ${p.get("tw")}`);

  const numbers = p.get("kit"), kit = numbers === null ? null : readKit(numbers);
  if (numbers !== null && !kit) return err(`bad alphabet ${numbers}`);
  const drawings = drawingsOf(p.get("dr") ?? "");
  if (!drawings) return err("bad drawings");
  const homes = readHomes(p.get("dw") ?? "");
  if (!homes || Object.keys(homes).some((c) => !(c in drawings))) return err(`bad weights of drawings ${p.get("dw")}`);
  const kerns = readKerns(p.get("kn") ?? "");
  if (!kerns) return err(`bad pair spacing ${p.get("kn")}`);
  const reach = p.get("kg") ?? "";
  if (!/^[an]?e?$/.test(reach)) return err(`bad pairing ${reach}`);
  // A link from before pairs could follow keeps each pair to its own two letters.
  const pairing: Pairing = { accents: reach.includes("a") || (!p.has("kn") && !reach.includes("n")), even: reach.includes("e") };

  const live = p.get("live"), living = live === null ? null : readLiving(live);
  if (live !== null && !living) return err(`bad changing letters ${live}`);

  const code = p.get("code")?.toLowerCase() ?? null, coding = code === null ? null : readCoding(code);
  if (code !== null && !coding) return err(`bad signs of code ${code}`);

  const fill = p.get("fill"), level = p.get("lvl"), figures = p.get("tf"), oneWidth = p.get("mono");
  if ((fill !== null && fill !== "1") || (level !== null && level !== "1")) return err(`bad fixes ${fill} ${level}`);

  if (figures !== null && figures !== "1") return err(`bad figures ${figures}`);
  if (oneWidth !== null && oneWidth !== "1") return err(`bad mono ${oneWidth}`);

  const add = p.get("add"), scripts = readScripts(add ?? "");
  if (!scripts || add === "") return err(`bad alphabets ${add}`);

  const fx = p.get("fx")?.toLowerCase() ?? null, effect = fx === null ? null : readEffect(fx);
  if (fx !== null && !effect) return err(`bad effect ${fx}`);

  const subset = p.get("sub");
  if (!SUBSETS.includes(subset as Subset)) return err(`bad subset ${subset ?? "(none)"}`);
  const subsetText = p.get("subt") ?? "";
  if ((subset === "text") !== (subsetText.trim() !== "") || [...subsetText].length > SUBSET_TEXT_MAX) return err(`bad subset text ${JSON.stringify(subsetText)}`);
  const formats = (p.get("out") ?? "").split(",");
  if (!formats.every((x): x is (typeof FORMATS)[number] => (FORMATS as readonly string[]).includes(x)) || new Set(formats).size !== formats.length) {
    return err(`bad formats ${p.get("out") ?? "(none)"}`);
  }
  return { ok: true, settings: { schemaVersion: 1, source, axes, options: options.sort(), tracking: tracking ?? 0, wordSpacing: wordSpacing ?? 0, leading, mix, italic: it === "1", kit, tweaks, drawings, homes, kerns, pairing, living, coding, fill: fill === "1", figures: figures === "1", oneWidth: oneWidth === "1", scripts, level: level === "1", effect, subset: subset as Subset, subsetText, formats } };
}
