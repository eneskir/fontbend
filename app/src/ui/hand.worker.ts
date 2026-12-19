import { readPage, type Gray, type PageRead } from "../core/handwriting";

/** A photo of a template page as brightness, and the font's cap height in thousandths of an em. */
export type HandRequest = { id: number; image: Gray; cap: number };
export type HandReply = { id: number; read: PageRead } | { id: number; error: string };

// Reading a page takes about a second on a 12 MP photo, so it runs off the page's own thread.
const scope = self as unknown as DedicatedWorkerGlobalScope;
scope.onmessage = (e: MessageEvent<HandRequest>) => {
  const { id, image, cap } = e.data;
  try {
    scope.postMessage({ id, read: readPage(image, cap) } satisfies HandReply);
  } catch (err) {
    scope.postMessage({ id, error: err instanceof Error ? `${err.name}: ${err.message}` : String(err) } satisfies HandReply);
  }
};
