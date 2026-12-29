/**
 * The font open on the page for an AI that has a terminal and nothing set up: one `connect` keeps running and holds the page
 * (cli/live), and every other command on that file goes through it (main.mjs), so its change shows on the page at once. What
 * the AI writes into the file by hand shows there too, and what the person changes comes into the file as they do it.
 */
import { Busy, live, WRITES, type Heard, type Listen } from "./live";
import { run, type Answer, type Around } from "./run";

export function beside(file: string, who: string, given: Around, listen: Listen, heard: (now: Heard, why?: string) => void) {
  let failed: string | null = null;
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
  });
  const step = async <T>(writes: boolean, go: () => Promise<T>, base?: string): Promise<T> => {
    const { said, made } = await page.step(writes, go, base);
    if (said) news.push(said);
    last = await text();
    return made;
  };
  const level = async () => {
    if (!on) return;
    const now = await text(), byHand = last !== null && now !== last;
    if (now === failed) return;
    failed = null;
    try { await step(byHand, async () => {}, byHand ? last! : undefined); } catch (e) {
      if (e instanceof Busy) throw e;
      if (!byHand) throw e;
      news.push(`${file} was edited, but their page does not show it: ${(e as Error).message}`);
      failed = now;
    }
  };
  return {
    finish: () => next(page.finish),
    connect: (code: string, open = false) => page.connect(file, code, who, open),
    /** Brings the file and the page to the same font. */
    level: () => next(level).catch((e) => { if (!(e instanceof Busy)) throw e; }),
    /** A command on the file, with what the person did before it. */
    command: (args: readonly string[], around: Around): Promise<Answer & { notice?: string }> => next(async () => {
      await level();
      const made = await step(WRITES.includes(args[0] ?? ""), () => run(args, { ...around, own: page.around.own!, offer: page.around.offer! }));
      const said = news.splice(0);
      if (!said.length) return made;
      const notice = `On their page: ${said.join("\n")}`;
      return args.includes("--json") ? { ...made, notice } : { ...made, say: `${notice}\n${made.say}` };
    }),
  };
}
