#!/usr/bin/env python3
"""Fetch a Bilibili video's metadata and transcript into a working folder.

Standard library only. Usage:

    python3 fetch_bilibili.py <url|BV...|av...|b23.tv link> [--out DIR]
        [--transcript-file FILE] [--asr] [--lang zh-CN]

Writes <out>/<id>/meta.json and <out>/<id>/transcript.md.

Transcript sources, tried in order:
  1. --transcript-file  (a .srt / .vtt / .txt / Bilibili subtitle .json you supply)
  2. Bilibili's own subtitles (CC or AI). AI subtitles usually need a login:
     set the BILI_SESSDATA environment variable to your SESSDATA cookie value.
  3. --asr: download audio with yt-dlp and transcribe with openai-whisper
     (both must already be installed; nothing is installed for you).

Exit codes: 0 transcript written; 2 bad input; 3 metadata saved but no
transcript (the caller should ask the user for one); 4 network/API failure.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass
from pathlib import Path

UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/124.0 Safari/537.36"
)
API = "https://api.bilibili.com"

# Published WBI mixin-key permutation (see bilibili-API-collect).
MIXIN_KEY_ENC_TAB = [
    46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35, 27, 43, 5, 49,
    33, 9, 42, 19, 29, 28, 14, 39, 12, 38, 41, 13, 37, 48, 7, 16, 24, 55, 40,
    61, 26, 17, 0, 1, 60, 51, 30, 4, 22, 25, 54, 21, 56, 59, 6, 63, 57, 62, 11,
    36, 20, 34, 44, 52,
]


class FetchError(Exception):
    pass


# ---------------------------------------------------------------- input ----

@dataclass
class VideoRef:
    bvid: str | None = None
    aid: int | None = None
    page: int = 1

    @property
    def key(self) -> str:
        base = self.bvid or f"av{self.aid}"
        return base if self.page == 1 else f"{base}-p{self.page}"


def parse_ref(text: str) -> VideoRef:
    """Parse a BV id, av id or bilibili.com URL (no network)."""
    text = text.strip()
    page = 1
    m = re.search(r"[?&]p=(\d+)", text)
    if m:
        page = max(1, int(m.group(1)))
    m = re.search(r"(BV[0-9A-Za-z]{10})", text)
    if m:
        return VideoRef(bvid=m.group(1), page=page)
    m = re.search(r"(?:^|/|\b)av(\d+)", text, re.IGNORECASE)
    if m:
        return VideoRef(aid=int(m.group(1)), page=page)
    raise ValueError(f"BV/av id が見つかりません: {text}")


def resolve_short_link(url: str) -> str:
    """Follow a b23.tv short link to its bilibili.com target."""
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=15) as resp:
        return resp.geturl()


# ------------------------------------------------------------------ http ---

def _headers() -> dict[str, str]:
    h = {"User-Agent": UA, "Referer": "https://www.bilibili.com/"}
    sess = os.environ.get("BILI_SESSDATA", "").strip()
    if sess:
        h["Cookie"] = f"SESSDATA={sess}"
    return h


def http_json(url: str) -> dict:
    req = urllib.request.Request(url, headers=_headers())
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            raw = resp.read().decode("utf-8", "replace")
    except urllib.error.URLError as e:
        raise FetchError(f"{url}: {e}") from e
    try:
        return json.loads(raw)
    except json.JSONDecodeError as e:
        snippet = re.sub(r"\s+", " ", raw[:200])
        raise FetchError(
            f"{url}: JSON ではない応答（地域/IP 制限やリスク制御の可能性）: {snippet}"
        ) from e


def api_data(path: str, params: dict) -> dict:
    url = f"{API}{path}?{urllib.parse.urlencode(params)}"
    body = http_json(url)
    if body.get("code") != 0:
        raise FetchError(f"{path}: code={body.get('code')} {body.get('message')}")
    return body.get("data") or {}


# ------------------------------------------------------------------- wbi ---

def mixin_key(img_key: str, sub_key: str) -> str:
    raw = img_key + sub_key
    return "".join(raw[i] for i in MIXIN_KEY_ENC_TAB)[:32]


def wbi_sign(params: dict, img_key: str, sub_key: str, now: int | None = None) -> dict:
    signed = dict(params)
    signed["wts"] = int(now if now is not None else time.time())
    signed = dict(sorted(signed.items()))
    signed = {k: "".join(c for c in str(v) if c not in "!'()*") for k, v in signed.items()}
    query = urllib.parse.urlencode(signed)
    signed["w_rid"] = hashlib.md5((query + mixin_key(img_key, sub_key)).encode()).hexdigest()
    return signed


def wbi_keys() -> tuple[str, str]:
    body = http_json(f"{API}/x/web-interface/nav")  # code -101 when logged out is fine
    img = body.get("data", {}).get("wbi_img", {})
    stem = lambda u: u.rsplit("/", 1)[-1].split(".")[0]  # noqa: E731
    if not img.get("img_url"):
        raise FetchError("WBI キーを取得できません")
    return stem(img["img_url"]), stem(img["sub_url"])


# ------------------------------------------------------------- subtitles ---

def fmt_ts(seconds: float) -> str:
    s = int(seconds)
    h, rem = divmod(s, 3600)
    m, sec = divmod(rem, 60)
    return f"{h}:{m:02d}:{sec:02d}" if h else f"{m:02d}:{sec:02d}"


def cues_from_bili_json(data: dict) -> list[tuple[float, str]]:
    return [(float(c.get("from", 0)), str(c.get("content", "")).strip()) for c in data.get("body", [])]


_TS = re.compile(r"(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})")


def _to_sec(m: re.Match) -> float:
    h, mi, s, ms = m.groups()
    return int(h or 0) * 3600 + int(mi) * 60 + int(s) + int(ms.ljust(3, "0")) / 1000


def cues_from_text(path: Path) -> list[tuple[float, str]]:
    """Parse .srt / .vtt / Bilibili .json / plain .txt into (start, text) cues."""
    raw = path.read_text(encoding="utf-8-sig", errors="replace")
    if path.suffix.lower() == ".json":
        return cues_from_bili_json(json.loads(raw))
    if path.suffix.lower() not in (".srt", ".vtt"):
        return [(0.0, line.strip()) for line in raw.splitlines() if line.strip()]
    cues: list[tuple[float, str]] = []
    for block in re.split(r"\n\s*\n", raw.replace("\r\n", "\n")):
        lines = [ln for ln in block.split("\n") if ln.strip()]
        idx = next((i for i, ln in enumerate(lines) if "-->" in ln), None)
        if idx is None:
            continue
        m = _TS.search(lines[idx])
        text = " ".join(re.sub(r"<[^>]+>", "", ln).strip() for ln in lines[idx + 1:])
        if m and text:
            cues.append((_to_sec(m), text))
    return cues


def fetch_bili_subtitles(bvid: str, aid: int, cid: int, lang: str) -> tuple[list, str] | None:
    params = {"bvid": bvid, "aid": aid, "cid": cid}
    data: dict = {}
    try:
        img, sub = wbi_keys()
        data = api_data("/x/player/wbi/v2", wbi_sign(params, img, sub))
    except FetchError as e:
        print(f"[warn] wbi/v2 失敗、v2 にフォールバック: {e}", file=sys.stderr)
        try:
            data = api_data("/x/player/v2", params)
        except FetchError as e2:
            print(f"[warn] v2 も失敗: {e2}", file=sys.stderr)
            return None
    subs = (data.get("subtitle") or {}).get("subtitles") or []
    subs = [s for s in subs if s.get("subtitle_url")]
    if not subs:
        return None
    subs.sort(key=lambda s: (s.get("lan") != lang, "ai-" in s.get("lan", "")))
    chosen = subs[0]
    url = chosen["subtitle_url"]
    if url.startswith("//"):
        url = "https:" + url
    return cues_from_bili_json(http_json(url)), f"bilibili:{chosen.get('lan')}"


def asr_transcribe(video_url: str, lang: str) -> list[tuple[float, str]] | None:
    if not shutil.which("yt-dlp"):
        print("[warn] --asr には yt-dlp が必要です", file=sys.stderr)
        return None
    try:
        import whisper  # type: ignore
    except ImportError:
        print("[warn] --asr には openai-whisper (pip) が必要です", file=sys.stderr)
        return None
    with tempfile.TemporaryDirectory() as tmp:
        out = Path(tmp) / "audio.%(ext)s"
        subprocess.run(
            ["yt-dlp", "-x", "--audio-format", "mp3", "-o", str(out), video_url],
            check=True,
        )
        audio = next(Path(tmp).glob("audio.*"))
        model = whisper.load_model(os.environ.get("WHISPER_MODEL", "small"))
        result = model.transcribe(str(audio), language=lang.split("-")[0])
    return [(seg["start"], seg["text"].strip()) for seg in result["segments"]]


# ---------------------------------------------------------------- output ---

def render_transcript(meta: dict, cues: list[tuple[float, str]], source: str) -> str:
    lines = [
        f"# Transcript: {meta['title']}",
        "",
        f"- source: {source}",
        f"- url: {meta['url']}",
        "",
    ]
    timed = any(t > 0 for t, _ in cues)
    for t, text in cues:
        lines.append(f"[{fmt_ts(t)}] {text}" if timed else text)
    return "\n".join(lines) + "\n"


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("video", help="URL / BV / av / b23.tv")
    ap.add_argument("--out", default="digests", help="出力ルート (default: digests)")
    ap.add_argument("--transcript-file", type=Path, help="手元の字幕/文字起こしファイル")
    ap.add_argument("--asr", action="store_true", help="字幕が無い場合 yt-dlp + whisper で文字起こし")
    ap.add_argument("--lang", default="zh-CN", help="優先字幕言語 (default: zh-CN)")
    ap.add_argument("--offline", action="store_true", help="Bilibili に接続しない（--transcript-file 必須）")
    args = ap.parse_args(argv)

    text = args.video
    if args.offline and not args.transcript_file:
        print("[error] --offline には --transcript-file が必要です", file=sys.stderr)
        return 3
    if "b23.tv" in text and not args.offline:
        try:
            text = resolve_short_link(text if text.startswith("http") else "https://" + text)
        except (urllib.error.URLError, OSError) as e:
            print(f"[error] 短縮URLを解決できません: {e}", file=sys.stderr)
            return 4
    try:
        ref = parse_ref(text)
    except ValueError as e:
        print(f"[error] {e}", file=sys.stderr)
        return 2

    folder = Path(args.out) / ref.key
    folder.mkdir(parents=True, exist_ok=True)

    meta: dict
    try:
        if args.offline:
            raise FetchError("offline mode")
        q = {"bvid": ref.bvid} if ref.bvid else {"aid": ref.aid}
        view = api_data("/x/web-interface/view", q)
        pages = view.get("pages") or [{"cid": view.get("cid"), "part": "", "duration": view.get("duration")}]
        page = pages[min(ref.page, len(pages)) - 1]
        try:
            tags = [t["tag_name"] for t in api_data("/x/tag/archive/tags", q) or []]
        except (FetchError, TypeError, KeyError):
            tags = []
        meta = {
            "bvid": view.get("bvid"),
            "aid": view.get("aid"),
            "cid": page.get("cid"),
            "page": ref.page,
            "part": page.get("part", ""),
            "title": view.get("title", ""),
            "desc": view.get("desc", ""),
            "owner": (view.get("owner") or {}).get("name", ""),
            "pubdate": view.get("pubdate"),
            "duration": page.get("duration") or view.get("duration"),
            "tags": tags,
            "url": f"https://www.bilibili.com/video/{view.get('bvid')}" + (f"?p={ref.page}" if ref.page > 1 else ""),
        }
    except FetchError as e:
        print(f"[error] メタデータ取得失敗: {e}", file=sys.stderr)
        if not args.transcript_file:
            return 4
        meta = {"bvid": ref.bvid, "aid": ref.aid, "page": ref.page, "title": ref.key,
                "url": text, "desc": "", "owner": "", "tags": [], "note": "metadata unavailable"}

    (folder / "meta.json").write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")

    cues, source = None, ""
    if args.transcript_file:
        cues, source = cues_from_text(args.transcript_file), f"file:{args.transcript_file.name}"
    elif meta.get("cid") and not args.offline:
        try:
            got = fetch_bili_subtitles(meta["bvid"], meta["aid"], meta["cid"], args.lang)
        except FetchError as e:
            print(f"[warn] 字幕取得失敗: {e}", file=sys.stderr)
            got = None
        if got:
            cues, source = got
    if not cues and args.asr and not args.offline:
        cues, source = asr_transcribe(meta["url"], args.lang), "asr:whisper"

    if not cues:
        print(
            f"[no-transcript] メタデータのみ保存: {folder}/meta.json\n"
            "字幕が取得できませんでした。次のいずれかで再実行してください:\n"
            "  - BILI_SESSDATA を設定（AI字幕はログインが必要なことが多い）\n"
            "  - --transcript-file <srt|vtt|json|txt>\n"
            "  - --asr（yt-dlp と openai-whisper が必要）",
            file=sys.stderr,
        )
        return 3

    (folder / "transcript.md").write_text(render_transcript(meta, cues, source), encoding="utf-8")
    print(json.dumps({"folder": str(folder), "title": meta["title"], "source": source, "cues": len(cues)}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
