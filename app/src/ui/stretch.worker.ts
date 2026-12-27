import type { Axis } from "../core/axis";
import type { Category } from "../core/catalog";
import { previewParts } from "../core/previewFont";

// Stretching and adding axes takes seconds on large fonts (core/previewFont), so it runs here
// instead of the page's main thread.
const scope = self as unknown as DedicatedWorkerGlobalScope;
scope.onmessage = (e: MessageEvent<{ id: number; bytes: Uint8Array; axes: readonly Axis[]; category: Category | null; drawn: readonly string[] }>) => {
  const { id, bytes, axes, category, drawn } = e.data;
  try {
    const { font, dotted } = previewParts(bytes, axes, category, drawn);
    scope.postMessage({ id, bytes: font, dotted }, [...new Set([font.buffer, ...(dotted ? [dotted.buffer] : [])])]);
  } catch (err) {
    scope.postMessage({ id, error: String(err) });
  }
};
