"""Draws the start screen's words into app/src/start/<language>.json: Change, Ask, Draw, Write, Find and Open, each set in
what it does.

Change runs from Thin to Black, Ask is typed with the cursor after it, Draw shows its points, Write is handwritten, Find
frames each letter as a picture's letters are framed, and Open is as wide as its font goes. The letters come from the catalog's own fonts, as outlines in thousandths of an em.
Run it after a change to WORDS here: python3 scripts/build-start.py
"""
import json
from math import hypot, inf
from pathlib import Path

from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.qu2cu import quadratic_to_curves
from fontTools.ttLib import TTFont

ROOT = Path(__file__).resolve().parent.parent
CATALOG, OUT = ROOT / "app" / "public" / "catalog", ROOT / "app" / "src" / "start"

# The word for each task: change, ask, draw, write, find, open.
WORDS = {
    "en": ("Change", "Ask", "Draw", "Write", "Find", "Open"),
    "tr": ("Değiştir", "Söyle", "Çiz", "Yaz", "Bul", "Aç"),
    "id": ("Ubah", "Minta", "Gambar", "Tulis", "Cari", "Buka"),
    "de": ("Ändern", "Fragen", "Zeichnen", "Schreiben", "Finden", "Öffnen"),
    "es": ("Cambiar", "Pedir", "Dibujar", "Escribir", "Buscar", "Abrir"),
    "fr": ("Modifier", "Demander", "Dessiner", "Écrire", "Trouver", "Ouvrir"),
    "it": ("Cambia", "Chiedi", "Disegna", "Scrivi", "Trova", "Apri"),
    "pt": ("Mudar", "Pedir", "Desenhar", "Escrever", "Achar", "Abrir"),
    "ru": ("Изменить", "Попросить", "Рисовать", "Написать", "Найти", "Открыть"),
}
# Fraunces and Bricolage Grotesque have no Cyrillic.
DRAW, FIND = ("fraunces", {"wght": 600, "opsz": 144, "SOFT": 0, "WONK": 0}), ("bricolage-grotesque", {"wght": 800, "wdth": 75, "opsz": 96})
DRAW_CYRILLIC, FIND_CYRILLIC = ("playfair", {"wght": 700, "opsz": 40}), ("roboto-flex", {"wght": 800, "wdth": 40, "opsz": 100})
OPEN = ("roboto-flex", {"wght": 560, "wdth": 151, "opsz": 144})
# Caveat is small for its em, so it is set larger to stand as tall as the others.
ASK, WRITE, WRITE_SIZE = ("jetbrains-mono", {"wght": 500}), ("caveat", {"wght": 700}), 1.12
CURSOR, CURSOR_GAP = 360, 30
# Pairs moved closer by eye, as the fonts are read letter by letter here.
CLOSER = {"Tr": 45, "Fi": 0}
# A piece shorter than SHORT belongs to a corner; what bends less than NEAR there is too small to see at the word's size.
DOT, FRAME, SHORT, NEAR = 13, 16, 44, 15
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


def off(p, a, b) -> float:
    """How far p is from the line through a and b."""
    return abs((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / (hypot(b[0] - a[0], b[1] - a[1]) or 1)


def plain(points: list, near: float) -> list:
    """The fewest of the points whose line stays as near to all of them."""
    far = [off(p, points[0], points[-1]) for p in points]
    i = max(range(len(points)), key=lambda j: far[j])
    return [points[0], points[-1]] if far[i] <= near else plain(points[:i + 1], near)[:-1] + plain(points[i:], near)


def crossing(a, b, c, d):
    """Where the line through a and b meets the one through c and d."""
    turn = (b[0] - a[0]) * (d[1] - c[1]) - (b[1] - a[1]) * (d[0] - c[0])
    t = ((c[0] - a[0]) * (d[1] - c[1]) - (c[1] - a[1]) * (d[0] - c[0])) / turn if turn else inf
    return a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])


def cornered(pieces: list, short: float, near: float) -> list:
    """The contour with each run of tiny pieces, the rounded end of a serif, drawn with straight lines and no more corners than show."""
    size = lambda q: hypot(q[-1][0] - q[0][0], q[-1][1] - q[0][1])
    # A curve as good as straight is a line.
    pieces = [(q[0], q[-1]) if len(q) == 4 and max(off(p, q[0], q[-1]) for p in q[1:3]) < near / 2 else tuple(q) for q in pieces]
    small = [size(q) < short for q in pieces]
    if all(small) or not any(small):
        return pieces
    turn = small.index(False)
    pieces, small = pieces[turn:] + pieces[:turn], small[turn:] + small[:turn]
    made, i = [], 0
    while i < len(pieces):
        if not small[i]:
            made.append(pieces[i])
            i += 1
            continue
        run = [pieces[i][0]]
        while i < len(pieces) and small[i]:
            run.append(pieces[i][-1])
            i += 1
        kept = plain(run, near)
        made.extend(zip(kept, kept[1:]))
    # Two corners that show as one: the lines beside them meet, or the longer keeps its end. A corner on a straight line goes.
    i = 0
    while i < len(made) and len(made) > 3:
        before, now, after = made[i - 1], made[i], made[(i + 1) % len(made)]
        if len(now) == 2 and size(now) < near and len(before) + len(after) < 8:
            at = now[0] if len(after) == 2 and (len(before) == 4 or size(before) > size(after)) else now[1]
            if len(before) == len(after) == 2:
                met = crossing(*before, *after)
                at = met if hypot(met[0] - at[0], met[1] - at[1]) < 2 * near else at
            made[i - 1], made[(i + 1) % len(made)] = (*before[:-1], at), (at, *after[1:])
        elif len(now) == len(after) == 2 and off(now[1], now[0], after[1]) < near / 4:
            made[(i + 1) % len(made)] = (now[0], after[1])
        else:
            i += 1
            continue
        made.pop(i)
        i = max(i - 1, 0)
    return made


def word(letters: list, space: int = 0, points: bool = False, frames: bool = False, size: float = 1, cursor: bool = False) -> dict:
    """The letters, each (character, font, place), in one line."""
    x, paths, extra = 0.0, [], {"arms": "", "off": "", "on": "", "frames": ""}
    for i, (char, name, at) in enumerate(letters):
        source = font(name)
        glyphs, glyph, k = source.getGlyphSet(location=at), source.getBestCmap()[ord(char)], size * 1000 / source["head"].unitsPerEm
        if not i:
            # The words stand on one edge: the ink of the first letter, or its frame.
            first = BoundsPen(glyphs)
            glyphs[glyph].draw(first)
            x = (FRAME if frames else 0) - first.bounds[0] * k
        x -= CLOSER.get("".join(c for c, *_ in letters[max(0, i - 1):i + 1]), 0)
        if not points:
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
                curves = cornered(curves, SHORT / k, NEAR / k)
                paths.append("M{} {}".format(*place(curves[0][0])))
                for piece in curves:
                    at_ = [place(p) for p in piece]
                    paths.append(("C" if len(at_) == 4 else "L") + " ".join(f"{px} {py}" for px, py in at_[1:]))
                    if len(at_) == 4:
                        extra["off"] += "".join(f"M{px - 9} {py}a9 9 0 1 0 18 0a9 9 0 1 0-18 0" for px, py in at_[1:3])
                        extra["arms"] += "".join(f"M{p[0]} {p[1]}L{q[0]} {q[1]}" for p, q in (at_[:2], at_[2:]))
                    extra["on"] += f"M{at_[-1][0] - DOT} {at_[-1][1] - DOT}h{2 * DOT}v{2 * DOT}h{-2 * DOT}z"
                paths.append("Z")
        x += glyphs[glyph].width * k + space
    if cursor:
        paths.append(f"M{round(x + CURSOR_GAP)} 60h{CURSOR}v-800h-{CURSOR}Z")
        x += CURSOR_GAP + CURSOR
    return {"w": round(x - space), "d": "".join(paths), **{key: value for key, value in extra.items() if value}}


def main() -> None:
    OUT.mkdir(exist_ok=True)
    for lang, (change, ask, draw, write, find, open_) in WORDS.items():
        cyrillic = lang == "ru"
        weight = lambda i: round(100 + 900 * i / (len(change) - 1))
        made = {
            "change": word([(c, "roboto-flex", {"wght": weight(i), "wdth": 100, "opsz": 144}) for i, c in enumerate(change)]),
            "ask": word([(c, *ASK) for c in ask], cursor=True),
            "draw": word([(c, *(DRAW_CYRILLIC if cyrillic else DRAW)) for c in draw], points=True),
            "write": word([(c, *WRITE) for c in write], size=WRITE_SIZE),
            "find": word([(c, *(FIND_CYRILLIC if cyrillic else FIND)) for c in find], space=14, frames=True),
            "open": word([(c, *OPEN) for c in open_]),
        }
        text = json.dumps(made, separators=(",", ":")) + "\n"
        (OUT / f"{lang}.json").write_text(text, encoding="utf-8", newline="\n")
        print(lang, {k: v["w"] for k, v in made.items()}, len(text))


if __name__ == "__main__":
    main()
