import { describe, expect, it } from "vitest";
import appHeaders from "../public/_headers?raw";
import siteHeaders from "../../site/_headers?raw";
import { isKept, route, stillUsed, type Build } from "./offline";

const ORIGIN = "https://fontbend.com";
const at = (path: string, method = "GET", mode = "cors") => route(new URL(path, ORIGIN), ORIGIN, method, mode);

/** Whether the joined _headers files (as tools/assemble_site.py joins them) cache a path as immutable. */
function immutable(path: string): boolean {
  let applies = false, found = false;
  for (const line of `${appHeaders}\n${siteHeaders}`.split("\n")) {
    if (!line.trim() || line.trimStart().startsWith("#")) continue;
    if (!/^\s/.test(line)) {
      const pattern = line.trim();
      const [dir, ext] = pattern.split("*");
      applies = pattern.includes("*") ? path.startsWith(dir!) && path.endsWith(ext!) : path === pattern;
    } else if (applies && /^Cache-Control:.*\bimmutable\b/.test(line.trim())) found = true;
  }
  return found;
}

describe("offline", () => {
  it("keeps exactly the files the _headers files call immutable, and asks the network for the rest", () => {
    const paths = [
      "/assets/index-CC8c92kF.js", "/assets/woff2/woff2.worker-BUHbcz17.js", "/assets/harfbuzz-subset-CE7g_rQT.wasm",
      "/catalog/inter/inter.29160a80.ttf", "/catalog/inter/inter-name.fa55e20e.woff2", "/catalog/inter/OFL.txt",
      "/fonts/recursive-text.4aae0d7c.woff2", "/fonts/OFL.txt", "/boot.js", "/catalog.json", "/sw.js", "/manifest.webmanifest", "/icon-512.png",
    ];
    for (const path of paths) {
      expect(isKept(path), path).toBe(immutable(path));
      expect(at(path), path).toBe(immutable(path) ? "kept" : "fresh");
    }
  });

  it("answers a page from the network first, and leaves other sites and changes to the browser", () => {
    expect(at("/?lang=tr", "GET", "navigate")).toBe("page");
    expect(at("/about/", "GET", "navigate")).toBe("page");
    expect(at("/catalog.json", "POST")).toBeNull();
    expect(route(new URL("https://example.com/a.js"), ORIGIN, "GET", "cors")).toBeNull();
  });

  it("drops an older build's kept files and keeps this build's", () => {
    const build: Build = { version: "1", shell: ["/", "/assets/index-new.js"], catalog: ["/catalog/inter/inter.29160a80.ttf"] };
    expect(stillUsed("/assets/index-new.js", build)).toBe(true);
    expect(stillUsed("/assets/index-old.js", build)).toBe(false);
    expect(stillUsed("/catalog/inter/inter.29160a80.ttf", build)).toBe(true);
    expect(stillUsed("/catalog/inter/inter.00000000.ttf", build)).toBe(false);
  });
});
