// Stage definitions: order, dependencies, and the prompt each headless run receives.

export const STAGES = [
  { key: "digest", label: "解析", desc: "字幕を取得し、観点と要約を抽出", needs: [] },
  { key: "lens", label: "スキル化", desc: "観点を思考スキル（レンズ）に梱包し発展", needs: ["digest"] },
  { key: "frame", label: "目的", desc: "テーマ・求める結果の形・用法を確定", needs: ["lens"] },
  { key: "usage", label: "使い方", desc: "目的に合わせたスキルの使い方 MD", needs: ["frame"] },
  { key: "thesis", label: "論考", desc: "独自の主張・成果物・実行計画", needs: ["usage"] },
  { key: "blueprint", label: "設計図", desc: "構成・流れ・段階計画の設計図", needs: ["thesis"], repeatable: true },
];
export const STAGE_KEYS = STAGES.map((s) => s.key);
export const stageOf = (k) => STAGES.find((s) => s.key === k);

/** Stages after `key` (to mark stale when `key` is re-run). */
export function downstream(key) {
  const out = new Set();
  let grew = true;
  while (grew) {
    grew = false;
    for (const s of STAGES) {
      if (out.has(s.key)) continue;
      if (s.needs.includes(key) || s.needs.some((n) => out.has(n))) {
        out.add(s.key);
        grew = true;
      }
    }
  }
  return [...out];
}

function common(p, stage) {
  const dir = `projects/${p.id}`;
  const sdir = `${dir}/stages/${stage}`;
  return {
    dir,
    sdir,
    footer: [
      "",
      "## このラウンドの入出力",
      `- 案件フォルダ: \`${dir}/\`（案件情報: \`${dir}/project.json\`）`,
      `- 過去の質問と回答: \`${sdir}/history.json\`（存在すれば最初に読む）`,
      `- 質問を出すとき: \`${sdir}/questions.json\``,
      `- 終了時に必ず: \`${sdir}/result.json\``,
      "- 形式とルールはシステムプロンプトのヘッドレス実行プロトコルに従う。",
    ].join("\n"),
  };
}

export function buildPrompt(p, stage, extra = {}) {
  const { dir, footer } = common(p, stage);
  const purpose = p.purpose || {};
  const purposeText = [
    `- テーマ: ${purpose.theme || "（未入力）"}`,
    `- 解きたい問題: ${purpose.problem || "（未入力）"}`,
    `- 求める結果の形: ${(purpose.resultShape || []).join("、") || "（未入力）"}`,
    `- 用法（誰が・いつ・どう使う）: ${purpose.usage || "（未入力）"}`,
  ].join("\n");

  switch (stage) {
    case "digest": {
      const list = (extra.transcripts || [])
        .map((t) => `- ${t.url} → \`${t.folder}/transcript.md\`${t.ok ? "" : "（取得失敗: " + t.error + "）"}`)
        .join("\n");
      return `\`bili-digest\` スキルの手順 2〜4 を実行する（手順 1 の取得は UI 側で済ませた）。

取得済みの字幕:
${list}

各動画について \`${dir}/digests/<ID>/digest.md\` を DIGEST-FORMAT.md どおりに書く。
関門（手順 4）: 各動画の三行要約と観点一覧を、動画ごとに 1 つの \`confirm\` 質問として出す。
複数動画で観点が重なる・対立する場合は、それも別の質問で知らせる。
${footer}`;
    }
    case "lens":
      return `\`lens-forge\` → \`lens-extend\` の順に実行する。

入力: \`${dir}/digests/*/digest.md\`（すべて）
既存のレンズ: \`skills/lenses/\`（近いものがあれば新規作成せず拡張する）
出力: \`skills/lenses/<name>/SKILL.md\` と \`EXTENSIONS.md\`。\`result.json\` の \`lenses\` に名前を入れる。
登録（sync-skills）は UI 側で行うので実行しない。

関門:
- 核心命題の候補が複数あるときは \`decision\` で選ばせる（推奨付き）。
- 完成後、レンズの核心命題・問いの一覧・最も強い発展 3 つ・最も大胆な発展 1 つを \`confirm\` で示す。
${footer}`;
    case "frame":
      return `\`frame-problem\` スキル（質問の進め方は \`grilling\`）を実行する。

ユーザーが UI で入力した目的:
${purposeText}

使えるレンズ: ${(p.lenses || []).join(", ") || "（skills/lenses/ を確認）"}

入力済みの項目は推奨の根拠に使い、足りない枝・曖昧な枝だけを質問する（1 ラウンド最大 7 問）。
フロンティアが空になったら \`${dir}/FRAME.md\` を書き、その内容を \`confirm\` で確認する。確認済みなら done。
${footer}`;
    case "usage":
      return `\`skill-usage\` スキルを実行する。

対象レンズ: ${(p.lenses || []).join(", ")}
フレーム: \`${dir}/FRAME.md\`
出力: \`${dir}/USAGE.md\`（複数レンズなら 1 ファイルにレンズごとの章を立てる）
関門は不要（UI で閲覧・再生成できる）。done で終了してよい。
${footer}`;
    case "thesis":
      return `\`thesis\` スキルを実行する。

入力: \`${dir}/FRAME.md\`、\`${dir}/USAGE.md\`、レンズ ${(p.lenses || []).join(", ")}、\`${dir}/digests/\`
出力: \`${dir}/APPLY.md\`、\`${dir}/THESIS.md\`、\`${dir}/deliverable/\`
事実が足りず調べられないものは \`text\` 質問で聞く。
自己点検を通したら、中心命題・動画からの差分・最初の一歩を \`confirm\` で示す。
${footer}`;
    case "blueprint":
      return `\`blueprint\` スキルを実行する。

設計図の依頼: ${extra.request || "論考の提案を実行するための全体設計図"}
入力: \`${dir}/FRAME.md\`、\`${dir}/THESIS.md\`、\`${dir}/USAGE.md\`、レンズ ${(p.lenses || []).join(", ")}
既存の設計図: \`${dir}/blueprints/\`
出力: \`${dir}/blueprints/<slug>.md\`（新規ファイル。既存は上書きしない）
依頼が曖昧で種類が決まらないときだけ \`decision\` で聞く。それ以外は done で終了。
${footer}`;
    default:
      throw new Error(`unknown stage ${stage}`);
  }
}
