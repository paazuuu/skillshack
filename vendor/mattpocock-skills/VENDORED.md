# Vendored copy of mattpocock/skills

- Source: https://github.com/mattpocock/skills
- Commit: 4cf254eb8ad1036500595515332f8b3030c25cce (2026-12-15)
- License: MIT (see LICENSE in this folder)
- Excluded: `.git/`, `.github/`, `node_modules/`

Registered skills are those listed in this folder's `.claude-plugin/plugin.json`
(upstream's promoted set; `misc/`, `in-progress/`, `deprecated/` are kept but not registered).
`node scripts/sync-skills.mjs` reads that list.

To update: `bash scripts/update-vendor.sh` then `node scripts/sync-skills.mjs`.
Edits made here are overwritten by an update; put customised copies under `skills/` instead
(a skill under `skills/` with the same name wins over the vendored one).
