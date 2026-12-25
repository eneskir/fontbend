/**
 * A choice of the Download window that each font has its own of, kept in this browser by the font's id. A font without one
 * starts from the choice made last, so a habit ("always the weights too") need not be set again for every font.
 */
export type FontChoices<T> = { readonly of: (id: string) => T; readonly set: (id: string, choice: T) => void };

/** The fonts remembered; the one set longest ago goes first. */
const FONTS_AT_MOST = 200;

/** `read` makes a choice of whatever is stored, also of nothing. What was stored before each font had its own is the choice made last. */
export function fontChoices<T>(key: string, read: (stored: unknown) => T): FontChoices<T> {
  let last: T, fonts: Map<string, T>;
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(key) ?? "null"), { fonts: own, last: latest } = (stored ?? {}) as { fonts?: unknown; last?: unknown };
    const each = typeof own === "object" && own !== null;
    last = read(each ? latest : stored);
    fonts = new Map(each ? Object.entries(own).map(([id, choice]) => [id, read(choice)]) : []);
  } catch { last = read(null); fonts = new Map(); }
  return {
    of: (id) => fonts.get(id) ?? last,
    set(id, choice) {
      last = choice;
      fonts.delete(id);
      fonts.set(id, choice);
      while (fonts.size > FONTS_AT_MOST) fonts.delete(fonts.keys().next().value!);
      try { localStorage.setItem(key, JSON.stringify({ last, fonts: Object.fromEntries(fonts) })); } catch { /* kept until the page closes */ }
    },
  };
}
