# skillshack installer for Windows PowerShell (after KIRVO-REPORTING/video-to-notes' install.ps1).
#   powershell -ExecutionPolicy Bypass -File .\install.ps1 [-WithWhisper] [-NoWhisper]
param([switch]$WithWhisper, [switch]$NoWhisper)
$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot
function Say($t) { Write-Host "`n== $t" }

Say "Node.js 22+"
$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node -or [int](& node -p "process.versions.node.split('.')[0]") -lt 22) {
  Write-Host "Node.js 22 以上が必要です: https://nodejs.org/ （winget install OpenJS.NodeJS.LTS）"; exit 1
}
& node --version

Say "Python 3.10+"
$py = $null
foreach ($c in @("py -3.13", "py -3.12", "py -3.11", "py -3.10", "python")) {
  $parts = $c.Split(" ")
  try {
    & $parts[0] @($parts[1..9] | Where-Object { $_ }) -c "import sys; raise SystemExit(0 if sys.version_info[:2] >= (3, 10) else 1)" 2>$null
    if ($LASTEXITCODE -eq 0) { $py = $parts; break }
  } catch {}
}
if (-not $py) { Write-Host "Python 3.10 以上が必要です（winget install Python.Python.3.12）"; exit 1 }

Say "Python 仮想環境 .venv と yt-dlp"
if (-not (Test-Path ".venv\Scripts\python.exe")) { & $py[0] @($py[1..9] | Where-Object { $_ }) -m venv .venv }
$vpy = Join-Path $PSScriptRoot ".venv\Scripts\python.exe"
& $vpy -m pip install -q --upgrade pip
& $vpy -m pip install -q --upgrade "yt-dlp[default]" imageio-ffmpeg
& $vpy -m yt_dlp --version

Say "文字起こし（Whisper）: この PC に合うもの"
$profile = & $vpy skills\video-thinking\bili-digest\scripts\vtn_bridge.py | ConvertFrom-Json
Write-Host "$($profile.backend) / $($profile.model) — $($profile.reason)"
$install = $WithWhisper
if (-not $WithWhisper -and -not $NoWhisper) {
  $ans = Read-Host "faster-whisper を入れますか？（字幕のない動画の文字起こし用。数百 MB）[Y/n]"
  $install = -not ($ans -match "^(n|no)$")
}
if ($install) { & $vpy -m pip install -q --upgrade faster-whisper; Write-Host "faster-whisper を入れました" }
else { Write-Host "スキップ（後で: $vpy -m pip install faster-whisper）" }

Say "Node の依存関係"
& npm install --no-fund --no-audit
& node scripts\sync-skills.mjs

Say "設定: この Python を使う"
& node --input-type=module -e "import { saveSettings } from './app/lib/settings.mjs'; saveSettings({ python: process.argv[1] });" $vpy

Say "確認"
& node scripts\doctor.mjs
Write-Host "`n準備ができました。起動: npm start （http://localhost:4321）"
