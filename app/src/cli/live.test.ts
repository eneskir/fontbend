import { describe, expect, it } from "vitest";
import { setAxis, setDrawing, setFollows, setKern, type EditorState } from "../core/editor";
import { KITS } from "../core/kit";
import { newCode, readCode, shownCode } from "../core/liveCode";
import { withMarks } from "../core/editor";
import { drawnOutline, type Shape } from "../core/shapes";
import { ownOf } from "./engine";
import { folder } from "./folder.fixture";
import { frame, frames } from "./frames";
import type { Line } from "./live";
import { joinProgram, tryJoin, type Socket } from "../core/livePage";
import { server } from "./mcp";
import { engineOf } from "./run";

/** An AI's program, and pages that knock at its door with whatever they say. */
function setting() {
  const f = folder();
  let met: (line: Line) => void = () => {}, open = false;
  const answer = server(f.around, "1.0.0", async (port, m) => { expect(port).toBe(47612); met = m; open = true; return { close: () => { open = false; } }; });
  let id = 0;
  const ask = async (method: string, params: object) => JSON.parse((await answer(JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params })))!).result;
  const call = async (name: string, args: object = {}): Promise<{ isError: boolean; text: string }> => {
    const { isError, content } = await ask("tools/call", { name, arguments: args });
    return { isError, text: content.map((c: { text?: string }) => c.text ?? "").join("\n") };
  };
  /** `connect` answers once the page is there, so it is asked and left; the code as it stands in the message. */
  const CODE = "4K7-29Q";
  const connect = async (file: string, whole = false) => { open = false; void call("connect", { file, code: CODE, open: whole }); await settled(() => open); return CODE; };
  /** A page with `project` open; `shown` gives what it says to a font the AI sends. */
  let v = 1;
  const page = (project: string, shown: (set: string) => { done?: boolean; failed?: boolean; project: string } = (set) => ({ done: true, project: set })) => {
    const heard: { ok?: boolean; no?: string; who?: string; set?: string; open?: boolean }[] = [];
    const line: Line = {
      send: (text) => {
        const m = JSON.parse(text);
        if (m.accepted) return line.said(JSON.stringify({ v, project, file: !project.includes('"font": null') }));
        heard.push(m);
        if (m.set) queueMicrotask(() => line.said(JSON.stringify({ n: m.n, v: ++v, ...shown(m.set) })));
      },
      close: () => { closed = true; }, said: () => {}, gone: () => {},
    };
    let closed = false;
    return { heard, line, get closed() { return closed; }, join: (code: string) => { met(line); line.said(JSON.stringify({ code })); }, change: (p: string) => line.said(JSON.stringify({ v: ++v, project: p })) };
  };
  const settled = async (done: () => boolean) => { for (let i = 0; i < 400 && !done(); i++) await new Promise((r) => setTimeout(r, 20)); expect(done()).toBe(true); };
  return { ...f, ask, call, connect, page, settled, knock: (line: Line) => met(line), get open() { return open; } };
}

const square: Shape = { ink: "add", nodes: [[50, 0], [50, 700], [350, 700], [350, 0]].map(([x, y]) => ({ x: x!, y: y! })) } as unknown as Shape;
const draw = (s: EditorState, c: string) => setDrawing(s, c, { ...drawnOutline({ shapes: [square], advance: 400 })!, shapes: [square] });

describe("the font open on the page", () => {
  it("comes into the AI's file, goes back changed, and brings the person's own changes", async () => {
    const s = setting(), app = await engineOf(s.around);
    await s.ask("initialize", { clientInfo: { name: "claude-code", version: "2" } });
    const begun = draw(setAxis(await app.stateOf({ name: "Harbor", font: "inter", letters: {} }), "wght", 620), "R");
    const code = await s.connect("harbor.json");
    expect((await s.call("read", { file: "harbor.json" })).text).toContain("has not joined yet");

    const page = s.page(await app.projectOf(begun, false));
    page.join(code);
    await s.settled(() => page.heard.length > 0);
    expect(page.heard[0]).toEqual({ ok: true, who: "Claude" });
    expect(s.open).toBe(false);
    expect(JSON.parse(s.text("harbor.json"))).toMatchObject({ name: "Harbor", font: "inter", axes: { wght: 620 }, letters: { R: { advance: 400, shapes: ["50,0 50,700 350,700 350,0"] } } });

    expect(await s.call("change", { file: "harbor.json", set: { letters: { R: { advance: 420, shapes: ["50,0 50,700 370,700 370,0"] } } } })).toMatchObject({ isError: false });
    const sent = await app.openProject(page.heard[1]!.set!);
    expect(sent.settings.drawings.R!.advance).toBe(420);
    expect(sent.settings.axes.wght).toBe(620);

    page.change(await app.projectOf(setKern(sent, "AV", -30), false));
    expect((await s.call("read", { file: "harbor.json" })).text).toContain("On their page: pair AV: none -> -30");
    expect(JSON.parse(s.text("harbor.json")).pairs).toEqual({ AV: -30 });
    expect((await s.call("read", { file: "harbor.json" })).text).not.toContain("On their page");
  }, 60000);

  it("gives the person versions of a letter to pick from, and the AI the one they took, as it wrote it", async () => {
    const s = setting(), app = await engineOf(s.around), begun = draw(await app.stateOf({ name: "Harbor", font: "inter", letters: {} }), "R");
    const page = s.page(await app.projectOf(begun, false)), box = (w: number) => ({ advance: w + 50, shapes: [`50,0 50,700 ${w},700 ${w},0`] }), slab = { sides: [40, 40], shapes: ["stroke 90,80 60,0 60,700", "50,0 50,80 300,80 300,0"] };
    const several = { letters: { R: [box(370), slab, box(390)] } };
    page.join(await s.connect("harbor.json"));
    await s.settled(() => page.heard.length > 0);
    expect((await s.call("change", { file: "harbor.json", set: several })).text).toContain("R: they pick one of 3 on their page");
    const sent = page.heard[1] as unknown as { set: string; char: string; others: string[] };
    expect(sent.char).toBe("R");
    expect(sent.others).toHaveLength(2);
    expect(JSON.parse(s.text("harbor.json")).letters.R).toEqual(box(370));

    page.change(sent.others[0]!);
    expect((await s.call("read", { file: "harbor.json" })).text).toContain("R: they have version 2 now");
    expect(JSON.parse(s.text("harbor.json")).letters.R).toEqual(slab);
    // One point moved by hand is their own drawing again.
    const own = await app.openProject(sent.others[1]!), { shapes } = own.settings.drawings.R!, bent = [{ ...shapes![0]!, nodes: shapes![0]!.nodes.map((n, i) => (i ? n : { ...n, y: n.y - 20 })) }];
    page.change(await app.projectOf(setDrawing(own, "R", { ...drawnOutline({ shapes: bent, advance: 440 })!, shapes: bent }), false));
    expect((await s.call("read", { file: "harbor.json" })).text).not.toContain("they have version");

    // The next change brings no versions along.
    await s.call("change", { file: "harbor.json", set: { pairs: { AV: -20 } } });
    expect(page.heard.at(-1)).not.toHaveProperty("others");
    for (const [set, says] of [[{ letters: { R: [box(1)] } }, "two to four versions"], [{ letters: { R: [box(370), box(380)], a: [box(370), box(380)] } }, "one letter at a time"], [{ letters: { R: [box(370), { advance: 5, shapes: ["x"] }] } }, "R"]] as const) expect(await s.call("change", { file: "harbor.json", set })).toMatchObject({ isError: true, text: expect.stringContaining(says) as string });
    page.line.gone();
    expect(await s.call("change", { file: "harbor.json", set: several })).toMatchObject({ isError: true, text: expect.stringContaining("their page is closed") as string });
    await s.call("new", { file: "alone.json" });
    expect(await s.call("change", { file: "alone.json", set: several })).toMatchObject({ isError: true, text: expect.stringContaining("while their page is connected") as string });
  }, 60000);

  it("keeps what the person did while the AI was at work", async () => {
    const s = setting(), app = await engineOf(s.around), begun = await app.stateOf({ name: "Harbor", alphabet: KITS.plain, letters: {} });
    let first = true;
    const page = s.page(await app.projectOf(begun, false), (set) => { if (!first) return { done: true, project: set }; first = false; return { done: false, project: theirs }; });
    const theirs = await app.projectOf(setKern(begun, "To", -44), false);
    page.join(await s.connect("harbor.json"));
    await s.settled(() => page.heard.length > 0);
    expect((await s.call("change", { file: "harbor.json", set: { pairs: { AV: -20 } } })).text).toContain("pair To: none -> -44");
    expect(JSON.parse(s.text("harbor.json")).pairs).toEqual({ To: -44, AV: -20 });
    expect((await app.openProject(page.heard.at(-1)!.set!)).settings.kerns).toEqual({ To: -44, AV: -20 });
  }, 60000);

  it("starts from a blank alphabet, another font, or the AI's own file", async () => {
    const s = setting(), app = await engineOf(s.around), blank = await app.stateOf({ name: "Mine", letters: {} });
    const page = s.page(await app.projectOf(draw(blank, "a"), false));
    page.join(await s.connect("mine.json"));
    await s.settled(() => page.heard.length > 0);
    expect(JSON.parse(s.text("mine.json"))).toMatchObject({ alphabet: "none", letters: { a: { advance: 400 } } });
    page.change(await app.projectOf(setAxis(await app.stateOf({ name: "Other", font: "inter", letters: {} }), "wght", 300), false));
    expect((await s.call("read", { file: "mine.json" })).text).toContain('another font, "Other"');
    expect(JSON.parse(s.text("mine.json"))).toMatchObject({ font: "inter", axes: { wght: 300 } });
    // What was in the file stays beside it.
    expect(JSON.parse(s.text("mine-before.json"))).toMatchObject({ name: "Mine", letters: { a: { advance: 400 } } });
    page.line.gone();
    expect((await s.call("read", { file: "mine.json" })).text).toContain("closed or reloaded; mine.json keeps");

    await s.call("new", { file: "ai.json", like: "narrow" });
    const next = s.page(await app.projectOf(blank, false));
    next.join(await s.connect("ai.json", true));
    await s.settled(() => next.heard.length > 1);
    expect(next.heard[0]).toMatchObject({ open: true });
    expect(next.heard[1]).toMatchObject({ ok: true });
    expect((await app.openProject(next.heard[0]!.set!)).settings.kit).toEqual(KITS.narrow);
  }, 60000);

  it("keeps an existing file beside the page font and waits for an explicit open to succeed", async () => {
    const s = setting(), app = await engineOf(s.around), project = await app.projectOf(await app.stateOf({ name: "Page", letters: {} }), false);
    await s.call("new", { file: "ai.json", like: "narrow" });
    const old = s.text("ai.json"), page = s.page(project);
    page.join(await s.connect("ai.json"));
    await s.settled(() => page.heard.length > 0);
    expect(page.heard).toEqual([{ ok: true, who: "AI" }]);
    expect(s.text("ai-before.json")).toBe(old);
    expect((await s.call("read", { file: "ai.json" })).text).toContain("ai-before.json");
    expect(JSON.parse(s.text("ai.json")).name).toBe("Page");
    page.line.gone();
    const refused = s.page(project, () => ({ failed: true, project }));
    refused.join(await s.connect("ai.json", true));
    await s.settled(() => refused.closed);
    expect(refused.heard.map((m) => m.ok ?? m.no)).toEqual([undefined, "font"]);
  });

  it("goes on with the same file once the page is back", async () => {
    const s = setting(), app = await engineOf(s.around), begun = await app.stateOf({ name: "Harbor", alphabet: KITS.plain, letters: {} }), first = s.page(await app.projectOf(begun, false));
    first.join(await s.connect("harbor.json"));
    await s.settled(() => first.heard.length > 0);
    first.line.gone();
    const again = s.page(await app.projectOf(setKern(begun, "AV", -10), false));
    again.join(await s.connect("harbor.json"));
    await s.settled(() => again.heard.length > 0);
    expect((await s.call("read", { file: "harbor.json" })).text).toContain("pair AV: none -> -10");
    expect(again.heard).toEqual([{ ok: true, who: "AI" }]);
    expect(JSON.parse(s.text("harbor-before.json")).pairs).toBeUndefined();
    again.line.gone();
    const same = s.page(await app.projectOf(setKern(begun, "AV", -10), false));
    same.join(await s.connect("harbor.json"));
    await s.settled(() => same.heard.length > 0);
    expect(s.files.has("harbor-before-2.json")).toBe(false);
  }, 60000);

  it("waits for a page that was reloaded and brings both sides together", async () => {
    const s = setting(), app = await engineOf(s.around), begun = await app.stateOf({ name: "Harbor", alphabet: KITS.plain, letters: {} }), first = s.page(await app.projectOf(begun, false));
    const code = await s.connect("harbor.json");
    first.join(code);
    await s.settled(() => first.heard.length > 0);
    first.line.gone();
    await s.settled(() => s.open);
    expect((await s.call("change", { file: "harbor.json", set: { pairs: { To: -25 } } })).text).toContain("they see it once the page is back");
    const again = s.page(await app.projectOf(setKern(begun, "AV", -10), false));
    again.join(code);
    await s.settled(() => again.heard.length > 1);
    expect(again.heard[0]).toEqual({ ok: true, who: "AI" });
    expect((await app.openProject(again.heard[1]!.set!)).settings.kerns).toEqual({ AV: -10, To: -25 });
    expect((await s.call("read", { file: "harbor.json" })).text).toContain("pair AV: none -> -10");
    expect(JSON.parse(s.text("harbor.json")).pairs).toEqual({ AV: -10, To: -25 });
    expect([...s.files.keys()].some((f) => f.includes("before"))).toBe(false);
    // Back once more with nothing new on either side, nothing is sent or said.
    again.line.gone();
    await s.settled(() => s.open);
    const same = s.page(again.heard[1]!.set!);
    same.join(code);
    await s.settled(() => same.heard.length > 0);
    await s.call("read", { file: "harbor.json" });
    expect((await s.call("read", { file: "harbor.json" })).text).not.toContain("On their page");
    expect(same.heard).toEqual([{ ok: true, who: "AI" }]);
    // Disconnected, it waits no more.
    same.line.said(JSON.stringify({ leave: true }));
    expect([s.open, same.closed]).toEqual([false, true]);
    expect((await s.call("read", { file: "harbor.json" })).text).toContain("they disconnected");
  }, 60000);

  it("passes a broken file on without treating it as a different font", async () => {
    const s = setting(), app = await engineOf(s.around), begun = await app.stateOf({ name: "Harbor", letters: {} });
    const page = s.page(await app.projectOf(begun, false));
    page.join(await s.connect("harbor.json"));
    await s.settled(() => page.heard.length > 0);
    await s.put("harbor.json", "{ broken");
    page.change(await app.projectOf(setKern(begun, "AV", -10), false));
    expect((await s.call("read", { file: "harbor.json" })).isError).toBe(true);
    expect(s.text("harbor.json")).toBe("{ broken");
    expect(s.files.has("harbor-before.json")).toBe(false);
  });

  it("takes a font file they opened", async () => {
    const s = setting(), app = await engineOf(s.around), { bytes } = await app.make(await app.stateOf({ name: "Quay", alphabet: KITS.plain, letters: {} }));
    const sha256 = "ab".repeat(32), project = JSON.stringify({ ...JSON.parse(await app.projectOf(await app.stateOf({ name: "Quay", font: "inter", letters: {} }), false)), link: `v=1&f=local:${sha256}&sub=western&out=ttf`, name: null, font: { file: "quay.ttf", base64: btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join("")) } });
    const own = await ownOf(project);
    expect(own!.font.local!.sha256).toBe(sha256);
    const page = s.page(project);
    page.join(await s.connect("theirs.json"));
    await s.settled(() => page.heard.length > 0);
    expect(page.heard[0]).toMatchObject({ ok: true });
    expect((await s.call("change", { file: "theirs.json", set: { pairs: { To: -5 } } })).isError).toBe(false);
    const sent = JSON.parse(page.heard[1]!.set!);
    expect(sent.font).toBeNull();
    expect(sent.link).toContain(sha256);
  }, 60000);
});

describe("the page's own end (core/livePage)", () => {
  /** A page whose font is `project`, joined to the program through its own code. */
  async function joined(s: ReturnType<typeof setting>, begun: EditorState, app: Awaited<ReturnType<typeof engineOf>>) {
    const page = { state: begun, who: "", why: "" as string | null, shown: 0, broken: false, hold: null as Promise<void> | null };
    const socket: Socket = { send: (text) => { queueMicrotask(() => line.said(text)); }, close: () => { queueMicrotask(() => line.gone()); }, onopen: null, onmessage: null, onclose: null };
    const line: Line = { send: (text) => { queueMicrotask(() => socket.onmessage?.({ data: text })); }, close: () => { queueMicrotask(() => socket.onclose?.()); }, said: () => {}, gone: () => {} };
    let project = await app.projectOf(begun, false);
    const change = async (next: EditorState, rest = 400) => { page.state = next; project = await app.projectOf(next, false); link.changed(); await new Promise((r) => setTimeout(r, rest)); };
    const code = await s.connect("harbor.json");
    s.knock(line);
    const link = joinProgram(socket, code.toLowerCase(), {
      now: () => ({ project, file: null, whole: async () => project }),
      ready: async (set) => { if (page.broken) throw new Error("no"); const state = await app.openProject(set); return () => { page.state = state; project = set; page.shown++; }; },
      rest: async () => { await page.hold; }, asks() {},
      joined: (who) => { page.who = who; }, left: (why) => { page.why = why; },
    });
    socket.onopen!();
    await s.settled(() => page.who !== "");
    return { page, link, change };
  }

  it("shows the AI's change, tells the user's, and lets neither write over the other", async () => {
    const s = setting(), app = await engineOf(s.around), begun = await app.stateOf({ name: "Harbor", alphabet: KITS.plain, letters: {} });
    const { page, link, change } = await joined(s, begun, app);
    expect((await s.call("change", { file: "harbor.json", set: { pairs: { AV: -20 } } })).isError).toBe(false);
    expect(page.state.settings.kerns).toEqual({ AV: -20 });
    // Right before the AI's next step, so it is not told yet.
    await change(setKern(page.state, "To", -44), 0);
    expect((await s.call("change", { file: "harbor.json", set: { pairs: { AV: -30 } } })).text).toContain("pair To: none -> -44");
    expect(page.state.settings.kerns).toEqual({ To: -44, AV: -30 });
    // A hand on a slider holds the AI's step until it is let go.
    let release = () => {};
    page.hold = new Promise((ok) => { release = ok; });
    const step = s.call("change", { file: "harbor.json", set: { pairs: { AV: -50 } } });
    await new Promise((r) => setTimeout(r, 300));
    expect(page.state.settings.kerns!.AV).toBe(-30);
    release();
    await step;
    expect(page.state.settings.kerns!.AV).toBe(-50);
    link.leave();
    expect(page.why).toBeNull();
    await s.settled(() => s.files.has("harbor.json"));
    expect((await s.call("read", { file: "harbor.json" })).text).toContain("they disconnected");
  }, 60000);

  it("leaves a font unnamed, and its drawn letters follow the weight wherever it is set", async () => {
    const s = setting(), app = await engineOf(s.around), plain = { ...(await app.stateOf({ name: "x", font: "inter", letters: {} })), name: null };
    const { page, change } = await joined(s, setAxis(plain, "wght", 620), app);
    await s.call("change", { file: "harbor.json", set: { letters: { R: { advance: 400, shapes: ["50,0 50,700 350,700 350,0"] } } } });
    expect([page.state.name, page.state.settings.homes]).toEqual([null, { R: 620 }]);
    await change(setAxis(page.state, "wght", 900));
    expect((await s.call("read", { file: "harbor.json" })).text).not.toContain("follows the weight");
    await s.call("change", { file: "harbor.json", set: { axes: { wght: 300 }, letters: { S: { advance: 400, shapes: ["50,0 50,700 350,700 350,0"] } } } });
    expect([page.state.settings.axes.wght, page.state.settings.homes]).toEqual([300, { R: 620, S: 300 }]);
    await s.call("change", { file: "harbor.json", set: { letters: { R: null } } });
    expect(page.state.settings.homes).toEqual({ S: 300 });
    await change(setFollows(page.state, "S", false));
    expect((await s.call("read", { file: "harbor.json" })).text).toContain("S: stays as it is at every weight");
    await s.call("change", { file: "harbor.json", set: { name: "Quay" } });
    expect([page.state.name, page.state.settings.homes]).toEqual(["Quay", {}]);
  }, 60000);

  it("drops a prepared change when they leave before releasing the pointer", async () => {
    const s = setting(), app = await engineOf(s.around), { page, link } = await joined(s, await app.stateOf({ name: "Harbor", letters: {} }), app);
    let release = () => {}, waiting = false;
    const hold = new Promise<void>((ok) => { release = ok; });
    Object.defineProperty(page, "hold", { get() { waiting = true; return hold; } });
    const step = s.call("change", { file: "harbor.json", set: { pairs: { AV: -40 } } });
    await s.settled(() => waiting);
    link.leave();
    release();
    await step;
    expect(page.shown).toBe(0);
  });

  it("puts the file back when the page can't open what the AI made", async () => {
    const s = setting(), app = await engineOf(s.around), { page } = await joined(s, await app.stateOf({ name: "Harbor", alphabet: KITS.plain, letters: {} }), app), before = s.text("harbor.json");
    page.broken = true;
    const { isError, text } = await s.call("change", { file: "harbor.json", set: { pairs: { AV: -20 } } });
    expect([isError, text.includes("could not open")]).toEqual([true, true]);
    expect(s.text("harbor.json")).toBe(before);
  }, 60000);
});

describe("the door", () => {
  it("returns to the form when the browser refuses to create a socket", () => {
    let disabled = true;
    const result = tryJoin(() => { throw new Error("blocked"); }, "422222", {
      now: () => { throw new Error("no font requested"); },
      ready: async () => () => {}, rest: async () => {}, asks() {}, joined() {}, left: () => { disabled = false; },
    });
    expect([result, disabled]).toEqual([null, false]);
  });

  it("sends only the code until accepted, even for an imported file", async () => {
    const sent: object[] = [];
    const socket: Socket = { send: (text) => sent.push(JSON.parse(text)), close() {}, onopen: null, onmessage: null, onclose: null };
    const link = joinProgram(socket, "422222", {
      now: () => ({ project: "part", file: "local", whole: async () => "whole" }),
      ready: async () => () => {}, rest: async () => {}, asks() {}, joined() {}, left() {},
    });
    socket.onopen!();
    await new Promise((ok) => setTimeout(ok, 0));
    expect(sent).toEqual([{ code: "422222" }]);
    socket.onmessage!({ data: '{"accepted":true}' });
    await new Promise((ok) => setTimeout(ok, 0));
    expect(sent[1]).toEqual({ v: 1, project: "whole", file: true });
    link.leave();
  });

  it("opens to the right code alone, and not to endless tries", async () => {
    const s = setting(), app = await engineOf(s.around), project = await app.projectOf(await app.stateOf({ name: "Harbor", alphabet: KITS.plain, letters: {} }), false);
    const code = await s.connect("harbor.json");
    for (let i = 0; i < 3000; i++) { const p = s.page(project); p.join("422-222"); expect(p.heard).toEqual([{ no: "code" }]); expect(p.closed).toBe(true); }
    const right = s.page(project);
    right.join(code);
    expect(right.heard).toEqual([{ no: "code" }]);
    expect(s.files.size).toBe(0);
  });

  it("lets one page in, once", async () => {
    const s = setting(), app = await engineOf(s.around), project = await app.projectOf(await app.stateOf({ name: "Harbor", alphabet: KITS.plain, letters: {} }), false);
    const code = await s.connect("harbor.json"), first = s.page(project), second = s.page(project);
    first.join(code);
    second.join(code);
    expect(second.heard).toEqual([{ no: "code" }]);
    await s.settled(() => first.heard.length > 0);
    expect((await s.call("connect", { file: "../out.json" })).text).toContain("must be in the folder");
    expect((await s.call("connect", { file: "b.json", code })).text).toContain("harbor.json is connected");
    expect((await s.call("connect", { file: "harbor.json", code })).text).toContain("connected; harbor.json");
  });

  it("asks for the message where the code is missing", async () => {
    const s = setting();
    for (const code of [undefined, "4K7"]) expect(await s.call("connect", { file: "harbor.json", ...(code && { code }) })).toMatchObject({ isError: true, text: expect.stringContaining("paste the message") });
    expect(s.open).toBe(false);
  });

  it("changes nothing in the file before their font is in it", async () => {
    const s = setting(), app = await engineOf(s.around), begun = await app.stateOf({ name: "Harbor", alphabet: KITS.plain, letters: {} });
    s.files.set("harbor.json", new TextEncoder().encode('{"name": "Old", "alphabet": {}, "letters": {}}'));
    const code = await s.connect("harbor.json");
    expect(await s.call("change", { file: "harbor.json", set: { pairs: { To: -25 } } })).toMatchObject({ isError: true, text: expect.stringContaining("has not joined yet") });
    const page = s.page(await app.projectOf(begun, false));
    page.join(code);
    await s.settled(() => page.heard.length > 0);
    expect((await s.call("change", { file: "harbor.json", set: { pairs: { To: -25 } } })).isError).toBeFalsy();
  }, 60000);

  it("still tells what they did after a change that failed", async () => {
    const s = setting(), app = await engineOf(s.around), begun = await app.stateOf({ name: "Harbor", alphabet: KITS.plain, letters: {} }), page = s.page(await app.projectOf(begun, false));
    page.join(await s.connect("harbor.json"));
    await s.settled(() => page.heard.length > 0);
    page.line.said(JSON.stringify({ v: 2, project: await app.projectOf(setKern(begun, "AV", -10), false) }));
    expect((await s.call("change", { file: "harbor.json", set: { letters: { A: "no letter" } } })).isError).toBe(true);
    expect((await s.call("read", { file: "harbor.json" })).text).toContain("pair AV: none -> -10");
  }, 60000);

  it("makes codes the program can read", () => {
    for (let i = 0; i < 200; i++) { const code = newCode(); expect(readCode(shownCode(code))?.code).toBe(code); }
  });

  it("reads a code as it is written", () => {
    expect(readCode(" 4k7 29q")).toEqual({ code: "4K729Q", port: 47612 });
    expect(shownCode("4K729Q")).toBe("4K7-29Q");
    for (const odd of ["", "4K7-29", "4K7-29QQ", "4K7-29O", "ZK7-29Q"]) expect(readCode(odd), odd).toBeNull();
  });
});

describe("frames", () => {
  const masked = (text: string, first = 0x81) => {
    const plain = frame(text), head = plain.length - new TextEncoder().encode(text).length, mask = [7, 99, 200, 31], out = new Uint8Array(plain.length + 4);
    out.set(plain.subarray(0, head)); out[0] = first; out[1]! |= 0x80; out.set(mask, head);
    plain.subarray(head).forEach((b, i) => { out[head + 4 + i] = b ^ mask[i & 3]!; });
    return out;
  };
  const reading = (most = 1e6) => { const heard: string[] = [], back: Uint8Array[] = []; let closed = false; return { heard, back, get closed() { return closed; }, take: frames(most, { said: (t) => heard.push(t), answer: (b) => back.push(b), closed: () => { closed = true; } }) }; };

  it("reads texts of every length, whole, in crumbs and in parts", () => {
    for (const n of [0, 5, 125, 126, 65535, 65536]) { const r = reading(); r.take(masked("ğ".repeat(n / 2) + (n % 2 ? "a" : ""))); expect(r.heard[0]!.length, String(n)).toBe(Math.ceil(n / 2)); }
    const r = reading(), both = [...masked("one"), ...masked("two ş")];
    for (const b of both) r.take(Uint8Array.of(b));
    r.take(Uint8Array.from([...masked("th", 0x01), ...masked("!", 0x89), ...masked("ree", 0x80)]));
    expect(r.heard).toEqual(["one", "two ş", "three"]);
    expect(r.back).toEqual([frame("!", 10)]);
    r.take(masked("", 0x88));
    expect(r.closed).toBe(true);
  });

  it("turns down what no page sends", () => {
    expect(() => reading().take(frame("plain"))).toThrow("no frame");
    expect(() => reading().take(masked("x", 0xc1))).toThrow("no frame");
    expect(() => reading().take(masked("x", 0x82))).toThrow("only text");
    expect(() => reading(10).take(masked("eleven sign"))).toThrow("too long");
    const r = reading(10);
    r.take(masked("sixsix", 0x01));
    expect(() => r.take(masked("sixsix", 0x80))).toThrow("too long");
  });

  it("reaches the page however the file's name is written", async () => {
    const s = setting(), app = await engineOf(s.around), page = s.page(await app.projectOf(await app.stateOf({ name: "Harbor", alphabet: KITS.plain, letters: {} }), false));
    page.join(await s.connect("harbor.json"));
    await s.settled(() => page.heard.length > 0);
    await s.call("change", { file: "./harbor.json", set: { pairs: { AV: -20 } } });
    expect((await app.openProject(page.heard.at(-1)!.set!)).settings.kerns).toEqual({ AV: -20 });
    expect([...s.files.keys()]).not.toContain("./harbor.json");
  }, 60000);

  it("brings notes and locks to the AI, which takes a done note away and leaves a locked letter alone", async () => {
    const s = setting(), app = await engineOf(s.around);
    const drawn = draw(draw(await app.stateOf({ name: "Harbor", font: "inter", letters: {} }), "R"), "a");
    const theirs = withMarks(drawn, { notes: { R: [{ x: 120, y: 80, text: "shorter leg" }] }, locked: ["a"] });
    const code = await s.connect("harbor.json"), page = s.page(await app.projectOf(theirs, false));
    page.join(code);
    await s.settled(() => page.heard.length > 0);
    const read = (await s.call("read", { file: "harbor.json" })).text;
    expect(read).toContain("120,80 shorter leg");
    expect(read).toContain("locked: a.");
    const letter = { advance: 420, shapes: ["50,0 50,700 370,700 370,0"] }, was = JSON.parse(s.text("harbor.json")).letters.a;

    expect(await s.call("change", { file: "harbor.json", set: { letters: { a: letter } } })).toMatchObject({ isError: true, text: expect.stringContaining("a: locked") });
    expect(await s.call("change", { file: "harbor.json", set: { locked: null } })).toMatchObject({ isError: true });
    expect(JSON.parse(s.text("harbor.json"))).toMatchObject({ locked: ["a"], letters: { a: was } });

    expect((await s.call("change", { file: "harbor.json", set: { letters: { R: letter } } })).text).toContain("R: a note of theirs is still there");
    expect(await s.call("change", { file: "harbor.json", set: { notes: { R: null } } })).toMatchObject({ isError: false });
    const sent = await app.openProject(page.heard.at(-1)!.set!);
    expect(sent.settings.marks).toEqual({ notes: {}, locked: ["a"] });
    expect(sent.settings.drawings.R!.advance).toBe(420);

    page.change(await app.projectOf(withMarks(sent, { notes: { a: [{ x: 5, y: 6, text: "rounder" }] }, locked: [] }), false));
    const next = (await s.call("read", { file: "harbor.json" })).text;
    expect(next).toContain("note on a at 5,6 rounder");
    expect(next).toContain("locked: none now");
    expect(JSON.parse(s.text("harbor.json")).locked).toBeUndefined();
  }, 60000);

  it("never takes away a note the AI has not read, and takes no older project over the page", async () => {
    const s = setting(), app = await engineOf(s.around), note = (text: string) => ({ x: 20, y: 30, text });
    const noted = (texts: string[]) => app.projectOf(withMarks(drawn, { notes: texts.length ? { R: texts.map(note) } : {}, locked: ["a"] }), false);
    const drawn = draw(await app.stateOf({ name: "Harbor", alphabet: KITS.plain, letters: {} }), "a"), late = await noted(["old", "while it worked"]);
    let first = true;
    const page = s.page(await noted(["old"]), (set) => { if (!first) return { done: true, project: set }; first = false; return { done: false, project: late }; });
    page.join(await s.connect("harbor.json"));
    await s.settled(() => page.heard.length > 0);
    await s.call("read", { file: "harbor.json" });
    expect((await s.call("change", { file: "harbor.json", set: { notes: { R: null } } })).text).toContain("while it worked");
    expect(JSON.parse(s.text("harbor.json")).notes).toEqual({ R: ["20,30 while it worked"] });
    // Reworded before the AI's next change.
    page.change(await noted(["reworded"]));
    await s.call("change", { file: "harbor.json", set: { notes: { R: null } } });
    expect(JSON.parse(s.text("harbor.json")).notes).toEqual({ R: ["20,30 reworded"] });
    await s.call("change", { file: "harbor.json", set: { notes: { R: null } } });
    expect(JSON.parse(s.text("harbor.json")).notes).toBeUndefined();
    expect(await s.call("take", { file: "harbor.json", project: "old.fontbend" })).toMatchObject({ isError: true, text: expect.stringContaining("the font on their page") });
  }, 60000);
});
