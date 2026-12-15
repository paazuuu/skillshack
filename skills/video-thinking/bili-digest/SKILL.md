---
name: bili-digest
description: "Bilibili 動画から観点と要約を抽出し digests/ に保存する。Use when the user gives a Bilibili URL (bilibili.com / b23.tv / BV / av) or asks to summarize, extract viewpoints (観点), or digest a video."
---

動画を **ダイジェスト** にする。ダイジェストの主役は要約ではなく **観点**（動画が問題をどう切り取っているか）であり、後続の `lens-forge` がそれを思考の道具に変える。


> **案件フォルダ**: `projects/<id>/` で作業しているとき（UI から起動されたときなど）は、出力先の `digests/` や `theses/<slug>/` を、その案件フォルダ内の指定パスに読み替える。レンズだけは共有資産なので常に `skills/lenses/` に置く。

## 手順

1. 取得スクリプトを実行する（リポジトリ直下から）:

   ```bash
   python3 skills/video-thinking/bili-digest/scripts/fetch_bilibili.py "<URL>" --out digests
   ```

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

3. [DIGEST-FORMAT.md](DIGEST-FORMAT.md) に従って `digests/<ID>/digest.md` を書く。

4. ユーザーに **三行要約** と **観点の一覧**（各一行）を示し、「この観点の切り取り方でよいか、足りない観点はないか」を確認する。修正を受けたら digest.md に反映する。観点が確定するまで次の工程に進まない。

## 規律

- **動画が言ったこと**と**あなたの解釈**を混ぜない。解釈には必ず `〔解釈〕` を付ける。
- すべての観点に **タイムスタンプ付きの原文引用** を最低 1 つ付ける。引用できない観点は観点ではない。
- 動画にない知識で穴埋めしない。補うなら `〔外部知識〕` と明記し、観点の根拠には使わない。
- 原文が中国語なら、引用は原文 + 日本語訳の併記にする。
