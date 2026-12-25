import { madeNames } from "../core/download";
import type { EditorState } from "../core/editor";
import { makePreview } from "./maker";

/** What an effect is drawn for: the state, and the text to draw; null draws every character of the font. */
export type EffectWant = { readonly state: EditorState; readonly text: string | null };

let serial = 0;

/** The font with its effect as a loaded face; null text draws every character. */
async function draw({ state: { font, settings }, text }: EffectWant): Promise<FontFace> {
  // Letter, word and line spacing are the page's here (core/editor spacingStyle), so the font keeps its own.
  const look = { options: settings.options, tracking: 0, wordSpacing: 0, leading: null, effect: settings.effect };
  const { bytes } = await makePreview(font, settings.axes, look, madeNames(font, "", font.axes, settings.axes, look), text === null ? "all" : "text", text ?? "");
  return new FontFace(`fb-fx-${++serial}`, bytes as Uint8Array<ArrayBuffer>, { weight: "1 1000" }).load();
}

const familyOf = (face: FontFace) => face.family.replace(/^"|"$/g, "");

const thumbs = new Map<string, Promise<string>>();

/** The family that draws `text` with the state's effect, for a list's sample; made once for each `key`. */
export function effectThumb(state: EditorState, text: string, key: string): Promise<string> {
  const made = thumbs.get(key) ?? draw({ state, text }).then((face) => { document.fonts.add(face); return familyOf(face); });
  thumbs.set(key, made);
  return made;
}

/**
 * Draws the font with its effect for the screen, in a worker, as the download draws it (core/build). An effect needs a
 * font of fixed values, so each change makes a new one; while one is made only the newest wish waits, so a drag shows
 * every font that gets done. `show` gets the family to draw with, or null for the font without an effect.
 */
export function effectFace(show: (family: string | null) => void, failed: () => void = () => {}): (want: EffectWant | null) => void {
  let shownFor: EditorState["font"] | null = null;
  let next: EffectWant | null = null, busy = false, turn = 0, face: FontFace | null = null;
  const use = (f: FontFace | null) => {
    const old = face;
    if (f) document.fonts.add(f);
    face = f;
    show(f && familyOf(f));
    if (old) document.fonts.delete(old);
  };
  const run = async () => {
    if (busy) return;
    busy = true;
    while (next) {
      const want = next, of = turn;
      next = null;
      try {
        const made = await draw(want);
        if (of === turn) use(made);
      } catch {
        if (of === turn) { use(null); failed(); }
      }
    }
    busy = false;
  };
  return (want) => {
    if (!want) { turn++; next = null; if (face) use(null); return; }
    // Another font's letters never stand in for this one's.
    if (shownFor !== want.state.font) { turn++; if (face) use(null); }
    shownFor = want.state.font;
    next = want;
    void run();
  };
}
