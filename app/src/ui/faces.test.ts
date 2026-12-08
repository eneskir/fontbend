import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CatalogFont, FontFile } from "../core/catalog";
import { fontBytes, onArrival } from "./faces";

const BYTES = [1, 2, 3, 4, 5, 6, 7, 8];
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

  it("asks again after a request that failed", async () => {
    asked.mockImplementationOnce(async () => new Response(null, { status: 503 })).mockImplementation(async () => whole());
    const f = file("again");
    await expect(Promise.all([fontBytes(f), fontBytes(f)])).rejects.toThrow("503");
    expect([...(await fontBytes(f))]).toEqual(BYTES);
    expect(asked).toHaveBeenCalledTimes(2);
  });

  it("tells a listener how much of the one request has arrived", async () => {
    let send!: ReadableStreamDefaultController<Uint8Array>;
    asked.mockImplementation(async () => new Response(new ReadableStream<Uint8Array>({ start: (c) => void (send = c) })));
    const f = file("arriving");
    const first = fontBytes(f);
    await vi.waitFor(() => expect(send).toBeDefined());
    const heard: number[] = [];
    const stop = onArrival({ files: { upright: f } } as CatalogFont, (share) => heard.push(share));
    const second = fontBytes(f);
    send.enqueue(new Uint8Array(BYTES.slice(0, 2)));
    send.enqueue(new Uint8Array(BYTES.slice(2)));
    send.close();
    expect([...(await second)]).toEqual(BYTES);
    expect([...(await first)]).toEqual(BYTES);
    expect(heard).toEqual([0.25, 1]);
    stop();
    expect(asked).toHaveBeenCalledTimes(1);
  });
});
