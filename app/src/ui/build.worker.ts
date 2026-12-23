import type { Axis } from "../core/axis";
import { BuildError, fontMaker, type BuildSource, type FontMaker } from "../core/build";
import type { Category } from "../core/catalog";
import type { Instancer } from "../core/harfbuzz";
import type { MadeNames } from "../core/download";
import type { AxisSetting, Look } from "../core/settings";
import type { Subset } from "../core/subsets";
import { LoadError, instancer } from "./instancer";

export type BuildRequest = {
  id: number;
  original: Uint8Array;
  axes: readonly Axis[];
  category: Category | null;
  /** The preview's stretched fonts with dots kept clear (core/build). */
  dotted: NonNullable<BuildSource["dotted"]>;
  settings: Record<string, AxisSetting>;
  look: Look;
  names: MadeNames;
  subset: Subset;
  subsetText: string;
  /** The user's drawn characters, which every set keeps. */
  drawn: string;
};
export type BuildReply = { id: number; bytes: Uint8Array; turkishFix: boolean } | { id: number; error: string; message: string };

/** The last font asked for and its maker, which keeps its drawing while the user renames it or moves the sliders. */
let last: { original: Uint8Array; axes: string; category: Category | null; make: FontMaker } | null = null;
const sameBytes = (a: Uint8Array, b: Uint8Array) => {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
};
const makerOf = (harfbuzz: Instancer, original: Uint8Array, axes: readonly Axis[], category: Category | null, dotted: NonNullable<BuildSource["dotted"]>): FontMaker => {
  const key = JSON.stringify(axes);
  if (last?.axes !== key || last.category !== category || !sameBytes(last.original, original)) {
    last = { original, axes: key, category, make: fontMaker(harfbuzz, { original, axes, category, dotted }) };
  }
  return last.make;
};

const scope = self as unknown as DedicatedWorkerGlobalScope;
scope.onmessage = async (e: MessageEvent<BuildRequest>) => {
  const { id, original, axes, category, dotted, settings, look, names, subset, subsetText, drawn } = e.data;
  let harfbuzz: Instancer;
  try {
    harfbuzz = await instancer();
  } catch (err) {
    const code = err instanceof LoadError ? err.code : "LOAD_FAILED";
    scope.postMessage({ id, error: code, message: "The font builder didn't load. Check your connection and try again." } satisfies BuildReply);
    return;
  }
  try {
    const { bytes, turkishFix } = makerOf(harfbuzz, original, axes, category, dotted)(settings, names, subset, look, subsetText, drawn);
    scope.postMessage({ id, bytes, turkishFix } satisfies BuildReply, [bytes.buffer]);
  } catch (err) {
    const reply: BuildReply = err instanceof BuildError
      ? { id, error: err.code, message: err.message }
      : { id, error: "INSTANCE_FAILED", message: err instanceof Error ? err.message : String(err) };
    scope.postMessage(reply);
  }
};
