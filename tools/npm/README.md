# fontbend

Make a font from a small text file, then open it at [fontbend.com](https://fontbend.com) and change any letter by hand.

```sh
npx fontbend new harbor.json --like narrow
npx fontbend look harbor.json --letters Hag
npx fontbend check harbor.json
npx fontbend make harbor.json
```

`harbor.json` holds the font as text: an alphabet or an open font to start from, and the letters drawn over it.

- `look` draws a picture of the letters.
- `check` names what is off, in numbers.
- `make` writes the font (`.ttf`) and a project (`.fontbend`) that opens at fontbend.com.
- `take` brings back what a person changed there.

`npx fontbend help` explains every command and how letters are written.

## For AI agents

`npx fontbend mcp <folder>` offers the same commands as tools of the Model Context Protocol:

```json
{ "mcpServers": { "fontbend": { "command": "npx", "args": ["-y", "fontbend", "mcp", "."] } } }
```

It needs Node.js 22.12 or later. An open font that you start from is fetched from fontbend.com once and kept on your computer.

MIT License.
