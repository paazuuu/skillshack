---
name: video-thesis
description: "Bilibili 動画の観点を思考スキルにし、発展させ、ユーザーのテーマに適用して論考と成果物で問題を解くまでの全工程を進める。Use when the user gives Bilibili video URL(s) together with a theme or problem, or asks to run the whole video-to-solution pipeline."
---

動画から問題解決までの流れを、各段階のスキルに渡しながら進める。各段階の終わりに**ユーザーの確認**という関門があり、関門を越えるまで次に進まない。前段の誤りは後段で増幅されるため。

```
URL ──bili-digest──▶ ダイジェスト ──lens-forge──▶ レンズ ──lens-extend──▶ 発展
                    【関門: 観点】               【関門: 見方】           【関門: 強い発展】
テーマ ──frame-problem──▶ フレーム ──skill-usage──▶ 使い方 ──thesis──▶ 論考 + 成果物 ──blueprint──▶ 設計図
                         【関門: 問題と結果の形】                    【関門: 自己点検 → 提示】
```

## 手順

1. 入力を整理する: URL の一覧と、テーマ（あれば）。テーマが既にあれば、動画処理と並行して `frame-problem` の最初のラウンドを出してよい（フレームは動画に依存しない枝から始められる）。

2. 各 URL に `bili-digest`。複数動画は一本ずつ関門を通す。

3. `lens-forge`。複数動画が同じ見方を語っていれば一つのレンズに統合し、異なる見方なら別レンズにする。既存の `skills/lenses/` に近いレンズがあれば、新規作成ではなくそのレンズの出典と問いを増やす。

4. `lens-extend`。レンズが 2 つ以上なら合成を必ず含める。

5. `frame-problem`（未完なら）。レンズの選択はここで確定する。

6. `skill-usage`（目的に合わせたレンズの使い方）。

7. `thesis`。

8. 設計図を求められたら `blueprint`（何枚でも）。

9. 最後にユーザーへ: 中心命題、動画からの差分、成果物の場所、最初の一歩。そして「どの段階に戻ってやり直したいか」を問う（観点が違った→2、問題設定が違った→5、など）。

## 同梱の mattpocock スキルとの分担

| 場面 | 使うスキル |
|---|---|
| フレームの質問ラウンド | `grilling` |
| テーマの事実を一次情報で調べる | `research` |
| 成果物がコード・ツール | `to-spec` → `tdd`（試すだけなら `prototype`） |
| 作業を別セッションに引き継ぐ | `handoff` |
| レンズ（スキル）の文章を磨く | `writing-for-agents` |

## 途中から始める

ダイジェストやレンズがすでにあるなら、その段階から始める。`digests/` と `skills/lenses/` を先に確認する。
