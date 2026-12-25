import type { Axis } from "../core/axis";
import type { Gray } from "../core/handwriting";
import { lettersIn, match, shapesOnly, told, wordPath, type Candidate, type Match, type Seen } from "../core/match";
import { inkIn, type Ink } from "../core/trace";

/** This worker's share of the fonts once, and one whose letters' widths tell touching letters apart; a picture to read, or a search in the last one read for what it says, without the shapes left out. */
export type MatchJob = { widths: Uint8Array; fonts: readonly { id: string; bytes: Uint8Array; axes: readonly Axis[] }[] } | { read: Gray } | { says: string; out: readonly number[] };
/** `path`: the word as the font draws it there, in thousandths of an em, y down from the line. */
export type Near = Match & { readonly path: string; readonly width: number };
export type MatchReply = { id: number; ready: true } | { id: number; boxes: readonly Seen["box"][] } | { id: number; near: readonly Near[] } | { id: number; error: string };
export type MatchNews = { share: number };

/** At least as many as the page shows (ui/match.ts), as the nearest may all be this worker's. */
const SHOWN = 6;
const scope = self as unknown as DedicatedWorkerGlobalScope;
let fonts: Candidate[] = [], widths: Uint8Array | null = null, ink: Ink | null = null, seen: Seen[] = [];
scope.onmessage = (e: MessageEvent<MatchJob & { id: number }>) => {
  const job = e.data, { id } = job, answer = (reply: MatchReply) => scope.postMessage(reply);
  try {
    if ("fonts" in job) {
      widths = job.widths;
      fonts = job.fonts.map((f) => ({ id: f.id, axes: f.axes, font: shapesOnly(f.bytes, f.axes) }));
      return answer({ id, ready: true });
    }
    if ("read" in job) {
      ink = inkIn(job.read);
      seen = ink ? lettersIn(ink) : [];
      return answer({ id, boxes: seen.map((s) => s.box) });
    }
    const shapes = ink && widths ? told(ink, seen.filter((_, i) => !job.out.includes(i)), job.says, widths) : [];
    const near = ink && shapes.length ? match(ink, shapes, fonts, (share) => scope.postMessage({ share } satisfies MatchNews)).slice(0, SHOWN) : [];
    answer({ id, near: near.map((m) => ({ ...m, ...wordPath(fonts.find((f) => f.id === m.id)!.font, job.says.trim(), m.values) })) });
  } catch (err) {
    answer({ id, error: err instanceof Error ? `${err.name}: ${err.message}` : String(err) });
  }
};
