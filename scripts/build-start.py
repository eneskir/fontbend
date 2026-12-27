"""Draws the start screen's words into app/src/start/<language>.json: Change, Draw, Find and Open, each set in what it does.

Change runs from Thin to Black, Draw shows its points, Find frames each letter as a picture's letters are framed, and
Open is as wide as its font goes. The letters come from the catalog's own fonts, as outlines in thousandths of an em.
Run it after a change to WORDS here: python3 scripts/build-start.py
"""
import json
from math import hypot
from pathlib import Path

from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.qu2cu import quadratic_to_curves
from fontTools.ttLib import TTFont

ROOT = Path(__file__).resolve().parent.parent
CATALOG, OUT = ROOT / "app" / "public" / "catalog", ROOT / "app" / "src" / "start"

# The word for each task: change, draw, find, open.
WORDS = {
    "en": ("Change", "Draw", "Find", "Open"),
    "tr": ("Değiştir", "Çiz", "Bul", "Aç"),
    "id": ("Ubah", "Gambar", "Cari", "Buka"),
    "de": ("Ändern", "Zeichnen", "Finden", "Öffnen"),
    "es": ("Cambiar", "Dibujar", "Buscar", "Abrir"),
    "fr": ("Modifier", "Dessiner", "Trouver", "Ouvrir"),
    "it": ("Cambia", "Disegna", "Trova", "Apri"),
    "pt": ("Mudar", "Desenhar", "Achar", "Abrir"),
    "ru": ("Изменить", "Рисовать", "Найти", "Открыть"),
}
# Moonrind Sans is drawn with few points. It and Bricolage Grotesque have no Cyrillic.
DRAW, FIND = ("moonrind-sans", {}), ("bricolage-grotesque", {"wght": 800, "wdth": 75, "opsz": 96})
DRAW_CYRILLIC, FIND_CYRILLIC = ("geologica", {"wght": 500}), ("roboto-flex", {"wght": 800, "wdth": 40, "opsz": 100})
OPEN = ("roboto-flex", {"wght": 560, "wdth": 151, "opsz": 144})
# Pairs moved closer by eye, as the fonts are read letter by letter here.
CLOSER = {"Tr": 45, "Fi": 0}
DOT, FRAME = 13, 16
fonts: dict[str, TTFont] = {}


def font(name: str) -> TTFont:
    if name not in fonts:
        fonts[name] = TTFont(next((CATALOG / name).glob(f"{name}.*.ttf")))
    return fonts[name]


def contours(glyphs, glyph: str):
    """Each contour as lines (2 points) and cubic curves (4), as a hand would set them: a TrueType font cuts one curve
    into many, and those that run on into each other are joined again."""
    record = DecomposingRecordingPen(glyphs)
    glyphs[glyph].draw(record)
    made, run, last, start = [], [], (0, 0), (0, 0)
    way = lambda p, q: ((q[0] - p[0]) / (hypot(q[0] - p[0], q[1] - p[1]) or 1), (q[1] - p[1]) / (hypot(q[0] - p[0], q[1] - p[1]) or 1))

    def join() -> None:
        if run:
            made.extend(quadratic_to_curves([list(q) for q in run], max_err=2.5, all_cubic=True))
            run.clear()

    for op, args in record.value:
        if op == "moveTo":
            made, start, last = [], args[0], args[0]
        elif op == "lineTo" and args[0] != last:
            join()
            made.append((last, args[0]))
            last = args[0]
        elif op == "qCurveTo":
            if args[-1] is None:
                args = (*args[:-1], ((args[0][0] + args[-2][0]) / 2, (args[0][1] + args[-2][1]) / 2))
                start = last = args[-1]
            if run:
                (a, b), (c, d) = way(*run[-1][-2:]), way(last, args[0])
                if a * c + b * d < 0.985:
                    join()
            run.append((last, *args))
            last = args[-1]
        elif op in ("closePath", "endPath"):
            join()
            if last != start:
                made.append((last, start))
            yield made


def word(letters: list, space: int = 0, points: bool = False, frames: bool = False) -> dict:
    """The letters, each (character, font, place), in one line."""
    x, paths, extra = 0.0, [], {"arms": "", "off": "", "on": "", "frames": ""}
    for i, (char, name, at) in enumerate(letters):
        source = font(name)
        glyphs, glyph, k = source.getGlyphSet(location=at), source.getBestCmap()[ord(char)], 1000 / source["head"].unitsPerEm
        x -= CLOSER.get("".join(c for c, *_ in letters[max(0, i - 1):i + 1]), 0)
        pen = SVGPathPen(glyphs, lambda v: str(round(v)))
        glyphs[glyph].draw(TransformPen(pen, (k, 0, 0, -k, x, 0)))
        paths.append(pen.getCommands())
        place = lambda p: (round(p[0] * k + x), round(-p[1] * k))
        if frames:
            bounds = BoundsPen(glyphs)
            glyphs[glyph].draw(bounds)
            (a, d), (c, b) = place(bounds.bounds[:2]), place(bounds.bounds[2:])
            extra["frames"] += f"M{a - FRAME} {b - FRAME}H{c + FRAME}V{d + FRAME}H{a - FRAME}Z"
        if points:
            for curves in contours(glyphs, glyph):
                for piece in curves:
                    at_ = [place(p) for p in piece]
                    if len(at_) == 4:
                        extra["off"] += "".join(f"M{px - 9} {py}a9 9 0 1 0 18 0a9 9 0 1 0-18 0" for px, py in at_[1:3])
                        extra["arms"] += "".join(f"M{p[0]} {p[1]}L{q[0]} {q[1]}" for p, q in (at_[:2], at_[2:]))
                    extra["on"] += f"M{at_[-1][0] - DOT} {at_[-1][1] - DOT}h{2 * DOT}v{2 * DOT}h{-2 * DOT}z"
        x += glyphs[glyph].width * k + space
    return {"w": round(x - space), "d": "".join(paths), **{key: value for key, value in extra.items() if value}}


def main() -> None:
    OUT.mkdir(exist_ok=True)
    for lang, (change, draw, find, open_) in WORDS.items():
        cyrillic = lang == "ru"
        weight = lambda i: round(100 + 900 * i / (len(change) - 1))
        made = {
            "change": word([(c, "roboto-flex", {"wght": weight(i), "wdth": 100, "opsz": 144}) for i, c in enumerate(change)]),
            "draw": word([(c, *(DRAW_CYRILLIC if cyrillic else DRAW)) for c in draw], points=True),
            "find": word([(c, *(FIND_CYRILLIC if cyrillic else FIND)) for c in find], space=14, frames=True),
            "open": word([(c, *OPEN) for c in open_]),
        }
        text = json.dumps(made, separators=(",", ":")) + "\n"
        (OUT / f"{lang}.json").write_text(text, encoding="utf-8", newline="\n")
        print(lang, {k: v["w"] for k, v in made.items()}, len(text))


if __name__ == "__main__":
    main()
