import { describe, expect, it } from "vitest";
import { readAll } from "./stream";

const body = (...pieces: number[][]) => new ReadableStream<Uint8Array>({
  start(c) {
    for (const p of pieces) c.enqueue(new Uint8Array(p));
    c.close();
  },
});

describe("readAll", () => {
  it("hears the share of the file that has arrived after each piece and returns the whole file", async () => {
    const heard: number[] = [];
    const bytes = await readAll(body([1], [2, 3], [4]), 4, (s) => heard.push(s));
    expect(heard).toEqual([0.25, 0.75, 1]);
    expect([...bytes]).toEqual([1, 2, 3, 4]);
  });

  it("hears nothing without the file's size, and still returns the whole file", async () => {
    const heard: number[] = [];
    const bytes = await readAll(body([1, 2], [3]), null, (s) => heard.push(s));
    expect(heard).toEqual([]);
    expect([...bytes]).toEqual([1, 2, 3]);
  });

  it("never says more than all of it when more bytes come than the size said", async () => {
    const heard: number[] = [];
    await readAll(body([1, 2], [3, 4]), 2, (s) => heard.push(s));
    expect(heard).toEqual([1, 1]);
  });
});
