# Vendored: paazuuu/nuwa-skill

- Source: https://github.com/paazuuu/nuwa-skill (fork of https://github.com/alchaincyf/nuwa-skill)
- Commit: 9ea3fb2512db53860639acce36ac04873073a720 (2026-12-28)
- License: MIT (see LICENSE). Copyright (c) 2026 Huashu (花叔).
- Left out: `.github/`, `assets/`, `wechat-qrcode.jpg`, `x-thread-en.md`.

Do not edit files here; run `scripts/update-vendor.sh nuwa-skill` to refresh.

How skillshack uses it:
- `SKILL.md` (`/huashu-nuwa`) makes a new perspective; run from a project as the tool 「視点を作る（女娲）」. Results go to `skills/perspectives/`.
- `examples/*-perspective/` are read by our own `perspectives` skill (視点会議). They are not registered as skills: fifteen descriptions would load into every session and could trigger on ordinary questions.
- Ideas carried over into `lens-forge`: keep only what a model would not say without the skill, write procedures as observable actions, the exclusivity test.
