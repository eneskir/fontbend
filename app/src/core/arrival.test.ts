import { describe, expect, it } from "vitest";
import { arrival } from "./arrival";

describe("arrival", () => {
  it("gives megabytes to one decimal and the time left from the speed so far", () => {
    // 3.0 MB, 40% in 4 s: 0.3 MB/s, 1.8 MB to go, 6 s.
    expect(arrival(3_000_000, 0.4, 0, 4000)).toEqual({ got: 1.2, total: 3, secondsLeft: 6 });
  });

  it("names no time until the speed can be told: before 1.5 s or 3% more of the file", () => {
    expect(arrival(3_000_000, 0.4, 0, 1000).secondsLeft).toBeNull();
    expect(arrival(3_000_000, 0.15, 0.13, 4000).secondsLeft).toBeNull();
  });

  it("counts the speed from what had come when it was first heard of", () => {
    // 13% had come before; 13% more in 4 s: 74% to go at 3.25% a second, 23 s.
    expect(arrival(3_000_000, 0.26, 0.13, 4000).secondsLeft).toBe(23);
  });

  it("names no time under 2 seconds, nor once the file is in", () => {
    expect(arrival(3_000_000, 0.9, 0, 9000).secondsLeft).toBeNull();
    expect(arrival(3_000_000, 1, 0, 9000).secondsLeft).toBeNull();
  });

  it("rounds a long wait to whole minutes from two minutes on", () => {
    // 10% in 20 s: 180 s left.
    expect(arrival(3_000_000, 0.1, 0, 20_000)).toMatchObject({ secondsLeft: 180 });
  });
});
