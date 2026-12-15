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


class Cookies(unittest.TestCase):
    def setUp(self):
        fb.JAR.clear()
        fb.COOKIE_ARGS.clear()

    def test_cookie_file(self):
        d = Path(tempfile.mkdtemp())
        p = d / "cookies.txt"
        p.write_text("# Netscape HTTP Cookie File\n"
                     ".bilibili.com\tTRUE\t/\tTRUE\t2000000000\tSESSDATA\tabc\n"
                     ".example.com\tTRUE\t/\tFALSE\t2000000000\tother\tx\n")
        self.assertEqual(fb.load_cookie_file(p), 1)
        self.assertTrue(fb.has_cookie("SESSDATA"))
        self.assertFalse(fb.has_cookie("other"))
        self.assertEqual(fb.COOKIE_ARGS, ["--cookies", str(p)])

    def test_add_cookie_sent(self):
        fb.add_cookie("buvid3", "XYZ")
        import urllib.request
        req = urllib.request.Request("https://api.bilibili.com/x/web-interface/nav")
        fb.JAR.add_cookie_header(req)
        self.assertIn("buvid3=XYZ", req.get_header("Cookie"))


class YtdlpSubtitles(unittest.TestCase):
    """Uses a fake yt-dlp that writes the files the real one writes for bilibili."""

    def test_prefers_ai_zh_and_skips_danmaku(self):
        d = Path(tempfile.mkdtemp())
        fake = d / "fake-yt-dlp"
        fake.write_text(
            "#!/usr/bin/env python3\n"
            "import sys, pathlib\n"
            "o = sys.argv[sys.argv.index('-o') + 1]\n"
            "base = pathlib.Path(o).parent\n"
            "(base / 'sub.danmaku.xml').write_text('<i></i>')\n"
            "(base / 'sub.en.srt').write_text('1\\n00:00:01,000 --> 00:00:02,000\\nhello\\n')\n"
            "(base / 'sub.ai-zh.srt').write_text('1\\n00:00:03,000 --> 00:00:04,000\\n你好\\n')\n"
        )
        fake.chmod(0o755)
        orig = fb.ytdlp_cmd
        fb.ytdlp_cmd = lambda: [str(fake)]
        try:
            cues, source = fb.ytdlp_subtitles("https://www.bilibili.com/video/BV1GJ411x7h7", "zh-CN")
        finally:
            fb.ytdlp_cmd = orig
        self.assertEqual(source, "yt-dlp:ai-zh")
        self.assertEqual(cues, [(3.0, "你好")])
