/**
 * What the Draw view, its list of letters and its panel share: the letter being drawn, its shapes, what is selected,
 * and every other letter as the font draws it now. A finished step goes to the store as a drawing (core/draw); while a
 * point is dragged only the desk moves, so the font is not made again at each step.
 */
import { accentOf } from "../core/accents";
import { BLANK_HEIGHTS, BLANK_SHA256 } from "../core/blank";
import type { CatalogFont } from "../core/catalog";
import { bringBack, drawnNow, followsWeight, ownWeight, setDrawing, setDrawings, setFollows, setTweak, marksOf, withMarks, type EditorState } from "../core/editor";
import { guideKit, guideLetters, nearLetters, withAccented } from "../core/fromBlank";
import { kitLetters, kitText, rootOf } from "../core/kit";
import { withDotless } from "../core/ownAccents";
import { lettersOf, pairsOf, type Letters, type Pairs } from "../core/letters";
import { joins } from "../core/ligatures";
import { isMarked, sameNote, withLock, withNotes, type Note } from "../core/marks";
import { heightsOf, type Heights } from "../core/metrics";
import { baseFont, withOwn } from "../core/mixing";
import { moveNodes, tweaked, type Spot } from "../core/shapeEdit";
import { drawnOutline, outlineOf, shapesFrom, shapesOf, type Drawn, type Shape } from "../core/shapes";
import { changesOf, spread } from "../core/spread";
import { SHAPES_MAX, variantKey, variantOf } from "../core/variants";
import type { Store } from "../store";
import { asOpened, type Opened } from "./asOpened";
import { drawnValues, loadStems } from "./drawn";
import { fontForLetters, forgetFont } from "./faces";

/** A letter to show: its outline (y up, thousandths of an em), and whether it is a slot of the blank alphabet still to be drawn. */
export type Look = { readonly d: string; readonly advance: number; readonly empty: boolean };
/** The shape the panel shows, and the points chosen, which may be of several shapes. */
export type Selection = { readonly shape: number | null; readonly spots: readonly Spot[] };
/** `letter`: another letter is open. `shapes`: it changed. `selection`. `letters`: the others may have. `tool`: another is in hand, or the brush is another. `marks`: a note or a lock. `note`: one is asked for. */
export type News = "letter" | "shapes" | "selection" | "letters" | "tool" | "marks" | "note";
export type Tool = "move" | "pen" | "brush" | "rectangle" | "oval" | "picture" | "note";

/** A connected AI that takes words from the page: what the button to it says for so many notes, and how they go to it, null while it is at work, as is `say`, which sends other words. */
export type Asker = { label(notes: number): string; readonly send: (() => void) | null; readonly say: ((text: string) => void) | null };

const NOTHING: Selection = { shape: null, spots: [] };
/** The room a new letter of the blank alphabet starts with. */
const NEW: Drawn = { shapes: [], advance: 600 };
/** Accented letters follow a drawn one in the made font, which is made once the drawing rests this long. */
const REST_MS = 700;

export type Desk = ReturnType<typeof createDesk>;

/** Whether a font file can hold the letter: past this its numbers run over. */
const FAR = 8000;
const fits = ({ shapes, advance }: Drawn) => advance <= 2 * FAR && shapes.every((s) => s.nodes.every((p) => [p, p.in, p.out].every((q) => !q || (Math.abs(q.x) <= FAR && Math.abs(q.y) <= FAR))));

const alike = (a: { d: string; advance: number }, b: { d: string; advance: number }) => a === b || (a.d === b.d && a.advance === b.advance);

export function createDesk(store: Store, opened: Opened = asOpened(store)) {
  const listeners: ((news: News) => void)[] = [];
  const tell = (news: News) => { for (const l of listeners) l(news); };
  let char = "a", drawn: Drawn = NEW, selection = NOTHING, awake = false, tool: Tool = "move", nib: number | null = null;
  // The font without the user's drawings, whose letters are taken apart, and the one with them, for the accented letters that follow.
  let own: { font: CatalogFont; moved: string; letters: Letters; pairs: Pairs; heights: Heights | null; at: ReturnType<typeof heightsOf> } | null = null;
  let made: { font: CatalogFont; moved: string; letters: Letters } | null = null;
  let failed = false, asked = "", rest = 0, making = false;
  const looks = new Map<string, Look | null>();
  /** What the open letter was last put into the store as, to tell the user's own step from an undo. */
  let kept: object | null | undefined, settled: Drawn = NEW;
  /** The open letter as it was when it was opened. */
  let began: Drawn = NEW;

  const plain = (s: EditorState) => withOwn(s.font, { drawings: {} });
  const fromBlank = (s = store.get()) => baseFont(s.font).local?.sha256 === BLANK_SHA256;
  const blank = (s = store.get()) => fromBlank(s) && !s.settings.kit;
  // One state for each of the store's, which is what drawnValues keeps its answers by.
  let bare: { of: EditorState; state: EditorState } | null = null;
  const values = (s = store.get()) => { if (bare?.of !== s) bare = { of: s, state: { ...s, font: plain(s) } }; return drawnValues(bare.state); };
  const drawingOf = (c: string) => store.get().settings.drawings[c];
  /** Drawings that took the open letter's change, each with the drawing it came from: a part moved whole looks the same after it, and would be moved again. A later change counts from there. */
  const given = new WeakMap<object, { readonly char: string; readonly source: object; readonly shapes: Drawn["shapes"] }>();
  // In the blank alphabet: the letters with the accented ones that come by themselves, and the ready ones to draw over.
  let accented: { from: object; all: ReturnType<typeof withAccented> } | null = null, guides: { from: object; key: string; letters: ReturnType<typeof guideLetters> } | null = null;
  const withThem = () => { const { drawings } = store.get().settings; if (accented?.from !== drawings) accented = { from: drawings, all: withAccented(drawings) }; return accented.all; };
  const guideOf = (c: string): Drawn | null => {
    if (!blank()) return null;
    const { drawings } = store.get().settings;
    if (guides?.from !== drawings) { const kit = guideKit(drawings), key = kitText(kit); guides = { from: drawings, key, letters: guides?.key === key ? guides.letters : guideLetters(kit) }; }
    return guides.letters.get(c) ?? null;
  };
  const following = (c: string) => { const a = accentOf(c); return !!a && !!drawingOf(a.base === "ı" && !drawingOf("ı") ? "i" : a.base); };

  /** Letters that join, before they are drawn: as the font joins them, else, or when one of them is the user's, side by side. */
  const together = (key: string): Drawn => {
    const parts = [...key], whole = parts.some(drawingOf) ? null : own?.letters(key, values());
    if (whole) return shapesFrom(whole);
    const letters = parts.map(read);
    if (letters.some((l) => !l.shapes.length)) return NEW;
    return letters.reduce((all, { shapes, advance }) => ({ shapes: [...all.shapes, ...moveNodes(shapes, shapes.flatMap((s, shape) => s.nodes.map((_, node) => ({ shape, node }))), all.advance, 0)], advance: all.advance + advance }));
  };

  /** A letter's shapes as the store or the font has them. */
  const read = (char: string): Drawn => {
    const s = store.get(), drawing = drawingOf(char), tweak = s.settings.tweaks[char];
    if (drawing) {
      const d = drawing.shapes ? { shapes: drawing.shapes, advance: drawing.advance } : shapesOf(drawing) ?? { shapes: [], advance: drawing.advance };
      return tweak ? tweaked(d, tweak) : d;
    }
    if (joins(char)) return together(char);
    // Another shape of a letter starts as the letter is.
    const other = variantOf(char);
    if (other) return read(other.char);
    if (s.settings.kit) { const own = withDotless(s.settings.drawings), bare = own[char]?.shapes; return bare ? { shapes: bare, advance: own[char]!.advance } : kitLetters(s.settings.kit, own, [char]).get(char) ?? NEW; }
    // A new letter is as wide as the ready one, so what is drawn over it has its room.
    if (blank(s)) { const own = withThem()[char]; return own?.shapes ? { shapes: own.shapes, advance: own.advance } : { ...NEW, advance: guideOf(char)?.advance ?? NEW.advance }; }
    const letter = own?.letters(char, values());
    return letter ? shapesFrom(letter) : NEW;
  };
  /** What the open letter's changes count from: as the font was opened, else as the font draws it, else, in an alphabet of the user's own, as the letter was opened. */
  const origin = (): Drawn | null => {
    const s = store.get(), was = opened.get().settings.drawings[char];
    if (was) return shapesOf(was);
    if (s.settings.kit) return kitLetters(s.settings.kit, {}, [char]).get(char) ?? null;
    const letter = blank(s) ? null : own?.letters(char, values());
    return letter ? shapesFrom(letter) : began.shapes.length ? began : null;
  };
  /** The letter left without ink, by the settings it left: they hold no drawing, as the font's own letter stands in the font, but a step back or forward to them shows it empty again. */
  const bared = new WeakMap<object, { readonly char: string; readonly drawn: Drawn }>();
  const aside = new Map<string, { readonly drawing: NonNullable<ReturnType<typeof drawingOf>>; readonly font: ReturnType<typeof baseFont>; readonly home: number | undefined; readonly work: object }>();
  const reopen = (keep: boolean) => {
    kept = drawingOf(char) ?? null;
    const before = drawn.shapes;
    drawn = settled = read(char);
    if (!keep || before.length !== drawn.shapes.length || before.some((s, i) => s.nodes.length !== drawn.shapes[i]!.nodes.length)) selection = NOTHING;
  };

  /** A drawn letter as the made font has it once a slider moves it; null while it is as drawn, or its font is still made. */
  const finished = (c: string) => {
    const s = store.get();
    return drawingOf(c) && [...c].length === 1 && Object.keys(s.settings.axes).length && made?.font === s.font && made.moved === drawnNow(s).join() ? made.letters(c, values()) : null;
  };

  const refresh = () => {
    if (!awake) return;
    const s = store.get(), font = plain(s), drawn = drawnNow(s), moved = drawn.join(), key = `${font.id} ${moved}`;
    if (asked === key) return;
    asked = key;
    failed = false;
    // Another font's letters never stand in for this one's.
    if (own && baseFont(own.font) !== baseFont(font)) { own = made = null; looks.clear(); }
    Promise.all([fontForLetters(font, drawn), loadStems(font)]).then(([bytes]) => {
      if (asked !== key) return;
      const heights = heightsOf(bytes);
      own = { font, moved, letters: lettersOf(bytes), pairs: pairsOf(bytes), heights: null, at: heights };
      settle();
    }, () => {
      if (asked !== key) return;
      failed = true;
      tell("letters");
    });
  };
  /** Everything read again: another font has come, or an axis moved. */
  const settle = () => {
    looks.clear();
    reopen(true);
    tell("letter");
    tell("letters");
  };

  // The made font, for the accented letters that follow a drawn one; one at a time, the newest state last.
  const make = () => {
    clearTimeout(rest);
    if (!awake || !Object.keys(store.get().settings.drawings).length) return;
    rest = window.setTimeout(async () => {
      if (making) return make();
      const s = store.get(), before = made, drawn = drawnNow(s), moved = drawn.join();
      if (made?.font === s.font && made.moved === moved) return;
      making = true;
      try {
        const bytes = await fontForLetters(s.font, drawn);
        made = { font: s.font, moved, letters: lettersOf(bytes) };
        if (before && before.font !== store.get().font) forgetFont(before.font);
        for (const c of [...looks.keys()]) if (following(c) || drawingOf(c)) looks.delete(c);
        tell("letters");
      } catch { /* the accented letters show as the font draws them */ } finally { making = false; }
      if (store.get().font !== s.font) make();
    }, REST_MS);
  };

  store.subscribe((now, before) => {
    if (!awake) return;
    if (now.font === before.font && now.settings === before.settings) return;
    if (now.settings.marks !== before.settings.marks) tell("marks");
    const changed = now.settings.drawings !== before.settings.drawings;
    if (changed) {
      const redrawn = [...new Set([...Object.keys(now.settings.drawings), ...Object.keys(before.settings.drawings)])].filter((c) => now.settings.drawings[c] !== before.settings.drawings[c]);
      for (const c of [...looks.keys()]) if (redrawn.includes(c) || (c.length > 1 && redrawn.some((r) => c.includes(r))) || (blank(now) && (redrawn.includes(rootOf(c) ?? "") || looks.get(c)?.empty))) looks.delete(c);
      make();
    }
    if (now.settings.homes !== before.settings.homes) { make(); tell("shapes"); }
    // Another alphabet under the drawn letters: the accented ones that follow them come from it, not from the old one.
    if (now.settings.kit !== before.settings.kit) { made = null; make(); }
    refresh();
    const same = own && plain(now) === own.font;
    if (now.settings.axes !== before.settings.axes) make();
    if (same && now.settings.axes !== before.settings.axes) return settle();
    // Letters open side by side, or a letter's other shape, follow the letters they start from.
    if (same && ((now.settings.drawings[char] ?? null) !== kept || (changed && !kept && (joins(char) || variantOf(char) || bared.has(before.settings))))) {
      reopen(true);
      const empty = bared.get(now.settings);
      if (empty?.char === char && !kept) { drawn = settled = empty.drawn; selection = NOTHING; }
      tell("letter");
    }
    if (changed) tell("letters");
  });

  const marks = () => marksOf(store.get());
  let wanted: Note | null = null, asker: Asker | null = null;
  let emptied: Drawn | null = null, unfinished: (() => void) | null = null;
  const commit = () => {
    const outline = drawnOutline(drawn), c = char, had = drawingOf(c);
    settled = drawn;
    looks.delete(c);
    if (outline && had && had.d === outline.d && had.advance === outline.advance && had.shapes === drawn.shapes) return;
    const drawing = outline && { ...outline, shapes: drawn.shapes };
    // Without ink there is no letter to keep: the font's own stays until something is drawn.
    kept = drawing;
    if (!drawing && !had) emptied = drawn;
    if (drawing || had) store.update((s) => setTweak(setDrawing(s, c, drawing), c, null));
    if (!drawing && had) bared.set(store.get().settings, { char: c, drawn });
    tell("shapes");
  };

  return {
    /** Undo has something to take back that is no step of the font's: a shape still being drawn, or the font's own letter left without ink. */
    get cleared() { return !!unfinished || (awake && !drawingOf(char) && !kept && emptied === drawn); },
    stepBack() { if (unfinished) unfinished(); else this.reset(); },
    /** A shape still being drawn point by point: how its last point is taken back; null once there is none. */
    drawing(back: (() => void) | null) { unfinished = back; tell("selection"); },
    get char() { return char; },
    /** The notes for an AI on the open letter, and what the letters list shows of the others. */
    get notes(): readonly Note[] { return marks().notes[char] ?? []; },
    /** The letters with notes, and how many notes they have together. */
    get noted(): { readonly letters: readonly string[]; readonly count: number } { const { notes } = marks(); return { letters: Object.keys(notes), count: Object.values(notes).flat().length }; },
    get asker() { return asker; },
    setAsker(to: Asker | null) { asker = to; tell("marks"); },
    get marked() { return isMarked(marks()); },
    hasNote: (c: string) => c in marks().notes,
    isLocked: (c: string) => marks().locked.includes(c),
    setLocked(on: boolean) { store.update((s) => withMarks(s, withLock(marksOf(s), char, on))); },
    /** `old` becomes `next`: null for a new one, and for one taken away. */
    writeNote(c: string, old: Note | null, next: Note | null) {
      const all = marks().notes[c] ?? [], own = old ? all.indexOf(old) : -1, at = old && own < 0 ? all.findIndex((n) => sameNote(n, old)) : own;
      store.update((s) => withMarks(s, withNotes(marksOf(s), c, at < 0 ? [...all, ...(next ? [next] : [])] : all.flatMap((n, i) => (i !== at ? [n] : next ? [next] : [])))));
    },
    /** Opens one of the letter's notes on the canvas. */
    openNote(note: Note) { wanted = note; tell("note"); },
    get wanted() { return wanted; },
    get drawn() { return drawn; },
    get selection() { return selection; },
    get tool() { return tool; },
    take(next: Tool) { tool = next; tell("tool"); },
    /** How wide the brush draws, in thousandths of an em: until it is set, as wide as the blank alphabet's strokes. */
    get nib() { return nib ?? this.usualNib; },
    get usualNib() { return blank() ? guideKit(store.get().settings.drawings).stem : 80; },
    setNib(next: number) { nib = next; tell("tool"); },
    /** The font can be drawn on; before that only what the user drew shows. */
    get ready() { return own !== null || blank(); },
    get failed() { return failed; },
    get blank() { return blank(); },
    isDrawn: (c: string) => drawingOf(c) !== undefined,
    /** In the blank alphabet, the ready letter to draw the open one over, while it is empty or drawn on. */
    get guide() { const g = variantOf(char) || joins(char) ? null : guideOf(char); return g && drawnOutline(g)!.d; },
    /** What an empty letter can start from: drawn letters near it, then the ready alphabet's. */
    get starts(): readonly { readonly char: string; readonly drawn: Drawn; readonly ready: boolean }[] {
      const ready = drawn.shapes.length || variantOf(char) || joins(char) ? null : guideOf(char);
      return ready ? [...nearLetters(withThem(), char, 3).map((l) => ({ ...l, ready: false })), { char, drawn: ready, ready: true }] : [];
    },
    /** Whether nothing of the blank alphabet is drawn yet. */
    get untouched() { return blank() && !Object.keys(store.get().settings.drawings).length; },
    /** Whether the open letter follows the font's Weight (core/drawnWeight); null where that is no question. */
    get follows() { return followsWeight(store.get(), char); },
    setFollows(on: boolean) { store.update((s) => setFollows(s, char, on)); },
    /** The Weight the open letter was drawn at. */
    get home() { return store.get().settings.homes[char] ?? null; },
    /** The other shapes the user drew for letters, letter by letter. */
    get others() { return Object.keys(store.get().settings.drawings).filter(variantOf).sort(); },
    /** The key for one more shape of the open letter; null for letters that join, and past the last set. */
    get another() {
      const { char: c } = variantOf(char) ?? { char };
      const set = joins(c) || (!drawingOf(c) && (blank() || !read(c).shapes.length)) ? undefined : Array.from({ length: SHAPES_MAX }, (_, i) => variantKey(c, i + 1)).find((k) => !drawingOf(k) && !this.markedKeys.includes(k));
      return set && set !== char && variantOf(set) ? set : null;
    },
    /** The letters with a note or a lock, drawn or not. */
    get markedKeys() { const { notes, locked } = marks(); return [...new Set([...Object.keys(notes), ...locked])]; },
    get drawnKeys() { return Object.keys(store.get().settings.drawings); },
    /** The letters the user joined into one drawing, the longest first. */
    get joined() { return Object.keys(store.get().settings.drawings).filter(joins).sort((a, b) => b.length - a.length); },
    /** Starts reading the font; until then nothing is fetched or worked out. */
    wake() {
      if (awake) return;
      awake = true;
      refresh();
      reopen(false);
      began = drawn;
      make();
    },
    open(c: string) {
      // A step still under way, such as a slider just let go, is kept with its own letter.
      if (drawn !== settled) commit();
      // Left without ink, the font's own letter is back.
      if (!drawingOf(char)) looks.delete(char);
      char = c;
      reopen(false);
      began = drawn;
      tell("letter");
    },
    /** Which of `chars` have the edge that was changed in the open letter, and how each would be with the change; the open one too, for its other edges. */
    spreads(chars: readonly string[]): readonly { readonly char: string; readonly drawn: Drawn }[] {
      const s = store.get(), was = joins(char) || variantOf(char) || !drawingOf(char) ? null : origin(), home = s.settings.homes[char];
      // Drawn at another Weight than the one on show, its edges are not the other letters' edges.
      if (!was || (home !== undefined && home !== ownWeight(s))) return [];
      const changes = changesOf(was.shapes, drawn.shapes);
      if (!changes.list.length) return [];
      return chars.flatMap((c) => {
        // An accented letter follows its own by itself.
        if (c !== char && !drawingOf(c) && accentOf(c) && !"ij".includes(c)) return [];
        const last = c === char ? undefined : given.get(drawingOf(c)!);
        if (last?.source === drawingOf(char)) return [];
        const since = last?.char === char ? changesOf(last.shapes, drawn.shapes) : changes;
        if (!since.list.length) return [];
        const from = c === char ? drawn : read(c), shapes = from.shapes.length ? spread(since, from.shapes, c === char ? changes.kept : null) : null;
        const next = shapes && { ...from, shapes };
        // A change can leave another letter without ink.
        return next && drawnOutline(next) ? [{ char: c, drawn: next }] : [];
      });
    },
    /** Those letters drawn so, all in one step. */
    spreadTo(letters: readonly { readonly char: string; readonly drawn: Drawn }[]) {
      const change = Object.fromEntries(letters.flatMap(({ char, drawn }) => { const o = drawnOutline(drawn); return o ? [[char, { ...o, shapes: drawn.shapes }]] : []; }));
      store.update((s) => Object.keys(change).reduce((all, c) => setTweak(all, c, null), setDrawings(s, change)));
      for (const c of Object.keys(change)) given.set(drawingOf(c)!, { char, source: drawingOf(char)!, shapes: drawn.shapes });
    },
    /** The letter as it is while something is dragged. */
    show(next: Drawn) {
      if (!fits(next) && fits(drawn)) return;
      drawn = next;
      looks.delete(char);
      tell("shapes");
    },
    /** A finished step, kept in the font. */
    edit(next: Drawn, select?: Selection) {
      if (!fits(next) && fits(drawn)) return;
      drawn = next;
      if (select) selection = select;
      commit();
      if (select) tell("selection");
    },
    commit,
    /** Keeps a step still under way, such as a slider just let go. */
    flush() { if (awake && drawn !== settled) commit(); },
    /** After an undo or redo that changed one other letter: opens it, so the step shows. */
    follow(now: EditorState, before: EditorState) {
      const a = now.settings.drawings, b = before.settings.drawings, changed = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((c) => a[c] !== b[c]);
      if (awake && baseFont(now.font) === baseFont(before.font) && changed.length === 1 && changed[0] !== char) this.open(changed[0]!);
    },
    editShapes(shapes: readonly Shape[], select?: Selection) { this.edit({ ...drawn, shapes }, select); },
    select(next: Selection) {
      selection = next;
      tell("selection");
    },
    /** Whether the open letter differs from the drawing it was opened with, which Reset brings back first. */
    get changedSinceOpened() { const was = opened.get().settings.drawings[char], now = drawingOf(char); return !!was && was !== now && (!now || !alike(was, now) || JSON.stringify(was.shapes) !== JSON.stringify(now.shapes)); },
    /** Whether there is a letter to go back to without the user's drawing; one that is still read may be there. */
    get hasOwn() {
      if (joins(char) || variantOf(char)) return true;
      const { kit } = store.get().settings;
      return kit ? kitLetters(kit, {}, [char]).has(char) : !blank() && (!own || own.letters(char, values()) !== null);
    },
    /** The drawing Reset last gave up for the font's own letter, which it brings back next. */
    get laidAside() { const a = aside.get(char); return a && !drawingOf(char) && a.font === baseFont(store.get().font) && a.work === store.get().work ? a.drawing : null; },
    /** The letter back as it was when the font was opened, or, as it was then, as the font draws it, and from there as it was drawn. */
    reset() {
      const c = char, { drawings, homes } = opened.get().settings, was = drawings[c];
      if (this.changedSinceOpened) { selection = NOTHING; store.update((s) => bringBack(s, c, was!, homes[c])); return; }
      selection = NOTHING;
      const back = this.laidAside, drawing = drawingOf(c);
      if (back) return store.update((s) => bringBack(s, c, back, aside.get(c)!.home));
      if (drawing) { aside.set(c, { drawing, font: baseFont(store.get().font), home: store.get().settings.homes[c], work: store.get().work }); store.update((s) => setDrawing(s, c, null)); }
      else { reopen(false); tell("letter"); }
    },
    /** The room the font's own pair spacing adds between two characters. */
    pairRoom: (a: string, b: string) => (own && !store.get().settings.kit ? own.pairs(a, b) : 0),
    /** Any letter as it is now, the open one mid-drag too. */
    look(c: string): Look | null {
      const known = looks.get(c);
      if (known !== undefined) return known;
      const drawing = drawingOf(c);
      const done = c !== char || drawn === settled ? finished(c) : null;
      let look: Look | null = null;
      if (done) look = { d: outlineOf(done.ink), advance: done.advance, empty: false };
      else if (c === char && drawn.shapes.length) {
        const o = drawnOutline(drawn);
        look = { d: o?.d ?? "", advance: drawn.advance, empty: false };
      } else if (drawing) look = { d: drawing.d, advance: drawing.advance, empty: false };
      else if (joins(c) || variantOf(c)) {
        if (!own) return null;
        const o = drawnOutline(read(c));
        look = o && { ...o, empty: false };
      } else {
        const letter = (following(c) && made?.letters(c, values())) || own?.letters(c, values()), self = blank() ? withThem()[c] : undefined, guide = self ? null : guideOf(c);
        if (self) look = { d: self.d, advance: self.advance, empty: false };
        else if (guide) look = { d: drawnOutline(guide)!.d, advance: guide.advance, empty: true };
        else if (letter) look = { d: outlineOf(letter.ink), advance: letter.advance, empty: blank() && letter.ink.length > 0 };
        else if (!own) return null;
      }
      looks.set(c, look);
      return look;
    },
    /** A letter as `drawing` has it, or with null as the font draws it; null while the font is read, and where it has none. */
    lookAs(c: string, drawing: { readonly d: string; readonly advance: number } | null): Look | null {
      if (drawing) return { d: drawing.d, advance: drawing.advance, empty: false };
      const s = store.get(), other = variantOf(c), kit = s.settings.kit;
      if (other) return this.look(other.char);
      if (joins(c)) { const o = drawnOutline(together(c)); return o && { ...o, empty: false }; }
      if (kit) { const { [c]: _, ...rest } = withDotless(s.settings.drawings), drawn = kitLetters(kit, rest, [c]).get(c), o = drawn && drawnOutline(drawn); return o ? { ...o, empty: false } : null; }
      const letter = blank(s) ? null : own?.letters(c, values());
      return letter ? { d: outlineOf(letter.ink), advance: letter.advance, empty: false } : null;
    },
    /** Where the font's letters reach. */
    get heights(): Heights | null { return fromBlank() ? { ...BLANK_HEIGHTS, xHeight: store.get().settings.kit?.small ?? BLANK_HEIGHTS.xHeight } : own?.at?.(values()) ?? null; },
    subscribe(l: (news: News) => void) { listeners.push(l); },
  };
}
