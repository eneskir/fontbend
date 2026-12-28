# Fontbend

English | [Español](README.es.md) | [Français](README.fr.md) | [Português](README.pt.md) | [Deutsch](README.de.md) | [Italiano](README.it.md) | [Türkçe](README.tr.md) | [简体中文](README.zh.md) | [Русский](README.ru.md) | [Indonesia](README.id.md) | [日本語](README.ja.md) | [한국어](README.ko.md)

A free, open-source font maker in your browser. Change one of more than 500 open fonts with sliders and download it with its license.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/pictures/shape-en-dark.png">
  <img src=".github/pictures/shape-en-light.png" alt="The words Slow Sunday set in Fraunces, its Weight slider past the font's own limit">
</picture>

Or draw your own, point by point or with a brush. Click a letter in a photo and Fontbend traces it.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/pictures/draw-en-dark.png">
  <img src=".github/pictures/draw-en-light.png" alt="The letter a open in the Draw view with its points">
</picture>

Or let an AI do it. Connect Claude Code, Codex or another AI app on your computer and watch its changes on your page.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/pictures/connect-en-dark.png">
  <img src=".github/pictures/connect-en-light.png" alt="The Connect an AI window with the message to copy">
</picture>

Saw a word you like on a sign? Give Fontbend the picture and it finds the nearest fonts.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/pictures/find-en-dark.png">
  <img src=".github/pictures/find-en-light.png" alt="A picture of the word Harbour and the fonts nearest to it, Oswald first">
</picture>

- Sliders for weight, width, slant, serifs, softness and letter heights in every font, past the font's own limits
- Effects such as outline, stencil and shadow, in one or two colors
- Letters that change as they repeat, like handwriting
- Your handwriting as a font, from a sheet you print, fill in and photograph
- Cyrillic or Greek for a font without it, taken from another font and matched to it
- Opens TTF, OTF, WOFF, UFO, Glyphs and Type 1 files, which never leave your computer
- A font check that finds missing letters and uneven spacing and fixes them
- Downloads TTF, WOFF2, OTF, UFO and single-line fonts for plotters and lasers
- Says before the download whether you can sell the font, and offers the closest one you can
- CSS for websites, split by language: an English page loads 33 KB of Inter instead of 116 KB
- A picture or a PDF that shows the font

The site is in all the languages listed above. Apart from English and Turkish, they are machine translations no one has checked yet, and so are their READMEs. Fixes through the [translation form](../../issues/new?template=2-translation.yml) are welcome.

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

`harbor.json` holds the font as text: an alphabet or an open font to start from, and the letters drawn over it. `look` draws a picture, `check` names what is off and `make` writes the font and a project. A person can open the project on fontbend.com and change it, and `take` brings the changes back. `hand` turns photos of the printed handwriting sheet into letters.

To let an AI work on the font you have open on fontbend.com, press **Connect an AI** at the lower left, in Chrome, Edge or Brave. Copy the message it shows and paste it into Claude Code, Codex or another AI app on your computer. Its changes show on your page at once, and yours reach it.

`node fontbend.mjs help` explains every command and how letters are written. `node fontbend.mjs mcp <folder>` offers the same commands as tools of the Model Context Protocol. In an AI app, add it to the MCP settings with your own folders:

```json
{
  "mcpServers": {
    "fontbend": {
      "command": "node",
      "args": ["C:/Tools/fontbend.mjs", "mcp", "C:/My fonts"]
    }
  }
}
```

fontbend.com also serves `/llms.txt` and `/catalog.json` at its root. Every build makes both from the repository's `app/src/catalog.json`, `app/src/own.json` and `app/src/library.json`, so they are not copies of them.

- `llms.txt`: what Fontbend is, what each font in this repository suits, its axes and a settings link to try it, then the ids of the others.
- `catalog.json`: every font with its axes, at `schemaVersion` 1. The version goes up when a field changes meaning or is removed.

| Field | What it holds |
|---|---|
| `source` | `repository` (`google/fonts`) and `commit`, the full hash of the commit the font files come from |
| `link` | the settings link format below |
| `fonts[].id` | the font's id in settings links |
| `fonts[].family`, `version`, `copyright` | strings from the font file |
| `fonts[].category` | `sans`, `serif`, `slab`, `display`, `mono` or `handwriting` |
| `fonts[].license` | `OFL-1.1`, or `MIT-0` for the fonts made with Fontbend |
| `fonts[].glyphs` | the number of glyphs in the font |
| `fonts[].turkish` | always `true`: the list takes only fonts with every Turkish letter |
| `fonts[].source` | the font file's GitHub page at that commit (`https://github.com/google/fonts/blob/<commit>/<path>`), or the file on fontbend.com for a font made with Fontbend |
| `fonts[].axes[].tag`, `name` | the axis tag (`wght`) and its English name (`Weight`) |
| `fonts[].axes[].min`, `default`, `max` | the font's range for the axis, or Fontbend's range for an axis it adds |
| `fonts[].axes[].reach` | `{ "min", "max" }` numbers: how far Fontbend moves the axis, half its span past each end, or only to its ends on Serifs and Softness |
| `fonts[].axes[].addedByFontbend` | `true` on Weight, Width, Slant, Serifs (`SERF`) or Softness (`SOFT`) when the font lacks it and Fontbend adds it, absent otherwise |

A settings link is the app's address followed by `#v=1&f=<id>`, one `&<tag>=<value>` for each axis moved from its default, an optional `&opt=` with the letter options turned on (the font's own `ss01` to `ss20`, `cv01` to `cv99`, `zero`, `onum`, `tnum`, comma-separated), an optional `&mix=` with the letters taken from other catalog fonts (`<id>.<letters>`, comma-separated, as in `fraunces.ag,playfair.R`; a letter from a font no longer in the catalog stays the font's own), an optional `&fx=` with an effect drawn into every letter (`outline.<line>` or `inline.<line>`, 8 to 80, `stencil.<gap>`, 15 to 120, `shadow.<depth>.<gap>`, 20 to 150 and 8 to 50, or `glitch.<shift>.<slices>`, 10 to 150 and 1 to 10, lengths in thousandths of an em, as in `glitch.60.3`; two colors after them, the letter's and the effect's, each six hex digits or `text` for the color of the text, as in `shadow.70.0.text.e4572e`, and the gap may then be 0), an optional `&live=` with letters that change as they repeat (`hand.<amount>`, 10 to 100, or `font.<id>.<every>`, one letter in 2 to 10 from another catalog font, as in `font.fraunces.4`), an optional `&code=` with what a font for code needs (the joined signs as a number in hex, a bit for each in the order of `app/src/core/signs.ts`, or `-` for the font's own, then `.slash` or `.dot` for the zero and `.term` for a terminal's lines and marks, as in `7ffffffff.term`), an optional `&add=` with an alphabet the font lacks and the catalog font it comes from (`cyrillic.<id>` or `greek.<id>`, comma-separated, as in `cyrillic.literata,greek.inter`), an optional `&fill=1` with the letters the font lacks built from its own, an optional `&tf=1` with figures of one width made for a font that has none (one that has them takes `opt=tnum`), an optional `&mono=1` with every letter drawn as wide as the next, an optional `&lvl=1` with lines as tall on every system and capitals in their middle, then two required parts:

- `&sub=`: the characters kept, `all` (every glyph), `western` (what Windows-1252 draws) or `basic` (printable ASCII).
- `&out=`: the files, one or more of `ttf`, `woff2`, `otf`, `ufo` and `line` (single lines for plotters and lasers), comma-separated in any order.

A value outside an axis's reach is moved to its end, and a tag the font lacks is left out. The link opens the font at those settings and downloads nothing. `v=1` is the version of the link format, separate from `schemaVersion`. For example: `/#v=1&f=fraunces&wdth=90&wght=820&sub=all&out=ttf,woff2`.

## Run it locally

Fontbend needs Node.js 22.12 or later. From the repository's root, run `npm ci --ignore-scripts`, then `npm run dev` and open the address it prints. `npm test` runs the tests, and `npm run build` writes the app to `dist/`. The repository holds the files of the fonts made with Fontbend and of 20 others; `python3 tools/fetch_library.py dist` brings the rest (about 150 MB) from google/fonts into a build, and `npx vite preview` opens it.

## How it is made

Enes Kır designs Fontbend and approves every change. Claude Code writes the code.

## License

- Code: [MIT License](LICENSE).
- Fonts: each font keeps its own license, listed in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md). A font you draw from scratch is yours, and you can sell it. You can also sell the 78 fonts made with Fontbend ([fonts/](fonts/)), as they are or changed: they are under [MIT No Attribution](fonts/LICENSE). A font you make from an SIL Open Font License font, or that takes letters from one, stays under that license and can't be sold by itself. Catalog fonts reserve no font names. When a font file you open reserves its name, Fontbend asks you for a new one.
- The Fontbend name and logo are not licensed under the MIT License. See [TRADEMARKS.md](TRADEMARKS.md).

## Contributing

Bug reports, translation fixes and ideas are welcome through the [issue forms](https://github.com/eneskir/fontbend/issues/new/choose). Pull requests from outside the project aren't accepted for now. See [CONTRIBUTING.md](CONTRIBUTING.md). To report a security problem, see [SECURITY.md](SECURITY.md).
