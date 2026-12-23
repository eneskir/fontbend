import { livingFont, type Living } from "../core/living";

/** `since`: the first glyph the user added; `donor`: the font every so many letters come from (core/living). */
export type LivingRequest = { id: number; font: Uint8Array; living: Living; since: number; donor: Uint8Array | null };
export type LivingReply = { id: number } & ({ font: Uint8Array } | { error: string });

// A shape or more for every letter takes up to a second on Inter (measured 23.12), so it is done off the page's thread.
const scope = self as unknown as DedicatedWorkerGlobalScope;
scope.onmessage = (e: MessageEvent<LivingRequest>) => {
  const { id, font, living, since, donor } = e.data;
  try {
    const made = livingFont(font, living, since, donor);
    scope.postMessage({ id, font: made } satisfies LivingReply, [made.buffer]);
  } catch (err) {
    scope.postMessage({ id, error: String(err) } satisfies LivingReply);
  }
};
