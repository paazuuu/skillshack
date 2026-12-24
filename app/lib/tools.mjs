// Toolkit: mattpocock/skills (and the navigator) runnable per project from the UI.
// Each run is a "unit" with key t-<id>, sharing the stage machinery (questions, history, log).

export const TOOLS = [
  { key: "navigator", skill: "navigator", group: "ナビ", label: "次の一手", fields: [],
    desc: "案件の現状を診断し、次にやるべき段階・スキルを理由付きで推奨する" },

  { key: "review", skill: "review", group: "審査・検証", label: "独立審査", fields: ["target"], own: true, fresh: true,
    desc: "書き手と別の Claude（新しい文脈）が、論考・設計図を追跡可能性・動画からの差分・論証・実現可能性・検証可能性で採点し、指摘を出す",
    out: "reviews/<対象>-<日時>.md" },
  { key: "learn", skill: "learn", group: "審査・検証", label: "検証してレンズに還元", fields: [], own: true,
    desc: "実行記録を論考の命題と突き合わせて判定し、レンズに実績（EVIDENCE.md）と「使ってはいけない場面」を戻す",
    out: "LEARNING.md, skills/lenses/*/EVIDENCE.md" },

  { key: "grilling", skill: "grilling", group: "質問で詰める", label: "徹底質問（grilling）", fields: ["target", "topic"],
    desc: "計画・論考・設計図を設計ツリーで質問し、合意に至るまで詰める。推奨付きの質問がラウンドごとに届く",
    out: "grills/<slug>.md" },
  { key: "grill-with-docs", skill: "grill-with-docs", group: "質問で詰める", label: "質問＋用語・決定の記録", fields: ["target", "topic"],
    desc: "徹底質問しながら、確定した用語を GLOSSARY.md、重要な決定を ADR として案件に残す",
    out: "GLOSSARY.md, docs/adr/" },
  { key: "to-questionnaire", skill: "to-questionnaire", group: "質問で詰める", label: "他者向け質問票", fields: ["topic"],
    desc: "自分だけでは答えられないことを、詳しい人に答えてもらう質問票（Markdown）にする",
    out: "questionnaires/<slug>.md" },

  { key: "research", skill: "research", group: "調べる・学ぶ", label: "一次情報で調査", fields: ["topic"],
    desc: "一次情報にあたって調べ、出典付きの Markdown にまとめる", out: "research/<slug>.md" },
  { key: "teach", skill: "teach", group: "調べる・学ぶ", label: "学習（teach）", fields: ["topic"],
    desc: "動画やスキルのテーマを、目的に沿ったレッスン（HTML）と記録で段階的に身につける", out: "teach/" },
  { key: "wait-what", skill: "wait-what", group: "調べる・学ぶ", label: "やさしく説明し直す", fields: ["target"],
    desc: "わかりにくい成果物を、短い文と用語集の言葉で説明し直す", out: "explain/<slug>.md" },

  { key: "wayfinder", skill: "wayfinder", group: "計画して作る", label: "道筋の地図（wayfinder）", fields: ["topic"],
    desc: "大きすぎる取り組みを決定チケットの地図にし、一つずつ解いて道筋を明らかにする", out: ".scratch/<effort>/map.md" },
  { key: "to-spec", skill: "to-spec", group: "計画して作る", label: "仕様書にする", fields: ["target", "topic"],
    desc: "設計図や決定事項を、実装に渡せる仕様書にする", out: ".scratch/<feature>/spec.md" },
  { key: "to-tickets", skill: "to-tickets", group: "計画して作る", label: "チケットに分割", fields: ["target"],
    desc: "仕様・計画を、依存関係付きの小さなチケットに分割する", out: ".scratch/<feature>/issues/" },
  { key: "prototype", skill: "prototype", group: "計画して作る", label: "使い捨て試作", fields: ["topic"],
    desc: "設計上の疑問を、動く使い捨ての試作で確かめる", out: "prototypes/<slug>/" },
  { key: "wizard", skill: "wizard", group: "計画して作る", label: "手順ウィザード", fields: ["topic"],
    desc: "人間にしかできない手順を、順に案内する対話式の bash スクリプトにする", out: "wizards/" },

  { key: "handoff", skill: "handoff", group: "引き継ぐ・改善する", label: "引き継ぎ書", fields: ["topic"],
    desc: "案件の現状を、別の Claude セッションや人が続きから始められる引き継ぎ書にする", out: "HANDOFF.md" },
  { key: "retro", skill: "retro", group: "引き継ぐ・改善する", label: "振り返りとシステム改善", fields: ["topic"],
    desc: "この案件の進み方を振り返り、スキルやプロトコル（システム自体）の改善案を出し、承認したものを適用する",
    out: "RETRO.md" },
];
export const toolOf = (k) => TOOLS.find((t) => t.key === k);

const SPECIAL = {
  review: (dir, p, input) => [
    `審査対象: \`${dir}/${input.target || "THESIS.md"}\`。採点は \`${dir}/reviews/\` に、REVIEW-FORMAT.md どおり書き、\`result.json\` の \`review\` に機械可読で入れる（\`target\` は案件フォルダからの相対パス）。`,
    `**独立性のため、\`${dir}/stages/\`（書き手のプロンプト・ログ・質疑）は読まない。** 読むのは対象・FRAME.md・digests・レンズ・outcomes.json（あれば）だけ。`,
    "質問は不要。終わったら done。",
  ].join("\n"),
  learn: (dir, p) => [
    `実行記録: \`${dir}/outcomes.json\`（読みやすい写し: OUTCOMES.md）。この案件のレンズ: ${(p.lenses || []).map((l) => `\`skills/lenses/${l}/\``).join(", ") || "（なし）"}`,
    `出力: \`${dir}/LEARNING.md\`（上に追記）、各レンズの \`EVIDENCE.md\`（追記のみ）、\`result.json\` の \`recommendations\`（navigator と同じ形式、最大 3）。`,
    `未確定の命題は、次に試すことを \`${dir}/trials.json\` に追加する（\`thesis\` スキルの「試すこと」の形式。既存の項目は消さない・題を変えない。結果は書かない）。`,
    "レンズの SKILL.md・EXTENSIONS.md の変更案は confirm で示し、承認されたもの（history.json で accept: true）だけを適用する。",
  ].join("\n"),
  navigator: (dir) => `出力: \`${dir}/NAVI.md\` と、\`result.json\` の \`recommendations\`（navigator スキルの形式）。質問は不要。`,
  "grill-with-docs": (dir) => `用語は \`${dir}/GLOSSARY.md\`、決定は \`${dir}/docs/adr/NNNN-<slug>.md\` に記録する（docs/agents/domain.md）。終わったら合意内容の要約を \`${dir}/grills/<slug>.md\` に書く。`,
  grilling: (dir) => `フロンティアが空になったら（共有理解に達したら）、合意内容・決定・残った疑問を \`${dir}/grills/<slug>.md\` にまとめて done。`,
  "to-questionnaire": (dir) => `質問票は \`${dir}/questionnaires/<slug>.md\` に書く（スキル既定のカレントディレクトリではなく）。`,
  research: (dir) => `調査結果は \`${dir}/research/<slug>.md\` に書く。バックグラウンドエージェントは使わず、この実行の中で調べてよい。`,
  teach: (dir) => `教える作業場は \`${dir}/teach/\`。今回の実行では MISSION.md・RESOURCES.md と最初のレッスン 1 本まで作り、続きは次の実行で行う。レッスンの使命は案件の目的（project.json の purpose）に結びつける。`,
  "wait-what": (dir) => `説明し直した文書を \`${dir}/explain/<slug>.md\` に書く（日本語の、短く平易な文で。案件の GLOSSARY.md があればその用語で）。`,
  wayfinder: (dir) => `issue tracker は local markdown、場所は \`${dir}/.scratch/\`（docs/agents/issue-tracker.md）。まず地図とチケットを作り、ユーザーの判断が要るチケットは questions.json で聞く。一回の実行で解けるのはフロンティアの数枚まで。`,
  "to-spec": (dir) => `issue tracker は local markdown、場所は \`${dir}/.scratch/\`（docs/agents/issue-tracker.md）。`,
  "to-tickets": (dir) => `issue tracker は local markdown、場所は \`${dir}/.scratch/\`（docs/agents/issue-tracker.md）。`,
  prototype: (dir) => `試作は \`${dir}/prototypes/<slug>/\` に置き、何を確かめ何が分かったかを同じフォルダの README.md に書く。`,
  wizard: (dir) => `ウィザードは \`${dir}/wizards/<slug>.sh\` に書く。実行はしない（構文チェック \`bash -n\` まで）。`,
  handoff: (dir) => `引き継ぎ書は一時ディレクトリではなく \`${dir}/HANDOFF.md\` に書く。`,
  retro: (dir) => [
    `振り返りの対象は、このコーディングセッションではなく**この案件の実行記録**: \`${dir}/stages/*/\`（prompt.md・log.jsonl・history.json・result.json）と成果物。`,
    "改善の対象は**このシステム自身**: `skills/video-thinking/*`、`app/HEADLESS.md`、`skills/lenses/*`、`docs/agents/*`。`vendor/` は変更しない（変えたいときは `skills/` にコピー）。",
    `候補を重要度順に \`${dir}/RETRO.md\` に書き、どれを適用するかを questions.json で聞く（kind: text、推奨は適用すべき番号）。`,
    "回答があれば、承認された候補だけを適用し、変更したファイルと理由を RETRO.md に追記して done。",
  ].join("\n"),
};

export function buildToolPrompt(p, run) {
  const t = toolOf(run.tool);
  const dir = `projects/${p.id}`;
  const sdir = `${dir}/stages/${run.key}`;
  const input = run.input || {};
  const skillPath = t.skill === "navigator" || t.own
    ? `skills/video-thinking/${t.skill}/SKILL.md`
    : `vendor/mattpocock-skills/skills/*/${t.skill}/SKILL.md`;
  const arg = [input.topic, input.target ? `（対象: ${dir}/${input.target}）` : ""].filter(Boolean).join(" ");
  return `/${t.skill} ${arg}

---

## 実行の前提（UI からの起動）

- 上のスラッシュコマンドが展開されていなければ、\`${skillPath}\` を読んでその手順に従う。
- 案件: 「${p.title}」 フォルダ \`${dir}/\`（状態は \`${dir}/project.json\`、目的は purpose）
- 主な成果物: FRAME.md / USAGE.md / THESIS.md / blueprints/ / digests/*/digest.md（あれば）
${input.target ? `- 対象ファイル: \`${dir}/${input.target}\`\n` : ""}${input.topic ? `- ユーザーの依頼: ${input.topic}\n` : ""}- ${SPECIAL[t.key]?.(dir, p, input) || ""}

## ユーザーとのやり取り

このスキルがユーザーに質問する箇所は、ヘッドレス実行プロトコルどおり \`${sdir}/questions.json\` に書いて終了する。
質問の作り方はスキルの流儀に従う（grilling 系なら、そのラウンドのフロンティアだけを、推奨の答えを付けて。選択肢があれば decision、自由回答は text）。
過去のラウンドの質問と回答は \`${sdir}/history.json\`。終了時は必ず \`${sdir}/result.json\`。
`;
}
