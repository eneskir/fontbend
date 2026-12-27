/**
 * The page's end of the connection to an AI's program on this computer (cli/live has the other). The font goes there after
 * every change of the user's, and what the AI makes of it comes back. A font the AI sends counts only if it was made from
 * the one on the page; else the user's newer one goes there first, so nothing of theirs is lost.
 */
export type Socket = { send(text: string): void; close(): void; onopen: (() => void) | null; onmessage: ((e: { readonly data: unknown }) => void) | null; onclose: (() => void) | null };

/** The font on the page. `file`: the SHA-256 of a font file the user opened, which `whole` puts into the project. */
export type Now = { readonly project: string; readonly file: string | null; whole(): Promise<string> };

export type Page = {
  now(): Now;
  /** Gets a project ready to show, `open`: as another font. What it gives back shows it. */
  ready(project: string, open: boolean): Promise<() => void>;
  /** Waits until the user's pointer is up. */
  rest(): Promise<void>;
  joined(who: string): void;
  /** `why`: the code was not taken, the font can't be used there, or null once it was connected. */
  left(why: "code" | "font" | null): void;
};

/** How long the user's changes rest before the program hears of them. */
const REST_MS = 300;
const NAME_MAX = 24;

export type Joined = { changed(): void; leave(): void };

export function joinProgram(socket: Socket, code: string, page: Page): Joined {
  let v = 0, sent = "", timer: ReturnType<typeof setTimeout> | undefined, on = false, over = false;
  const known = new Set<string>();
  // Telling and showing take turns, so what was told is always what is on the page.
  let turn: Promise<unknown> = Promise.resolve();
  const next = (go: () => Promise<void>) => { turn = turn.then(() => (over ? undefined : go())).catch(() => end(null)); };
  const end = (why: "code" | "font" | null) => {
    if (over) return;
    over = true;
    clearTimeout(timer);
    socket.close();
    page.left(on || why ? why : "code");
  };

  const tell = async (more: object) => {
    const { project, file, whole } = page.now(), brings = file !== null && !known.has(file), all = brings ? await whole() : project;
    if (brings) known.add(file);
    sent = project;
    socket.send(JSON.stringify({ ...more, v: ++v, project: all, ...(brings && { file: true }) }));
  };

  const shown = async (n: number, from: unknown, set: string, open: boolean) => {
    let put: () => void;
    try { put = await page.ready(set, open); } catch { return tell({ n, done: false, failed: true }); }
    await page.rest();
    const done = open || (from === v && page.now().project === sent);
    if (done) put();
    await tell({ n, done });
  };

  socket.onopen = () => next(() => tell({ code }));
  socket.onmessage = ({ data }) => {
    let m: Record<string, unknown>;
    try { m = JSON.parse(String(data)) as Record<string, unknown>; } catch { return; }
    if (m.no === "code" || m.no === "font") return end(m.no);
    if (m.ok === true && !on) { on = true; page.joined(typeof m.who === "string" ? m.who.slice(0, NAME_MAX) : ""); joined.changed(); }
    else if (on && typeof m.n === "number" && typeof m.set === "string") { const { n, on: from, set, open } = m; next(() => shown(n as number, from, set as string, open === true)); }
  };
  socket.onclose = () => end(null);

  const joined: Joined = {
    changed() {
      clearTimeout(timer);
      timer = setTimeout(() => next(async () => { if (on && page.now().project !== sent) await tell({}); }), REST_MS);
    },
    leave: () => end(null),
  };
  return joined;
}
