---
name: bili-digest
description: "Bilibili・YouTube などの動画から観点と要約を抽出し digests/ に保存する。Use when the user gives a video URL (bilibili.com / b23.tv / BV / av / youtube.com / youtu.be / other yt-dlp sites) or asks to summarize, extract viewpoints (観点), or digest a video."
---

動画を **ダイジェスト** にする。ダイジェストの主役は要約ではなく **観点**（動画が問題をどう切り取っているか）であり、後続の `lens-forge` がそれを思考の道具に変える。


> **案件フォルダ**: `projects/<id>/` で作業しているとき（UI から起動されたときなど）は、出力先の `digests/` や `theses/<slug>/` を、その案件フォルダ内の指定パスに読み替える。レンズだけは共有資産なので常に `skills/lenses/` に置く。

## 最初の振る舞い

- **URL だけが貼られたら、それを依頼とみなしてすぐ始める。** 「この URL で何をしますか？」とは聞かない。テーマは後の `frame-problem` で聞けばよい。
- Cookie・ログイン・言語を、最初の試行の前に聞かない。具体的な失敗（終了コード 3 / 4）が出てから、必要なものだけを頼む。
- **字幕が取れないとき、メタデータ・概要欄・検索結果・タイトルからの推測で要約を作らない。** 取れなかった理由を具体的に伝え、字幕の入手方法を頼む。観点を「でっち上げる」くらいなら止まる。

（この 3 つは KIRVO-REPORTING/video-to-notes の Non-negotiable behavior から取り入れた。）

## 手順

1. 取得スクリプトを実行する（リポジトリ直下から）:

   ```bash
   python3 skills/video-thinking/bili-digest/scripts/fetch_bilibili.py "<URL>" --out digests
   ```

   - YouTube・TED など Bilibili 以外の URL もそのまま渡せる（同梱の `vendor/video-to-notes` の字幕選択を使う: 人の字幕 → 自動字幕、言語順。YouTube には Node.js 22+ か Deno が必要）。
   - ユーザーのブラウザが Bilibili にログイン済みなら `--cookies-from-browser <chrome|firefox|edge|...>` を付ける（412 エラーと AI 字幕の対策。yt-dlp が必要）。字幕がない動画は `--asr` で音声から文字起こしできる。
   - ユーザーが自分でダウンロードした動画・音声があれば `--media-file <ファイル>`（Whisper で文字起こし）。URL がない場合は URL を空にして `--id` と `--title` を付ける。
   - 終了コード `0`: `digests/<ID>/transcript.md` と `meta.json` ができている。手順 2 へ。
   - 終了コード `3`（字幕なし）: メタデータだけ保存されている。ユーザーに次のどれかを頼む。一度に全部提示し、推奨を添える:
     - 字幕ファイル（.srt/.vtt/.json/.txt）か文字起こしの貼り付け → `--transcript-file` で再実行（貼り付けは `digests/<ID>/pasted.txt` に保存してから渡す）
     - `--cookies-from-browser <ブラウザ>` で再実行（AI 字幕はログイン必須のことが多い）
     - `--asr`（yt-dlp と faster-whisper が入っている環境のみ）
   - 終了コード `4`（ネットワーク/API 失敗）: クラウド IP はリスク制御で弾かれることがある。ユーザーに字幕ファイルか貼り付けを頼み、`--transcript-file` で再実行する（メタデータなしでも続行できる）。
   - `meta.json` の `desc`（概要欄）と `tags` も読む。章立てやリンクがそこにあることが多い。

2. `transcript.md` を**最後まで**読む。長い場合は分割して読み、飛ばさない。自動字幕の誤変換は文脈で補正し、補正した語は辞書に記録する。

3. [DIGEST-FORMAT.md](DIGEST-FORMAT.md) に従って `digests/<ID>/digest.md` を書く。同じフォルダに `tags.json`（主題タグ 3〜8 個）も書く:

   ```json
   { "tags": ["英語の語順", "後置修飾", "情報構造"] }
   ```

   タグは字幕が裏付ける主題・概念・方法・分野だけ。`bilibili`・`video`・`字幕`・`要約`・投稿者名のような出所や作業のラベルは入れない。同義語はまとめる。根拠が足りなければ `{"tags": []}`。動画ライブラリの検索と Obsidian のタグに使われる。

4. ユーザーに **三行要約** と **観点の一覧**（各一行）を示し、「この観点の切り取り方でよいか、足りない観点はないか」を確認する。修正を受けたら digest.md に反映する。観点が確定するまで次の工程に進まない。

## 規律

- **動画が言ったこと**と**あなたの解釈**を混ぜない。解釈には必ず `〔解釈〕` を付ける。
- すべての観点に **タイムスタンプ付きの原文引用** を最低 1 つ付ける。引用できない観点は観点ではない。
- 動画にない知識で穴埋めしない。補うなら `〔外部知識〕` と明記し、観点の根拠には使わない。
- 原文が中国語なら、引用は原文 + 日本語訳の併記にする。
