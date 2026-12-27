/**
 * The code that joins the page to an AI's program on the same computer (cli/live, ui/live). The page makes it and puts it
 * in the message for the AI. Its first sign says at which of a few ports the program waits, so the site's policy names
 * those and no others (public/_headers); the rest is chance.
 */
export const PORTS = [47610, 47611, 47612, 47613, 47614, 47615, 47616, 47617] as const;
/** The site the program answers, and no other. */
export const SITE = "https://fontbend.com";
/** The longest message either side takes: a font file of the most the page opens, as text, with its project. */
export const LONGEST = 40 * 1024 * 1024;

/** No sign looks like another: no 0 O, 1 I L. */
const SIGNS = "23456789ABCDEFGHJKMNPQRSTUVWXYZ", LENGTH = 6;

/** A new code, for a port of its own choice. */
export const newCode = (): string =>
  Array.from(crypto.getRandomValues(new Uint32Array(LENGTH)), (n, i) => SIGNS[n % (i ? SIGNS.length : PORTS.length)]!).join("");
/** The code as it is shown: 4K7-29Q. */
export const shownCode = (code: string): string => `${code.slice(0, 3)}-${code.slice(3)}`;
/** A code as it was written; null for anything that can't be one. */
export function readCode(typed: string): { readonly code: string; readonly port: number } | null {
  const code = typed.toUpperCase().replace(/[\s-]/g, ""), port = PORTS[SIGNS.indexOf(code[0] ?? "?")];
  return code.length === LENGTH && [...code].every((c) => SIGNS.includes(c)) && port ? { code, port } : null;
}
