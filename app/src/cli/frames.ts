/** What two programs that only send each other text need of WebSocket (RFC 6455): a page writes masked frames, the program plain ones. */
const TEXT = 1, CLOSE = 8, PING = 9, PONG = 10;

export function frame(data: string | Uint8Array, kind = TEXT): Uint8Array {
  const body = typeof data === "string" ? new TextEncoder().encode(data) : data, n = body.length, head = n < 126 ? 2 : n < 65536 ? 4 : 10;
  const out = new Uint8Array(head + n), view = new DataView(out.buffer);
  out[0] = 0x80 | kind;
  if (head === 2) out[1] = n;
  else if (head === 4) { out[1] = 126; view.setUint16(2, n); }
  else { out[1] = 127; view.setBigUint64(2, BigInt(n)); }
  out.set(body, head);
  return out;
}

const joined = (all: readonly Uint8Array[], n: number) => {
  const out = new Uint8Array(n);
  let at = 0;
  for (const p of all) { out.set(p, at); at += p.length; }
  return out;
};

/**
 * Reads what a page sends, in pieces of any length. `said` hears each text, `answer` gets what must go back, `closed` that
 * the page left. Anything a browser would not send throws, as does a text longer than `most`.
 */
export function frames(most: number, { said, answer, closed }: { said(text: string): void; answer(bytes: Uint8Array): void; closed(): void }): (piece: Uint8Array) => void {
  let pieces: Uint8Array[] = [], have = 0, need = 2, text: Uint8Array[] | null = null, long = 0, over = false;
  return (piece) => {
    if (over) return;
    pieces.push(piece);
    have += piece.length;
    while (have >= need) {
      const all = pieces.length === 1 ? pieces[0]! : joined(pieces, have), view = new DataView(all.buffer, all.byteOffset, all.byteLength);
      pieces = [all];
      const last = !!(all[0]! & 0x80), kind = all[0]! & 0x0f, short = all[1]! & 0x7f, head = 6 + (short === 126 ? 2 : short === 127 ? 8 : 0);
      if (all[0]! & 0x70 || !(all[1]! & 0x80)) throw new Error("no frame of a page");
      if (have < head) { need = head; continue; }
      const n = short === 126 ? view.getUint16(2) : short === 127 ? Number(view.getBigUint64(2)) : short;
      if (kind >= CLOSE ? n > 125 || !last : long + n > most) throw new Error("the message is too long");
      if (have < head + n) { need = head + n; continue; }
      const mask = all.subarray(head - 4, head), body = all.slice(head, head + n);
      for (let i = 0; i < n; i++) body[i]! ^= mask[i & 3]!;
      const rest = all.subarray(head + n);
      pieces = rest.length ? [rest] : [];
      have = rest.length;
      need = 2;
      if (kind === CLOSE) { over = true; answer(frame(body.subarray(0, 2), CLOSE)); closed(); return; }
      if (kind === PING) { answer(frame(body, PONG)); continue; }
      if (kind === PONG) continue;
      if (kind !== (text ? 0 : TEXT)) throw new Error("only text is read here");
      (text ??= []).push(body);
      long += n;
      if (!last) continue;
      const whole = joined(text, long);
      text = null;
      long = 0;
      said(new TextDecoder("utf-8", { fatal: true }).decode(whole));
    }
  };
}
