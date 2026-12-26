/**
 * The user's own font files, kept in this browser (IndexedDB) so that a font made from one goes on at the next visit.
 * Where the browser keeps nothing (a private window, no room) the file lasts as long as the page, and My fonts asks for it again.
 */
const DATABASE = "fontbend", FILES = "files";
/** A file no font in the list is made from goes once it is this old: another tab may still be at work on it. */
const UNUSED_MS = 24 * 60 * 60 * 1000;

type Kept = { readonly sha256: string; readonly fileName: string; readonly bytes: Uint8Array<ArrayBuffer>; readonly at: number };

async function ask<T>(mode: IDBTransactionMode, go: (files: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await new Promise<IDBDatabase>((ok, no) => {
    const r = indexedDB.open(DATABASE, 1);
    r.onupgradeneeded = () => { r.result.createObjectStore(FILES, { keyPath: "sha256" }); };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
  try {
    return await new Promise<T>((ok, no) => {
      const change = db.transaction(FILES, mode), r = go(change.objectStore(FILES));
      change.oncomplete = () => ok(r.result);
      change.onabort = change.onerror = () => no(change.error);
    });
  } finally { db.close(); }
}

export async function keepFile({ sha256, fileName, input }: { readonly sha256: string; readonly fileName: string; readonly input: Uint8Array<ArrayBuffer> }): Promise<void> {
  try { await ask("readwrite", (files) => files.put({ sha256, fileName, bytes: input, at: Date.now() } satisfies Kept)); } catch { /* it lasts as long as the page */ }
}

export async function keptFile(sha256: string): Promise<File | null> {
  try {
    const kept = await ask<Kept | undefined>("readonly", (files) => files.get(sha256));
    return kept ? new File([kept.bytes], kept.fileName) : null;
  } catch { return null; }
}

/** Lets go of the files that no font of `used` is made from. */
export async function dropFiles(used: readonly string[]): Promise<void> {
  try {
    const old = Date.now() - UNUSED_MS;
    await ask("readwrite", (files) => {
      const each = files.openCursor();
      each.onsuccess = () => { const at = each.result; if (!at) return; const kept = at.value as Kept; if (kept.at < old && !used.includes(kept.sha256)) at.delete(); at.continue(); };
      return each;
    });
  } catch { /* nothing is kept here */ }
}
