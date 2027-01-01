# skillshack — 動画の観点で問題を解くスキル

Bilibili・YouTube などの動画から **観点**（問題の切り取り方）を抽出し、それを他の問題にも使える **思考スキル（レンズ）** として梱包し、動画の先まで **発展** させ、あなたのテーマに適用して **論文形式の論考** と **実際に使える成果物** を作るためのエージェントスキル群です。

構成と書き方は [mattpocock/skills](https://github.com/mattpocock/skills) に倣っています（小さく、組み合わせ可能で、各段階でユーザーが判断を握る）。

```
URL ──/bili-digest──▶ ダイジェスト ──/lens-forge──▶ レンズ ──/lens-extend──▶ 発展
テーマ ──/frame-problem──▶ フレーム ──/thesis──▶ 論考 + 成果物
                      /video-thesis が全体を順に進める
```

## 画面（UI）で使う

```bash
./install.sh       # macOS / Linux（Windows: powershell -ExecutionPolicy Bypass -File .\install.ps1）
npm start          # http://localhost:4321 を開く
```

インストーラは Node.js 22+ と Python 3.10+ を確認し、`.venv` に `yt-dlp[default]` と、**この PC に合う文字起こし**（Apple Silicon は mlx-whisper、それ以外は faster-whisper。入れるかは確認します）を入れ、設定にその Python を書き込みます。足りないものと入れ方は `npm run doctor` でいつでも確認できます。手動なら `npm install` → `npm start` だけでも動きます（字幕の自動取得には `pip install "yt-dlp[default]"`）。

| 画面 | できること |
|---|---|
| 起動画面 | URL を貼って案件を作成・解析開始。案件一覧で全案件の進み具合（6 段階）と要回答を一目で確認 |
| START 入力 | URL の追加・削除、字幕が自動で取れないときの字幕ファイル添付 |
| STEP 1 解析 | 字幕取得 → 観点と要約の抽出。観点はフォームで承認／修正指示 |
| STEP 2 スキル化 | 観点をレンズ（`/名前` で呼べるスキル）に梱包・発展。自動登録 |
| STEP 3 目的 | **動画に合わせたテーマ候補**から選ぶか自分で書く。テーマ・問題・求める結果の形・用法を入力 → 足りない点だけ推奨付きの質問ラウンド |
| STEP 4 使い方 | 新しいスキルの、目的に合わせた使い方ガイド `USAGE.md` |
| STEP 5 論考 | 独自の主張・反論・実行計画と成果物 |
| STEP 6 設計図 | 依頼文から設計図（Mermaid 図付き）を何枚でも |
| 独立審査（論考・設計図の画面） | 別の Claude が 5 軸で採点し指摘を出す。指摘を選んで「反映して改訂」 |
| LOOP 実行・検証 | やってみた結果を記録 →「検証してレンズに還元」 |
| NAVI ナビ・道具 | 「次の一手」の推奨と、mattpocock スキル 13 種・視点会議・視点作り（女娲）の実行・履歴 |
| OUTPUT 成果物 | 案件フォルダの全ファイルを閲覧・ダウンロード。**Obsidian・Notion に書き出す** |
| 動画（上部メニュー） | 解析したすべての動画のライブラリ。題名・投稿者・主題タグで検索、「この動画で新しい案件」 |

- **おまかせモード**: 起動画面か案件の上部で「おまかせで論考まで」「おまかせで設計図まで」を選ぶと、確認の質問に推奨どおり答えながら自動で進みます。論考まで済んだ案件から設計図だけ続けることもできます。テーマが空欄なら、その動画のテーマ候補の先頭を使います。止まるのは、字幕が取れない・推奨のない質問・エラー・費用の上限（既定 $10、「設定」で変更）のときと、最後の確認だけです。**「論考まで」は論考の承認をあなたに残し、「設計図まで」は論考も自動で承認**して、終わってから両方を確認します。設計図は 1 枚で、種類はテーマに合わせて選びます。論考の前には **視点会議** を 1 回行います（「設定」で切れます）。**論考と設計図は、書き手とは別の Claude が独立審査**し、要改訂なら指摘を直して再審査します（改訂はそれぞれ最大 2 回。「設定」で審査ごと切れます）。それでも論考に指摘が残れば、設計図に進む前に止まります。対応すると続きから進みます。自動で決めたことは一覧で残ります。終わった後は、実行結果を記録するたびに検証（`learn`）が自動で走ります。レンズは全案件で共有するので、その変更だけは承認してから適用します。
- **時刻のリンク**: ダイジェスト・論考などの `[mm:ss]` は、元の動画のその場面（`?t=秒`）へのリンクになります。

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
| `CLAUDE_MODEL` / `CLAUDE_ALLOWED_TOOLS` | ヘッドレス実行のモデル（設定画面で段階ごとに選んでいないとき）・許可ツール |
| `SKILLSHACK_RECOVER` | 再起動時に中断した実行を `resume`（既定）/ `off`（中断として表示） |
| `SKILLSHACK_CHUNK_CHARS` | 字幕を分割する長さ（文字、既定 40000） |
| `BILI_SESSDATA` | Bilibili の AI 字幕取得用 Cookie（秘密情報。QR ログインやブラウザのログインが使えない環境向け） |

## 審査と、実行 → 検証 → 改善の輪

論考は仮説です。良い仮説かを **独立審査** で確かめ、実際にやった結果で **検証** し、分かったことを **スキルに戻す** ことで、使うほど結果に近づきます。

- **独立審査（`/review`）**: 書き手とは別の Claude が**新しい会話**で（書き手のプロンプト・ログ・質疑は読ませずに）、論考・設計図を 5 軸で 1〜5 点に採点します: 追跡可能性（主張が動画・発展・フレームに辿れるか）、動画からの差分、論証の強さ、実現可能性、検証可能性（反証条件・撤退基準）。指摘は重大度付きで、選んだものを「反映して改訂」すると論考・設計図が**改訂モード**で直され、改訂履歴が残ります。設定で「自動で審査」をオンにすると、完成・改訂のたびに審査されます。
- **実行・検証（LOOP）**: 「最初の一歩」などを実行したら、やったこと・結果・指標・自己評価を記録します（`outcomes.json` / `OUTCOMES.md`）。論考と一緒に「試すこと」（`trials.json`）の一覧ができ、「結果を記録」を押すと予定が記録欄に入ります。**結果は実際にやった人だけが書きます**（Claude は作りません）。
- **検証してレンズに還元（`/learn`）**: 記録を論考の命題と突き合わせて「支持 / 反証 / 未確定」を判定し（`LEARNING.md`）、レンズの `EVIDENCE.md` に実績を追記します。前提が崩れた場合の「使ってはいけない場面」の追加などレンズ本体の変更は、**承認したものだけ**適用されます。レンズは全案件で共有されるので、次の案件では実績つきのスキルとして使われます（スキル画面に ✔ △ ✖ の数を表示）。
- ナビ（`/navigator`）は、審査がない・判定が要改訂・実行記録がない・記録があるのに検証していない、を見つけて次の一手として推奨します。

## 費用と再起動

- **会話の継続**: 各実行の Claude の会話 ID を記録し、同じ段階の質疑の続きは `claude -p --resume` で同じ会話を続けます（動画やスキルを読み直さない）。既定では、案件ごとに 1 つの会話を最大 4 段階まで引き継ぎます（設定で変更可）。審査だけは独立性のため常に新しい会話です。継続できない会話は自動で新しい会話でやり直します。
- **段階ごとのモデル**: 設定画面で段階ごとに haiku / sonnet / opus を選べます。「推奨の組み合わせ」は、考える段階（スキル化・論考・審査）に opus、整える段階（使い方）に haiku を使います。
- **費用の表示**: 各段階・道具の画面に費用・回数・モデル・キャッシュ読込量、案件の見出しと一覧に案件の合計、設定画面に全体の合計を表示します（Claude Code が報告する概算）。
- **動画の再利用**: 同じ動画（BV 番号）の字幕と、確定したダイジェストを `cache/videos/` に保存し、別の案件では取得・文字起こし・要約を省略します（設定でオフにできます）。
- **長い動画**: 字幕が長いと自動で分割し（`transcript.part-NN.md`）、部分ごとに観点メモを作ってから統合します。一度に全部を読まないので、長い動画でも途中で質が落ちにくくなります。
- **再起動しても戻る**: 実行の入力と状態はすべてファイルにあるので、サーバーを再起動すると、待機中だった実行は再開し、実行中だった実行は同じ会話を「中断されたので続きから」と再開します（`SKILLSHACK_RECOVER=off` なら中断として表示だけ）。途中だったダウンロードは中断として表示されます。

## 隔離環境で動かす（Docker Sandboxes・任意）

Claude は無人で動き、動画の字幕や Web ページなど他人が書いた文章を読みます。その影響がこの PC に及ばないよう、[Docker Sandboxes](https://docs.docker.com/sandboxes-cli/)（`sbx`）の小さな仮想マシンの中で Claude を動かせます。**既定はオフ**で、使わなくても機能は変わりません。

- **中から見えるもの**: `projects/` `skills/` `digests/` `theses/` `cache/`（書き込み可）と `vendor/` `.claude/` `docs/` `scripts/`（読むだけ）。ホームフォルダと `app/`（Cookie・Notion のトークン・この画面のプログラム）は見えません。
- **この PC に残るもの**: 画面のサーバー、動画の取得、文字起こし、Notion・Obsidian への書き出し。
- **必要なもの**: macOS 14 以降（Apple シリコン）/ Windows 11 / Ubuntu 24.04 以降（KVM）、無料の Docker アカウント。Docker Desktop は不要です。
- **準備**: 設定画面の「隔離環境」に、この PC 用のコマンドが順に出ます。「動作を確認」が成功したらチェックを入れて保存します。
- 隔離環境が使えないときは、理由を出して止まります。黙ってこの PC での実行に切り替えることはありません。
- 案件・スキルのフォルダは共有しているので、その中のファイルは隔離環境からも変更・削除できます。
- 通信は sbx の規則に従います。調べものの Web ページが開けないときは `sbx policy log skillshack` で確かめられます。
- 切り替えた直後は前の会話を引き継げないので、新しい会話でやり直します。「振り返りとシステム改善」の道具は `app/` を読めないため、隔離をオフにして使ってください。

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
| URL | Bilibili の URL・BV 番号・b23.tv、YouTube・TED など yt-dlp が対応するサイトの URL。字幕を自動取得 |
| **⬇ 音声 / ⬇ 動画** | URL からファイルをダウンロードして案件（`projects/<id>/media/`）に保存。「設定」のブラウザのログインを使用。進み具合を表示し、「PC に保存」で手元にも保存できる。動画は ffmpeg が必要 |
| **📎 添付** | 自分でダウンロードした動画・音声（mp4 / m4a / mp3 / mkv / flv / wav など）か字幕（srt / vtt / json / txt）。URL なしの行でも可。大きなファイルもそのまま送れる（進捗表示あり） |

動画・音声ファイルは、この PC の Whisper で文字起こししてから解析します。モデルは「設定」の既定「自動」で、この PC の性能から選びます（Apple Silicon → MLX、NVIDIA GPU → VRAM に応じて large-v3-turbo / small、CPU → RAM に応じて small / base / tiny）。解析を確定すると、文字起こしに使った動画・音声ファイルは削除します（字幕は残る。「設定」で変更可）。

## Notion に書き出す

「設定」→「Notion に書き出す」の手順で、内部インテグレーションのトークンと書き出し先のページを登録し、案件の「成果物」画面で **Notion に書き出す** を押します。

- 指定したページの下にデータベース「skillshack 案件」を作り、案件ごとに 1 行（テーマ・問題・動画・タグ・審査・実行記録）。行の中に、ダイジェスト・字幕・論考・設計図・スキルなどのページが入ります。時刻は元動画へのリンク、Mermaid 図は Notion でも図になります。
- 書き出し直すと、行は更新、**中身が変わったページだけ作り直し**ます。古いページは Notion のゴミ箱に移るので、Notion 側で書き足した内容もそちらに残ります。書き足すときは別のページにするのが安全です。
- トークンは `app/notion.local.json`（権限 600、Git には入らない）にだけ保存します。内容が Notion に送られるのは、ボタンを押したときだけです。

## Obsidian に書き出す

「設定」で Vault のフォルダを指定し、案件の「成果物」画面で **Obsidian に書き出す** を押すと、`<Vault>/skillshack/` に次を書きます（それ以外の場所には書きません。書き出し直すと上書き）。

- `案件/<案件名>/`: ダイジェスト・字幕・論考・設計図・審査・実行記録などのノート。プロパティ（種類・案件・動画・元 URL）と、動画の主題タグ付き。時刻は元動画へのリンク
- `案件/<案件名>/<案件名>.md`: その案件の目次（テーマ・審査の判定・実行記録の数と、各ノートへのリンク）
- `レンズ/<名前>.md`: 案件で使ったスキル（SKILL・発展・実績をまとめて 1 枚）
- `索引.md`: すべての案件とレンズの入口


**いちばん簡単なのは QR コードでのログイン**です。「設定」→「QR コードを表示」を押し、スマホの Bilibili アプリで読み取って「确认登录」を押すだけ。パスワードは入力も保存もしません。受け取ったログインの Cookie は `app/bili-cookies.txt`（権限 600、Git には入らない）にだけ保存され、字幕取得と yt-dlp が使います（有効期限は約半年。「ログアウト」で削除）。ブラウザの設定より優先されます。

ブラウザから読む方法もあります。UI の「設定」で、Bilibili にログイン済みのブラウザ（chrome / chromium / edge / brave / firefox など）を選ぶと、そのブラウザの Cookie をこの PC の中で読んで使います（読み取りと復号は yt-dlp）。

- 412 エラー（リスク制御）を避け、ログインが必要な AI 字幕も取得します。
- **ファイルを用意する必要はありません。** 字幕が取れない動画は、自動で音声だけをダウンロードしてこの PC の Whisper で文字起こしします（音声は終了後に削除。「設定」でオフにできます）。部品が未導入のときは、画面の「準備して文字起こしする」を一度押すと `.venv` に入れて、そのまま解析を再開します。同じカードから QR コードやブラウザでのログインもできます。
- 必要なもの: `python3 -m pip install -U yt-dlp`（文字起こしも使うなら `faster-whisper` と ffmpeg）。「設定」画面で導入状況とログイン状態（ユーザー名）を確認できます。
- Linux の Chrome 系は OS の鍵（GNOME Keyring / KWallet）で Cookie を暗号化しているため、初回に鍵の解除を求められることがあります。
- 取得した内容は自分の解析のためだけに使い、再配布しないでください。

## 字幕の取得について

`skills/video-thinking/bili-digest/scripts/fetch_bilibili.py`（Python 標準ライブラリのみ）が次の順で試します。

1. `--transcript-file`: 手元の `.srt` / `.vtt` / Bilibili 字幕 `.json` / `.txt`
2. Bilibili の CC/AI 字幕（API）。ログインは `--cookies-from-browser chrome`（ブラウザのログインを再利用）、`--cookies cookies.txt`、または環境変数 `BILI_SESSDATA`。
3. yt-dlp による字幕取得（API が弾かれたときの代替）
4. `--asr`: 音声をダウンロードして文字起こし（mlx-whisper / faster-whisper / openai-whisper。モデルは PC に合わせて自動）。

Bilibili 以外の URL（YouTube・TED など）は yt-dlp で情報を読み、同梱の video-to-notes の規則で字幕を選びます（人が付けた字幕 → 自動字幕、言語は 中文 → 英語 → 日本語 → 韓国語の順）。出力先は `<出力>/<サイト>-<ID>/`（例: `youtube-dQw4w9WgXcQ`）。YouTube には Node.js 22+ か Deno が要ります。この PC のおすすめモデルは `fetch_bilibili.py --probe-asr` で確認できます。

**字幕が取れないとき、メタデータや概要欄から要約を作ることはしません**（観点のでっち上げを防ぐため）。理由を示して、字幕ファイル・ログイン・文字起こしのどれかを頼みます。

ログイン確認だけなら `python3 skills/video-thinking/bili-digest/scripts/fetch_bilibili.py --check-login --cookies-from-browser chrome`。

**注意**: Bilibili は海外クラウドの IP からのアクセスを制限することがあります。クラウドセッションで取得できない場合は、自分の PC 上の Claude Code で実行するか、字幕ファイル／文字起こしを渡してください。ネットワーク許可が必要なホスト: `api.bilibili.com`, `www.bilibili.com`, `b23.tv`, `aisubtitle.hdslb.com`（字幕の配信元によっては `i0.hdslb.com` も）。

## 開発

```bash
npm install
npm test          # 取得スクリプトとライブラリ・書き出しのオフラインテスト
npm run check     # SKILL.md frontmatter と evals/evals.json の検証
npm run doctor    # この PC に足りないもの
npm run sync      # スキル登録（plugin.json と .claude/skills/ を更新）
```

他プロジェクトへのインストール（Claude Code プラグインとして）:

```bash
claude plugin marketplace add paazuuu/skillshack
claude plugin install skillshack@skillshack
```

用語は [GLOSSARY.md](GLOSSARY.md) を参照。自前スキルの期待される振る舞いの例は `evals/evals.json`（スキルを直したら、新しい会話でプロンプトを試して照合する）。

## 同梱: mattpocock/skills

[mattpocock/skills](https://github.com/mattpocock/skills) を `vendor/mattpocock-skills/` に丸ごと同梱しています（MIT。取り込み元のコミットは `vendor/mattpocock-skills/VENDORED.md`）。本家が推奨している 27 スキル（`grilling`, `research`, `teach`, `to-spec`, `tdd`, `handoff` など）が `npm run sync` で登録され、このリポジトリで `/grilling` のように使えます。`misc/`・`in-progress/`・`deprecated/` は同梱のみで登録しません。

- 更新: `bash scripts/update-vendor.sh` → `npm run sync`
- 改造したいときは `vendor/` を直接編集せず、`skills/` にコピーして編集（同名なら `skills/` 側が優先）。`vendor/` は更新で上書きされます。
- 連携: `frame-problem` は `grilling` の手順で質問し、`thesis` は事実調査を `research` に、コードの成果物を `to-spec` → `tdd` に引き渡します。
- 注意: 同梱の `code-review` は Claude Code 組み込みの `/code-review` と同じ名前です。

## 同梱: nuwa-skill（女娲）

[nuwa-skill](https://github.com/paazuuu/nuwa-skill) を `vendor/nuwa-skill/` に同梱しています（MIT。画像などは除く）。人物の思考法をスキルにする道具と、できあがった 15 の視点が入っています。次の 3 か所で使います。

- **視点会議（`/perspectives`）**: 案件に合う 2〜3 人の考え方を選び、反論・盲点・取り入れる手を `perspectives/` に書きます。論考はその宿題に一つずつ答えます。おまかせでは論考の前に自動で、手動では「目的」「論考」「設計図」の画面のボタンから。**公開資料から抽出した考え方を当てるもので、本人の発言や見解ではありません。**
- **視点を作る（`/huashu-nuwa`）**: 合う人がいないとき、人物や分野を調べて `skills/perspectives/` に新しい視点を作ります。ウェブ調査を重ねるため時間と費用がかかり、最初に規模を選びます。おまかせでは自動実行しません。
- **レンズ作りの基準**: 「スキルを読まない Claude でも言えることは捨てる」「手順は見て分かる動作で書く」を `lens-forge` に取り入れました。

同梱の視点の一覧は `skills/video-thinking/perspectives/INDEX.md`。更新: `bash scripts/update-vendor.sh nuwa-skill` → `npm run sync`

## 同梱: KIRVO-REPORTING/video-to-notes

[video-to-notes](https://github.com/KIRVO-REPORTING/video-to-notes) を `vendor/video-to-notes/` に同梱し（MIT。`docs/` は除く）、字幕取得の部品として使っています（`skills/video-thinking/bili-digest/scripts/vtn_bridge.py`）: PC 性能に合わせた Whisper の選択、字幕トラックの選択、YouTube の JavaScript 実行環境。ほかに次の考え方を取り入れました: 動画ライブラリと主題タグ（`tags.json`）、時刻のリンク、Obsidian への書き出し、インストーラと診断、「URL だけでもすぐ始める」「字幕がないのにメタデータで代用しない」の規則、`evals.json`、処理後のメディア削除。Notion への書き出しも、案件単位の形で作り直しています（`app/lib/notion.mjs`）。

- 更新: `bash scripts/update-vendor.sh video-to-notes`

## Credits

`vendor/mattpocock-skills/` は [mattpocock/skills](https://github.com/mattpocock/skills)（MIT License, © 2026 Matt Pocock）の複製です。構成・`scripts/check-frontmatter.mjs`・`frame-problem` の質問ラウンド書式も同プロジェクトを参考・改変しています。

`vendor/video-to-notes/` は [KIRVO-REPORTING/video-to-notes](https://github.com/KIRVO-REPORTING/video-to-notes)（MIT License, © 2026 KIRVO-REPORTING）の複製です。`install.sh` / `install.ps1`・`evals/evals.json`・Obsidian 書き出し・タグの規則も同プロジェクトを参考にしています。

`vendor/nuwa-skill/` は [paazuuu/nuwa-skill](https://github.com/paazuuu/nuwa-skill)（原作: [alchaincyf/nuwa-skill](https://github.com/alchaincyf/nuwa-skill)、MIT License, © 2026 花叔）の複製です。`lens-forge` の選別の基準も同プロジェクトを参考にしています。
