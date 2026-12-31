import initShaper from "harfbuzzjs/dist/harfbuzz.wasm?init";
import initSubset from "harfbuzzjs/dist/harfbuzz-subset.wasm?init";
import { catalogFiles } from "../core/fixtures";
import { loadInstancer } from "../core/harfbuzz";
import { loadShaper } from "../core/shaper";
import { run, type Around } from "./run";

/** A folder in memory, with the commands run in it. */
export function folder() {
  const files = new Map<string, Uint8Array>();
  const around: Around = {
    read: async (path) => { const b = files.get(path); if (!b) throw new Error(`${path} can't be read`); return b; },
    write: async (path, data) => void files.set(path, typeof data === "string" ? new TextEncoder().encode(data) : data),
    archive: async (from, to) => { files.set(to, files.get(from)!); files.delete(from); },
    exists: async (path) => files.has(path),
    font: async (file) => catalogFiles.find(([name]) => file.path.endsWith(`/${name}`))![1],
    deflate: (bytes) => bytes,
    inflate: (bytes) => bytes,
    instancer: () => initSubset({}).then(loadInstancer),
    shaper: () => loadShaper(initShaper),
  };
  return { files, around, text: (path: string) => new TextDecoder().decode(files.get(path)), put: (path: string, text: string) => around.write(path, text), run: (...args: string[]) => run(args, around) };
}
