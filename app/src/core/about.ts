/**
 * Who made a font and how it may be used, as its maker says it. It belongs to the font being made and goes with its
 * project, My fonts and History, but never into a link. A font that says nothing takes the details kept in the browser.
 */
import { ADDRESS, OFL_TERMS, VERSION, type FontInfo } from "./names";

export type About = { readonly designer?: string; readonly url?: string; readonly version?: string; /** The one license known here, for fonts that anyone may use and change. */ readonly license?: "OFL" };

/** A name that fits one line of a copyright. */
export const MAKER = /^[^\r\n]{1,80}$/;

/** What stored data says, as it was typed: a field may still be half written. Undefined where it says nothing. */
export function readTyped(data: unknown): About | undefined {
  if (typeof data !== "object" || data === null || Array.isArray(data)) return undefined;
  const { designer, url, version, license } = data as Record<string, unknown>;
  return { ...(typeof designer === "string" && { designer }), ...(typeof url === "string" && { url }), ...(typeof version === "string" && { version }), ...(license === "OFL" && { license }) };
}

/** The details that may go into a font or a project: empty and malformed ones are left out, and so is a license that no one gives. */
export function aboutGiven(about: About): About {
  const designer = about.designer?.trim() ?? "", url = about.url?.trim() ?? "", version = about.version?.trim() ?? "", named = MAKER.test(designer);
  return { ...(named && { designer }), ...(ADDRESS.test(url) && { url }), ...(VERSION.test(version) && { version }), ...(named && about.license && { license: about.license }) };
}

/** What the font file itself says of it. */
export const infoOf = ({ designer, url, version, license }: About): FontInfo => ({ ...(designer && { designer }), ...(url && { url }), ...(version && { version }), ...(license && OFL_TERMS) });
