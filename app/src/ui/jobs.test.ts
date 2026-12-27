import { afterEach, describe, expect, it, vi } from "vitest";
import { jobWorker, once } from "./jobs";

type Reply = { id: number; out: string };
class Fake {
  static made: Fake[] = [];
  onmessage: ((e: { data: Reply }) => void) | null = null;
  onerror: (() => void) | null = null;
  gone = false;
  constructor() { Fake.made.push(this); }
  postMessage(m: { id: number; say: string }) { queueMicrotask(() => this.onmessage?.({ data: { id: m.id, out: m.say } })); }
  terminate() { this.gone = true; }
}

describe("a worker's jobs", () => {
  afterEach(() => { vi.useRealTimers(); Fake.made = []; });

  it("let the worker go after a rest, not while it has work, and start another for the next job", async () => {
    vi.useFakeTimers();
    const run = jobWorker<Reply, string>(() => new Fake() as unknown as Worker, (r) => r.out, () => new Error("stopped"), 1000);
    expect(await run({ say: "a" })).toBe("a");
    vi.advanceTimersByTime(900);
    expect(await run({ say: "b" })).toBe("b");
    vi.advanceTimersByTime(900);
    expect(Fake.made.map((w) => w.gone)).toEqual([false]);
    vi.advanceTimersByTime(200);
    expect(Fake.made.map((w) => w.gone)).toEqual([true]);
    expect(await run({ say: "c" })).toBe("c");
    expect(Fake.made).toHaveLength(2);
  });

  it("keep what was asked for again when the first try fails late", async () => {
    const cache = new Map<string, Promise<string>>();
    let fail = (_: Error) => {};
    const first = once(cache, "k", () => new Promise<string>((_, no) => { fail = no; }));
    cache.delete("k");
    const second = once(cache, "k", async () => "new");
    fail(new Error("late"));
    await expect(first).rejects.toThrow("late");
    expect(cache.get("k")).toBe(second);
    const third = once(cache, "x", async () => { throw new Error("no"); });
    await expect(third).rejects.toThrow("no");
    expect(cache.has("x")).toBe(false);
  });
});
