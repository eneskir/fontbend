import { describe, expect, it } from "vitest";
import { decodeSettings, encodeSettings, type FontSettings } from "./settings";

const fraunces: FontSettings = {
  schemaVersion: 1,
  source: { kind: "catalog", id: "fraunces" },
  axes: { wght: 640, opsz: [9, 72], SOFT: 50.5 },
  options: [],
  tracking: 0,
  wordSpacing: 0,
  leading: null,
  mix: {},
  subset: "western",
  subsetText: "",
  italic: false,
  kit: null, tweaks: {},
  drawings: {}, homes: {},
  kerns: {},
  pairing: { accents: true, even: false },
  living: null, coding: null, fill: false, figures: false, oneWidth: false, scripts: {}, level: false,
  effect: null,
  formats: ["ttf", "woff2"],
};

describe("settings text", () => {
  it("comes back unchanged after encoding and decoding", () => {
    const own: FontSettings = { ...fraunces, source: { kind: "local", sha256: "ab".repeat(32) }, axes: { YTDE: -203 }, formats: ["woff2"] };
    const options: FontSettings = { ...fraunces, options: ["cv11", "ss01", "zero"] };
    const living: FontSettings[] = [{ ...fraunces, living: { kind: "hand", amount: 50 } }, { ...fraunces, living: { kind: "font", from: "inter", every: 4 } }];
    const fixed: FontSettings = { ...fraunces, fill: true, figures: true, oneWidth: true, level: true };
    expect(encodeSettings(fixed)).toContain("&fill=1&tf=1&mono=1&lvl=1&");
    for (const s of [fraunces, own, options, ...living, fixed]) expect(decodeSettings(encodeSettings(s))).toEqual({ ok: true, settings: s });
  });

  it("stays short and readable in a link", () => {
    expect(encodeSettings(fraunces)).toBe("v=1&f=fraunces&SOFT=50.5&opsz=9..72&wght=640&sub=western&out=ttf%2Cwoff2");
    expect(encodeSettings({ ...fraunces, options: ["ss01", "zero"] })).toBe("v=1&f=fraunces&SOFT=50.5&opsz=9..72&wght=640&opt=ss01%2Czero&sub=western&out=ttf%2Cwoff2");
  });

  it("reads back every number it writes, and refuses a setting given twice", () => {
    const again = (text: string) => { const r = decodeSettings(text); return r.ok ? decodeSettings(encodeSettings(r.settings)) : r; };
    expect(again("v=1&f=inter&slnt=0.0000001&sub=all&out=ttf").ok).toBe(true);
    expect(again(`v=1&f=inter&wght=${"9".repeat(310)}&sub=all&out=ttf`)).toEqual({ ok: false, error: "bad axis wght" });
    expect(again("v=1&f=inter&sub=all&out=ttf&f=lora")).toEqual({ ok: false, error: "f given twice" });
  });

  it("refuses text it does not understand", () => {
    for (const bad of [
      "f=fraunces&sub=all&out=ttf", // no version
      "v=2&f=fraunces&sub=all&out=ttf", // a later version
      "v=1&f=Fraunces!&sub=all&out=ttf",
      "v=1&f=fraunces&wght=heavy&sub=all&out=ttf",
      "v=1&f=fraunces&wght=700..400&sub=all&out=ttf",
      "v=1&f=fraunces&wght=400&wght=500&sub=all&out=ttf",
      "v=1&f=fraunces&sub=cyrillic&out=ttf",
      "v=1&f=fraunces&opt=liga&sub=all&out=ttf", // not a letter option
      "v=1&f=fraunces&opt=ss01,ss01&sub=all&out=ttf",
      "v=1&f=fraunces&sub=all&out=eot",
      "v=1&f=fraunces&fill=0&sub=all&out=ttf",
      "v=1&f=fraunces&tf=0&sub=all&out=ttf",
      "v=1&f=fraunces&mono=0&sub=all&out=ttf",
    ]) expect(decodeSettings(bad).ok, bad).toBe(false);
  });
});

describe("Settings that once came back changed", () => {
  const of = (more: Partial<FontSettings>) => {
    const read = decodeSettings("v=1&f=inter&sub=western&out=ttf");
    if (!read.ok) throw new Error(read.error);
    const again = decodeSettings(encodeSettings({ ...read.settings, ...more }));
    return again.ok ? again.settings : again.error;
  };
  it("keeps an axis named like a setting apart from it", () => {
    expect(of({ axes: { mono: 20, live: [1, 5] } })).toMatchObject({ axes: { mono: 20, live: [1, 5] }, oneWidth: false });
  });
  it("keeps pairs to their own letters, chosen before there is a pair", () => {
    for (const accents of [true, false]) for (const even of [true, false]) for (const kerns of [{}, { AV: -20 }]) expect(of({ kerns, pairing: { accents, even } })).toMatchObject({ pairing: { accents, even } });
  });
});
