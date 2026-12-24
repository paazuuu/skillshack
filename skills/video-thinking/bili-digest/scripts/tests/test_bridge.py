"""Offline tests for vtn_bridge.py (the vendored video-to-notes library) and the generic-site path."""
import json
import os
import sys
import tempfile
import types
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import fetch_bilibili as fb  # noqa: E402
import vtn_bridge as vb  # noqa: E402


def write(name: str, text: str) -> Path:
    p = Path(tempfile.mkdtemp()) / name
    p.write_text(text, encoding="utf-8")
    return p


class Vendored(unittest.TestCase):
    def test_vendor_importable(self):
        self.assertTrue(vb.available())


class TimedCaptions(unittest.TestCase):
    def test_json3_keeps_time(self):
        p = write("c.json3", json.dumps({"events": [
            {"tStartMs": 1500, "segs": [{"utf8": "Hello "}, {"utf8": "world"}]},
            {"tStartMs": 61000, "segs": [{"utf8": "again"}]},
            {"tStartMs": 62000, "segs": [{"utf8": "again"}]},
        ]}))
        self.assertEqual(vb.parse_caption(p), [(1.5, "Hello world"), (61.0, "again")])

    def test_ttml_begin(self):
        p = write("c.ttml", '<tt xmlns="http://www.w3.org/ns/ttml"><body><div>'
                  '<p begin="00:00:02.500" end="00:00:04.000">One <span>two</span></p>'
                  '<p begin="75.25s">Three</p></div></body></tt>')
        self.assertEqual(vb.parse_caption(p), [(2.5, "One two"), (75.25, "Three")])

    def test_srv3_ms(self):
        p = write("c.srv3", '<timedtext><body><p t="3000" d="900">Hi &amp; bye</p></body></timedtext>')
        self.assertEqual(vb.parse_caption(p), [(3.0, "Hi & bye")])

    def test_vtt_strips_tags(self):
        p = write("c.vtt", "WEBVTT\n\n00:00:05.000 --> 00:00:06.000\n<c>Post</c>-modifiers\n")
        self.assertEqual(vb.parse_caption(p), [(5.0, "Post-modifiers")])


class AsrProfile(unittest.TestCase):
    def test_manual_model_wins(self):
        with mock.patch.dict(os.environ, {"WHISPER_MODEL": "medium"}):
            self.assertEqual(vb.asr_profile()["model"], "medium")

    def test_auto_uses_hardware(self):
        with mock.patch.dict(os.environ, {"WHISPER_MODEL": "auto"}):
            prof = vb.asr_profile()
        self.assertIn(prof["backend"], ("faster-whisper", "mlx"))
        self.assertTrue(prof["model"])
        self.assertIn("machine", prof)


class GenericSite(unittest.TestCase):
    INFO = {
        "id": "dQw4w9WgXcQ", "extractor_key": "Youtube", "title": "Post-modifiers", "uploader": "Teacher",
        "duration": 120, "webpage_url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
        "subtitles": {}, "automatic_captions": {"en": [{"ext": "vtt", "url": "https://example.invalid/c.vtt"}]},
    }

    def test_youtube_captions_with_timestamps(self):
        class YDL:
            def __init__(self, opts):
                self.opts = opts

            def __enter__(self):
                return self

            def __exit__(self, *a):
                return False

            def extract_info(self, url, download=False):
                return GenericSite.INFO

            def sanitize_info(self, info):
                return info

        vtt = b"WEBVTT\n\n00:01:05.000 --> 00:01:07.000\nThe man standing there\n"
        out = Path(tempfile.mkdtemp())
        with mock.patch.dict(sys.modules, {"yt_dlp": types.SimpleNamespace(YoutubeDL=YDL)}), \
                mock.patch.object(vb.vtn_captions, "_fetch_url", return_value=vtt), \
                mock.patch.object(vb.vtn_runtime, "youtube_ydl_options", return_value={}):
            code = fb.main(["https://youtu.be/dQw4w9WgXcQ", "--out", str(out)])
        self.assertEqual(code, 0)
        folder = out / "youtube-dQw4w9WgXcQ"
        self.assertIn("[01:05] The man standing there", (folder / "transcript.md").read_text(encoding="utf-8"))
        self.assertEqual(json.loads((folder / "meta.json").read_text(encoding="utf-8"))["owner"], "Teacher")

    def test_no_captions_exit_3(self):
        info = {**self.INFO, "automatic_captions": {}}

        class YDL:
            def __init__(self, opts): pass
            def __enter__(self): return self
            def __exit__(self, *a): return False
            def extract_info(self, url, download=False): return info
            def sanitize_info(self, i): return i

        with mock.patch.dict(sys.modules, {"yt_dlp": types.SimpleNamespace(YoutubeDL=YDL)}), \
                mock.patch.object(vb.vtn_runtime, "youtube_ydl_options", return_value={}):
            self.assertEqual(fb.main(["https://www.youtube.com/watch?v=dQw4w9WgXcQ", "--out", tempfile.mkdtemp()]), 3)


if __name__ == "__main__":
    unittest.main()
