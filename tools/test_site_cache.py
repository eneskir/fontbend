"""Local references checked before deployment."""

import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

from check_site_cache import local_refs


class LocalRefsTest(unittest.TestCase):
    def refs(self, url, text):
        with TemporaryDirectory() as folder:
            page = Path(folder) / Path(url).name
            page.write_text(text, encoding="utf-8")
            return local_refs(url, page)

    def test_relative_html(self):
        html = '<a href="../help/">Help</a><img src="sample.png?v=2#top">'
        self.assertEqual(self.refs("/about/index.html", html), ["/help/", "/about/sample.png"])

    def test_stylesheet(self):
        css = 'a { mask: url(../icon.svg) } b { background: url("/paper.png") }'
        self.assertEqual(self.refs("/assets/app.css", css), ["/icon.svg", "/paper.png"])

    def test_manifest(self):
        manifest = '{"icons":[{"src":"icon.png?v=2"}]}'
        self.assertEqual(self.refs("/app/manifest.webmanifest", manifest), ["/app/icon.png"])

    def test_external_and_inline(self):
        html = '<a href="#here"></a><img src="//example.org/a"><img src="https://example.org/b">'
        self.assertEqual(self.refs("/index.html", html), [])
        self.assertEqual(self.refs("/app.css", "a { mask: url(data:image/png;base64,AAAA) }"), [])


if __name__ == "__main__":
    unittest.main()
