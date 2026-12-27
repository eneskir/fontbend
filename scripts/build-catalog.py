r"""Builds the font catalog: copies the catalog fonts from a google/fonts checkout into
app/public/catalog/ and writes app/src/catalog.json from what the font files declare.

Each font file is copied byte for byte, so anyone can compare it with google/fonts at the
recorded commit. The browser previews and edits these same files: HarfBuzz instances a
TrueType font, not WOFF2. A file is named <id>[-italic].<hash>.ttf, where <hash> is the
first 8 hex digits of its SHA-256, so a changed font gets a new name and a long cache
never serves the old one. Each font folder also gets the font's own OFL.txt, which the
download bundles with every font made from it.

The font list shows each font as a cell with "Ag" in it. Loading the 20 upright fonts for that would
cost about 16 MB, so each font also gets <id>-name.<hash>.woff2: its default instance cut down to
the cell's letters, a few kilobytes.

A whole font takes about twenty seconds on a slow line, so each font also gets <id>-first.<hash>.woff2: the
whole font with every axis, cut down to the letters of the Latin preview samples (app/src/core/samples.ts),
digits and punctuation. The preview shows it while the font itself downloads; catalog.json lists the
letters it draws, so the app waits for the font itself when the text needs any other.

The script records facts (axes, copyright, version, Turkish letters, where letters break past an
axis's own range); it does not judge them. app/src/core/catalog.ts decides what may enter the catalog, and its
tests run on the written catalog.json. Running the script again on the same checkout
changes nothing.

Usage: python scripts/build-catalog.py <google/fonts checkout>
"""
import hashlib, io, json, os, re, subprocess, sys, unicodedata
from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

# id, folder under ofl/ in google/fonts, category. The picks and their reasons are the
# maintainer's catalog decision of 2026-11-22.
FONTS = (
    ("roboto-flex", "robotoflex", "sans"),
    ("recursive", "recursive", "sans"),
    ("commissioner", "commissioner", "sans"),
    ("bricolage-grotesque", "bricolagegrotesque", "sans"),
    ("instrument-sans", "instrumentsans", "sans"),
    ("nunito", "nunito", "sans"),
    ("inter", "inter", "sans"),
    ("geologica", "geologica", "sans"),
    ("science-gothic", "sciencegothic", "sans"),
    ("literata", "literata", "serif"),
    ("fraunces", "fraunces", "serif"),
    ("playfair", "playfair", "serif"),
    ("newsreader", "newsreader", "serif"),
    ("montagu-slab", "montaguslab", "slab"),
    ("big-shoulders", "bigshoulders", "display"),
    ("shantell-sans", "shantellsans", "display"),
    ("martian-mono", "martianmono", "mono"),
    ("jetbrains-mono", "jetbrainsmono", "mono"),
    ("sono", "sono", "mono"),
    ("caveat", "caveat", "handwriting"),
)
# Letters Turkish text needs beyond Basic Latin, including the circumflex vowels.
TURKISH = "ÇçĞğİıÖöŞşÜüÂâÎîÛû"

OUT_FONTS = os.path.join("app", "public", "catalog")
OUT_CATALOG = os.path.join("app", "src", "catalog.json")


# Must match STRETCH in app/src/core/axis.ts: how far past its own range a slider reaches.
STRETCH = 0.5


def outlines(font: TTFont) -> dict:
    """Points and contour ends of each letter and figure (Unicode L* and Nd) the font maps.
    A flipped bracket or logic sign is not what the breakage warning is about."""
    glyf = font["glyf"]
    names = sorted({g for c, g in font.getBestCmap().items() if unicodedata.category(chr(c))[0] == "L" or unicodedata.category(chr(c)) == "Nd"})
    out = {}
    for n in names:
        if glyf[n].numberOfContours == 0:
            continue
        coords, ends, _ = glyf[n].getCoordinates(glyf)
        out[n] = (list(coords), list(ends))
    return out


def flips(base: dict, end: dict, k_from: float, k_to: float) -> dict:
    """Per glyph, the first k on the way from k_from to k_to where one of its contours of
    base + k * (end - base) turns the other way than in base; glyphs that never turn are left out.
    A contour's signed area is a quadratic in k, so its roots are the exact points where it turns.
    Contours nearly flat in base are skipped: their sign is noise."""
    direction = 1 if k_to > k_from else -1
    out = {}
    for name, (p0, ends) in base.items():
        pe = end[name][0]
        if len(pe) != len(p0):
            continue
        terms, start = [], 0
        for e in ends:
            a = b = c = 0.0
            ring = range(start, e + 1)
            for i in ring:
                j = i + 1 if i < e else start
                (x0, y0), (x1, y1) = p0[i], p0[j]
                dx0, dy0 = pe[i][0] - x0, pe[i][1] - y0
                dx1, dy1 = pe[j][0] - x1, pe[j][1] - y1
                a += x0 * y1 - x1 * y0
                b += x0 * dy1 + dx0 * y1 - x1 * dy0 - dx1 * y0
                c += dx0 * dy1 - dx1 * dy0
            terms.append((a, b, c))
            start = e + 1
        biggest = max(abs(t[0]) for t in terms) or 1
        first = None
        for a, b, c in terms:
            if abs(a) <= 1e-3 * biggest:
                continue
            if (a + b * k_from + c * k_from * k_from) * a < 0:
                first = k_from
                break
            if c == 0:
                roots = [-a / b] if b else []
            else:
                disc = b * b - 4 * a * c
                roots = [] if disc <= 0 else [(-b - disc ** 0.5) / (2 * c), (-b + disc ** 0.5) / (2 * c)]
            for r in roots:
                if 0 < (r - k_from) * direction <= (k_to - k_from) * direction and (first is None or (r - first) * direction < 0):
                    first = r
        if first is not None:
            out[name] = first
    return out


def named_letters(root: str) -> str:
    """The letters whose own break points the catalog keeps, so the app can name what breaks: NAMED_LETTERS in app/src/core/axis.ts."""
    source = open(os.path.join(root, "app", "src", "core", "axis.ts"), encoding="utf-8").read()
    found = re.findall(r'^export const NAMED_LETTERS = "(.+?)";$', source, re.M)
    if len(found) != 1:
        sys.exit("axis.ts: expected one NAMED_LETTERS string; nothing written")
    return found[0]


def break_points(path: str, named: str) -> dict:
    """Per axis and side, the value past which some letters break when the axis alone moves, below
    its own range and above it, inside the slider's reach; with it, the value where each named letter
    breaks. Past an end the app draws each outline on the line from the default through that end
    (app/src/core/stretch.ts); a side with no range of its own mirrors the other end. A letter breaks
    where a contour turns inside out."""
    font = TTFont(path)
    if "fvar" not in font:
        return {}
    pins = {a.axisTag: a.defaultValue for a in font["fvar"].axes}
    base = outlines(instancer.instantiateVariableFont(TTFont(path), pins))
    glyph_of = font.getBestCmap()
    out = {}
    for axis in font["fvar"].axes:
        d, lo, hi = axis.defaultValue, axis.minValue, axis.maxValue
        for side, own, other in (("breaksBelow", lo, hi), ("breaksAbove", hi, lo)):
            end, k_from = (own, 1.0) if own != d else (other, 0.0)
            if end == d:
                continue
            span = abs(end - d)
            limit = (own - STRETCH * span) if side == "breaksBelow" else (own + STRETCH * span)
            ks = flips(base, outlines(instancer.instantiateVariableFont(TTFont(path), {**pins, axis.axisTag: end})), k_from, (limit - d) / (end - d))
            if not ks:
                continue
            value = lambda k: round(d + k * (end - d), 2)
            letters = {c: value(ks[glyph_of[ord(c)]]) for c in named if glyph_of.get(ord(c)) in ks}
            # Every k lies on the way out from k_from, so the first break is the one nearest it.
            out.setdefault(axis.axisTag, {})[side] = (value(min(ks.values(), key=lambda k: abs(k - k_from))), letters)
    return out


def describe(path: str) -> dict:
    font = TTFont(path, lazy=True)
    name = font["name"]
    cmap = font.getBestCmap()
    return {
        "family": name.getDebugName(16) or name.getDebugName(1),
        "version": re.sub(r"^Version\s+", "", name.getDebugName(5) or "").split(";")[0],
        "copyright": name.getDebugName(0) or "",
        "licenseDescription": name.getDebugName(13) or "",
        "trademark": bool((name.getDebugName(7) or "").strip()),
        "glyphs": font["maxp"].numGlyphs,
        "axes": [{"tag": a.axisTag, "min": a.minValue, "default": a.defaultValue, "max": a.maxValue} for a in (font["fvar"].axes if "fvar" in font else [])],
        "missingTurkish": [c for c in TURKISH if ord(c) not in cmap],
    }


# The letters of a font's cell in the font list (app/src/ui/fontList.ts).
CELL_TEXT = "Ag"


def name_preview(path: str, text: str) -> bytes:
    """The default instance, cut down to the letters of text, as WOFF2."""
    font = TTFont(path, recalcTimestamp=False)
    font = instancer.instantiateVariableFont(font, {a.axisTag: None for a in font["fvar"].axes})
    buffer = io.BytesIO(); font.save(buffer); buffer.seek(0)  # subsetting needs a reloaded font
    font = TTFont(buffer, recalcTimestamp=False)
    options = subset.Options()
    options.layout_features = ["kern", "liga"]
    subsetter = subset.Subsetter(options)
    subsetter.populate(text=text)
    subsetter.subset(font)
    font.flavor = "woff2"  # Options.flavor only applies to the pyftsubset command line
    out = io.BytesIO(); font.save(out)
    return out.getvalue()


# Digits and punctuation a first look draws beside the letters of the samples.
FIRST_LOOK_EXTRA = "0123456789.,:;!?¡¿'\"‘’“”«»()-–—&%/…"


def first_look_text(root: str) -> str:
    """The letters of the preview samples written in Latin letters, with digits and punctuation."""
    source = open(os.path.join(root, "app", "src", "core", "samples.ts"), encoding="utf-8").read()
    samples = re.findall(r'line: "(.*?)",\s*paragraph: "(.*?)",', source)
    if len(samples) < 9:
        sys.exit("samples.ts: expected the line and paragraph of every sample; nothing written")
    latin = [line + paragraph for line, paragraph in samples if not re.search("[\u0400-\u04ff]", line + paragraph)]
    return "".join(latin) + FIRST_LOOK_EXTRA


def first_look(path: str, text: str) -> tuple[bytes, str]:
    """The whole font, every axis kept, cut down to the letters of text, as WOFF2; and which of them it draws."""
    font = TTFont(path, recalcTimestamp=False)
    cmap = font.getBestCmap()
    drawn = "".join(sorted(c for c in set(text) if ord(c) in cmap))
    # fontTools keeps the features a browser turns on by itself; the preview asks for no others.
    subsetter = subset.Subsetter(subset.Options())
    subsetter.populate(text=drawn)
    subsetter.subset(font)
    font.flavor = "woff2"
    out = io.BytesIO(); font.save(out)
    return out.getvalue(), drawn


def write_if_changed(path: str, data: bytes) -> None:
    if os.path.exists(path) and open(path, "rb").read() == data:
        return
    tmp = path + ".tmp"
    with open(tmp, "wb") as f:
        f.write(data)
    os.replace(tmp, path)


def main() -> None:
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    checkout = sys.argv[1]
    commit = subprocess.run(["git", "-C", checkout, "rev-parse", "HEAD"], capture_output=True, text=True, check=True).stdout.strip()
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    named = named_letters(root)

    # Read every source before writing, so a missing file leaves the repository untouched.
    plan = []
    for font_id, folder, category in FONTS:
        src = os.path.join(checkout, "ofl", folder)
        ttfs = sorted(f for f in os.listdir(src) if f.endswith(".ttf")) if os.path.isdir(src) else []
        upright = [f for f in ttfs if "Italic" not in f]
        italic = [f for f in ttfs if "Italic" in f]
        if len(upright) != 1 or len(italic) > 1 or not os.path.isfile(os.path.join(src, "OFL.txt")):
            sys.exit(f"{folder}: expected one upright .ttf, at most one italic and OFL.txt; nothing written")
        plan.append((font_id, folder, category, src, upright[0], italic[0] if italic else None))

    catalog = {"schemaVersion": 1, "source": {"repository": "google/fonts", "commit": commit}, "fonts": []}
    look_text = first_look_text(root)
    for font_id, folder, category, src, upright, italic in plan:
        out_dir = os.path.join(root, OUT_FONTS, font_id)
        os.makedirs(out_dir, exist_ok=True)
        files, keep = {}, {"OFL.txt"}
        for style, filename in (("upright", upright), ("italic", italic)):
            if not filename:
                continue
            data = open(os.path.join(src, filename), "rb").read()
            target = f"{font_id}{'-italic' if style == 'italic' else ''}.{hashlib.sha256(data).hexdigest()[:8]}.ttf"
            write_if_changed(os.path.join(out_dir, target), data)
            files[style] = {"path": f"catalog/{font_id}/{target}", "source": f"ofl/{folder}/{filename}", "bytes": len(data)}
            keep.add(target)
        facts = describe(os.path.join(out_dir, os.path.basename(files["upright"]["path"])))
        # One slider moves both styles, so it warns where the first of the two breaks, and names a
        # letter where the first of its two shapes breaks.
        for f in files.values():
            for tag, sides in break_points(os.path.join(root, "app", "public", f["path"]), named).items():
                for axis in facts["axes"]:
                    if axis["tag"] != tag:
                        continue
                    for side, (value, letters) in sides.items():
                        nearer = max if side == "breaksBelow" else min
                        axis[side] = nearer(axis.get(side, value), value)
                        first = axis.setdefault("letters", {}).setdefault("below" if side == "breaksBelow" else "above", {})
                        for c, v in letters.items():
                            first[c] = nearer(first.get(c, v), v)
        for axis in facts["axes"]:
            by_side = axis.pop("letters", {})
            kept = {side: {c: m[c] for c in named if c in m} for side, m in by_side.items() if m}
            if kept:
                axis["letters"] = kept
        data = name_preview(os.path.join(src, upright), CELL_TEXT)
        target = f"{font_id}-name.{hashlib.sha256(data).hexdigest()[:8]}.woff2"
        write_if_changed(os.path.join(out_dir, target), data)
        name_file = f"catalog/{font_id}/{target}"
        keep.add(target)
        data, drawn = first_look(os.path.join(src, upright), look_text)
        target = f"{font_id}-first.{hashlib.sha256(data).hexdigest()[:8]}.woff2"
        write_if_changed(os.path.join(out_dir, target), data)
        first = {"path": f"catalog/{font_id}/{target}", "text": drawn}
        keep.add(target)
        # A Windows checkout may have turned the license's line ends into CRLF; the repository keeps LF.
        ofl = open(os.path.join(src, "OFL.txt"), "rb").read().replace(b"\r\n", b"\n").decode("utf-8")
        write_if_changed(os.path.join(out_dir, "OFL.txt"), ofl.encode("utf-8"))
        for old in os.listdir(out_dir):
            if old not in keep:  # an earlier build's font, replaced by a new hash
                os.remove(os.path.join(out_dir, old))
        # A Reserved Font Name is declared in the copyright lines above the license text.
        facts["licenseCopyright"] = ofl.split("This Font Software is licensed under")[0].strip()
        catalog["fonts"].append({"id": font_id, "category": category, **facts, "files": files, "nameFile": name_file, "firstLook": first, "licenseFile": f"catalog/{font_id}/OFL.txt"})

    text = json.dumps(catalog, ensure_ascii=False, indent=2) + "\n"
    write_if_changed(os.path.join(root, OUT_CATALOG), text.encode("utf-8"))

    # The notices list the catalog fonts from the same data, so the two cannot drift apart.
    notices_path = os.path.join(root, "THIRD-PARTY-NOTICES.md")
    notices = open(notices_path, encoding="utf-8").read()
    start, end = "<!-- catalog fonts: written by scripts/build-catalog.py -->", "<!-- end of catalog fonts -->"
    if notices.count(start) != 1 or notices.count(end) != 1:
        sys.exit("THIRD-PARTY-NOTICES.md: catalog font markers missing")
    rows = [f"| {f['family']} | {f['version']} | SIL Open Font License 1.1 | [google/fonts](https://github.com/google/fonts/tree/{commit}/ofl/{f['files']['upright']['source'].split('/')[1]}) | `app/public/catalog/{f['id']}/`, license text in `OFL.txt` there |" for f in catalog["fonts"]]
    table = "\n".join(["| Font | Version | License | Source | Where |", "|---|---|---|---|---|", *rows])
    head, rest = notices.split(start)
    updated = head + start + "\n" + table + "\n" + end + rest.split(end, 1)[1]
    write_if_changed(notices_path, updated.encode("utf-8"))
    total = sum(f["bytes"] for font in catalog["fonts"] for f in font["files"].values())
    print(f"{len(catalog['fonts'])} fonts, {total / 1048576:.1f} MB, google/fonts {commit[:12]}")


if __name__ == "__main__":
    main()
