# Fontbend

English | [Türkçe](README.tr.md)

A free, open-source font maker that runs in your browser. Pick one of about 450 open fonts, shape it with sliders, see which languages it covers and download it with its license. The sliders move the font's weight, width and slant, add slab serifs or fold a serif font's serifs into its strokes, and round its corners.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/pictures/shape-en-dark.png">
  <img src=".github/pictures/shape-en-light.png" alt="The words Slow Sunday set in Fraunces, its Weight slider past the font's own limit">
</picture>

In the Draw view you change any letter point by point, or draw a whole alphabet from nothing, with a pen or a brush. Put a sketch or a photo of lettering under the letter, and a click on a letter in it traces it. Eight sliders can also make the whole alphabet for you.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/pictures/draw-en-dark.png">
  <img src=".github/pictures/draw-en-light.png" alt="The letter a open in the Draw view with its points">
</picture>

An effect can draw every letter as an outline, on a shadow or cut into slices, in one color or two. Letters can change shape as they repeat, so the two l of "all" differ the way they do in handwriting. A font whose letters are all as wide can join the signs of code, such as `->` and `!=`, and gets the frames and blocks a terminal draws with. A font without Cyrillic or Greek can get either one: the letters it lacks come from another catalog font, set to its height, weight and width.

It opens your own files too: TTF, OTF, WOFF and WOFF2 fonts, UFO and Glyphs sources, old PostScript Type 1 fonts, and zips with fonts in them. They never leave your computer. A font that comes in one weight gets a Weight slider too, from Thin to Black. The font check finds what goes wrong with a font in use, such as missing letters, no pair spacing or text that sits low in a button, and puts it right: missing accented letters are built from the font's own. It can also find the letter pairs that stand out in a font, such as an LW left too open, and close them up. Every font you download carries the instructions Windows uses to keep small text sharp.

Saw a word you like on a sign or in a logo? Give Fontbend the picture and type what it says. It finds the nearest among 333 of its fonts and moves their sliders to match.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/pictures/find-en-dark.png">
  <img src=".github/pictures/find-en-light.png" alt="A picture of the word Harbour and the fonts nearest to it, Oswald first">
</picture>

For a website, the download has the CSS and a test page beside the font. It can split the font by language: a page in English then loads 33 KB of Inter in place of 116 KB. While the font loads, the page shows a system font set to the same widths and heights, so the text does not jump.

A plotter, a laser or a cutting machine goes round a letter's edge and writes it hollow. For those the download has a single-line font too: each stroke is one line down its middle, as a TTF and an SVG font.

The same window gives a picture for a post (PNG or SVG) and a PDF that shows the font to a client or a printer: your words from 96 to 6 points, running text, the other weights and a table of the characters.

The interface is in English and Turkish. German, Spanish, French, Indonesian, Portuguese and Russian are machine translations no one has checked yet. Fixes through the [translation form](https://github.com/eneskir/fontbend/issues/new?template=2-translation.yml) are welcome.

Fontbend runs at [fontbend.com](https://fontbend.com) and is in the Microsoft Store for Windows.

[![Download from the Microsoft Store](https://get.microsoft.com/images/en-us%20dark.svg)](https://apps.microsoft.com/detail/9N2752TCCWL3?referrer=appbadge&mode=full)

## For AI agents and other tools

An AI or a script can make a font without opening the site. [fontbend.mjs](https://fontbend.com/fontbend.mjs) is one file for Node.js 22 or later, with nothing to install:

```sh
node fontbend.mjs new harbor.json --like narrow
node fontbend.mjs look harbor.json --letters Hag
node fontbend.mjs check harbor.json
node fontbend.mjs make harbor.json
```

`harbor.json` is the font's source. It starts from an alphabet set by eight numbers, or from an open font. The AI then draws its own letters over it, each as a few lines of text in the same file. `look` draws a picture of the font. `check` names what is off, in numbers. `make` writes the font and a Fontbend project. A person can open the project on fontbend.com, drag points and save it. `take` then brings those changes back into `harbor.json` and lists them.

`node fontbend.mjs help` explains every command and how letters are written. `node fontbend.mjs mcp <folder>` offers the same commands as tools of the Model Context Protocol.

fontbend.com also serves `/llms.txt` and `/catalog.json` at its root. Every build makes both from the repository's `app/src/catalog.json` and `app/src/library.json`, so they are not copies of them.

- `llms.txt`: what Fontbend is, what each of 20 fonts suits, its axes and a settings link to try it, then the ids of the others.
- `catalog.json`: every font with its axes, at `schemaVersion` 1. The version goes up when a field changes meaning or is removed.

| Field | What it holds |
|---|---|
| `source` | `repository` (`google/fonts`) and `commit`, the full hash of the commit the font files come from |
| `link` | the settings link format below |
| `fonts[].id` | the font's id in settings links |
| `fonts[].family`, `version`, `copyright` | strings from the font file |
| `fonts[].category` | `sans`, `serif`, `slab`, `display`, `mono` or `handwriting` |
| `fonts[].license` | `OFL-1.1`, for every font |
| `fonts[].glyphs` | the number of glyphs in the font |
| `fonts[].turkish` | always `true`: the list takes only fonts with every Turkish letter |
| `fonts[].source` | the font file's GitHub page at that commit (`https://github.com/google/fonts/blob/<commit>/<path>`) |
| `fonts[].axes[].tag`, `name` | the axis tag (`wght`) and its English name (`Weight`) |
| `fonts[].axes[].min`, `default`, `max` | the font's range for the axis, or Fontbend's range for an axis it adds |
| `fonts[].axes[].reach` | `{ "min", "max" }` numbers: how far Fontbend moves the axis, half its span past each end, or only to its ends on Serifs and Softness |
| `fonts[].axes[].addedByFontbend` | `true` on Weight, Width, Slant, Serifs (`SERF`) or Softness (`SOFT`) when the font lacks it and Fontbend adds it, absent otherwise |

A settings link is the app's address followed by `#v=1&f=<id>`, one `&<tag>=<value>` for each axis moved from its default, an optional `&opt=` with the letter options turned on (the font's own `ss01` to `ss20`, `cv01` to `cv99`, `zero`, `onum`, `tnum`, comma-separated), an optional `&mix=` with the letters taken from other catalog fonts (`<id>.<letters>`, comma-separated, as in `fraunces.ag,playfair.R`; a letter from a font no longer in the catalog stays the font's own), an optional `&fx=` with an effect drawn into every letter (`outline.<line>` or `inline.<line>`, 8 to 80, `stencil.<gap>`, 15 to 120, `shadow.<depth>.<gap>`, 20 to 150 and 8 to 50, or `glitch.<shift>.<slices>`, 10 to 150 and 1 to 10, lengths in thousandths of an em, as in `glitch.60.3`; two colors after them, the letter's and the effect's, each six hex digits or `text` for the color of the text, as in `shadow.70.0.text.e4572e`, and the gap may then be 0), an optional `&live=` with letters that change as they repeat (`hand.<amount>`, 10 to 100, or `font.<id>.<every>`, one letter in 2 to 10 from another catalog font, as in `font.fraunces.4`), an optional `&code=` with what a font for code needs (the joined signs as a number in hex, a bit for each in the order of `app/src/core/signs.ts`, or `-` for the font's own, then `.slash` or `.dot` for the zero and `.term` for a terminal's lines and marks, as in `7ffffffff.term`), an optional `&add=` with an alphabet the font lacks and the catalog font it comes from (`cyrillic.<id>` or `greek.<id>`, comma-separated, as in `cyrillic.literata,greek.inter`), an optional `&fill=1` with the letters the font lacks built from its own, an optional `&tf=1` with figures of one width made for a font that has none (one that has them takes `opt=tnum`), an optional `&mono=1` with every letter drawn as wide as the next, an optional `&lvl=1` with lines as tall on every system and capitals in their middle, then two required parts:

- `&sub=`: the characters kept, `all` (every glyph), `western` (what Windows-1252 draws) or `basic` (printable ASCII).
- `&out=`: the files, one or more of `ttf`, `woff2`, `otf`, `ufo` and `line` (single lines for plotters and lasers), comma-separated in any order.

A value outside an axis's reach is moved to its end, and a tag the font lacks is left out. The link opens the font at those settings and downloads nothing. `v=1` is the version of the link format, separate from `schemaVersion`. For example: `/#v=1&f=fraunces&wdth=90&wght=820&sub=all&out=ttf,woff2`.

## Run it locally

Fontbend needs Node.js 22.12 or later. From the repository's root, run `npm ci --ignore-scripts`, then `npm run dev` and open the address it prints. `npm test` runs the tests, and `npm run build` writes the app to `dist/`. The repository holds the files of 20 fonts; `python3 tools/fetch_library.py dist` brings the others (about 150 MB) from google/fonts into a build, and `npx vite preview` opens it.

## How it is made

Enes Kır designs Fontbend and approves every change. Claude Code writes the code.

## License

- Code: [MIT License](LICENSE).
- Fonts: each font keeps its own license, listed in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md). A font you make from an SIL Open Font License font stays under that license. Catalog fonts reserve no font names. When a font file you open reserves its name, Fontbend asks you for a new one.
- The Fontbend name and logo are not licensed under the MIT License. See [TRADEMARKS.md](TRADEMARKS.md).

## Contributing

Bug reports, translation fixes and ideas are welcome through the [issue forms](https://github.com/eneskir/fontbend/issues/new/choose). Pull requests from outside the project aren't accepted for now. See [CONTRIBUTING.md](CONTRIBUTING.md). To report a security problem, see [SECURITY.md](SECURITY.md).
