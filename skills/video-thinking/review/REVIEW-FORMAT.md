# Review Format

`reviews/<対象名>-<YYYYMMDD-HHMM>.md`:

```md
# 審査: 〈対象ファイル〉

- 判定: pass | revise
- 合計: 〈n〉/ 25

| 軸 | 点 | 根拠 |
|---|---|---|
| 追跡可能性 | 〈1-5〉 | 〈箇所〉 |
| 動画からの差分（設計図: 論考との整合） | | |
| 論証の強さ | | |
| 実現可能性 | | |
| 検証可能性 | | |

## 指摘
1. **〈重大|中|軽〉** 〈§節〉: 〈問題〉 → 〈直し方〉

## 維持すべき点
- 〈〉
```

`result.json`:

```json
{
  "status": "done",
  "summary": "判定と最大の問題を 1〜2 文",
  "outputs": ["reviews/<file>.md"],
  "review": {
    "target": "THESIS.md",
    "file": "reviews/<file>.md",
    "verdict": "pass | revise",
    "scores": { "traceability": 4, "novelty": 3, "argument": 2, "feasibility": 4, "testability": 3 },
    "findings": [ { "severity": "重大", "section": "§5", "issue": "…", "fix": "…" } ]
  }
}
```
