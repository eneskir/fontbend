"""Builds the fonts made with Fontbend itself that its list opens with: each file of fonts/ (what the command line
draws a font from), made with a Weight slider, goes to app/public/catalog/<id>/ with its license, and what the app
needs to know of it to app/src/own.json, as scripts/build-library.py writes it for the library.

A drawing is one weight and the others are worked out from it, which some letters stand only so far; FONTS says
between which weights each font holds, and the slider ends there. Lines, beads and tiles have only the weight they
were drawn at.

Usage: npm run build && python scripts/build-own-fonts.py [fontbend.mjs, else dist/fontbend.mjs] [ids to build, else all]
"""
import glob, hashlib, importlib.util, io, json, os, shutil, subprocess, sys, tempfile
from concurrent.futures import ThreadPoolExecutor
from fontTools.misc.timeTools import timestampFromString
from fontTools.ttLib import TTFont
from fontTools.ttLib.tables._g_l_y_f import flagOverlapSimple
from fontTools.varLib import instancer

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
SOURCES, OUT = os.path.join(ROOT, "fonts"), os.path.join(ROOT, "app", "src", "own.json")
# The cells of the fonts past the first SHOWN (OWN_SHOWN in app/src/ui/fontList.ts): most of what is written of a font, so the page loads them later.
CELLS, SHOWN = os.path.join(ROOT, "app", "src", "ownCells.json"), 6
PUBLIC = os.path.join(ROOT, "app", "public", "catalog")
COPYRIGHT = "Copyright 2026 The Fontbend Project Authors (https://fontbend.com)"
# Anyone may change these fonts and sell them (fonts/LICENSE).
LICENSE, LICENSE_URL = "MIT No Attribution: anyone may use, change and sell this font.", "https://opensource.org/license/mit-0"
VERSION = "1.000"
# 27 December 2026, in the seconds since 1904 a font counts in: the same font gives the same file.
MADE = timestampFromString("Sun Dec 27 00:00:00 2026")

# In the order of the list: kind, and the lightest and the heaviest weight every letter holds at, or its only one.
FONTS = {
    "moonrind-sans": ("sans", 100, 900),
    "billsticker": ("display", 100, 900),
    "ledgerline": ("serif", 350, 800),
    "softloaf": ("display", 400, 900),
    "ironquill": ("display", 300, 600),
    "dockside-stencil": ("display", 500, 900),
    # Stand in for the open fonts that may not be sold: Inter, Open Sans, Montserrat, Oswald, JetBrains Mono, Nunito, Playfair, Literata, Hepta Slab, Space Grotesk, Cormorant, Exo 2 and Shantell Sans, in that order.
    "evenkeel-sans": ("sans", 100, 900),
    "orchardgate-sans": ("sans", 100, 800),
    "waterwheel-sans": ("sans", 100, 900),
    "stairwell-narrow": ("sans", 100, 900),
    "toolshed-mono": ("mono", 100, 800),
    "soupladle-round": ("sans", 100, 900),
    "operabox": ("serif", 300, 900),
    "bookbarrow": ("serif", 200, 900),
    "grainstore-slab": ("slab", 100, 900),
    "lampbracket-sans": ("sans", 100, 900),
    "rosewindow": ("serif", 200, 900),
    "pumphouse-square": ("sans", 100, 900),
    "seedpacket-hand": ("handwriting", 100, 900),
    "chiselwood": ("sans", 100, 900),
    "crate-slab": ("slab", 200, 600),
    "evenly-mono": ("mono", 100, 900),
    "flatbed-wide": ("sans", 600, 900),
    "hitchpost": ("display", 100, 200),
    "low-battery": ("display", 300, 900),
    "kerfblock": ("display", 100, 400),
    "slatgate": ("display", 300, 900),
    "loopwire": ("display", 100, 200),
    "lobby-clock": ("sans", 100, 400),
    "cloakroom-tag": ("serif", 500, 800),
    "fieldhouse-nine": ("slab", 400, 800),
    "paddle-bill": ("serif", 500, 900),
    "stonemere": ("serif", 200, 700),
    "vellum-row": ("serif", 300, 800),
    "second-balcony": ("serif", 400, 800),
    "wide-berth": ("sans", 100, 500),
    "stovepipe-alley": ("display", 200, 400),
    "tubeglass": ("sans", 100, 800),
    "quillwarden": ("display", 500, 900),
    "abbotsmere": ("display", 500, 700),
    "fastback-line": ("display", 500, 900),
    "map-pins": ("display", 100, 400),
    "flared-hem": ("display", 200, 700),
    "backslouch": ("display", 300, 900),
    "splinterwick": ("display", 200, 600),
    "fridge-memo": ("display", 200, 900),
    "lamplight-lane": ("serif", 200, 800),
    "chancel-hand": ("display", 300, 600),
    "mixed-company": ("display", 100, 800),
    "solderpath": ("display", 100, 200),
    "rolling-deck": ("display", 200, 800),
    "high-socks": ("sans", 100, 400),
    "low-ceiling": ("sans", 500, 900),
    "paper-shears": ("display", 900),
    "kite-parade": ("display", 400),
    "hatpin-tall": ("sans", 100, 300),
    "pit-wall": ("sans", 400, 900),
    "plump-cushion": ("display", 500, 900),
    "topsail-rig": ("display", 200, 700),
    "beadwick": ("display", 400),
    "basting-thread": ("display", 400),
    "marquee-drop": ("display", 700),
    "hollowware": ("display", 700),
    "tram-rails": ("display", 700),
    "slatted-blind": ("display", 700),
    "corduroy-elbow": ("display", 700),
    "lino-tile": ("display", 700),
    "loose-keycaps": ("display", 500),
    "twice-told": ("display", 100),
    "anchor-handles": ("display", 100),
    "floorplan-walls": ("display", 700),
    "stitch-sampler": ("display", 400),
    "dwindle-dots": ("display", 400),
    "checkout-stripe": ("display", 700),
    "sprinklejam": ("display", 800, 900),
    "velvet-thorn": ("display", 300, 500),
    "mallet-block": ("display", 500, 900),
    "glitchhook": ("display", 500, 900),
}
# Its strokes are thin upright and thick level, so its alphabet counts as a Thin, which nobody would call it.
NAMED = {"hitchpost": 400}

spec = importlib.util.spec_from_file_location("build_library", os.path.join(HERE, "build-library.py"))
library = importlib.util.module_from_spec(spec)
spec.loader.exec_module(library)
catalog = library.catalog


def made(tool: str, folder: str, font_id: str) -> str:
    """The font file the command line makes of fonts/<id>.json, with a Weight slider if it has more than one."""
    source = os.path.join(folder, f"{font_id}.json")
    shutil.copyfile(os.path.join(SOURCES, f"{font_id}.json"), source)
    done = subprocess.run(["node", tool, "make", source, *(["--weights"] if len(FONTS[font_id]) == 3 else [])], capture_output=True, text=True, encoding="utf-8")
    if done.returncode:
        sys.exit(f"{font_id}: {done.stderr.strip()}")
    return os.path.join(folder, f"{font_id}.ttf")


def finished(path: str, font_id: str, family: str) -> bytes:
    """The font between its two weights, or at its only one, under its own name."""
    font = TTFont(path, recalcTimestamp=False)
    own, *most = FONTS[font_id][1:]
    if most:
        axis = font["fvar"].axes[0]
        if (own, *most) != (axis.minValue, axis.maxValue):
            font = instancer.instantiateVariableFont(font, {"wght": (own, axis.defaultValue, *most)})
            axis = font["fvar"].axes[0]
        own = axis.defaultValue
    if font_id in NAMED:
        by = NAMED[font_id] - own
        axis.minValue, axis.defaultValue, axis.maxValue = axis.minValue + by, own + by, axis.maxValue + by
        font["fvar"].instances = []
        del font["STAT"]
        own += by
    font["OS/2"].usWeightClass = int(own)
    font["head"].fontRevision = float(VERSION)
    font["head"].created = font["head"].modified = MADE
    name, plain = font["name"], family.replace(" ", "")
    for i in (7, 8, 9, 10, 11, 12, 16, 17, 21, 22, 25):
        name.removeNames(nameID=i)
    for i, text in {0: COPYRIGHT, 1: family, 2: "Regular", 3: f"{VERSION};{plain}-Regular", 4: f"{family} Regular", 5: f"Version {VERSION}", 6: f"{plain}-Regular",
                    13: LICENSE, 14: LICENSE_URL}.items():
        name.removeNames(nameID=i)
        name.setName(text, i, 3, 1, 0x409)
    # Between two weights the hinting may have nothing left to vary, and browsers find a table of zeros broken.
    if "cvar" in font and not any(d for v in font["cvar"].variations for d in v.coordinates):
        del font["cvar"]
    # The made file may say "overlaps" for a run of points at once; written point by point, browsers refuse the font unless only the first says so.
    for glyph in (font["glyf"][g] for g in font.getGlyphOrder()):
        if glyph.numberOfContours > 0:
            glyph.flags = bytearray(f if i == 0 else f & ~flagOverlapSimple for i, f in enumerate(glyph.flags))
    out = io.BytesIO(); font.save(out)
    return out.getvalue()


def one(job: tuple) -> dict:
    tool, folder, font_id, named, text, terms = job
    family = json.load(open(os.path.join(SOURCES, f"{font_id}.json"), encoding="utf-8"))["name"]
    data = finished(made(tool, folder, font_id), font_id, family)
    path = os.path.join(folder, f"{font_id}-own.ttf")
    open(path, "wb").write(data)
    facts, font = catalog.describe(path), TTFont(path)
    if facts["missingTurkish"] or any(ord(c) not in font.getBestCmap() for c in library.BASIC):
        sys.exit(f"{font_id}: no full Latin and Turkish alphabet")
    if FONTS[font_id][0] == "mono":
        for weight in FONTS[font_id][1:]:
            at = instancer.instantiateVariableFont(TTFont(path), {"wght": weight})["hmtx"]
            if len({at[g][0] for c, g in font.getBestCmap().items() if 32 <= c < 127}) != 1:
                sys.exit(f"{font_id}: its letters are not all as wide at {weight}")
    first, drawn = catalog.first_look(path, text)
    digest = hashlib.sha256(data).hexdigest()
    first_path = f"catalog/{font_id}/{font_id}-first.{hashlib.sha256(first).hexdigest()[:8]}.woff2"
    home = os.path.join(PUBLIC, font_id)
    os.makedirs(home, exist_ok=True)
    files = {f"{font_id}.{digest[:8]}.ttf": data, os.path.basename(first_path): first, "LICENSE.txt": terms}
    for old in os.listdir(home):
        if old not in files:
            os.remove(os.path.join(home, old))
    for file, content in files.items():
        catalog.write_if_changed(os.path.join(home, file), content)
    axes = [[a["tag"], library.number(a["min"]), library.number(a["default"]), library.number(a["max"])] for a in facts["axes"]]
    return {"id": font_id, "family": family, "category": FONTS[font_id][0], "version": VERSION, "copyright": COPYRIGHT, "glyphs": facts["glyphs"],
            "files": [[f"fonts/{font_id}.json", len(data), library.grouped(digest)]], "axes": axes, "breaks": library.measured([path], named),
            "cell": library.mark(font, catalog.CELL_TEXT), "first": [first_path, drawn], **({} if axes else {"weight": FONTS[font_id][1]})}


def main() -> None:
    tool = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, "dist", "fontbend.mjs")
    asked = sys.argv[2:] or list(FONTS)
    if set(asked) - set(FONTS):
        sys.exit(f"not in FONTS: {', '.join(sorted(set(asked) - set(FONTS)))}; nothing written")
    cells = json.load(open(CELLS, encoding="utf-8")) if os.path.exists(CELLS) else {}
    kept = {e["id"]: {**({"cell": cells[e["id"]]} if e["id"] in cells else {}), **e} for e in json.load(open(OUT, encoding="utf-8"))["fonts"]} if len(asked) < len(FONTS) else {}
    if missing := set(FONTS) - set(asked) - set(kept):
        sys.exit(f"never built: {', '.join(sorted(missing))}; nothing written")
    there = {os.path.splitext(os.path.basename(p))[0] for p in glob.glob(os.path.join(SOURCES, "*.json"))}
    if there != set(FONTS):
        sys.exit(f"fonts/ and FONTS differ: {', '.join(sorted(there ^ set(FONTS)))}; nothing written")
    named, text = catalog.named_letters(ROOT), catalog.first_look_text(ROOT)
    terms = open(os.path.join(SOURCES, "LICENSE"), "rb").read().replace(b"\r\n", b"\n")
    with tempfile.TemporaryDirectory() as folder, ThreadPoolExecutor(3) as pool:
        kept.update((e["id"], e) for e in pool.map(one, [(tool, folder, i, named, text, terms) for i in asked]))
    entries = [kept[i] if n < SHOWN else {k: v for k, v in kept[i].items() if k != "cell"} for n, i in enumerate(FONTS)]
    compact = lambda v: json.dumps(v, ensure_ascii=False, separators=(",", ":"))
    catalog.write_if_changed(OUT, ('{"schemaVersion":1,"fonts":[\n' + ",\n".join(compact(e) for e in entries) + "\n]}\n").encode("utf-8"))
    catalog.write_if_changed(CELLS, ("{\n" + ",\n".join(f"{compact(i)}:{compact(kept[i]['cell'])}" for i in list(FONTS)[SHOWN:]) + "\n}\n").encode("utf-8"))
    print(f"{len(entries)} fonts, {sum(e['files'][0][1] for e in entries) / 1048576:.1f} MB; " + ", ".join(f"{e['id']} {e['files'][0][1] // 1024} KB" for e in entries))


if __name__ == "__main__":
    main()
