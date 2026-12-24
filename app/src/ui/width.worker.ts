import { evenFigures } from "../core/figures";
import { oneWidth } from "../core/oneWidth";

/** `what`: every letter in one width, or the figures only. */
export type WidthRequest = { id: number; font: Uint8Array; what: "letters" | "figures" };
export type WidthReply = { id: number } & ({ font: Uint8Array } | { error: string });

// Every one is drawn again at each of the font's masters, seconds for a large family (measured 24.12), so it is done off the page's thread.
const scope = self as unknown as DedicatedWorkerGlobalScope;
scope.onmessage = (e: MessageEvent<WidthRequest>) => {
  const { id, font, what } = e.data;
  try {
    scope.postMessage({ id, font: what === "letters" ? oneWidth(font) : evenFigures(font) } satisfies WidthReply);
  } catch (err) {
    scope.postMessage({ id, error: String(err) } satisfies WidthReply);
  }
};
