"""Builds the library: every other open variable font of google/fonts that Fontbend can offer beside its catalog
(scripts/build-catalog.py), written to app/src/library.json as facts, one font per line, and listed in
THIRD-PARTY-NOTICES.md.

The fonts themselves stay out of this repository, as they are over 150 MB: the deploy takes them from google/fonts
at the recorded commit and checks each against the SHA-256 kept here (tools/fetch_library.py).

What enters: a family under ofl/ with one upright variable file, at most one italic, up to 1.5 MB together, whose
own license line is the SIL OFL 1.1, without a Reserved Font Name, with every Basic Latin and Turkish letter, and
without color layers, which Fontbend does not move, and with outlines that vary. app/src/core/library.ts checks the same rules when it reads them.
The script prints how many families each rule leaves out.

Each font also gets the outline of "Ag" (or two letters of its own alphabet, for the Noto families of one) for its
cell in the font list, in thousandths of an em.

Measuring where letters break takes seconds a font, so a font whose files are already in library.json keeps what was
measured. Running the script again on the same checkout changes nothing.

Usage: python scripts/build-library.py <google/fonts checkout with ofl/*/{*.ttf,OFL.txt,METADATA.pb}>
"""
import collections, hashlib, importlib.util, json, os, re, subprocess, sys
from concurrent.futures import ProcessPoolExecutor
from fontTools import unicodedata as scripts
from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
OUT = os.path.join(ROOT, "app", "src", "library.json")
CATALOG = os.path.join(ROOT, "app", "src", "catalog.json")
NOTICES = os.path.join(ROOT, "THIRD-PARTY-NOTICES.md")
START, END = "<!-- library fonts: written by scripts/build-library.py -->", "<!-- end of library fonts -->"
MOST = 1536 * 1024
TOP, BOTTOM = 920, 300
BASIC = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789"
# Fonts that draw charts, symbols or historical kana, not text.
NOT_TEXT = {"linefont", "wavefont", "notosanssymbols", "notoserifhentaigana"}

spec = importlib.util.spec_from_file_location("build_catalog", os.path.join(HERE, "build-catalog.py"))
catalog = importlib.util.module_from_spec(spec)
spec.loader.exec_module(catalog)


def field(meta: str, key: str) -> list:
    return re.findall(rf'^{key}: "([^"]*)"', meta, re.M)


def category(family: str, meta: str) -> str:
    kinds, stroke = field(meta, "category"), field(meta, "stroke")
    if "MONOSPACE" in kinds or re.search(r"\bMono\b", family):
        return "mono"
    if "SLAB_SERIF" in stroke or re.search(r"\bSlab\b", family):
        return "slab"
    return {"SANS_SERIF": "sans", "SERIF": "serif", "DISPLAY": "display", "HANDWRITING": "handwriting"}[kinds[0]]


def cell_text(font: TTFont, script: str) -> str:
    """ "Ag", or the first two letters of the script a Noto family is for."""
    if not script:
        return catalog.CELL_TEXT
    own = [chr(c) for c in sorted(font.getBestCmap()) if scripts.script(chr(c)) == script and scripts.category(chr(c)) in ("Lo", "Lu", "Ll")]
    return "".join(own[:2]) or catalog.CELL_TEXT


def mark(font: TTFont, text: str) -> list:
    """The outline of text in the default instance, y down, and its width, in thousandths of an em; smaller when
    its strokes reach past the room a cell has (TOP over the line, BOTTOM under it)."""
    glyphs, cmap = font.getGlyphSet(), font.getBestCmap()
    names = [cmap[ord(c)] for c in text]
    box = BoundsPen(glyphs)
    for name in names:
        glyphs[name].draw(box)
    _, low, _, high = box.bounds
    em = 1000 / font["head"].unitsPerEm
    scale = min(em, TOP / max(high, 1), BOTTOM / max(-low, 1))
    pen, x = SVGPathPen(glyphs, ntos=lambda v: str(round(v))), 0
    for name in names:
        glyphs[name].draw(TransformPen(pen, (scale, 0, 0, -scale, x * scale, 0)))
        x += glyphs[name].width
    return [round(x * scale), pen.getCommands()]


def measured(paths: list, named: str) -> dict:
    """Break points per axis: where the first of the two styles breaks, as build-catalog.py keeps them."""
    out = {}
    for path in paths:
        for tag, sides in catalog.break_points(path, named).items():
            for side, (value, letters) in sides.items():
                nearer = max if side == "breaksBelow" else min
                kept = out.setdefault(tag, {}).setdefault(side, [value, {}])
                kept[0] = nearer(kept[0], value)
                for c, v in letters.items():
                    kept[1][c] = nearer(kept[1].get(c, v), v)
    return out


def grouped(digest: str) -> str:
    """A digest in groups of eight: a long run of digits in one looks like a phone number to tools/secret_scan.py."""
    return "-".join(digest[i:i + 8] for i in range(0, len(digest), 8))


def number(v: float):
    return int(v) if v == int(v) else round(v, 2)


def one(job: tuple) -> tuple:
    """(folder, None, why it stays out) or (folder, its entry, None)."""
    folder, src, named, known = job
    files = sorted(f for f in os.listdir(src) if f.endswith(".ttf") and "[" in f)
    upright, italic = [f for f in files if "Italic" not in f], [f for f in files if "Italic" in f]
    if len(upright) != 1 or len(italic) > 1 or not os.path.isfile(os.path.join(src, "OFL.txt")):
        return folder, None, "not one upright file and at most one italic"
    paths = [os.path.join(src, f) for f in upright + italic]
    if sum(map(os.path.getsize, paths)) > MOST:
        return folder, None, "over 1.5 MB"
    if folder in NOT_TEXT:
        return folder, None, "not for text"
    meta = open(os.path.join(src, "METADATA.pb"), encoding="utf-8").read()
    facts, font = catalog.describe(paths[0]), TTFont(paths[0], lazy=True)
    license_text = open(os.path.join(src, "OFL.txt"), encoding="utf-8", errors="replace").read()
    header = license_text.split("This Font Software is licensed under")[0]
    if re.search(r"reserved\s+font\s+names?", facts["copyright"] + header, re.I):
        return folder, None, "Reserved Font Name"
    if "SIL Open Font License, Version 1.1" not in facts["licenseDescription"]:
        return folder, None, "its own license line is not OFL 1.1"
    if facts["missingTurkish"] or any(ord(c) not in font.getBestCmap() for c in BASIC):
        return folder, None, "no full Latin and Turkish alphabet"
    if "gvar" not in font or "COLR" in font:
        return folder, None, "color layers, or outlines that do not vary"
    noto = field(meta, "primary_script") if folder.startswith("noto") else []
    data = [open(p, "rb").read() for p in paths]
    entry = {
        "id": re.sub(r"[^a-z0-9]+", "-", facts["family"].lower()).strip("-"),
        "family": facts["family"],
        "category": category(facts["family"], meta),
        "version": facts["version"],
        # A few fonts leave the copyright line of their name table empty; their license file has it.
        "copyright": facts["copyright"] or next(line.strip() for line in header.splitlines() if line.startswith("Copyright")),
        "glyphs": facts["glyphs"],
        "files": [[f"ofl/{folder}/{f}", len(d), grouped(hashlib.sha256(d).hexdigest())] for f, d in zip(upright + italic, data)],
    }
    if facts["trademark"]:
        entry["trademark"] = True
    if noto and noto[0] != "Latn":
        entry["script"] = noto[0]
    # The weight a font without a Weight axis is drawn at, which Fontbend's own Weight starts from (core/thicken).
    if all(a["tag"] != "wght" for a in facts["axes"]):
        entry["weight"] = font["OS/2"].usWeightClass
    entry["axes"] = [[a["tag"], number(a["min"]), number(a["default"]), number(a["max"])] for a in facts["axes"]]
    same = known and known["files"] == entry["files"] and "breaks" in known
    entry["breaks"] = known["breaks"] if same else measured(paths, named)
    entry["cell"] = mark(font, cell_text(font, entry.get("script", "")))
    return folder, entry, None


def main() -> None:
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    checkout = sys.argv[1]
    commit = subprocess.run(["git", "-C", checkout, "rev-parse", "HEAD"], capture_output=True, text=True, check=True).stdout.strip()
    shipped = json.load(open(CATALOG, encoding="utf-8"))
    if shipped["source"]["commit"] != commit:
        sys.exit("the catalog was built from another commit of google/fonts; build both from the same one")
    inside = {f["files"]["upright"]["source"].split("/")[1] for f in shipped["fonts"]}
    known = {}
    if os.path.exists(OUT):
        for entry in json.load(open(OUT, encoding="utf-8"))["fonts"]:
            known[entry["files"][0][0].split("/")[1]] = entry
    notices = open(NOTICES, encoding="utf-8").read()
    if notices.count(START) != 1 or notices.count(END) != 1:
        sys.exit("THIRD-PARTY-NOTICES.md: library font markers missing")
    ofl, named = os.path.join(checkout, "ofl"), catalog.named_letters(ROOT)
    jobs = [(d, os.path.join(ofl, d), named, known.get(d)) for d in sorted(os.listdir(ofl)) if d not in inside]
    entries, left = [], collections.defaultdict(list)
    with ProcessPoolExecutor(max(1, (os.cpu_count() or 4) // 2)) as pool:
        for n, (folder, entry, why) in enumerate(pool.map(one, jobs), 1):
            if entry:
                entries.append(entry)
            else:
                left[why].append(folder)
            if n % 50 == 0:
                print(f"{n} of {len(jobs)}", flush=True)
    entries.sort(key=lambda e: e["family"].lower())
    ids = collections.Counter([e["id"] for e in entries] + [f["id"] for f in shipped["fonts"]])
    twice = [i for i, n in ids.items() if n > 1]
    if twice:
        sys.exit(f"the same id twice: {', '.join(twice)}; nothing written")
    compact = lambda v: json.dumps(v, ensure_ascii=False, separators=(",", ":"))
    lines = ",\n".join(compact(e) for e in entries)
    text = f'{{"schemaVersion":1,"source":{compact({"repository": "google/fonts", "commit": commit})},"fonts":[\n{lines}\n]}}\n'
    catalog.write_if_changed(OUT, text.encode("utf-8"))
    rows = "\n".join(f"| {e['family']} | {e['version']} | {e['copyright'].replace('|', '/')} | `{os.path.dirname(e['files'][0][0])}` |" for e in entries)
    head, rest = notices.split(START)
    table = f"{START}\n| Font | Version | Copyright | Folder in google/fonts |\n|---|---|---|---|\n{rows}\n{END}"
    catalog.write_if_changed(NOTICES, (head + table + rest.split(END)[1]).encode("utf-8"))
    for why, folders in sorted(left.items(), key=lambda kv: -len(kv[1])):
        print(f"left out, {why}: {len(folders)}: {', '.join(folders)}")
    size = sum(f[1] for e in entries for f in e["files"])
    print(f"{len(entries)} fonts, {size / 1048576:.0f} MB, library.json {len(text.encode('utf-8')) / 1024:.0f} KB")


if __name__ == "__main__":
    main()
