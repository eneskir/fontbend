import { oneWidth } from "../core/oneWidth";

export type OneWidthRequest = { id: number; font: Uint8Array };
export type OneWidthReply = { id: number } & ({ font: Uint8Array } | { error: string });

// Every letter is drawn again at each of the font's masters, seconds for a large family (measured 24.12), so it is done off the page's thread.
const scope = self as unknown as DedicatedWorkerGlobalScope;
scope.onmessage = (e: MessageEvent<OneWidthRequest>) => {
  const { id, font } = e.data;
  try {
    scope.postMessage({ id, font: oneWidth(font) } satisfies OneWidthReply);
  } catch (err) {
    scope.postMessage({ id, error: String(err) } satisfies OneWidthReply);
  }
};
