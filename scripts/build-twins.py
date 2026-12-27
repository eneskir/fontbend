"""Finds, for every open font of the list, the font of Fontbend's own that looks most like it: what the Download window
offers someone who wants to sell the font they made (app/src/core/twins.ts). Writes app/src/twins.json.

Letters of both are drawn at one capital height, near the same weight, and laid over each other; the kind of font
counts as well.

Usage: python scripts/build-twins.py <catalog folder of a built site, with every font's file>
"""
import glob, json, os, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "app", "src")
LETTERS = "HOaegnorstRGMSbdkvy"
CAP, WIDE, TALL, BASE = 60, 128, 112, 78
# How far apart two kinds are, as a share of the ink that lies elsewhere.
# Diamond dots and round ends show at once where a plain sans was, so an equally close plain one goes first.
MARKED = {"chiselwood": 0.06, "soupladle-round": 0.04}
# Fonts drawn to stand in for an open one.
DRAWN = {"inter": "evenkeel-sans", "open-sans": "orchardgate-sans", "montserrat": "waterwheel-sans", "oswald": "stairwell-narrow", "jetbrains-mono": "toolshed-mono", "nunito": "soupladle-round", "playfair": "operabox",
         "literata": "bookbarrow", "hepta-slab": "grainstore-slab", "space-grotesk": "lampbracket-sans", "cormorant": "rosewindow", "exo-2": "pumphouse-square", "shantell-sans": "seedpacket-hand"}
KIN = {frozenset(p): v for p, v in ((("sans", "mono"), 0.2), (("serif", "slab"), 0.08), (("display", "handwriting"), 0.05), (("sans", "display"), 0.15), (("serif", "display"), 0.2), (("slab", "display"), 0.15))}


def read(name: str, key: str = "fonts") -> list:
    return json.load(open(os.path.join(SRC, name), encoding="utf-8"))[key]


def looks(path: str) -> tuple:
    """Each letter's soft ink and its width, at one capital height."""
    font = ImageFont.truetype(path, 200)
    axes = None
    try:
        axes = [min(max(400, a["minimum"]), a["maximum"]) if a["name"] in (b"Weight", "Weight") else a["default"] for a in font.get_variation_axes()]
    except OSError:
        pass
    at = lambda size: (f := ImageFont.truetype(path, size), axes and f.set_variation_by_axes(axes))[0]
    box = at(200).getbbox("H", anchor="ls")
    font = at(max(8, round(200 * CAP / max(1, -box[1]))))
    ink, wide = [], []
    for c in LETTERS:
        image = Image.new("L", (WIDE, TALL), 0)
        l, _, r, _ = font.getbbox(c, anchor="ls")
        ImageDraw.Draw(image).text((WIDE / 2 - (l + r) / 2, BASE), c, 255, font=font, anchor="ls")
        ink.append(np.asarray(image.filter(ImageFilter.GaussianBlur(1.6)), np.float32) / 255)
        wide.append(font.getlength(c) / CAP)
    return np.stack(ink), np.array(wide)


def main() -> None:
    folder = sys.argv[1]
    own = {f["id"]: f["category"] for f in read("own.json")}
    open_fonts = {f["id"]: f["category"] for f in [*read("catalog.json"), *read("library.json")] if f["id"] not in own}
    seen = {i: looks(max((p for p in glob.glob(os.path.join(folder, i, "*.ttf")) if "italic" not in os.path.basename(p).lower()), key=os.path.getsize)) for i in [*own, *open_fonts]}
    twins = {}
    for i, kind in open_fonts.items():
        ink, wide = seen[i]
        def off(o: str) -> float:
            a, w = seen[o]
            both = np.minimum(ink, a).sum((1, 2)) / np.maximum(np.maximum(ink, a).sum((1, 2)), 1)
            return 1 - both.mean() + 0.25 * np.abs(wide - w).mean() + (0 if kind == own[o] else KIN.get(frozenset((kind, own[o])), 0.3)) + MARKED.get(o, 0)
        ranked = sorted((off(o), o) for o in own)
        twins[i] = DRAWN.get(i, ranked[0][1])
        if "--show" in sys.argv:
            print(i, " ".join(f"{o}:{v:.2f}" for v, o in ranked[:3]))
    text = "{\n" + ",\n".join(f"{json.dumps(i)}:{json.dumps(t)}" for i, t in twins.items()) + "\n}\n"
    open(os.path.join(SRC, "twins.json"), "w", encoding="utf-8", newline="").write(text)


if __name__ == "__main__":
    main()
