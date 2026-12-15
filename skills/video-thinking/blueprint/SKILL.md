---
name: blueprint
description: "論考とレンズから、実行・構築のための設計図（構成要素・流れ・段階計画・図）を Markdown + Mermaid で作る。Use when the user asks for a 設計図, blueprint, architecture, process design or implementation plan from a thesis or lens."
---

**設計図**は、論考の結論を「何を・どう組み合わせ・どの順で作るか」に落としたもの。論考が**なぜ**を担い、設計図が**どう作るか**を担う。一つの案件から、依頼に応じて複数の設計図（システム構成、業務フロー、組織、学習計画など）を作れる。

## 手順

1. 依頼文から **設計対象** と **種類** を決める（システム / 業務プロセス / 製品仕様 / 組織・役割 / 計画・ロードマップ / その他）。依頼が曖昧なら、種類の候補を推奨付きで一つ聞く。
2. 読む: `FRAME.md`、`THESIS.md`（特に中心命題・提案・実現可能な用法）、`USAGE.md`、使ったレンズ。既存の設計図があれば重複を避け、参照する。
3. **設計原則** を 3〜5 個立てる。各原則は論考の命題かレンズの問いに由来し、出典を付ける。原則は「迷ったらこちらを選ぶ」の形にする。
4. [BLUEPRINT-FORMAT.md](BLUEPRINT-FORMAT.md) に従って書く。案件フォルダがあれば `projects/<id>/blueprints/<slug>.md`、なければ `blueprints/<slug>.md`。
5. 図は Mermaid で書く。全体像（flowchart）は必須。流れ（sequenceDiagram か flowchart）、段階計画（gantt か timeline）は必要に応じて。1 つの図のノードは 15 個以内。
6. 種類がシステムやツールなら、末尾で `to-spec` → `tdd` への引き継ぎ方を書く。

## 自己点検

- すべての構成要素に責務・入力・出力・担当がある。担当のない要素は作られない。
- FRAME の制約（時間・予算・技能・権限）を破る要素がない。
- 最初の段階は 1〜2 週で完了し、検証できる。
- 設計原則が実際に設計の分かれ目で使われている（原則と要素の対応表がある）。
