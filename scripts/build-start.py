"""Draws the start screen's words into app/src/start/<language>.json: Change, Draw, Find and Open, each set in what it does.

Change runs from Thin to Black, Draw shows its points, Find frames each letter as a picture's letters are framed, and
Open is as wide as its font goes. The letters come from the catalog's own fonts, as outlines in thousandths of an em.
Run it after a change to WORDS here: python3 scripts/build-start.py
"""
import json
from pathlib import Path

from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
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
    "pt": ("Mudar", "Desenhar", "Achar", "Abrir"),
    "ru": ("Изменить", "Рисовать", "Найти", "Открыть"),
}
# Fraunces and Bricolage Grotesque have no Cyrillic.
DRAW, FIND = ("fraunces", {"wght": 600, "opsz": 144, "SOFT": 0, "WONK": 0}), ("bricolage-grotesque", {"wght": 800, "wdth": 75, "opsz": 96})
DRAW_CYRILLIC, FIND_CYRILLIC = ("playfair", {"wght": 700, "opsz": 40}), ("roboto-flex", {"wght": 800, "wdth": 40, "opsz": 100})
OPEN = ("roboto-flex", {"wght": 560, "wdth": 151, "opsz": 144})
# Pairs moved closer by eye, as the fonts are read letter by letter here.
CLOSER = {"Tr": 45, "Fi": 0}
DOT, FRAME = 13, 16
fonts: dict[str, TTFont] = {}


def font(name: str) -> TTFont:
    if name not in fonts:
        fonts[name] = TTFont(next((CATALOG / name).glob(f"{name}.*.ttf")))
    return fonts[name]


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
            record, last = DecomposingRecordingPen(glyphs), (0, 0)
            glyphs[glyph].draw(record)
            for op, args in record.value:
                at_ = [place(p) for p in args if p]
                if not at_:
                    continue
                if op == "qCurveTo":
                    for px, py in at_[:-1]:
                        extra["off"] += f"M{px - 9} {py}a9 9 0 1 0 18 0a9 9 0 1 0-18 0"
                    extra["arms"] += "".join(f"M{p[0]} {p[1]}L{q[0]} {q[1]}" for p, q in ((last, at_[0]), (at_[-2], at_[-1])))
                last = at_[-1]
                extra["on"] += f"M{last[0] - DOT} {last[1] - DOT}h{2 * DOT}v{2 * DOT}h{-2 * DOT}z"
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
