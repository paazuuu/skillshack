# skillshack — 動画の観点で問題を解くスキル

Bilibili の動画から **観点**（問題の切り取り方）を抽出し、それを他の問題にも使える **思考スキル（レンズ）** として梱包し、動画の先まで **発展** させ、あなたのテーマに適用して **論文形式の論考** と **実際に使える成果物** を作るためのエージェントスキル群です。

構成と書き方は [mattpocock/skills](https://github.com/mattpocock/skills) に倣っています（小さく、組み合わせ可能で、各段階でユーザーが判断を握る）。

```
URL ──/bili-digest──▶ ダイジェスト ──/lens-forge──▶ レンズ ──/lens-extend──▶ 発展
テーマ ──/frame-problem──▶ フレーム ──/thesis──▶ 論考 + 成果物
                      /video-thesis が全体を順に進める
```

## 使い方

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
| `/video-thesis` | 上の全工程を関門付きで進める | — |

生成されたレンズは `node scripts/sync-skills.mjs` で登録され、以後 `/<レンズ名>` として単独で呼び出せます（別のテーマにも再利用できる）。

## 字幕の取得について

`skills/video-thinking/bili-digest/scripts/fetch_bilibili.py`（Python 標準ライブラリのみ）が次の順で試します。

1. `--transcript-file`: 手元の `.srt` / `.vtt` / Bilibili 字幕 `.json` / `.txt`
2. Bilibili の CC/AI 字幕。AI 字幕はログインが必要なことが多いので、環境変数 `BILI_SESSDATA` に自分の SESSDATA Cookie 値を設定してください（秘密情報です。コミットしないこと）。
3. `--asr`: `yt-dlp` と `openai-whisper` が入っていれば音声から文字起こし。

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

## Credits

構成・`scripts/check-frontmatter.mjs`・`frame-problem` の質問ラウンド書式は [mattpocock/skills](https://github.com/mattpocock/skills)（MIT License, © Matt Pocock）を参考・改変しています。
