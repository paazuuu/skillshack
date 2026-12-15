"""Offline tests for fetch_bilibili.py (no network). Run: python3 -m unittest discover -s skills/video-thinking/bili-digest/scripts/tests"""
import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import fetch_bilibili as fb  # noqa: E402


class ParseRef(unittest.TestCase):
    def test_bv_url_with_page(self):
        r = fb.parse_ref("https://www.bilibili.com/video/BV1GJ411x7h7/?p=3&spm=x")
        self.assertEqual((r.bvid, r.page, r.key), ("BV1GJ411x7h7", 3, "BV1GJ411x7h7-p3"))

    def test_bare_bv(self):
        self.assertEqual(fb.parse_ref("BV1GJ411x7h7").key, "BV1GJ411x7h7")

    def test_av(self):
        r = fb.parse_ref("https://www.bilibili.com/video/av170001")
        self.assertEqual((r.aid, r.key), (170001, "av170001"))

    def test_bad(self):
        with self.assertRaises(ValueError):
            fb.parse_ref("https://example.com/watch")


class Wbi(unittest.TestCase):
    # Test vector published in bilibili-API-collect's WBI documentation.
    IMG, SUB = "7cd084941338484aae1ad9425b84077c", "4932caff0ff746eab6f01bf08b70ac45"

    def test_mixin_key(self):
        self.assertEqual(fb.mixin_key(self.IMG, self.SUB), "ea1db124af3c7062474693fa704f4ff8")

    def test_sign(self):
        s = fb.wbi_sign({"foo": "114", "bar": "514", "zab": 1919810}, self.IMG, self.SUB, now=1702204169)
        self.assertEqual(s["w_rid"], "8f6f2b5b3d485fe1886cec6a0be8c5d4")


class Transcripts(unittest.TestCase):
    def _write(self, name, text):
        d = Path(tempfile.mkdtemp())
        p = d / name
        p.write_text(text, encoding="utf-8")
        return p

    def test_srt(self):
        p = self._write("a.srt", "1\n00:00:01,500 --> 00:00:03,000\n你好\n\n2\n00:01:05,000 --> 00:01:06,000\n<i>世界</i>\n")
        self.assertEqual(fb.cues_from_text(p), [(1.5, "你好"), (65.0, "世界")])

    def test_vtt(self):
        p = self._write("a.vtt", "WEBVTT\n\n00:02.000 --> 00:03.000\nhello\n")
        self.assertEqual(fb.cues_from_text(p), [(2.0, "hello")])

    def test_bili_json(self):
        p = self._write("a.json", json.dumps({"body": [{"from": 3.2, "to": 4, "content": "观点一"}]}))
        self.assertEqual(fb.cues_from_text(p), [(3.2, "观点一")])

    def test_render(self):
        out = fb.render_transcript({"title": "T", "url": "u"}, [(3725, "x")], "file:a")
        self.assertIn("[1:02:05] x", out)


if __name__ == "__main__":
    unittest.main()
