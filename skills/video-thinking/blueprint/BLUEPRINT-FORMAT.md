# Blueprint Format

```md
---
title: 〈設計図の題〉
kind: system | process | product | organization | roadmap | other
project: 〈案件 ID〉
sources: [FRAME.md, THESIS.md, 〈lens names〉]
date: 〈YYYY-MM-DD〉
---

# 〈題〉

## 目的と範囲
- 目的: 〈何を実現するか。論考の中心命題との関係〉
- 範囲: 〈含む / 含まない〉
- 成功の判定: 〈FRAME から〉

## 設計原則
1. 〈迷ったら〜を選ぶ〉 — 由来: 〈THESIS §n / lens の問い〉

## 全体像
​```mermaid
flowchart LR
  ...
​```

## 構成要素
| 要素 | 責務 | 入力 | 出力 | 担当 | 由来の原則 |
|---|---|---|---|---|---|

## 流れ
​```mermaid
sequenceDiagram
  ...
​```
〈主要な流れを 1〜3 本。例外時の流れも 1 本〉

## 判断点
| 判断点 | 選択肢 | 判断基準 | 判断する人 |
|---|---|---|---|

## 段階計画
| 段階 | 期間 | 作るもの | 完了の判定 | 撤退基準 |
|---|---|---|---|---|

## リスク
| リスク | 兆候 | 手当て |
|---|---|---|

## 検証
〈各段階の検証方法。論考の反証条件との対応〉

## 次の一歩
〈24 時間以内にできること。システムなら `/to-spec` への渡し方〉
```
