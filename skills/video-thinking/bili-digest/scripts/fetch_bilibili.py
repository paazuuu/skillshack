#!/usr/bin/env python3
"""Fetch a video's metadata and timestamped transcript into a working folder.

Bilibili gets its own path (WBI-signed API, login cookies, AI subtitles). Any
other site yt-dlp supports (YouTube, TED, ...) goes through the vendored
KIRVO-REPORTING/video-to-notes library (vtn_bridge.py), which also picks the
Whisper model that suits this machine (MLX / CUDA / CPU) when WHISPER_MODEL is
"auto" (the default).

Usage:

    python3 fetch_bilibili.py <url|BV...|av...|b23.tv link> [--out DIR]
        [--cookies-from-browser chrome[:PROFILE]] [--cookies cookies.txt]
        [--transcript-file FILE] [--asr] [--lang zh-CN]
    python3 fetch_bilibili.py --check-login --cookies-from-browser chrome
    python3 fetch_bilibili.py https://www.youtube.com/watch?v=... --out DIR
    python3 fetch_bilibili.py --probe-asr     # this machine's Whisper recommendation

Writes <out>/<id>/meta.json and <out>/<id>/transcript.md.

Login: Bilibili's AI subtitles and its risk control need cookies. With
--cookies-from-browser the login of your own browser is reused (decrypted by
yt-dlp, which must be installed: `pip install yt-dlp`). --cookies takes a
Netscape cookies.txt instead; BILI_SESSDATA sets only the SESSDATA cookie.
Defaults can come from BILI_COOKIES_FROM_BROWSER / BILI_COOKIES / BILI_ASR=1.

Transcript sources, tried in order:
  1. --transcript-file  (a .srt / .vtt / .txt / Bilibili subtitle .json you supply)
  2. Bilibili's own subtitles via the player API (CC or AI)
  3. yt-dlp's subtitle download (if yt-dlp is installed)
  4. --asr: download the audio with yt-dlp and transcribe it locally with
     faster-whisper or openai-whisper (whichever is installed). The audio is
     deleted afterwards.

Exit codes: 0 transcript written; 2 bad input; 3 metadata saved but no
transcript (the caller should ask the user for one); 4 network/API failure.
"""

from __future__ import annotations

import argparse
import hashlib
import http.cookiejar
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

sys.path.insert(0, str(Path(__file__).resolve().parent))
import vtn_bridge  # noqa: E402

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
    local: str | None = None  # id for a file with no Bilibili URL

    @property
    def key(self) -> str:
        if self.local:
            return self.local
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


JAR = http.cookiejar.CookieJar()
OPENER = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(JAR))
COOKIE_ARGS: list[str] = []  # the same login, passed on to yt-dlp


def resolve_short_link(url: str) -> str:
    """Follow a b23.tv short link to its bilibili.com target."""
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with OPENER.open(req, timeout=15) as resp:
        return resp.geturl()


# --------------------------------------------------------------- cookies ---

def add_cookie(name: str, value: str, domain: str = ".bilibili.com") -> None:
    JAR.set_cookie(http.cookiejar.Cookie(
        0, name, value, None, False, domain, True, True, "/", True, True,
        None, False, None, None, {},
    ))


def has_cookie(name: str) -> bool:
    return any(c.name == name and "bilibili" in c.domain for c in JAR)


def load_browser_cookies(spec: str) -> int:
    """Copy bilibili cookies from a local browser profile ('chrome', 'firefox:Profile 1', ...)."""
    try:
        from yt_dlp.cookies import extract_cookies_from_browser  # type: ignore
    except ImportError as e:
        raise FetchError("ブラウザの Cookie を読むには yt-dlp が必要です: pip install yt-dlp") from e
    name, _, profile = spec.partition(":")
    try:
        jar = extract_cookies_from_browser(name.strip().lower(), profile.strip() or None)
    except Exception as e:  # yt-dlp raises various errors for locked/encrypted stores
        raise FetchError(f"{name} の Cookie を読めません: {e}") from e
    n = 0
    for c in jar:
        if "bilibili.com" in c.domain:
            JAR.set_cookie(c)
            n += 1
    COOKIE_ARGS[:] = ["--cookies-from-browser", spec]
    return n


def load_cookie_file(path: Path) -> int:
    mz = http.cookiejar.MozillaCookieJar(str(path))
    mz.load(ignore_discard=True, ignore_expires=True)
    n = 0
    for c in mz:
        if "bilibili.com" in c.domain:
            JAR.set_cookie(c)
            n += 1
    COOKIE_ARGS[:] = ["--cookies", str(path)]
    return n


def ensure_buvid() -> None:
    """Bilibili answers HTTP 412 to API calls without a buvid3 device cookie."""
    if has_cookie("buvid3"):
        return
    try:
        data = api_data("/x/frontend/finger/spi", {})
        if data.get("b_3"):
            add_cookie("buvid3", data["b_3"])
        if data.get("b_4"):
            add_cookie("buvid4", data["b_4"])
    except FetchError as e:
        print(f"[warn] buvid を取得できません: {e}", file=sys.stderr)


def login_status() -> dict:
    body = http_json(f"{API}/x/web-interface/nav")
    d = body.get("data") or {}
    return {"login": bool(d.get("isLogin")), "uname": d.get("uname", ""), "vip": bool((d.get("vip") or {}).get("status"))}


# ------------------------------------------------------------------ http ---

def _headers() -> dict[str, str]:
    return {"User-Agent": UA, "Referer": "https://www.bilibili.com/", "Origin": "https://www.bilibili.com"}


def http_json(url: str) -> dict:
    req = urllib.request.Request(url, headers=_headers())
    try:
        with OPENER.open(req, timeout=20) as resp:
            raw = resp.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        hint = "（リスク制御。--cookies-from-browser でログイン済みブラウザの Cookie を使うと通りやすくなります）" if e.code == 412 else ""
        raise FetchError(f"{url}: HTTP {e.code} {e.reason}{hint}") from e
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
    if data.get("need_login_subtitle"):
        print("[warn] この動画の字幕には Bilibili のログインが必要です"
              + ("（保存済みのログインは期限切れのようです）" if has_cookie("SESSDATA") else ""), file=sys.stderr)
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


def ytdlp_cmd() -> list[str] | None:
    try:  # this Python's own copy first: OS packages are often outdated
        import yt_dlp  # type: ignore  # noqa: F401
        return [sys.executable, "-m", "yt_dlp"]
    except ImportError:
        return ["yt-dlp"] if shutil.which("yt-dlp") else None


def ytdlp_info(video_url: str) -> dict | None:
    cmd = ytdlp_cmd()
    if not cmd:
        return None
    r = subprocess.run([*cmd, *COOKIE_ARGS, "--dump-single-json", "--no-warnings", video_url],
                       capture_output=True, text=True, timeout=120)
    if r.returncode != 0:
        print(f"[warn] yt-dlp 情報取得失敗: {' '.join(r.stderr.split())[-300:]}", file=sys.stderr)
        return None
    return json.loads(r.stdout)


SUB_PREF = ["ai-zh", "zh-Hans", "zh-CN", "zh", "zh-Hant", "ai-en", "en", "ja"]


def ytdlp_subtitles(video_url: str, lang: str) -> tuple[list, str] | None:
    cmd = ytdlp_cmd()
    if not cmd:
        return None
    with tempfile.TemporaryDirectory() as tmp:
        r = subprocess.run(
            [*cmd, *COOKIE_ARGS, "--skip-download", "--write-subs", "--write-auto-subs",
             "--sub-langs", "all,-danmaku", "--no-warnings", "-o", str(Path(tmp) / "sub.%(ext)s"), video_url],
            capture_output=True, text=True, timeout=180,
        )
        files = [f for f in Path(tmp).glob("sub.*") if f.suffix.lower() in (".srt", ".vtt", ".json", ".ass")]
        if not files:
            if r.returncode != 0:
                print(f"[warn] yt-dlp 字幕取得失敗: {' '.join(r.stderr.split())[-300:]}", file=sys.stderr)
            return None
        pref = [lang, *SUB_PREF]
        rank = lambda f: next((i for i, p in enumerate(pref) if f.name.split(".")[1] == p), len(pref))  # noqa: E731
        best = sorted((f for f in files if f.suffix.lower() != ".ass"), key=rank)
        if not best:
            return None
        cues = cues_from_text(best[0])
        return (cues, f"yt-dlp:{best[0].name.split('.')[1]}") if cues else None


MEDIA_EXT = {".mp4", ".mkv", ".webm", ".flv", ".mov", ".m4a", ".mp3", ".wav", ".aac", ".ogg", ".opus", ".flac", ".m4s"}


def transcribe_file(path: Path, lang: str) -> tuple[list, str] | None:
    """Transcribe a local audio/video file: the machine's profile (MLX / faster-whisper), else openai-whisper."""
    prof = vtn_bridge.asr_profile()
    if prof["backend"] == "mlx":
        cues = vtn_bridge.transcribe_mlx(path, prof["model"], lang)
        if cues:
            return cues, f"asr:mlx:{prof['model']}:{path.name}"
        prof = {**prof, "backend": "faster-whisper", "model": "small", "device": "auto", "compute_type": "auto"}
    try:
        from faster_whisper import WhisperModel  # type: ignore
        engine = "faster-whisper"
    except ImportError:
        try:
            import whisper  # type: ignore
            engine = "whisper"
        except ImportError:
            print("[error] 文字起こしには faster-whisper か openai-whisper が必要です: pip install faster-whisper", file=sys.stderr)
            return None
    model_name = prof["model"] if engine == "faster-whisper" else re.sub(r"^.*faster-whisper-", "", prof["model"])
    code = lang.split("-")[0] or None
    print(f"[info] 文字起こし中: {path.name}（{engine} / {model_name}。{prof.get('reason', '')}。長い動画は時間がかかります）", file=sys.stderr)
    try:
        if engine == "faster-whisper":
            device, compute = prof.get("device") or "auto", prof.get("compute_type") or "auto"
            try:
                model = WhisperModel(model_name, device=device, compute_type=compute)
            except Exception as e:  # e.g. CUDA libraries missing: fall back to CPU
                print(f"[warn] {device} で読み込めないため CPU で実行: {e}", file=sys.stderr)
                model = WhisperModel(model_name, device="cpu", compute_type="int8")
            segments, info = model.transcribe(str(path), language=code, vad_filter=True)
            cues = []
            for seg in segments:
                cues.append((seg.start, seg.text.strip()))
                if len(cues) % 50 == 0 and info.duration:
                    print(f"[info] 文字起こし {min(100, seg.end / info.duration * 100):.0f}%", file=sys.stderr)
        else:
            model = whisper.load_model(model_name)
            result = model.transcribe(str(path), language=code)
            cues = [(seg["start"], seg["text"].strip()) for seg in result["segments"]]
    except Exception as e:  # decoding errors, missing ffmpeg, ...
        print(f"[error] 文字起こしに失敗: {e}", file=sys.stderr)
        return None
    return cues, f"asr:{engine}:{model_name}:{path.name}"


def asr_transcribe(video_url: str, lang: str) -> tuple[list, str] | None:
    """Download audio only (with the same login) and transcribe it locally."""
    cmd = ytdlp_cmd()
    if not cmd:
        print("[warn] --asr には yt-dlp が必要です: pip install yt-dlp", file=sys.stderr)
        return None
    with tempfile.TemporaryDirectory() as tmp:
        print("[info] 音声をダウンロード中", file=sys.stderr)
        r = subprocess.run(
            [*cmd, *COOKIE_ARGS, *vtn_bridge.ytdlp_runtime_args(video_url), "-f", "ba[ext=m4a]/ba/b", "--no-warnings", "--no-playlist",
             "-o", str(Path(tmp) / "audio.%(ext)s"), video_url],
            capture_output=True, text=True, timeout=1800,
        )
        audio = next(iter(Path(tmp).glob("audio.*")), None)
        if r.returncode != 0 or not audio:
            print(f"[warn] 音声のダウンロード失敗: {' '.join(r.stderr.split())[-300:]}", file=sys.stderr)
            return None
        return transcribe_file(audio, lang)


# ---------------------------------------------------------------- output ---

def render_transcript(meta: dict, cues: list[tuple[float, str]], source: str) -> str:
    lines = [
        f"# Transcript: {meta['title']}",
        "",
        f"- source: {source}",
        f"- url: {meta['url']}",
        "",
    ]
    timed = any(t > 0 for t, _ in cues) or source.startswith("asr")
    for t, text in cues:
        lines.append(f"[{fmt_ts(t)}] {text}" if timed else text)
    return "\n".join(lines) + "\n"


def setup_login(args) -> None:
    sess = os.environ.get("BILI_SESSDATA", "").strip()
    if args.cookies_from_browser:
        n = load_browser_cookies(args.cookies_from_browser)
        print(f"[info] {args.cookies_from_browser} から bilibili の Cookie を {n} 件読み込み", file=sys.stderr)
    elif args.cookies:
        n = load_cookie_file(args.cookies)
        print(f"[info] {args.cookies} から bilibili の Cookie を {n} 件読み込み", file=sys.stderr)
    if sess and not has_cookie("SESSDATA"):
        add_cookie("SESSDATA", sess)
    ensure_buvid()


def build_meta(ref: VideoRef, text: str) -> dict:
    q = {"bvid": ref.bvid} if ref.bvid else {"aid": ref.aid}
    view = api_data("/x/web-interface/view", q)
    pages = view.get("pages") or [{"cid": view.get("cid"), "part": "", "duration": view.get("duration")}]
    page = pages[min(ref.page, len(pages)) - 1]
    try:
        tags = [t["tag_name"] for t in api_data("/x/tag/archive/tags", q) or []]
    except (FetchError, TypeError, KeyError):
        tags = []
    return {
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


def canonical_url(ref: VideoRef) -> str:
    base = f"https://www.bilibili.com/video/{ref.bvid or f'av{ref.aid}'}"
    return base + (f"?p={ref.page}" if ref.page > 1 else "")


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("video", nargs="?", help="URL / BV / av / b23.tv")
    ap.add_argument("--out", default="digests", help="出力ルート (default: digests)")
    ap.add_argument("--transcript-file", type=Path, help="手元の字幕/文字起こしファイル")
    ap.add_argument("--media-file", type=Path, help="手元の動画/音声ファイル（文字起こしする）")
    ap.add_argument("--id", help="URL がないときのフォルダ名（例: local-1）")
    ap.add_argument("--title", help="URL がないときのタイトル（元のファイル名など）")
    ap.add_argument("--cookies-from-browser", default=os.environ.get("BILI_COOKIES_FROM_BROWSER") or None,
                    metavar="BROWSER[:PROFILE]", help="ログイン済みブラウザの Cookie を使う (chrome, chromium, firefox, edge, brave ...)")
    ap.add_argument("--cookies", type=Path, default=os.environ.get("BILI_COOKIES") or None, help="Netscape 形式の cookies.txt")
    ap.add_argument("--asr", action="store_true", default=os.environ.get("BILI_ASR") == "1",
                    help="字幕が無い場合、音声をダウンロードして文字起こし")
    ap.add_argument("--lang", default="zh-CN", help="優先字幕言語 (default: zh-CN)")
    ap.add_argument("--offline", action="store_true", help="Bilibili に接続しない（--transcript-file 必須）")
    ap.add_argument("--check-login", action="store_true", help="ログイン状態だけを確認して JSON で出力")
    ap.add_argument("--probe-asr", action="store_true", help="この PC に合う文字起こしモデルを JSON で出力")
    args = ap.parse_args(argv)

    if args.probe_asr:
        print(json.dumps({"vendored": vtn_bridge.available(), **vtn_bridge.asr_profile()}, ensure_ascii=False))
        return 0

    if args.check_login:
        try:
            setup_login(args)
            status = login_status()
        except FetchError as e:
            print(json.dumps({"login": False, "error": str(e)}, ensure_ascii=False))
            return 4
        print(json.dumps(status, ensure_ascii=False))
        return 0
    text = args.video or ""
    local_file = args.transcript_file or args.media_file
    if args.offline and not local_file:
        print("[error] --offline には --transcript-file か --media-file が必要です", file=sys.stderr)
        return 3
    if (re.match(r"https?://", text) and not re.search(r"bilibili\.com|b23\.tv", text, re.IGNORECASE)
            and not args.offline and not local_file):
        return fetch_generic(args, text)
    if not args.video or not re.search(r"BV[0-9A-Za-z]{10}|av\d+|b23\.tv", args.video, re.IGNORECASE):
        if not local_file:
            print("[error] Bilibili の URL か、手元のファイルが必要です", file=sys.stderr)
            return 2
        args.offline = True  # nothing to fetch: just the local file
    if not args.offline:
        try:
            setup_login(args)
        except FetchError as e:
            print(f"[warn] ログイン情報を使えません: {e}", file=sys.stderr)
    if "b23.tv" in text and not args.offline:
        try:
            text = resolve_short_link(text if text.startswith("http") else "https://" + text)
        except (urllib.error.URLError, OSError) as e:
            print(f"[error] 短縮URLを解決できません: {e}", file=sys.stderr)
            return 4
    try:
        ref = parse_ref(text or "")
    except ValueError as e:
        if not local_file:
            print(f"[error] {e}", file=sys.stderr)
            return 2
        ref = VideoRef(local=re.sub(r"[^\w-]", "_", args.id or local_file.stem)[:40])

    folder = Path(args.out) / ref.key
    folder.mkdir(parents=True, exist_ok=True)
    url = "" if ref.local else canonical_url(ref)

    meta: dict | None = None
    if not args.offline:
        try:
            meta = build_meta(ref, text)
        except FetchError as e:
            print(f"[warn] API でメタデータ取得失敗: {e}", file=sys.stderr)
            info = ytdlp_info(url)
            if info:
                meta = {"bvid": ref.bvid, "aid": ref.aid, "page": ref.page, "title": info.get("title", ""),
                        "desc": info.get("description", ""), "owner": info.get("uploader", ""),
                        "duration": info.get("duration"), "tags": info.get("tags") or [], "url": url,
                        "note": "metadata via yt-dlp"}
    if meta is None:
        if not local_file and not ytdlp_cmd():
            print("[error] メタデータを取得できません。--cookies-from-browser を試すか、字幕ファイルを添付してください", file=sys.stderr)
            return 4
        meta = {"bvid": ref.bvid, "aid": ref.aid, "page": ref.page,
                "title": (args.title or local_file.stem) if (ref.local and local_file) else ref.key,
                "url": "" if ref.local else url, "desc": "", "owner": "", "tags": [],
                "note": "local file" if ref.local else "metadata unavailable"}

    (folder / "meta.json").write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")

    got = None
    if args.transcript_file:
        got = cues_from_text(args.transcript_file), f"file:{args.transcript_file.name}"
    elif args.media_file:
        got = transcribe_file(args.media_file, args.lang)
    elif not args.offline:
        if meta.get("cid"):
            try:
                got = fetch_bili_subtitles(meta["bvid"], meta["aid"], meta["cid"], args.lang)
            except FetchError as e:
                print(f"[warn] API で字幕取得失敗: {e}", file=sys.stderr)
        if not got:
            got = ytdlp_subtitles(url, args.lang)
        if not got and args.asr:
            got = asr_transcribe(url, args.lang)

    if not got or not got[0]:
        print(
            f"[no-transcript] メタデータのみ保存: {folder}/meta.json\n"
            "字幕が取得できませんでした。次のいずれかで再実行してください:\n"
            "  - --cookies-from-browser chrome（ログイン済みブラウザ。AI字幕はログインが必要なことが多い）\n"
            "  - --asr（音声から文字起こし。yt-dlp と faster-whisper が必要）\n"
            "  - --transcript-file <srt|vtt|json|txt>",
            file=sys.stderr,
        )
        return 3
    cues, source = got
    (folder / "transcript.md").write_text(render_transcript(meta, cues, source), encoding="utf-8")
    print(json.dumps({"folder": str(folder), "title": meta["title"], "source": source, "cues": len(cues),
                      "login": has_cookie("SESSDATA")}, ensure_ascii=False))
    return 0


def fetch_generic(args, url: str) -> int:
    """YouTube, TED and other yt-dlp sites: metadata and the best caption track, else --asr."""
    cookie_file = str(args.cookies) if args.cookies else None
    info = vtn_bridge.extract_info(url, args.cookies_from_browser, cookie_file)
    if not info:
        return 4
    meta = vtn_bridge.meta_from_info(info, url)
    folder = Path(args.out) / vtn_bridge.video_key(info)
    folder.mkdir(parents=True, exist_ok=True)
    (folder / "meta.json").write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")
    lang = args.lang if args.lang != "zh-CN" else ""  # Bilibili's default; let the track order decide
    got = vtn_bridge.caption_cues(info, lang)
    if not got and args.asr:
        if args.cookies_from_browser:
            COOKIE_ARGS[:] = ["--cookies-from-browser", args.cookies_from_browser]
        elif cookie_file:
            COOKIE_ARGS[:] = ["--cookies", cookie_file]
        got = asr_transcribe(meta["url"], lang or "")
    if not got or not got[0]:
        print(f"[no-transcript] メタデータのみ保存: {folder}/meta.json\n"
              "字幕が見つかりません。--asr（音声から文字起こし）か --transcript-file で再実行してください。", file=sys.stderr)
        return 3
    cues, source = got
    (folder / "transcript.md").write_text(render_transcript(meta, cues, source), encoding="utf-8")
    print(json.dumps({"folder": str(folder), "title": meta["title"], "source": source, "cues": len(cues), "login": False},
                     ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
