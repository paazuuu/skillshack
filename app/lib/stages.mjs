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

/** おまかせモード: nobody checks the recommendations before they are used, so they must be safe to take. */
function autoNote(p) {
  return p.auto?.on ? ["",
    "## おまかせモード",
    "質問は人が見ずに `recommendation` のまま採用される。そのため:",
    "- 質問は本当に必要なものだけにし、すべてに採用してよい `recommendation` を付ける。",
    "- ユーザー本人にしか分からない事実（数値・経歴・予算など）を推奨として作らない。一般的で控えめな前提を置き、「仮定」と明記して成果物の「仮定したこと」や「限界と今後」に残す。前提すら置けないときだけ `recommendation` を空にする（そこで止まってユーザーに聞く）。",
  ] : [];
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
      ...autoNote(p),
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
        .map((t) => `- ${t.url || "（ファイル）"} → \`${t.folder}/transcript.md\`${t.ok ? "" : "（取得失敗: " + t.error + "）"}` +
          (t.cachedDigest ? "\n  - **他の案件で確定済みの digest.md があります**（キャッシュ）。作り直さず、この案件の目的に照らして足りない観点があれば追記するだけにする。" : "") +
          (t.parts?.length ? `\n  - **長い動画（${t.parts.length} 分割）**: transcript.md を一度に読まない。\`${t.parts.join("`, `")}\` を順に読み、各 part の観点メモ（タイムスタンプ付き）を \`${t.folder}/notes.md\` に追記してから、notes.md をもとに digest.md を書く（map → reduce）。` : ""))
        .join("\n");
      return `\`bili-digest\` スキルの手順 2〜4 を実行する（手順 1 の取得は UI 側で済ませた）。

取得済みの字幕:
${list}

各動画について \`${dir}/digests/<ID>/digest.md\` を DIGEST-FORMAT.md どおりに書き、同じフォルダに \`tags.json\`（主題タグ 3〜8 個、出所・作業のラベルは禁止）を書く。
字幕が空・壊れている動画は、メタデータや推測で埋めず、その旨を質問で知らせる。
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
あわせて、この案件の動画とレンズから **テーマ候補** を \`${dir}/themes.json\` に書く（\`lens-forge\` の「テーマ候補」の形式。毎回作り直す）。次の「目的」画面でユーザーが選ぶ。

関門:
- 核心命題の候補が複数あるときは \`decision\` で選ばせる（推奨付き）。
- 完成後、レンズの核心命題・問いの一覧・最も強い発展 3 つ・最も大胆な発展 1 つを \`confirm\` で示す。
${footer}`;
    case "frame":
      return `\`frame-problem\` スキル（質問の進め方は \`grilling\`）を実行する。

ユーザーが UI で入力した目的:
${purposeText}

使えるレンズ: ${(p.lenses || []).join(", ") || "（skills/lenses/ を確認）"}
テーマ候補: \`${dir}/themes.json\`（あれば）。テーマが未入力なら、最初の質問を \`decision\` にしてこの候補から推奨付きで選ばせる。ファイルがなければダイジェストとレンズから候補を作る。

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
      if (extra.revise) return revisePrompt(p, "THESIS.md", extra.revise, footer);
      return `\`thesis\` スキルを実行する。

入力: \`${dir}/FRAME.md\`、\`${dir}/USAGE.md\`、レンズ ${(p.lenses || []).join(", ")}、\`${dir}/digests/\`
視点会議: \`${dir}/perspectives/FRAME.md\`（あれば読み、「論考への宿題」P1… に一つずつ答える。取り入れたか退けたかと理由を APPLY.md に書く）
出力: \`${dir}/APPLY.md\`、\`${dir}/THESIS.md\`、\`${dir}/deliverable/\`
あわせて「実現可能な用法」から **試すこと** を \`${dir}/trials.json\` に書く（\`thesis\` スキルの「試すこと」の形式）。予定だけを書き、結果は書かない。
事実が足りず調べられないものは \`text\` 質問で聞く。
自己点検を通したら、中心命題・動画からの差分・最初の一歩を \`confirm\` で示す。
${footer}`;
    case "blueprint":
      if (extra.revise) return revisePrompt(p, extra.revise.target, extra.revise, footer);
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

/** 改訂モード: apply a reviewer's findings to THESIS.md or one blueprint. */
function revisePrompt(p, target, revise, footer) {
  const dir = `projects/${p.id}`;
  const skill = target.startsWith("blueprints/") ? "blueprint" : "thesis";
  const picked = (revise.findings || []).map((f, i) => `${i + 1}. **${f.severity || ""}** ${f.section || ""}: ${f.issue} → ${f.fix}`).join("\n");
  return `\`${skill}\` スキルの **改訂モード** で \`${dir}/${target}\` を直す（新しいファイルは作らない）。

審査: \`${dir}/${revise.file}\`（独立した審査役の採点と指摘）
ユーザーが反映を選んだ指摘:
${picked || "（すべて）"}
${revise.note ? `\nユーザーの補足: ${revise.note}\n` : ""}
選ばれた指摘はすべて検討し、受け入れるものは本文と関連する成果物を直す。退けるものは理由を「限界と今後」（設計図なら末尾）に書く。
末尾に「改訂履歴」（日付・反映した指摘・退けた指摘）を追記する。${skill === "thesis" ? `\n用法・検証指標が変わったら \`${dir}/trials.json\`（試すこと）も合わせる。` : ""}
中心命題・全体構成が変わったときだけ、変更点を \`confirm\` で示す。それ以外は done で終了。
${footer}`;
}

/** Prompt for a round that resumes the stage's own Claude session (the full instructions are already in it). */
export function continuePrompt(p, stage, kind = "answer") {
  const { sdir, footer } = common(p, stage);
  const head = kind === "recover"
    ? "前回の実行はサーバーの再起動で中断された。この会話で受けた指示について、書きかけの成果物・questions.json・result.json の状態を確認し、続きから完了させる。"
    : `ユーザーが質問に回答した（\`${sdir}/history.json\` の最新ラウンド）。この会話で受けた指示の続きを行う。回答を反映し、必要なら次のラウンドの質問を出す。`;
  return `${head}\n${footer}`;
}
