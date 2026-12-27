/** Who made a font and how it may be used, as its file says it: "about": { "designer", "url", "version", "license" }. */
import { ADDRESS, VERSION, type FontInfo } from "../core/names";
import ofl from "./ofl.txt?raw";

export type About = { readonly designer?: string; readonly url?: string; readonly version?: string; /** The one license known here, for fonts that anyone may use and change. */ readonly license?: "OFL" };

const KEYS = ["designer", "url", "version", "license"], LINE = /^[^\r\n]{1,80}$/;
const TERMS = { license: "This Font Software is licensed under the SIL Open Font License, Version 1.1. This license is available with a FAQ at: https://openfontlicense.org", licenseUrl: "https://openfontlicense.org" };

/** `open`: the font starts from an open one, which keeps the license it came with. */
export function readAbout(data: unknown, open: boolean): About {
  if (typeof data !== "object" || data === null || Array.isArray(data)) throw new Error('about: write { "designer": "…", "version": "1.0", "license": "OFL" }');
  const odd = Object.keys(data).find((k) => !KEYS.includes(k)), about = data as Record<string, unknown>;
  if (odd) throw new Error(`about: "${odd}" means nothing here; it has ${KEYS.join(", ")}`);
  const said = (key: string, good: (v: string) => boolean, how: string) => {
    const v = about[key];
    if (v !== undefined && !(typeof v === "string" && good(v.trim()))) throw new Error(`about: ${key}: ${how}`);
  };
  said("designer", (v) => LINE.test(v), "write a name of at most 80 characters");
  said("url", (v) => ADDRESS.test(v), "write a whole address, such as https://example.com");
  said("version", (v) => VERSION.test(v), 'write it as "1.0"');
  said("license", (v) => v === "OFL", 'only "OFL" is known here; leave it out for a font of your own terms');
  if (about.license !== undefined && open) throw new Error("about: a font that starts from an open one keeps its license; leave it out here");
  if (about.license !== undefined && about.designer === undefined) throw new Error('about: a license needs the "designer" who gives it');
  return about as About;
}

/** What the font file itself says of it. */
export const infoOf = ({ designer, url, version, license }: About): FontInfo => ({ ...(designer && { designer }), ...(url && { url }), ...(version && { version }), ...(license && TERMS) });

/** The license of a font made from open ones, under the copyright lines they came with. */
export const openLicense = (copyrights: readonly (string | undefined)[]): string => `${copyrights.filter(Boolean).join("\n")}\n\n${ofl}`;

/** The license's text, which has to go wherever the font goes. */
export const licenseText = ({ designer, url }: About, year = new Date().getFullYear()): string => `Copyright ${year} ${designer!.trim()}${url ? ` (${url.trim()})` : ""}\n\n${ofl}`;
