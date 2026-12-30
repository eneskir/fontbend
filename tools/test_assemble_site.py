"""Check site assembly before deployment."""

import subprocess
import sys
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory


class AssembleSiteTest(unittest.TestCase):
    def setUp(self):
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        self.script = self.root / "tools" / "assemble_site.py"
        self.script.parent.mkdir()
        self.script.write_bytes(Path(__file__).with_name(self.script.name).read_bytes())
        self.out = self.root / "out"
        for name in ("dist", "site"):
            layer = self.root / name
            layer.mkdir()
            (layer / "_headers").write_text(name + "\n", encoding="utf-8")

    def assemble(self):
        return subprocess.run([sys.executable, self.script, self.out], capture_output=True, text=True)

    def check_conflict(self, file, folder):
        (self.root / file / "about").touch()
        page = self.root / folder / "about" / "en" / "index.html"
        page.parent.mkdir(parents=True)
        page.touch()
        result = self.assemble()
        self.assertEqual(result.returncode, 1)
        self.assertIn("about", result.stdout)
        self.assertFalse(self.out.exists())

    def test_dist_file_blocks_site_folder(self):
        self.check_conflict("dist", "site")

    def test_site_file_blocks_dist_folder(self):
        self.check_conflict("site", "dist")

    def test_output_is_a_file(self):
        self.out.touch()
        result = self.assemble()
        self.assertEqual(result.returncode, 2)
        self.assertTrue(self.out.is_file())

    def test_shared_folder(self):
        for name in ("dist", "site"):
            folder = self.root / name / "assets"
            folder.mkdir()
            (folder / name).write_bytes(name.encode())
        self.assertEqual(self.assemble().returncode, 0)
        for name in ("dist", "site"):
            self.assertEqual((self.out / "assets" / name).read_bytes(), name.encode())
        self.assertEqual((self.out / "_headers").read_text(), "dist\n\nsite\n")


if __name__ == "__main__":
    unittest.main()
