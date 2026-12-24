"""Puts the library's fonts (app/src/library.json) into the site: over 150 MB that stay out of this repository.

Each file comes from google/fonts at the commit library.json names, over git, and is used only if its SHA-256 is
the one recorded there. It goes to <out folder>/catalog/<id>/<id>[-italic].<first 8 of its SHA-256>.ttf, beside its
own OFL.txt, where the app looks for it (app/src/core/library.ts).

Usage: python3 tools/fetch_library.py <out folder> [google/fonts checkout to copy from instead]
Exit code: 0 every font in place, 1 a file missing or changed, 2 the fonts could not be fetched.
"""

import hashlib
import json
import re
import subprocess
import sys
import tempfile
from pathlib import Path

REPOSITORY = "https://github.com/google/fonts.git"


def fetch(commit: str, folders: list[str], into: Path) -> None:
    """The library's folders of google/fonts at that commit, and nothing else of its several gigabytes."""
    def git(*args: str, **kwargs) -> None:
        subprocess.run(["git", "-C", str(into), *args], check=True, **kwargs)

    git("init", "--quiet")
    git("remote", "add", "origin", REPOSITORY)
    patterns = "".join(f"/{folder}/{kind}\n" for folder in folders for kind in ("*.ttf", "OFL.txt"))
    git("sparse-checkout", "set", "--no-cone", "--stdin", input=patterns.encode())
    git("fetch", "--quiet", "--depth=1", "--filter=blob:none", "origin", commit)
    git("checkout", "--quiet", "FETCH_HEAD")


def main() -> int:
    if len(sys.argv) not in (2, 3):
        print(__doc__)
        return 2
    out = Path(sys.argv[1]) / "catalog"
    root = Path(__file__).resolve().parent.parent
    library = json.loads((root / "app" / "src" / "library.json").read_text(encoding="utf-8"))
    commit, fonts = library["source"]["commit"], library["fonts"]
    if not fonts or not re.fullmatch(r"[0-9a-f]{40}", commit):
        print("ERROR: library.json has no fonts or no commit")
        return 2

    with tempfile.TemporaryDirectory() as folder:
        checkout = Path(sys.argv[2]) if len(sys.argv) == 3 else Path(folder)
        if len(sys.argv) == 2:
            try:
                fetch(commit, sorted({f["files"][0][0].rsplit("/", 1)[0] for f in fonts}), checkout)
            except (subprocess.CalledProcessError, OSError) as exc:
                print(f"ERROR: could not fetch google/fonts ({exc})")
                return 2
        wrong, count, size = [], 0, 0
        for font in fonts:
            target = out / font["id"]
            target.mkdir(parents=True, exist_ok=True)
            license_file = checkout / font["files"][0][0].rsplit("/", 1)[0] / "OFL.txt"
            if not license_file.is_file():
                wrong.append(str(license_file))
                continue
            (target / "OFL.txt").write_bytes(license_file.read_bytes().replace(b"\r\n", b"\n"))
            for (source, _, sha), style in zip(font["files"], ("", "-italic")):
                path = checkout / source
                data = path.read_bytes() if path.is_file() else b""
                if hashlib.sha256(data).hexdigest() != sha.replace("-", ""):
                    wrong.append(source)
                    continue
                (target / f"{font['id']}{style}.{sha[:8]}.ttf").write_bytes(data)
                count, size = count + 1, size + len(data)
    for source in wrong:
        print(f"FOUND {source} is missing or not the file library.json records")
    print(f"library fonts: {len(fonts)}, files: {count}, {size / 1048576:.0f} MB in {out}")
    return 1 if wrong else 0


if __name__ == "__main__":
    sys.exit(main())
