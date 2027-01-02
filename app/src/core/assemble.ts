/**
 * A font with letters of the user's own (core/mixing), put together from its base font's file: every step and its
 * order in one place, whoever runs the long ones. The app hands those to workers and keeps their last results
 * (ui/faces); a program without a page runs them where it stands (`inPlace`).
 */
import { accentOf, followAccents } from "./accents";
import { addScript } from "./addScript";
import { BLANK_SHA256 } from "./blank";
import { withAccented } from "./fromBlank";
import { cellOf, inCells, withCells } from "./cells";
import type { CatalogFont, FontFile } from "./catalog";
import { codingFont } from "./coding";
import { withoutDrawings } from "./colour";
import { drawnFont, withSpaces, withXHeight } from "./draw";
import { followWeight } from "./drawnWeight";
import { evenFont, followedIn, kitPairs, withKitPairs } from "./evenPairs";
import { evenFigures } from "./figures";
import { fillFont } from "./fill";
import { italicFont } from "./italic";
import { kernLetters } from "./kern";
import { wholeAlphabet } from "./kitExtras";
import { otherPairs, withWeights } from "./kitWeights";
import { livingFont, type Living } from "./living";
import { mixLetters } from "./mix";
import { creditsOf } from "./mixing";
import { addCopyright } from "./names";
import { oneWidth as inOneWidth } from "./oneWidth";
import { SIGN, withDotless } from "./ownAccents";
import { scriptsText, type Script, type Scripts } from "./scripts";
import { readTables, view } from "./sfnt";
import { tweakLetters } from "./tweak";

export type Mixed = NonNullable<CatalogFont["mixed"]>;
/** Every letter in one width, or the figures only. */
export type OneWidth = "letters" | "figures";

/** The steps that read a file or take up to seconds. */
export type Steps = {
  /** The base font's file, with the letters it lacks built in (core/fill) and the alphabets it lacks added (core/scripts). */
  readonly base: (font: CatalogFont, fill: boolean, scripts: Scripts) => Promise<Uint8Array>;
  /** The file of a catalog font letters come from. */
  readonly donor: (id: string) => Promise<Uint8Array>;
  /** `drawn`, a font with its letters in place, with its pairs evened out; `own`: in the empty alphabet, the letters it has been given. */
  readonly evened: (drawn: Uint8Array, own: readonly string[] | null) => Promise<Uint8Array>;
  readonly widthOf: (font: Uint8Array, what: OneWidth) => Promise<Uint8Array>;
  /** `since`: the first glyph the user added; `donor`: the font every so many letters come from. */
  readonly living: (font: Uint8Array, living: Living, since: number, donor: Uint8Array | null) => Promise<Uint8Array>;
};

/** The file letters of the font `id` come from; for an italic, that font's own italic where it has one. */
export function donorFile(fonts: readonly CatalogFont[], id: string, italic = false): FontFile {
  const donor = fonts.find((f) => f.id === id);
  if (!donor) throw new Error(`no font ${id} to take letters from`);
  return ((italic && italicFont(donor)) || donor).files.upright;
}

/** Every step done where it is asked for. `read`: a font file's bytes; `fonts`: the fonts letters may come from. */
export function inPlace(read: (file: FontFile) => Promise<Uint8Array>, fonts: readonly CatalogFont[]): Steps {
  return {
    base: async (font, fill, scripts) => {
      let made = await read(font.files.upright);
      if (fill) made = fillFont(made);
      for (const [script, id] of Object.entries(scripts) as [Script, string][]) made = addScript(made, script, await read(donorFile(fonts, id, !!font.italicOf)));
      return made;
    },
    donor: async (id) => read(donorFile(fonts, id)),
    evened: async (drawn, own) => evenFont(drawn, own ? new Set(own) : undefined),
    widthOf: async (font, what) => (what === "letters" ? inOneWidth(font) : evenFigures(font)),
    living: async (font, living, since, donor) => livingFont(font, living, since, donor),
  };
}

/** The file of `font`, a mixed one: its base with the letters of each donor and the user's own drawn in. */
export async function assemble(font: CatalogFont, steps: Steps): Promise<Uint8Array<ArrayBuffer>> {
  if (!font.mixed) throw new Error(`${font.id} has no letters of its own`);
  const { base, mix, kit, tweaks: asked, drawings: given, homes, kerns, pairing, living, coding, fill, figures, oneWidth, scripts, weights: every } = font.mixed, own = !kit && base.local?.sha256 === BLANK_SHA256 ? withAccented(given) : withDotless(given), cell = kit ? cellOf(own) : null, whole = kit ? wholeAlphabet(kit, own) : own, drawings = cell ? inCells(whole, own, cell) : whole;
  // The blank alphabet has no loose accents to set on a letter again, so its accented letters take their letter's change whole.
  const alike = base.local?.sha256 === BLANK_SHA256 ? Object.keys(drawings).filter((c) => !given[c] && !asked[c] && asked[accentOf(c)?.base ?? ""]) : [];
  const tweaks = { ...asked, ...Object.fromEntries(alike.map((c) => [c, asked[accentOf(c)!.base]!])) };
  const by = new Map<string, string>();
  for (const [c, from] of Object.entries(mix)) by.set(from, (by.get(from) ?? "") + c);
  const donors = await Promise.all([...by].map(async ([from, chars]) => ({ bytes: await steps.donor(from), chars })));
  // Accented letters the font draws whole follow their changed letter (core/accents).
  const changed = new Set([...Object.keys(mix), ...Object.keys(own), ...Object.keys(tweaks)]);
  const came = addCopyright(await steps.base(base, !!fill, scripts && scriptsText(scripts) ? scripts : {}), creditsOf(font)), plain = changed.size || living || figures || oneWidth ? withoutDrawings(came) : came;
  const mixed = mixLetters(kit ? withXHeight(plain, kit.small) : plain, donors), { font: placed, gids } = drawnFont(mixed, drawings);
  const letters = homes && !kit ? followWeight(placed, plain, homes, gids) : placed;
  // An alphabet drew its accented letters from the user's own already, as one shape each; only a letter changed by itself moves on without them.
  const ready = kit ? Object.keys(drawings).filter((c) => { const a = accentOf(c); return a && (tweaks[c] || !tweaks[a.base]) && !tweaks[SIGN[a.mark] ?? ""]; }) : [];
  const drawn = followAccents(tweakLetters(kit && every ? await withWeights(letters, kit, own, gids) : letters, tweaks), changed, new Set([...changed, ...ready]), plain);
  const spaces = base.local?.sha256 === BLANK_SHA256 ? withSpaces(drawn) : drawn;
  // An alphabet made from numbers brings its own pair spacing; the user's is added to it, as to any font's.
  const even = cell ? withCells(spaces, cell) : kit ? withKitPairs(spaces, kitPairs(kit, own, drawings, pairing.even), every ? await otherPairs(kit, own, pairing.even) : undefined)
    : pairing.even ? await steps.evened(spaces, base.local?.sha256 === BLANK_SHA256 ? [...changed] : null) : spaces;
  const spaced = oneWidth ? await steps.widthOf(even, "letters") : figures ? await steps.widthOf(even, "figures") : even;
  const paired = kernLetters(spaced, pairing.accents ? followedIn(spaced, kerns) : kerns), kerned = coding ? codingFont(paired, coding) : paired;
  if (!living) return kerned.slice();
  const donor = living.kind === "font" ? await steps.donor(living.from) : null;
  return (await steps.living(kerned, living, view(readTables(plain).get("maxp")!).getUint16(4), donor)).slice();
}
