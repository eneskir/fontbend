/**
 * Reads a response body to the end and tells `heard` what share of `size` bytes has arrived after each piece.
 * A server that compresses the file sends no length, so `size` is the file's own size (the catalog has it);
 * with no size nothing is heard, as a share of an unknown whole would be a guess.
 */
export async function readAll(body: ReadableStream<Uint8Array>, size: number | null, heard: (share: number) => void): Promise<Uint8Array<ArrayBuffer>> {
  const reader = body.getReader();
  const pieces: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    pieces.push(value);
    total += value.length;
    if (size) heard(Math.min(1, total / size));
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const piece of pieces) {
    out.set(piece, at);
    at += piece.length;
  }
  return out;
}
