import { addScript } from "../core/addScript";
import type { Script } from "../core/scripts";

/** `adds`: each alphabet the font gets and the file its letters come from (core/scripts). */
export type ScriptRequest = { id: number; font: Uint8Array; adds: readonly { readonly script: Script; readonly donor: Uint8Array }[] };
export type ScriptReply = { id: number } & ({ font: Uint8Array } | { error: string });

// An alphabet is fitted at each of the font's masters, a second for Recursive's (measured 23.12), so it is done off the page's thread.
const scope = self as unknown as DedicatedWorkerGlobalScope;
scope.onmessage = (e: MessageEvent<ScriptRequest>) => {
  const { id, font, adds } = e.data;
  try {
    const made = adds.reduce((f, { script, donor }) => addScript(f, script, donor), font);
    scope.postMessage({ id, font: made } satisfies ScriptReply);
  } catch (err) {
    scope.postMessage({ id, error: String(err) } satisfies ScriptReply);
  }
};
