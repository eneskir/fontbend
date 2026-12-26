"""Puts the command line's npm package together in dist-npm/, from `npm run build`.

    python tools/npm_package.py
    npm publish ./dist-npm
"""
import json
import re
import shutil
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "dist-npm"


def main() -> None:
    built = ROOT / "dist" / "fontbend.mjs"
    if not built.is_file():
        raise SystemExit("dist/fontbend.mjs is missing: run npm run build first")
    version = re.search(r'VERSION = "([^"]+)"', (ROOT / "app/src/cli/main.mjs").read_text(encoding="utf-8"))
    if not version or version[1] not in built.read_text(encoding="utf-8"):
        raise SystemExit("dist/fontbend.mjs is of another version: run npm run build again")
    origin = subprocess.run(["git", "-C", str(ROOT), "remote", "get-url", "origin"], capture_output=True, text=True, check=True).stdout.strip()
    OUT.mkdir(exist_ok=True)
    shutil.copy(built, OUT / "fontbend.mjs")
    shutil.copy(ROOT / "LICENSE", OUT / "LICENSE")
    shutil.copy(ROOT / "tools/npm/README.md", OUT / "README.md")
    package = {
        "name": "fontbend",
        "version": version[1],
        "description": "Make a font from a small text file, on the command line or as MCP tools for an AI",
        "keywords": ["font", "typeface", "type-design", "font-editor", "ttf", "cli", "mcp"],
        "homepage": "https://fontbend.com",
        "repository": {"type": "git", "url": f"git+{origin}"},
        "license": "MIT",
        "type": "module",
        "bin": {"fontbend": "fontbend.mjs"},
        "files": ["fontbend.mjs"],
        "engines": json.loads((ROOT / "package.json").read_text(encoding="utf-8"))["engines"],
    }
    (OUT / "package.json").write_text(json.dumps(package, indent=2) + "\n", encoding="utf-8", newline="\n")
    print(f"dist-npm: fontbend {version[1]}")


if __name__ == "__main__":
    main()
