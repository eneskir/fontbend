import type { Axis } from "../core/axis";
import type { Category } from "../core/catalog";
import { previewFont } from "../core/previewFont";

// Stretching and adding axes takes seconds on large fonts (core/previewFont), so it runs here
// instead of the page's main thread.
const scope = self as unknown as DedicatedWorkerGlobalScope;
scope.onmessage = (e: MessageEvent<{ id: number; bytes: Uint8Array; axes: readonly Axis[]; category: Category | null; draw: boolean }>) => {
  const { id, bytes, axes, category, draw } = e.data;
  try {
    const out = previewFont(bytes, axes, category, draw);
    scope.postMessage({ id, bytes: out }, [out.buffer]);
  } catch (err) {
    scope.postMessage({ id, error: String(err) });
  }
};
