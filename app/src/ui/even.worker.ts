import { evenFont } from "../core/evenPairs";

/** `own`: in the empty alphabet, the letters it has been given (core/evenPairs). */
export type EvenRequest = { id: number; font: Uint8Array; own: readonly string[] | null };
export type EvenReply = { id: number } & ({ font: Uint8Array } | { error: string });

// Every two letters of a font are looked at (up to a second on Inter, measured 23.12), so it is done off the page's thread.
const scope = self as unknown as DedicatedWorkerGlobalScope;
scope.onmessage = (e: MessageEvent<EvenRequest>) => {
  const { id, font, own } = e.data;
  try {
    const even = evenFont(font, own ? new Set(own) : undefined);
    scope.postMessage({ id, font: even } satisfies EvenReply, [even.buffer]);
  } catch (err) {
    scope.postMessage({ id, error: String(err) } satisfies EvenReply);
  }
};
