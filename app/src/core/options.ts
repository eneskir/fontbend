/**
 * Letter options: the font's own stylistic sets, character variants and number styles. The preview
 * turns them on with font-feature-settings; the download makes them the font's default by adding
 * their lookups to a feature every shaper applies and no app turns off (rclt, else rlig or ccmp), in
 * every language system that has them. HarfBuzz runs those in the same stage as these features, so
 * the letters come out as with the feature turned on.
 */
import { glyphMap } from "./cmap";
import { called, coverage, featureAlternates, readGsub, writeGsub, type Feature, type LangSys } from "./gsub";
import { readNames } from "./names";
import { readTables, view } from "./sfnt";

/** The features offered: stylistic sets, character variants, slashed zero, old-style and tabular figures, small capitals. */
export const OPTION = /^(?:ss(?:0[1-9]|1\d|20)|cv(?:0[1-9]|[1-9]\d)|zero|onum|tnum|smcp)$/;

export type LetterOption = {
  readonly tag: string;
  /** The name the font gives it, if any (English, as fonts ship it). */
  readonly name: string | null;
  /** The characters whose letters it changes, in code point order. */
  readonly chars: readonly number[];
};

const SINGLE = 1, ALTERNATE = 3, CONTEXT = 5, CHAIN = 6;
/** Features every shaper applies without being asked, in the stage the options run in, best first. */
const HOSTS = ["rclt", "rlig", "ccmp"];

/** The options the font has that change at least one of its characters, in tag order. */
export function letterOptions(font: Uint8Array): LetterOption[] {
  const tables = readTables(font), table = tables.get("GSUB"), cmap = tables.get("cmap");
  if (!table || !cmap) return [];
  const g = readGsub(table), v = view(table);
  const byGlyph = new Map<number, number[]>();
  for (const [c, gid] of glyphMap(cmap)) byGlyph.set(gid, [...(byGlyph.get(gid) ?? []), c]);
  const names = tables.get("name") ? readNames(tables.get("name")!).filter((r) => r.platform === 3 && r.language === 0x409) : [];
  const nameOf = (f: Feature): string | null => {
    if (!f.params) return null;
    // ssXX: version, UINameID; cvXX: format, FeatUILabelNameID.
    const id = (f.params[2]! << 8) | f.params[3]!;
    return names.find((r) => r.id === id)?.text.trim() || null;
  };
  const tags = [...new Set(g.features.map((f) => f.tag).filter((t) => OPTION.test(t)))].sort();
  return tags.flatMap((tag) => {
    const features = g.features.filter((f) => f.tag === tag);
    const chars = new Set<number>();
    const seen = new Set<number>();
    const walk = (index: number) => {
      if (seen.has(index)) return;
      seen.add(index);
      const l = g.lookups[index];
      if (!l || !("at" in l)) return;
      if (l.type === SINGLE || l.type === ALTERNATE) {
        for (const at of l.at) for (const gid of coverage(v, at + v.getUint16(at + 2))) for (const c of byGlyph.get(gid) ?? []) chars.add(c);
      } else if (l.type === CONTEXT || l.type === CHAIN) called(v, l).forEach(walk);
    };
    for (const f of features) f.lookups.forEach(walk);
    if (!chars.size) return [];
    return [{ tag, name: features.map(nameOf).find((n) => n) ?? null, chars: [...chars].sort((a, b) => a - b) }];
  });
}

/**
 * The GSUB table with the features `tags` made the default: each language system's host feature
 * also runs their lookups. Feature variations swap a feature's lookups by its index, so the host is
 * one they never swap: a copy of it would lose the swaps. Null when the font has none of the
 * options, or no host to give them.
 */
export function keepOptions(gsub: Uint8Array, tags: readonly string[]): Uint8Array | null {
  const g = readGsub(gsub);
  const varied = new Set(featureAlternates(view(gsub), g.variations).map((a) => g.features[a.feature]!.tag));
  const host = HOSTS.find((t) => !varied.has(t));
  if (!host) return null;
  const wanted = new Set(tags);
  const features = [...g.features];
  const copies = new Map<string, number>();
  let changed = false;
  const withOptions = (sys: LangSys): LangSys => {
    const own = sys.features.map((i) => g.features[i]!);
    const added = own.filter((f) => wanted.has(f.tag)).flatMap((f) => f.lookups);
    if (!added.length) return sys;
    const at = sys.features.findIndex((i) => g.features[i]!.tag === host);
    const hosted = at >= 0 ? g.features[sys.features[at]!]!.lookups : [];
    const lookups = [...new Set([...hosted, ...added])].sort((a, b) => a - b);
    const key = lookups.join(" ");
    if (!copies.has(key)) copies.set(key, features.push({ tag: host, lookups, params: null }) - 1);
    changed = true;
    const next = [...sys.features];
    if (at >= 0) next[at] = copies.get(key)!;
    else next.push(copies.get(key)!);
    return { ...sys, features: next };
  };
  const scripts = g.scripts.map((s) => ({ ...s, base: s.base && withOptions(s.base), langs: s.langs.map((l) => ({ ...l, sys: withOptions(l.sys) })) }));
  return changed ? writeGsub({ ...g, scripts, features }) : null;
}
