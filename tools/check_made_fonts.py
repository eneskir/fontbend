"""Runs the font files Fontbend makes through OpenType Sanitizer (OTS), the checker browsers load
web fonts with. A file OTS rejects does not load in a browser; a warning marks a table that
breaks the OpenType rules, which other programs may read wrongly, so it fails too.

Needs opentype-sanitizer from tools/requirements-ots.txt.
Usage: python3 tools/check_made_fonts.py
"""
import os
import pathlib
import shutil
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor

import ots

ROOT = pathlib.Path(__file__).resolve().parent.parent


def main() -> int:
    out = pathlib.Path(tempfile.mkdtemp(prefix="fontbend-made-"))
    try:
        npx = shutil.which("npx") or "npx"
        # One process for each real core, which counts as two: with more, the largest font runs out of its test's time.
        parts = max(1, min(3, (os.cpu_count() or 1) // 2))

        def make(part: int) -> int:
            env = {**os.environ, "MADE_FONTS_DIR": str(out), "MADE_FONTS_PART": f"{part}/{parts}"}
            return subprocess.run([npx, "vitest", "run", "app/src/core/madeFonts.test.ts"], cwd=ROOT, env=env).returncode

        with ThreadPoolExecutor(parts) as pool:
            failed = any(list(pool.map(make, range(parts))))
        if failed:
            print("Making the fonts failed.")
            return 1
        files = sorted([*out.glob("*.ttf"), *out.glob("*.otf")])
        if not {".ttf", ".otf"} <= {f.suffix for f in files}:
            print("TTF or OTF files are missing, so nothing was checked.")
            return 1
        findings = []
        for path in files:
            result = ots.sanitize(str(path), os.devnull, capture_output=True)
            # OTS reports warnings and errors on stderr; stdout only says the file passed.
            said = result.stderr.decode("utf-8", "replace").strip()
            if result.returncode != 0 or said:
                findings.append(f"{path.name}: {said or f'exit {result.returncode}'}")
        for line in findings:
            print(line)
        print(f"{len(files)} made fonts checked by OTS, {len(findings)} with findings.")
        return 1 if findings else 0
    finally:
        shutil.rmtree(out, ignore_errors=True)


if __name__ == "__main__":
    sys.exit(main())
