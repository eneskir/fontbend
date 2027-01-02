/** Who made a font and how it may be used, as its file says it: "about": { "designer", "url", "version", "license" }. */
import { MAKER, type About } from "../core/about";
import { makerLine } from "../core/download";
import { ADDRESS, VERSION } from "../core/names";
import ofl from "./ofl.txt?raw";

const KEYS = ["designer", "url", "version", "license"];

/** `open`: the font starts from an open one of others, which keeps the license it came with. */
export function readAbout(data: unknown, open: boolean): About {
  if (typeof data !== "object" || data === null || Array.isArray(data)) throw new Error('about: write { "designer": "…", "version": "1.0", "license": "OFL" }');
  const odd = Object.keys(data).find((k) => !KEYS.includes(k)), about = data as Record<string, unknown>;
  if (odd) throw new Error(`about: "${odd}" means nothing here; it has ${KEYS.join(", ")}`);
  const said = (key: string, good: (v: string) => boolean, how: string) => {
    const v = about[key];
    if (v !== undefined && !(typeof v === "string" && good(v.trim()))) throw new Error(`about: ${key}: ${how}`);
  };
  said("designer", (v) => MAKER.test(v), "write a name of at most 80 characters");
  said("url", (v) => ADDRESS.test(v), "write a whole address, such as https://example.com");
  said("version", (v) => VERSION.test(v), 'write it as "1.0"');
  said("license", (v) => v === "OFL", 'only "OFL" is known here; leave it out for a font of your own terms');
  if (about.license !== undefined && open) throw new Error("about: a font that starts from an open one keeps its license; leave it out here");
  if (about.license !== undefined && about.designer === undefined) throw new Error('about: a license needs the "designer" who gives it');
  return about as About;
}

/** The license of a font made from open ones, under the copyright lines they came with. */
export const openLicense = (copyrights: readonly (string | undefined)[]): string => `${copyrights.filter(Boolean).join("\n")}\n\n${ofl}`;

/** The license's text, which has to go wherever the font goes. */
export const licenseText = (about: About, credits: readonly string[]): string =>
  openLicense([...credits, makerLine(about)!]);

export const hasOfl = (text: string) => text.endsWith(`\n\n${ofl}`);
