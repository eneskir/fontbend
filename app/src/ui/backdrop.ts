/**
 * The picture under the letter in the Draw view: a sketch, a scan or a photo to draw over, whose letters become shapes
 * at a click (core/trace, in a worker). There is one for all letters, so that a sheet with an alphabet keeps its size
 * from one letter to the next; it lasts as long as the page and is not saved with the font.
 */
import { grayOf } from "../core/handwriting";
import type { Shape } from "../core/shapes";
import { toEm, toPixel, type Part, type Place } from "../core/trace";
import type { Pt } from "../core/svg";
import { jobWorker } from "./jobs";
import type { TraceJob, TraceReply } from "./trace.worker";

/** The longest side a picture is read at, in pixels. */
const MAX_SIDE = 2400;

export type Found = { readonly shapes: readonly Shape[]; readonly box: Omit<Part, "area"> };
export type Backdrop = ReturnType<typeof createBackdrop>;

/** A picture file ready to draw. The site's rules let no blob: address into an image, and an SVG file opens only in one. */
async function opened(file: Blob): Promise<ImageBitmap | HTMLImageElement> {
  if (!file.type.startsWith("image/svg")) return createImageBitmap(file);
  const image = new Image(), reader = new FileReader();
  await new Promise((done, failed) => { reader.onload = done; reader.onerror = failed; reader.readAsDataURL(file); });
  image.src = reader.result as string;
  await image.decode();
  return image;
}

/** The picture drawn on a canvas, and its pixels as brightness; what is see-through counts as paper. */
export async function pixelsOf(file: Blob) {
  const image = await opened(file), natural = image instanceof HTMLImageElement ? { w: image.naturalWidth, h: image.naturalHeight } : { w: image.width, h: image.height };
  // An SVG file may have no size of its own.
  const w = natural.w || 1000, h = natural.h || 1000, scale = Math.min(1, MAX_SIDE / Math.max(w, h)), width = Math.max(1, Math.round(w * scale)), height = Math.max(1, Math.round(h * scale));
  const canvas = document.createElement("canvas");
  Object.assign(canvas, { width, height });
  const context = canvas.getContext("2d")!;
  context.drawImage(image, 0, 0, width, height);
  if (image instanceof ImageBitmap) image.close();
  const { data } = context.getImageData(0, 0, width, height);
  let clear = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i]! < 128) clear++;
  // Letters on no ground at all are read by where they are opaque, whatever their colour.
  if (clear > 0.02 * width * height) for (let i = 0; i < data.length; i += 4) data[i] = data[i + 1] = data[i + 2] = 255 - data[i + 3]!;
  return { canvas, gray: grayOf(data, width, height) };
}

export function createBackdrop() {
  const listeners: (() => void)[] = [], tell = () => { for (const l of listeners) l(); };
  const ask = jobWorker<TraceReply, TraceReply>(() => new Worker(new URL("./trace.worker.ts", import.meta.url), { type: "module" }), (reply) => ("error" in reply ? new Error(reply.error) : reply), () => new Error("The picture's worker stopped"));
  let canvas: HTMLCanvasElement | null = null, size = { width: 0, height: 0 }, place: Place = { x: 0, y: 0, k: 1, a: 0 }, opacity = 0.5, state: "none" | "ready" | "blank" = "none", news: "reading" | "failed" | null = null, turn = 0;

  return {
    /** The picture itself. */
    get canvas() { return canvas; },
    get size() { return size; },
    get place() { return place; },
    get opacity() { return opacity; },
    /** How far it is, a new picture's news before what is known of the one there. */
    get state() { return news ?? state; },
    get there() { return state !== "none"; },
    /** Reads a picture; `at`: where it goes, from its size and the box of its first letter. */
    async open(file: Blob, at: (size: { width: number; height: number }, letters: readonly Part[]) => Place) {
      const mine = ++turn;
      news = "reading";
      tell();
      try {
        const { canvas: next, gray } = await pixelsOf(file), { width, height } = gray;
        // The worker keeps the picture it got last, so an older one that took longer to read never goes there.
        if (mine !== turn) return;
        const reply = await ask({ read: gray } satisfies TraceJob, [gray.data.buffer as ArrayBuffer]);
        if (mine !== turn || !("parts" in reply)) return;
        canvas = next;
        news = null;
        size = { width, height };
        state = reply.parts.length ? "ready" : "blank";
        place = at(size, reply.parts);
      } catch {
        if (mine === turn) news = "failed";
      } finally { if (mine === turn) tell(); }
    },
    remove() {
      turn++;
      canvas = null;
      news = null;
      state = "none";
      tell();
    },
    put(next: Place) { place = next; news = null; tell(); },
    fade(next: number) { opacity = next; tell(); },
    toEm: (p: Pt) => toEm(place, size, p),
    toPixel: (p: Pt) => toPixel(place, size, p),
    /** The letter in the picture at a place under the letter, `reach` around it; null where there is only paper. */
    async letter(p: Pt, reach: number): Promise<Found | null> {
      if (state !== "ready") return null;
      const reply = await ask({ at: toPixel(place, size, p), reach: reach / place.k, place } satisfies TraceJob);
      return "found" in reply ? reply.found : null;
    },
    subscribe(l: () => void) { listeners.push(l); },
  };
}
