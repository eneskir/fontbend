/**
 * The commands as tools of the Model Context Protocol, for AI programs without a terminal: one JSON-RPC message in,
 * one out or none. Speaks the version without a handshake (2026-07-28) and those that begin with `initialize`.
 */
import { live, NO_PAGE, WRITES, type Listen } from "./live";
import { FORMAT, run, type Around } from "./run";
import { marksSaid, readSource } from "./source";

const NOW = "2026-07-28", EARLIER = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const VERSION_KEY = "io.modelcontextprotocol/protocolVersion", SERVER_KEY = "io.modelcontextprotocol/serverInfo", CLIENT_KEY = "io.modelcontextprotocol/clientInfo";
/** What the page calls the AI that joined it: its program's name without the technical part. */
const KNOWN = ["Claude", "Codex", "ChatGPT", "Gemini", "Cursor", "Copilot"];
const nameOf = (info: unknown): string | null => {
  const said = isObject(info) ? [info.title, info.name].find((n): n is string => typeof n === "string" && !!n.trim()) : undefined;
  return said ? KNOWN.find((k) => said.toLowerCase().includes(k.toLowerCase())) ?? said.trim().slice(0, 24) : null;
};
/** The list never changes while the program runs. */
const LASTS = { ttlMs: 3600000, cacheScope: "public" };
const ABOUT = "Makes fonts. A font is one small JSON file: help first, new, then change and look until it is right, check, make. A person can open the project in Fontbend, drag points, and take brings it back.";

type Kind = "text" | "texts" | "object" | "yes";
type Tool = { readonly name: string; readonly description: string; readonly takes: Readonly<Record<string, readonly [Kind, string]>>; readonly needs: readonly string[]; readonly reads?: true; readonly args?: (a: Args) => string[] };
type Args = Readonly<Record<string, unknown>>;

const FILE = ["text", "the font's file, such as harbor.json"] as const;
const option = (a: Args, name: string): string[] => (a[name] === undefined ? [] : [`--${name}`, a[name] as string]);
const TOOLS: readonly Tool[] = [
  { name: "help", description: "How good letters are drawn, in numbers: strokes, widths, room, what to look at. Read it before you draw.", takes: { topic: ["text", "settings: effects, spacing, characters kept, what the file has no place for"] }, needs: [], reads: true, args: (a) => [(a.topic ?? "drawing") as string] },
  { name: "new", description: "Starts a font: an alphabet of its own (like: plain, narrow, heavy, square, deco) or an open font (an id from fonts). Tells how the file is written.", takes: { file: FILE, like: ["text", "the alphabet to start from"], font: ["text", "or an open font's id"] }, needs: ["file"], args: (a) => [a.file as string, ...option(a, "like"), ...option(a, "font")] },
  { name: "read", description: "The font's file as it stands, and how it is written.", takes: { file: FILE }, needs: ["file"], reads: true },
  { name: "letter", description: "Letters as they are drawn now, as text to change and give to change.", takes: { file: FILE, letters: ["text", "such as Rae"] }, needs: ["file", "letters"], reads: true, args: (a) => [a.file as string, a.letters as string] },
  { name: "change", description: "Changes parts of the file; the rest stays. null takes something away.", takes: { file: FILE, set: ["object", "the same keys as the file: {\"letters\": {\"R\": {...}}, \"alphabet\": {\"stem\": 120}, \"pairs\": {\"AV\": -30}}"] }, needs: ["file", "set"], args: (a) => [a.file as string, JSON.stringify(a.set)] },
  { name: "look", description: "A picture of the font: letters large with their points, the alphabet, lines of text, small text.", takes: { file: FILE, letters: ["text", "letters to show large, two to four a row"], text: ["texts", "lines to set"], before: ["text", "an earlier file; its letters show in red behind"], only: ["yes", "true: no alphabet, your lines large, to judge a word or a pair"] }, needs: ["file"], args: (a) => [a.file as string, ...option(a, "letters"), ...(a.only === true ? ["--only"] : []), ...option(a, "before"), ...((a.text as string[] | undefined) ?? []).flatMap((t) => ["--text", t])] },
  { name: "check", description: "What is off, in numbers: strokes, heights, pinched bends, points too many, pairs that stand out.", takes: { file: FILE }, needs: ["file"], reads: true, args: (a) => [a.file as string] },
  { name: "make", description: "Makes the font (.ttf) and the project (.fontbend) a person opens on fontbend.com.", takes: { file: FILE, weights: ["yes", "with a Weight slider, thin to black"] }, needs: ["file"], args: (a) => [a.file as string, ...(a.weights ? ["--weights"] : [])] },
  { name: "take", description: "Brings what a person changed in Fontbend back into the file, and lists it.", takes: { file: FILE, project: ["text", "the .fontbend file they saved"] }, needs: ["file", "project"], args: (a) => [a.file as string, a.project as string] },
  { name: "hand", description: "Letters from photos (JPEG, PNG) of the handwriting sheet printed on fontbend.com. A new file gets only those.", takes: { file: FILE, photos: ["texts", "files in the folder, such as page-1.jpg"] }, needs: ["file", "photos"], args: (a) => [a.file as string, ...(a.photos as string[])] },
  { name: "fonts", description: "Open fonts to start from, by name or kind (serif, sans, slab, display, mono, handwriting).", takes: { word: ["text", "a part of the name, or a kind"] }, needs: [], reads: true, args: (a) => (a.word === undefined ? [] : [a.word as string]) },
];
/** Said once a page is there. */
const VERSIONS = 'When they want versions of a letter, give two to four in one change, "R": [{…}, {…}, {…}], and they pick one there';
/** How long `connect` waits for the page before it answers. */
const COMES = 15_000;
/** The one tool that needs a program around it to wait for a page. */
const CONNECT: Tool = { name: "connect", description: "Works on the font a person has open on fontbend.com, live. Use it when they ask to connect to Fontbend. Their font goes into the file; one that was there stays beside it.", takes: { file: FILE, code: ["text", "the code in their message"], open: ["yes", "open this file on their page instead"] }, needs: ["file"] };
const SCHEMAS = { text: { type: "string" }, texts: { type: "array", items: { type: "string" } }, object: { type: "object" }, yes: { type: "boolean" } };
const listed = (tools: readonly Tool[]) => tools.map(({ name, description, takes, needs, reads }) => ({
  name, description, annotations: { readOnlyHint: !!reads, destructiveHint: false, openWorldHint: false },
  inputSchema: { type: "object", properties: Object.fromEntries(Object.entries(takes).map(([k, [kind, says]]) => [k, { ...SCHEMAS[kind], description: says }])), required: needs, additionalProperties: false },
}));

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const fits: Readonly<Record<Kind, (v: unknown) => boolean>> = { text: (v) => typeof v === "string" && !v.startsWith("--"), texts: (v) => Array.isArray(v) && v.every((t) => typeof t === "string"), object: isObject, yes: (v) => typeof v === "boolean" };
const SAYS: Readonly<Record<Kind, string>> = { text: "text", texts: "a list of texts", object: "an object", yes: "true or false" };

/** A file of the folder the server was started for: no way out of it. */
export function inside(path: string): string {
  if (!path || /[:\0]/.test(path) || path.split(/[/\\]/).some((part, i) => part === ".." || (part === "" && i === 0))) throw new Error(`${path || "the file"} must be in the folder Fontbend was started for, by its name alone`);
  // One name for one file, however it was written, as the page stands behind a file by its name.
  return path.split(/[/\\]/).filter((part) => part && part !== ".").join("/");
}

type Content = { readonly type: "text"; readonly text: string } | { readonly type: "image"; readonly data: string; readonly mimeType: string };

function checked(tool: Tool, a: Args): void {
  for (const k of tool.needs) if (a[k] === undefined) throw new Error(`${tool.name} needs "${k}": ${tool.takes[k]![1]}`);
  for (const [k, v] of Object.entries(a)) {
    if (!tool.takes[k]) throw new Error(`${tool.name} takes no "${k}"; it takes ${Object.keys(tool.takes).join(", ")}`);
    if (!fits[tool.takes[k][0]](v)) throw new Error(`"${k}" must be ${SAYS[tool.takes[k][0]]}`);
  }
}

const marksIn = (text: string): string => { try { return marksSaid(readSource(text)); } catch { return ""; } };

async function called(tool: Tool, a: Args, around: Around): Promise<Content[]> {
  checked(tool, a);
  if (tool.name === "read" && !/[.]json$/i.test(a.file as string)) throw new Error(`${a.file as string} is not the font's file, which ends in .json; take brings in a project someone saved`);
  if ((tool.name === "new" || tool.name === "hand") && !/[.]json$/i.test(a.file as string)) throw new Error(`${a.file as string}: the font's file ends in .json`);
  if (tool.name === "read") {
    const text = new TextDecoder().decode(await around.read(a.file as string)), marks = marksIn(text);
    return [{ type: "text", text: `${text}\n${marks && `${marks}\n\n`}${FORMAT}` }];
  }
  const { say, data } = await run([tool.name, ...tool.args!(a)], around);
  if (tool.name === "new") return [{ type: "text", text: `${say}\n\n${FORMAT}` }];
  if (tool.name !== "look") return [{ type: "text", text: say }];
  const picture = await around.read((data as { file: string }).file);
  let text = "";
  for (let i = 0; i < picture.length; i += 32768) text += String.fromCharCode(...picture.subarray(i, i + 32768));
  return [{ type: "text", text: say }, { type: "image", data: btoa(text), mimeType: "image/png" }];
}

/** Answers one line of the protocol; null where it asks for no answer. */
export function server(around: Around, version: string, listen?: Listen): (line: string) => Promise<string | null> {
  const about = { name: "fontbend", version }, kept: Around = { ...around, read: async (p) => around.read(inside(p)), write: async (p, data) => around.write(inside(p), data), archive: async (from, to) => around.archive(inside(from), inside(to)), exists: async (p) => around.exists(inside(p)) };
  const page = listen ? live(kept, listen) : null, tools = page ? [...TOOLS, CONNECT] : TOOLS, list = listed(tools);
  let who = "AI";
  const answered = async (tool: Tool, given: Args): Promise<Content[]> => {
    const a = typeof given.file === "string" ? { ...given, file: inside(given.file) } : given;
    if (tool === CONNECT) {
      checked(tool, a);
      const said = await page!.connect(inside(a.file as string), (a.code ?? "") as string, who, a.open === true);
      return [{ type: "text", text: await page!.arrived(COMES) ? `connected; ${a.file} is the font they have open. change shows on their page at once, and what they change comes first in the next answer. ${VERSIONS}` : `${said} ${NO_PAGE}` }];
    }
    if (!page?.holds(a.file)) return called(tool, a, kept);
    // Their page has the font; an older project over it would undo what they do there.
    if (tool.name === "take") throw new Error(`${a.file} is the font on their page, which has what they changed already; they open a project there themselves`);
    const { said, made } = await page.step(WRITES.includes(tool.name), () => called(tool, a, page.around));
    return said ? [{ type: "text", text: `On their page: ${said}` }, ...made] : made;
  };
  return async (line) => {
    let m: unknown;
    const answer = (id: unknown, rest: object) => JSON.stringify({ jsonrpc: "2.0", id, ...rest }), wrong = (id: unknown, code: number, message: string, data?: object) => answer(id, { error: { code, message, ...(data && { data }) } });
    try { m = JSON.parse(line); } catch { return wrong(null, -32700, "Parse error"); }
    if (!isObject(m) || typeof m.method !== "string") return isObject(m) && ("result" in m || "error" in m) ? null : wrong(null, -32600, "Invalid request");
    const { id, method } = m, params = isObject(m.params) ? m.params : {}, asked = isObject(params._meta) ? params._meta[VERSION_KEY] : undefined;
    if (id === undefined) return null;
    if (asked !== undefined && asked !== NOW) return wrong(id, -32022, "Unsupported protocol version", { supported: [NOW], requested: asked });
    who = nameOf(params.clientInfo ?? (isObject(params._meta) ? params._meta[CLIENT_KEY] : undefined)) ?? who;
    const reply = (result: object) => answer(id, { result: asked === undefined ? result : { resultType: "complete", ...result, _meta: { [SERVER_KEY]: about } } });
    if (method === "server/discover") return answer(id, { result: { resultType: "complete", supportedVersions: [NOW], capabilities: { tools: {} }, instructions: ABOUT, ...LASTS, _meta: { [SERVER_KEY]: about } } });
    if (method === "initialize") return reply({ protocolVersion: EARLIER.includes(params.protocolVersion as string) ? params.protocolVersion : EARLIER[0], capabilities: { tools: {} }, serverInfo: about, instructions: ABOUT });
    if (method === "ping") return reply({});
    if (method === "tools/list") return reply({ tools: list, ...(asked !== undefined && LASTS) });
    if (method !== "tools/call") return wrong(id, -32601, `Method not found: ${method}`);
    const tool = tools.find((t) => t.name === params.name);
    if (!tool) return wrong(id, -32602, `Unknown tool: ${String(params.name)}`);
    try { return reply({ content: await answered(tool, isObject(params.arguments) ? params.arguments : {}), isError: false }); }
    catch (e) { return reply({ content: [{ type: "text", text: (e as Error).message }], isError: true }); }
  };
}
