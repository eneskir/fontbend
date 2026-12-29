/**
 * The font open on the page for an AI that has a terminal and nothing set up: one `connect` keeps running and holds the page
 * (cli/live), and every other command on that file goes through it (main.mjs), so its change shows on the page at once. What
 * the AI writes into the file by hand shows there too, and what the person changes comes into the file as they do it.
 * `wait` answers once the person asks for something on the page, so they need not go back to the AI's window.
 */
import { Busy, ELSEWHERE, live, OPENED, WRITES, type Heard, type Listen } from "./live";
import { parted, run, type Answer, type Around } from "./run";

/** How long an AI may be quiet at work, how soon it has to wait again when its wait was cut off, and to fetch what was asked meanwhile. */
export const WORKS = 10 * 60_000, AGAIN = 20_000, FETCH = 60_000;

type Asked = { readonly text: string; readonly letter: string | null };
const AGAIN_SAID = "Do it, then run wait again.";
const wordsOf = ({ text, letter }: Asked) => `They ask${letter ? `, with ${letter} open` : ""}: ${text}`;

export function beside(file: string, who: string, given: Around, listen: Listen, heard: (now: Heard, why?: string) => void) {
  let failed: string | null = null, why = "";
  let on = false, last: string | null = null, news: string[] = [];
  // One at a time: a command never takes its own change for one the AI wrote by hand.
  let turn: Promise<unknown> = Promise.resolve();
  const next = <T>(go: () => Promise<T>): Promise<T> => { const made = turn.then(go); turn = made.catch(() => {}); return made; };
  const text = async () => new TextDecoder().decode(await given.read(file));
  const page = live(given, listen, (now, why) => {
    on = now === "joined";
    // The file as it came: an edit before the first command is by hand too.
    if (on) void next(async () => { last = await text(); });
    heard(now, why);
  }, (text, letter) => {
    asked.push({ text, letter });
    page.asks("busy");
    if (waits) give(); else quiet(FETCH);
  });
  // What they ask on the page goes to the wait that is there, or to the AI's next command.
  let asked: Asked[] = [], waits: ((said: Answer) => void) | null = null, still: ReturnType<typeof setTimeout> | undefined, works = false;
  /** An AI that is heard of no more is not waited for on the page either. */
  const quiet = (ms: number) => { clearTimeout(still); works = true; still = setTimeout(() => { works = false; page.asks("off"); }, ms); (still as { unref?: () => void }).unref?.(); };
  /** The waits nobody hears any more. */
  const deaf = new WeakSet<(said: Answer) => void>();
  const give = () => {
    const to = waits, all = asked.splice(0);
    waits = null;
    quiet(WORKS);
    // Their font as it was when they asked comes into the file first.
    void next(async () => { await level(); if (!to || !deaf.has(to)) await page.told(); }).catch((e: Error) => { news.push(e instanceof Busy ? e.message : `${file} lacks their last changes: ${e.message}`); }).then(() => {
      if (to && deaf.has(to)) {
        asked.unshift(...all);
        return waits ? give() : quiet(AGAIN);
      }
      const said = told();
      to?.({ say: [...(said.length ? [`On their page: ${said.join("\n")}`] : []), ...all.map(wordsOf), AGAIN_SAID].join("\n"), data: { asked: all, page: said } });
    });
  };
  /** Each line once: what a note is comes with every new one. Of fonts they looked through, the last. */
  const told = () => [...new Set(news.splice(0).flatMap((said) => said.split("\n")))].filter((l, i, all) => !(l.startsWith(OPENED) && l.endsWith(" holds it now") && all.slice(i + 1).some((later) => later.startsWith(OPENED))));
  const step = async <T>(writes: boolean, go: () => Promise<T>, base?: string, unheard = false): Promise<T> => {
    const { said, made, at } = await page.step(writes, go, base, unheard);
    if (said) news.push(said);
    last = at;
    return made;
  };
  const level = async () => {
    if (!on) return;
    const now = await text(), byHand = last !== null && now !== last;
    if (now === failed) { if (!news.includes(why)) news.push(why); return; }
    failed = null;
    try { await step(byHand, async () => {}, byHand ? last! : undefined, true); } catch (e) {
      if (e instanceof Busy) throw e;
      if (!byHand) throw e;
      news.push(why = `${file} was edited, but their page does not show it: ${(e as Error).message}`);
      failed = now;
    }
  };
  return {
    finish: () => next(page.finish),
    connect: (code: string, open = false) => page.connect(file, code, who, open),
    /** Until they ask for something. `cut` is given what to do when nobody hears the answer any more. */
    wait: (cut: (gone: () => void) => void): Promise<Answer> => new Promise((ok) => {
      waits?.({ say: "Another wait took over from this one.", data: { asked: [] } });
      waits = ok;
      cut(() => { deaf.add(ok); if (waits === ok) { waits = null; quiet(AGAIN); } });
      clearTimeout(still);
      works = false;
      if (asked.length) give(); else page.asks("ready");
    }),
    /** Ends a wait, as the connection does. */
    over: (why: string) => { clearTimeout(still); waits?.({ say: why, data: { asked: [], ended: why } }); waits = null; },
    /** Brings the file and the page to the same font. */
    level: () => next(level).catch((e) => { if (!(e instanceof Busy)) throw e; }),
    /** A command on the file, with what the person did before it. An answer longer than `most` is not said, nor is what they did. */
    command: (args: readonly string[], around: Around, most = Infinity): Promise<Answer & { notice?: string }> => next(async () => {
      if (works) quiet(WORKS);
      // Their page has the font; an older project over it would undo what they do there.
      const command = parted(args).words[0] ?? "";
      if (command === "take") throw new Error(`${file} is the font on their page, which has what they changed already; they open a project there themselves`);
      await level();
      const writes = WRITES.includes(command);
      if (writes && news.some((l) => l.includes(OPENED))) throw new Busy(`On their page: ${[...told(), ELSEWHERE].join("\n")}`);
      const made = await step(writes, () => run(args, { ...around, own: page.around.own!, offer: page.around.offer! }), undefined, most !== Infinity);
      if (made.say.length > most) return { ...made, say: "" };
      if (most !== Infinity) await page.told();
      const said = [...told(), ...asked.splice(0).map(wordsOf)];
      if (!said.length) return made;
      const notice = `On their page: ${said.join("\n")}`;
      return args.includes("--json") ? { ...made, notice } : { ...made, say: `${notice}\n${made.say}` };
    }),
  };
}
