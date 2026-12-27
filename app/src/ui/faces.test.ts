import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FontFile } from "../core/catalog";
import { fontBytes, loadFirstLook, onArrival } from "./faces";

/** The smallest file that reads as a font with sliders: one empty fvar table. */
const BYTES = [0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, ...new TextEncoder().encode("fvar"), 0, 0, 0, 0, 0, 0, 0, 28, 0, 0, 0, 0];
const file = (name: string): FontFile => ({ path: `catalog/${name}.ttf`, source: `${name}.ttf`, bytes: BYTES.length });
const whole = () => new Response(new Uint8Array(BYTES));

describe("fontBytes", () => {
  const asked = vi.fn<(url: string) => Promise<Response>>();
  beforeEach(() => {
    asked.mockReset();
    vi.stubGlobal("document", { baseURI: "https://example.test/" });
    vi.stubGlobal("fetch", asked);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("asks for a font's file once, however many want it and whenever they ask", async () => {
    asked.mockImplementation(async () => whole());
    const f = file("once");
    const [a, b] = await Promise.all([fontBytes(f), fontBytes(f)]);
    const later = await fontBytes(f);
    expect(asked).toHaveBeenCalledTimes(1);
    expect(asked).toHaveBeenCalledWith("https://example.test/catalog/once.ttf");
    for (const bytes of [a, b, later]) expect([...bytes]).toEqual(BYTES);
  });

  it("gives each caller bytes of its own, so handing them to a worker empties no one else's", async () => {
    asked.mockImplementation(async () => whole());
    const f = file("own");
    const [a, b] = await Promise.all([fontBytes(f), fontBytes(f)]);
    structuredClone(a.buffer, { transfer: [a.buffer] });
    expect(a).toHaveLength(0);
    expect([...b]).toEqual(BYTES);
    expect([...(await fontBytes(f))]).toEqual(BYTES);
  });

  it("waits for the font's first look, asked for later in the same turn, and goes on without one that failed", async () => {
    vi.stubGlobal("FontFace", class { load = async () => this; });
    vi.stubGlobal("document", { baseURI: "https://example.test/", fonts: { add: () => {} } });
    for (const status of [200, 503]) {
      asked.mockClear();
      let answer!: (r: Response) => void;
      asked.mockImplementation((url) => (url.includes("first") ? new Promise((r) => (answer = r)) : Promise.resolve(whole())));
      const upright = file(`late${status}`), font = { id: `late${status}`, axes: [], files: { upright }, firstLook: { path: `catalog/first${status}.woff2` } };
      const bytes = fontBytes(upright), look = loadFirstLook(font as never).catch(() => "failed");
      await new Promise((r) => setTimeout(r, 20));
      expect(asked.mock.calls.map(([u]) => u)).toEqual([`https://example.test/catalog/first${status}.woff2`]);
      answer(status === 200 ? whole() : new Response(null, { status }));
      expect([...(await bytes)]).toEqual(BYTES);
      await look;
    }
  });

  it("asks again after a request that failed", async () => {
    asked.mockImplementationOnce(async () => new Response(null, { status: 503 })).mockImplementation(async () => whole());
    const f = file("again");
    await expect(Promise.all([fontBytes(f), fontBytes(f)])).rejects.toThrow("503");
    expect([...(await fontBytes(f))]).toEqual(BYTES);
    expect(asked).toHaveBeenCalledTimes(2);
  });

  it("tells a listener how many bytes of the one request have arrived, of how many", async () => {
    let send!: ReadableStreamDefaultController<Uint8Array>;
    asked.mockImplementation(async () => new Response(new ReadableStream<Uint8Array>({ start: (c) => void (send = c) })));
    const f = file("arriving");
    const first = fontBytes(f);
    await vi.waitFor(() => expect(send).toBeDefined());
    const heard: number[][] = [];
    const stop = onArrival(f.path, (got, size) => heard.push([got, size]));
    const second = fontBytes(f);
    send.enqueue(new Uint8Array(BYTES.slice(0, 2)));
    send.enqueue(new Uint8Array(BYTES.slice(2)));
    send.close();
    expect([...(await second)]).toEqual(BYTES);
    expect([...(await first)]).toEqual(BYTES);
    expect(heard).toEqual([[2, BYTES.length], [BYTES.length, BYTES.length]]);
    stop();
    expect(asked).toHaveBeenCalledTimes(1);
  });
});
