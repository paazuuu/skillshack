# skillshack

Bilibili 動画の観点 → 思考スキル（レンズ）→ 発展 → 目的への適用（論考・使い方・設計図）を行うスキル群と、その UI（`app/`）。案件ごとの成果物は `projects/<id>/`。流れは `skills/video-thinking/video-thesis/SKILL.md`、次に何をすべきかは `/navigator`。

## Agent skills

### Issue tracker

Local markdown: `projects/<id>/.scratch/` inside a project, else `.scratch/`. See `docs/agents/issue-tracker.md`.

### Triage labels

Default five roles (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Multi-context: system + one context per project. See `docs/agents/domain.md`.
