#!/usr/bin/env sh
# skillshack installer for macOS / Linux (after KIRVO-REPORTING/video-to-notes' install.sh).
#   ./install.sh                 # asks before installing the Whisper backend
#   ./install.sh --with-whisper  # install it without asking
#   ./install.sh --no-whisper    # skip it (videos without subtitles then need a subtitle file)
set -eu
REPO_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
cd "$REPO_DIR"
WHISPER=ask
for a in "$@"; do
  case "$a" in
    --with-whisper) WHISPER=yes ;;
    --no-whisper) WHISPER=no ;;
    *) echo "unknown option: $a" >&2; exit 2 ;;
  esac
done

say() { printf '\n== %s\n' "$1"; }

say "Node.js 22+"
if ! command -v node >/dev/null 2>&1 || ! node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 22 ? 0 : 1)'; then
  echo "Node.js 22 以上が必要です: https://nodejs.org/ （macOS: brew install node / Ubuntu: NodeSource の手順）"
  exit 1
fi
node --version

say "Python 3.10+"
PYTHON=""
for c in "${PYTHON_BIN:-}" python3.13 python3.12 python3.11 python3.10 python3 python; do
  if [ -n "$c" ] && command -v "$c" >/dev/null 2>&1 && "$c" -c 'import sys; raise SystemExit(0 if sys.version_info[:2] >= (3, 10) else 1)' 2>/dev/null; then
    PYTHON=$(command -v "$c"); break
  fi
done
if [ -z "$PYTHON" ] && command -v uv >/dev/null 2>&1; then
  echo "Python 3.10+ がないため uv で 3.12 を用意します"; uv python install 3.12; PYTHON=$(uv python find 3.12)
fi
if [ -z "$PYTHON" ]; then
  echo "Python 3.10 以上が必要です（macOS: brew install python / Ubuntu: sudo apt install python3 python3-venv python3-pip）"
  exit 1
fi
"$PYTHON" --version

say "Python 仮想環境 .venv と yt-dlp"
if [ ! -x .venv/bin/python ]; then "$PYTHON" -m venv .venv; fi
VPY="$REPO_DIR/.venv/bin/python"
"$VPY" -m pip install -q --upgrade pip
"$VPY" -m pip install -q --upgrade "yt-dlp[default$([ "$(uname)" = Linux ] && echo ,secretstorage)]" imageio-ffmpeg
"$VPY" -m yt_dlp --version

say "文字起こし（Whisper）: この PC に合うもの"
PROFILE=$("$VPY" skills/video-thinking/bili-digest/scripts/vtn_bridge.py)
echo "$PROFILE"
BACKEND=$(printf '%s' "$PROFILE" | "$VPY" -c 'import json,sys; print(json.load(sys.stdin)["backend"])')
PKG=faster-whisper; [ "$BACKEND" = mlx ] && PKG=mlx-whisper
if [ "$WHISPER" = ask ] && [ -t 0 ]; then
  printf '%s を入れますか？（字幕のない動画を音声から文字起こしするため。数百 MB）[Y/n] ' "$PKG"
  read -r ans || ans=""
  case "$ans" in n|N|no) WHISPER=no ;; *) WHISPER=yes ;; esac
fi
if [ "$WHISPER" = yes ]; then "$VPY" -m pip install -q --upgrade "$PKG"; echo "$PKG を入れました"; else echo "スキップ（後で: $VPY -m pip install $PKG）"; fi

say "Node の依存関係"
npm install --no-fund --no-audit
node scripts/sync-skills.mjs

say "設定: この Python を使う"
node --input-type=module -e "import { saveSettings } from './app/lib/settings.mjs'; saveSettings({ python: process.argv[1] });" "$VPY"

say "確認"
node scripts/doctor.mjs || true
cat <<'MSG'

準備ができました。起動:

  npm start        # http://localhost:4321 を開く

Bilibili のログイン済みブラウザは、画面の「設定」で選んでください（AI 字幕が自動で取れます）。
MSG
