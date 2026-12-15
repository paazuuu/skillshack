# skillshack — 動画の観点で問題を解くスキル

Bilibili の動画から **観点**（問題の切り取り方）を抽出し、それを他の問題にも使える **思考スキル（レンズ）** として梱包し、動画の先まで **発展** させ、あなたのテーマに適用して **論文形式の論考** と **実際に使える成果物** を作るためのエージェントスキル群です。

構成と書き方は [mattpocock/skills](https://github.com/mattpocock/skills) に倣っています（小さく、組み合わせ可能で、各段階でユーザーが判断を握る）。

```
URL ──/bili-digest──▶ ダイジェスト ──/lens-forge──▶ レンズ ──/lens-extend──▶ 発展
テーマ ──/frame-problem──▶ フレーム ──/thesis──▶ 論考 + 成果物
                      /video-thesis が全体を順に進める
```

## 画面（UI）で使う

```bash
npm install
npm start          # http://localhost:4321 を開く
```

| 画面 | できること |
|---|---|
| 起動画面 | URL を貼って案件を作成・解析開始。案件一覧で全案件の進み具合（6 段階）と要回答を一目で確認 |
| START 入力 | URL の追加・削除、字幕が自動で取れないときの字幕ファイル添付 |
| STEP 1 解析 | 字幕取得 → 観点と要約の抽出。観点はフォームで承認／修正指示 |
| STEP 2 スキル化 | 観点をレンズ（`/名前` で呼べるスキル）に梱包・発展。自動登録 |
| STEP 3 目的 | テーマ・問題・求める結果の形・用法を入力 → 足りない点だけ推奨付きの質問ラウンド |
| STEP 4 使い方 | 新しいスキルの、目的に合わせた使い方ガイド `USAGE.md` |
| STEP 5 論考 | 独自の主張・反論・実行計画と成果物 |
| STEP 6 設計図 | 依頼文から設計図（Mermaid 図付き）を何枚でも |
| NAVI ナビ・道具 | 「次の一手」の推奨と、mattpocock スキル 13 種の実行・履歴 |
| OUTPUT 成果物 | 案件フォルダの全ファイルを閲覧・ダウンロード |

- **複数案件**: 案件は `projects/<id>/` ごとに独立。別々の案件は並列で実行されます（既定 2 本、`SKILLSHACK_PARALLEL` で変更）。同じ案件の中は順番に実行。
- **実行エンジン**: Claude Code CLI をヘッドレス（`claude -p`）で起動して各スキルを動かします。API キーは不要で、Claude Code のログイン状態を使います。質問はすべてファイル経由で UI に届きます（`app/HEADLESS.md`）。
- **デモ**: `npm run demo` は Claude を呼ばずに見本の出力で画面の流れだけを試せます（出力に「デモ」と明記）。

| 環境変数 | 意味 |
|---|---|
| `PORT` / `HOST` | 待ち受け（既定 `127.0.0.1:4321`） |
| `SKILLSHACK_PARALLEL` | 同時に実行する案件数（既定 2） |
| `SKILLSHACK_ENGINE` | `claude`（既定、CLI があれば）/ `mock` |
| `SKILLSHACK_TIMEOUT_MIN` | 1 回の実行の上限（分、既定 30） |
| `SKILLSHACK_OFFLINE=1` | Bilibili に接続せず、添付した字幕だけで解析 |
| `CLAUDE_MODEL` / `CLAUDE_ALLOWED_TOOLS` | ヘッドレス実行のモデル・許可ツール |
| `BILI_SESSDATA` | Bilibili の AI 字幕取得用 Cookie（秘密情報） |

## mattpocock スキルで案件とシステム自体を導く

「ナビ・道具」画面から、同梱の mattpocock/skills を案件ごとに実行できます。質問を出すスキルは、すべて **推奨付きの質問ラウンド** として UI に届きます。

- **次の一手（`/navigator`）**: `ask-matt` の地図と本システムの流れを重ねて案件を診断し、次にやる段階・スキルを理由付きで最大 3 つ推奨。ボタン一つで実行。
- **質問で詰める**: `grilling`（設計ツリーで徹底質問）、`grill-with-docs`（質問しながら用語集 `GLOSSARY.md` と決定記録 ADR を案件に残す）、`to-questionnaire`（自分で答えられないことを他者向け質問票に）
- **調べる・学ぶ**: `research`、`teach`（レッスン HTML）、`wait-what`（やさしく説明し直す）
- **計画して作る**: `wayfinder`（決定チケットの地図）、`to-spec`、`to-tickets`、`prototype`、`wizard`
- **引き継ぐ・改善する**: `handoff`、`retro` — **システム自体の改善**。案件の実行記録（プロンプト・ログ・質問と回答）を振り返り、スキルやプロトコルへの改善案を出して、承認したものだけを `skills/` に適用します（`vendor/` は変えません）。
- 各段階の画面にも「徹底質問で叩く」「やさしく説明し直す」「仕様書にする」のボタンがあります。
- `setup-matt-pocock-skills` 相当の設定は済んでいます: 課題管理は案件ごとの local markdown（`projects/<id>/.scratch/`）、用語と決定は案件ごと（`docs/agents/`、`GLOSSARY-MAP.md`、`CLAUDE.md`）。

## Claude Code で直接使う

このリポジトリで Claude Code を開き、URL とテーマを渡すだけです。

```
/video-thesis https://www.bilibili.com/video/BV... テーマ: 〜〜をどう解決するか
```

段階ごとに呼ぶこともできます。

| スキル | 役割 | 出力 |
|---|---|---|
| `/bili-digest` | 字幕を取得し、観点・思考の型・要約を抽出 | `digests/<ID>/digest.md` |
| `/lens-forge` | 観点を題材から切り離し、問いと手順のスキルにする | `skills/lenses/<name>/SKILL.md` |
| `/lens-extend` | 前提の反転・境界の検査・他分野への移植などで発展 | `skills/lenses/<name>/EXTENSIONS.md` |
| `/frame-problem` | テーマ・制約・成功の判定・**求める結果の形**・**用法**を質問で確定 | `theses/<slug>/FRAME.md` |
| `/thesis` | レンズを適用し、中心命題を論証。成果物と実行計画を作る | `theses/<slug>/THESIS.md`, `deliverable/` |
| `/skill-usage` | 新しいスキルの、目的に合わせた使い方ガイド | `USAGE.md` |
| `/blueprint` | 論考とスキルから設計図（Mermaid 図付き） | `blueprints/<slug>.md` |
| `/navigator` | 案件を診断し次の一手を推奨 | `NAVI.md` |
| `/video-thesis` | 上の全工程を関門付きで進める | — |

生成されたレンズは `node scripts/sync-skills.mjs` で登録され、以後 `/<レンズ名>` として単独で呼び出せます（別のテーマにも再利用できる）。

## 動画の入れ方（入力画面）

1 行 = 1 本の動画。行ごとに次のどれかで解析に回せます（優先順: 字幕ファイル → 動画・音声ファイル → URL からの自動取得）。

| 方法 | 内容 |
|---|---|
| URL | Bilibili の URL・BV 番号・b23.tv。字幕を自動取得 |
| **⬇ 音声 / ⬇ 動画** | URL からファイルをダウンロードして案件（`projects/<id>/media/`）に保存。「設定」のブラウザのログインを使用。進み具合を表示し、「PC に保存」で手元にも保存できる。動画は ffmpeg が必要 |
| **📎 添付** | 自分でダウンロードした動画・音声（mp4 / m4a / mp3 / mkv / flv / wav など）か字幕（srt / vtt / json / txt）。URL なしの行でも可。大きなファイルもそのまま送れる（進捗表示あり） |

動画・音声ファイルは、この PC の Whisper（faster-whisper か openai-whisper）で文字起こししてから解析します。


UI の「設定」で、Bilibili にログイン済みのブラウザ（chrome / chromium / edge / brave / firefox など）を選ぶと、そのブラウザの Cookie をこの PC の中で読んで使います（読み取りと復号は yt-dlp）。

- 412 エラー（リスク制御）を避け、ログインが必要な AI 字幕も取得します。
- 字幕がない動画は「音声から文字起こし」をオンにすると、音声だけをダウンロードしてローカルの Whisper で文字起こしします（音声は終了後に削除）。
- 必要なもの: `python3 -m pip install -U yt-dlp`（文字起こしも使うなら `faster-whisper` と ffmpeg）。「設定」画面で導入状況とログイン状態（ユーザー名）を確認できます。
- Linux の Chrome 系は OS の鍵（GNOME Keyring / KWallet）で Cookie を暗号化しているため、初回に鍵の解除を求められることがあります。
- 取得した内容は自分の解析のためだけに使い、再配布しないでください。

## 字幕の取得について

`skills/video-thinking/bili-digest/scripts/fetch_bilibili.py`（Python 標準ライブラリのみ）が次の順で試します。

1. `--transcript-file`: 手元の `.srt` / `.vtt` / Bilibili 字幕 `.json` / `.txt`
2. Bilibili の CC/AI 字幕（API）。ログインは `--cookies-from-browser chrome`（ブラウザのログインを再利用）、`--cookies cookies.txt`、または環境変数 `BILI_SESSDATA`。
3. yt-dlp による字幕取得（API が弾かれたときの代替）
4. `--asr`: 音声をダウンロードして faster-whisper / openai-whisper で文字起こし。

ログイン確認だけなら `python3 skills/video-thinking/bili-digest/scripts/fetch_bilibili.py --check-login --cookies-from-browser chrome`。

**注意**: Bilibili は海外クラウドの IP からのアクセスを制限することがあります。クラウドセッションで取得できない場合は、自分の PC 上の Claude Code で実行するか、字幕ファイル／文字起こしを渡してください。ネットワーク許可が必要なホスト: `api.bilibili.com`, `www.bilibili.com`, `b23.tv`, `aisubtitle.hdslb.com`（字幕の配信元によっては `i0.hdslb.com` も）。

## 開発

```bash
npm install
npm test          # 取得スクリプトのオフラインテスト
npm run check     # SKILL.md frontmatter の検証
npm run sync      # スキル登録（plugin.json と .claude/skills/ を更新）
```

他プロジェクトへのインストール（Claude Code プラグインとして）:

```bash
claude plugin marketplace add paazuuu/skillshack
claude plugin install skillshack@skillshack
```

用語は [GLOSSARY.md](GLOSSARY.md) を参照。

## 同梱: mattpocock/skills

[mattpocock/skills](https://github.com/mattpocock/skills) を `vendor/mattpocock-skills/` に丸ごと同梱しています（MIT。取り込み元のコミットは `vendor/mattpocock-skills/VENDORED.md`）。本家が推奨している 27 スキル（`grilling`, `research`, `teach`, `to-spec`, `tdd`, `handoff` など）が `npm run sync` で登録され、このリポジトリで `/grilling` のように使えます。`misc/`・`in-progress/`・`deprecated/` は同梱のみで登録しません。

- 更新: `bash scripts/update-vendor.sh` → `npm run sync`
- 改造したいときは `vendor/` を直接編集せず、`skills/` にコピーして編集（同名なら `skills/` 側が優先）。`vendor/` は更新で上書きされます。
- 連携: `frame-problem` は `grilling` の手順で質問し、`thesis` は事実調査を `research` に、コードの成果物を `to-spec` → `tdd` に引き渡します。
- 注意: 同梱の `code-review` は Claude Code 組み込みの `/code-review` と同じ名前です。

## Credits

`vendor/mattpocock-skills/` は [mattpocock/skills](https://github.com/mattpocock/skills)（MIT License, © 2026 Matt Pocock）の複製です。構成・`scripts/check-frontmatter.mjs`・`frame-problem` の質問ラウンド書式も同プロジェクトを参考・改変しています。
