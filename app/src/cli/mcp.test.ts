import { describe, expect, it } from "vitest";
import { inside, server } from "./mcp";
import { folder } from "./folder.fixture";

/** A server on a folder in memory, asked as a client would. */
function client() {
  const f = folder(), answer = server(f.around, "1.0.0");
  let id = 0;
  const ask = async (method: string, params?: object) => JSON.parse((await answer(JSON.stringify({ jsonrpc: "2.0", id: ++id, method, ...(params && { params }) })))!);
  const call = async (name: string, args: object = {}) => (await ask("tools/call", { name, arguments: args })).result as { isError: boolean; content: { type: string; text?: string; data?: string; mimeType?: string }[] };
  return { ...f, answer, ask, call };
}
const NOW = { _meta: { "io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientCapabilities": {} } };

describe("the tools", () => {
  it("are told of in the version without a handshake and in those with one", async () => {
    const c = client();
    expect((await c.ask("server/discover", NOW)).result).toMatchObject({ resultType: "complete", supportedVersions: ["2026-07-28"], capabilities: { tools: {} }, cacheScope: "public" });
    expect((await c.ask("tools/list", NOW)).result).toMatchObject({ resultType: "complete", cacheScope: "public" });
    expect((await c.ask("tools/list", { _meta: { "io.modelcontextprotocol/protocolVersion": "2027-01-01" } })).error).toMatchObject({ code: -32022, data: { supported: ["2026-07-28"] } });
    expect((await c.ask("initialize", { protocolVersion: "2025-06-18", capabilities: {} })).result).toMatchObject({ protocolVersion: "2025-06-18", serverInfo: { name: "fontbend" } });
    expect((await c.ask("initialize", { protocolVersion: "1999-01-01" })).result.protocolVersion).toBe("2025-11-25");
    expect(await c.answer('{"jsonrpc":"2.0","method":"notifications/initialized"}')).toBeNull();
    const { tools } = (await c.ask("tools/list")).result;
    expect(tools.map((t: { name: string }) => t.name)).toEqual(["help", "new", "read", "letter", "change", "look", "check", "make", "take", "hand", "fonts"]);
    // About four characters a token: the list stays under 1,500 of them.
    expect(JSON.stringify(tools).length).toBeLessThan(6000);
  });

  it("make a font from nothing, and give its picture as a picture", async () => {
    const c = client();
    expect((await c.call("new", { file: "harbor.json", like: "narrow" })).content[0]!.text).toContain("alphabet  what you don't draw");
    expect((await c.call("change", { file: "harbor.json", set: { name: "Harbor Line", alphabet: { stem: 110 }, letters: { l: { sides: [60, 50], shapes: ["0,0 0,740 110,740 110,0"] } }, pairs: { AV: -20 } } })).content[0]!.text).toBe("name, stem, l, AV changed in harbor.json");
    expect(JSON.parse(c.text("harbor.json"))).toMatchObject({ name: "Harbor Line", alphabet: { stem: 110, width: 58 }, pairs: { AV: -20 } });
    await c.call("change", { file: "harbor.json", set: { pairs: { AV: null } } });
    expect(JSON.parse(c.text("harbor.json")).pairs?.AV).toBeUndefined();
    const { content } = await c.call("look", { file: "harbor.json", letters: "l", text: ["Harbor -- line"] });
    expect(content[1]).toMatchObject({ type: "image", mimeType: "image/png" });
    expect(atob(content[1]!.data!).slice(1, 4)).toBe("PNG");
    expect((await c.call("make", { file: "harbor.json" })).isError).toBe(false);
    expect((await c.call("take", { file: "harbor.json", project: "harbor.fontbend" })).content[0]!.text).toBe("nothing changed");
    expect((await c.call("read", { file: "harbor.json" })).content[0]!.text).toContain('"Harbor Line"');
  }, 60000);

  it("tell what is wrong with a call", async () => {
    const c = client();
    expect((await c.ask("tools/call", { name: "draw" })).error).toEqual({ code: -32602, message: "Unknown tool: draw" });
    expect((await c.ask("resources/list")).error.code).toBe(-32601);
    expect(JSON.parse((await c.answer("{"))!).error.code).toBe(-32700);
    expect(await c.call("look")).toEqual({ isError: true, content: [{ type: "text", text: 'look needs "file": the font\'s file, such as harbor.json' }] });
    expect((await c.call("look", { file: "a.json", size: 9 })).content[0]!.text).toContain('look takes no "size"');
    expect((await c.call("look", { file: 9 })).content[0]!.text).toBe('"file" must be text');
    await c.call("new", { file: "a.json" });
    const before = c.text("a.json");
    expect((await c.call("change", { file: "a.json", set: { letters: { R: { advance: 500, shapes: ["0,0 9"] } } } })).isError).toBe(true);
    expect(c.text("a.json")).toBe(before);
  });

  it("give the help on settings, and read no font as if it were text", async () => {
    const c = client();
    expect((await c.call("help", { topic: "settings" })).content[0]!.text).toContain("fx=");
    expect((await c.call("help")).content[0]!.text).not.toBe((await c.call("help", { topic: "settings" })).content[0]!.text);
    const read = await c.call("read", { file: "a.ttf" });
    expect(read.isError).toBe(true);
    expect(read.content[0]!.text).toContain("ends in .json");
  });

  it("stay in the folder they were started for", async () => {
    const c = client();
    for (const file of ["../a.json", "/etc/a.json", "C:/a.json", "x/../../a.json"]) expect((await c.call("new", { file })).content[0]!.text, file).toContain("must be in the folder");
    expect(inside("fonts/a.json")).toBe("fonts/a.json");
    expect(c.files.size).toBe(0);
  });
});
