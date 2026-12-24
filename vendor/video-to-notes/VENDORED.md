# Vendored: KIRVO-REPORTING/video-to-notes

- Source: https://github.com/KIRVO-REPORTING/video-to-notes
- Commit: aa06415ef985290398db765271d6e85a66c436db (2026-08-21)
- License: MIT (see LICENSE). Copyright (c) 2026 KIRVO-REPORTING.
- Left out: `docs/` (product site and demo videos, ~18 MB).

Do not edit files here; run `scripts/update-vendor.sh video-to-notes` to refresh.

How skillshack uses it (`skills/video-thinking/bili-digest/scripts/vtn_bridge.py` imports `ytlt` as a library):
- `ytlt.spec`: hardware-aware Whisper choice (MLX on Apple Silicon, CUDA by VRAM, CPU by RAM)
- `ytlt.captions`: caption track choice (manual → auto, language order) and HLS caption download
- `ytlt.runtime`: JavaScript runtime for YouTube (Node.js 22+ / Deno)
Ideas carried over (re-implemented in skillshack, not imported): video library with subject tags (`app/lib/videos.mjs`), timestamp links, Obsidian export (`app/lib/obsidian.mjs`), `install.sh` / `install.ps1` / `npm run doctor`, the bare-URL and no-metadata-substitute rules (`bili-digest` SKILL.md), `evals/evals.json`, deleting media after processing. Its Codex skill (`codex-skill/`) is not registered.

Its own CLI (`python -m ytlt`) also works on its own; its plain-text transcripts drop timestamps, so skillshack keeps its own timestamped transcript format.
