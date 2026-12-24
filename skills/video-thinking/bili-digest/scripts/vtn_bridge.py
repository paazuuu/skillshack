"""Bridge to the vendored KIRVO-REPORTING/video-to-notes library (vendor/video-to-notes/ytlt).

What it adds to fetch_bilibili.py, keeping skillshack's timestamped transcript format:
- asr_profile(): the Whisper backend/model that suits this machine (MLX / CUDA / CPU by RAM)
- generic_fetch(): any yt-dlp site (YouTube, TED, ...): metadata + best caption track, with timestamps
- ytdlp_runtime_args(): JavaScript runtime flags YouTube needs (Node.js 22+ / Deno)
Every function degrades gracefully when the vendored package or yt-dlp is missing.
"""
from __future__ import annotations

import html
import json
import os
import re
import sys
import tempfile
import xml.etree.ElementTree as ET
from pathlib import Path

VENDOR = Path(__file__).resolve().parents[4] / "vendor" / "video-to-notes"
if VENDOR.is_dir() and str(VENDOR) not in sys.path:
    sys.path.append(str(VENDOR))

try:  # the vendored package needs only the standard library at import time
    from ytlt import captions as vtn_captions  # type: ignore
    from ytlt import runtime as vtn_runtime  # type: ignore
    from ytlt import spec as vtn_spec  # type: ignore
except Exception:  # pragma: no cover - vendor folder missing
    vtn_captions = vtn_runtime = vtn_spec = None


def available() -> bool:
    return vtn_spec is not None


# ------------------------------------------------------------------ ASR ---

def asr_profile() -> dict:
    """The transcription profile: WHISPER_MODEL wins unless it is empty or "auto"."""
    chosen = os.environ.get("WHISPER_MODEL", "auto").strip()
    if chosen and chosen != "auto":
        return {"backend": "faster-whisper", "model": chosen, "device": "auto", "compute_type": "auto",
                "id": "manual", "reason": "設定で指定したモデル"}
    if not available():
        return {"backend": "faster-whisper", "model": "small", "device": "auto", "compute_type": "auto",
                "id": "fallback", "reason": "vendor/video-to-notes がないため既定の small"}
    spec = vtn_spec.probe()
    prof = vtn_spec.recommend(spec)
    return {"backend": prof.backend, "model": prof.model, "device": prof.device, "compute_type": prof.compute_type,
            "id": prof.id, "reason": prof.reason, "pip": prof.pip_extras,
            "machine": {"os": spec.os, "arch": spec.arch, "ram_gb": spec.ram_gb, "apple_silicon": spec.is_apple_silicon,
                        "gpus": [g.name for g in spec.nvidia_gpus]}}


def transcribe_mlx(path: Path, model: str, lang: str) -> list[tuple[float, str]] | None:
    """Apple Silicon: mlx-whisper. None when it is not installed or fails (caller falls back)."""
    try:
        import mlx_whisper  # type: ignore
    except ImportError:
        print("[warn] mlx-whisper がないため faster-whisper を使います（pip install mlx-whisper で高速化）", file=sys.stderr)
        return None
    code = lang.split("-")[0] if lang else None
    print(f"[info] 文字起こし中: {path.name}（mlx / {model}）", file=sys.stderr)
    try:
        result = mlx_whisper.transcribe(str(path), path_or_hf_repo=model, **({"language": code} if code else {}))
    except Exception as e:
        print(f"[warn] mlx での文字起こしに失敗、faster-whisper で再試行: {e}", file=sys.stderr)
        return None
    return [(float(s.get("start", 0)), str(s.get("text", "")).strip()) for s in result.get("segments", [])]


# ------------------------------------------------------- generic sources ---

def ytdlp_runtime_args(url: str) -> list[str]:
    """yt-dlp CLI flags for YouTube's JavaScript challenges (empty for other sites)."""
    if vtn_runtime is None or not vtn_runtime.is_youtube_url(url):
        return []
    runtimes = vtn_runtime.detect_javascript_runtimes()
    return [arg for r in runtimes for arg in ("--js-runtimes", f"{r.name}:{r.path}")]


def _ydl_options(url: str, cookies_from_browser: str | None, cookie_file: str | None) -> dict:
    opts: dict = {"quiet": True, "no_warnings": True, "skip_download": True, "noplaylist": True}
    if vtn_runtime is not None:
        try:
            opts.update(vtn_runtime.youtube_ydl_options(url))
        except RuntimeError as e:
            print(f"[warn] {e}", file=sys.stderr)
    if cookies_from_browser:
        browser, _, profile = cookies_from_browser.partition(":")
        opts["cookiesfrombrowser"] = (browser, profile or None, None, None)
    if cookie_file:
        opts["cookiefile"] = cookie_file
    return opts


def video_key(info: dict) -> str:
    extractor = re.sub(r"[^a-z0-9]+", "", str(info.get("extractor_key") or info.get("extractor") or "web").lower())
    vid = re.sub(r"[^\w-]+", "_", str(info.get("id") or "video"))[:48]
    return f"{extractor}-{vid}"


def meta_from_info(info: dict, url: str) -> dict:
    return {
        "platform": str(info.get("extractor_key") or "").lower(),
        "id": info.get("id"),
        "title": info.get("title") or "",
        "desc": (info.get("description") or "")[:2000],
        "owner": info.get("uploader") or info.get("channel") or "",
        "pubdate": info.get("timestamp"),
        "duration": info.get("duration"),
        "tags": info.get("tags") or [],
        "url": info.get("webpage_url") or url,
        "note": "metadata via yt-dlp (video-to-notes)",
    }


def extract_info(url: str, cookies_from_browser: str | None = None, cookie_file: str | None = None) -> dict | None:
    try:
        import yt_dlp  # type: ignore
    except ImportError:
        print("[error] YouTube などの動画には yt-dlp が必要です: pip install -U \"yt-dlp[default]\"", file=sys.stderr)
        return None
    try:
        with yt_dlp.YoutubeDL(_ydl_options(url, cookies_from_browser, cookie_file)) as ydl:
            return ydl.sanitize_info(ydl.extract_info(url, download=False))
    except Exception as e:
        print(f"[error] 動画情報を取得できません: {str(e)[-300:]}", file=sys.stderr)
        return None


def caption_cues(info: dict, lang: str) -> tuple[list, str] | None:
    """Best caption track (manual before auto, in language order), parsed with timestamps."""
    if vtn_captions is None:
        return None
    track = vtn_captions.choose_caption_track(info, lang)
    if not track:
        return None
    with tempfile.TemporaryDirectory() as tmp:
        try:
            path = vtn_captions.download_caption(track, Path(tmp))
        except Exception as e:
            print(f"[warn] 字幕のダウンロード失敗: {e}", file=sys.stderr)
            return None
        cues = parse_caption(path)
    if not cues:
        return None
    return cues, f"{track.source}:{track.language}"


# ---------------------------------------------------- timed caption parse ---

_TS = re.compile(r"(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})")


def _sec(m: re.Match) -> float:
    h, mi, s, ms = m.groups()
    return int(h or 0) * 3600 + int(mi) * 60 + int(s) + int(ms.ljust(3, "0")) / 1000


def _clean(text: str) -> str:
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", "", text))).strip()


def _dedupe(cues: list[tuple[float, str]]) -> list[tuple[float, str]]:
    out: list[tuple[float, str]] = []
    for t, text in cues:
        if text and (not out or out[-1][1] != text):
            out.append((t, text))
    return out


def _ttml_time(value: str | None) -> float:
    if not value:
        return 0.0
    if value.endswith("s") and ":" not in value:
        return float(value[:-1] or 0)
    if value.endswith("t"):  # ticks at 10 MHz
        return int(value[:-1]) / 10_000_000
    m = _TS.search(value) or re.match(r"(\d+):(\d{2}):(\d{2})()", value)
    return _sec(m) if m else 0.0


def parse_caption(path: Path) -> list[tuple[float, str]]:
    """vtt / srt / json3 / ttml / srv* into (start_seconds, text), keeping timing."""
    raw = path.read_text(encoding="utf-8-sig", errors="replace")
    ext = path.suffix.lower().lstrip(".")
    if ext in ("json3", "json"):
        data = json.loads(raw)
        if "body" in data:  # Bilibili
            return _dedupe([(float(c.get("from", 0)), _clean(str(c.get("content", "")))) for c in data["body"]])
        return _dedupe([(e.get("tStartMs", 0) / 1000, _clean("".join(s.get("utf8", "") for s in e.get("segs") or [])))
                        for e in data.get("events", [])])
    if ext in ("ttml", "xml", "srv1", "srv2", "srv3"):
        try:
            root = ET.fromstring(raw)
        except ET.ParseError:
            pass
        else:
            cues = []
            for el in root.iter():
                tag = el.tag.rsplit("}", 1)[-1]
                if tag in ("p", "text"):
                    start = el.get("begin") or el.get("start") or (f"{int(el.get('t')) / 1000}s" if el.get("t") else None)
                    cues.append((_ttml_time(start), _clean("".join(el.itertext()))))
            return _dedupe(cues)
    cues = []
    for block in re.split(r"\n\s*\n", raw.replace("\r\n", "\n")):
        lines = [ln for ln in block.split("\n") if ln.strip()]
        idx = next((i for i, ln in enumerate(lines) if "-->" in ln), None)
        if idx is None:
            continue
        m = _TS.search(lines[idx])
        if m:
            cues.append((_sec(m), _clean(" ".join(lines[idx + 1:]))))
    return _dedupe(cues)


if __name__ == "__main__":  # python3 vtn_bridge.py → this machine's ASR recommendation
    print(json.dumps({"vendored": available(), **asr_profile()}, ensure_ascii=False))
