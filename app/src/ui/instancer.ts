/// <reference types="vite/client" />
import wasmUrl from "harfbuzzjs/dist/harfbuzz-subset.wasm?url";
import { loadInstancer, type Instancer } from "../core/harfbuzz";

/** Why HarfBuzz did not load, for the code the panel shows: the user's sentence stays the same. */
export class LoadError extends Error {
  constructor(readonly code: string) { super(code); }
}

// HarfBuzz (0.7 MB) loads with the first build, so only people who open Download fetch it.
let hb: Promise<Instancer> | null = null;
export const instancer = () => {
  hb ??= fetch(wasmUrl)
    .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new LoadError(`HTTP_${r.status}`))), () => Promise.reject(new LoadError("NETWORK")))
    .then((b) => loadInstancer(b).catch(() => Promise.reject(new LoadError("WASM_FAILED"))));
  hb.catch(() => { hb = null; });
  return hb;
};
