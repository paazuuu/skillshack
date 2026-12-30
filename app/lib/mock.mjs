// Demo engine: writes placeholder outputs so the UI can be tried without calling Claude.
// Enabled with SKILLSHACK_ENGINE=mock (or automatically when the `claude` CLI is missing).
// Every file it writes is marked as demo output.
import { mkdirSync, writeFileSync, existsSync, readdirSync, readFileSync, appendFileSync } from "node:fs";
import { join } from "node:path";
import { LENSES, ROOT } from "./paths.mjs";
import { projectDir, stageDir, readJSON, writeJSON } from "./projects.mjs";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const DEMO = "> ⚠ デモエンジンの出力です（SKILLSHACK_ENGINE=mock）。実際の解析では Claude Code が書きます。\n\n";

export async function mockRun(p, stage, extra, log) {
  const dir = projectDir(p.id);
  const sdir = stageDir(p.id, stage);
  const history = readJSON(join(sdir, "history.json"), []);
  const round = history.filter((h) => h.questions.some((q) => q.kind !== "upload")).length;
  const done = (summary, outputs = [], more = {}) => writeJSON(join(sdir, "result.json"), { status: "done", summary, outputs, ...more });
  const ask = (questions, summary, outputs = [], more = {}) => {
    writeJSON(join(sdir, "questions.json"), { questions });
    writeJSON(join(sdir, "result.json"), { status: "needs-input", summary, outputs, ...more });
  };
  const step = async (msg) => {
    log(msg);
    await sleep(400);
  };

  if (stage.startsWith("t-")) return mockTool(p, p.tools[stage], round, { dir, ask, done, step });

  if (stage === "digest") {
    const outs = [];
    for (const t of extra.transcripts || []) {
      const f = join(ROOT, t.folder, "digest.md");
      if (t.cachedDigest && existsSync(f)) {
        await step(`♻ 確定済みの ${t.folder}/digest.md を再利用`);
        outs.push(`${t.folder.replace(`projects/${p.id}/`, "")}/digest.md`);
        continue;
      }
      for (const part of t.parts || []) await step(`🔧 Read ${t.folder}/${part}`);
      await step(`🔧 Read ${t.folder}/transcript.md`);
      writeFileSync(join(ROOT, t.folder, "tags.json"), JSON.stringify({ tags: ["確認待ち", "検証の外部化", "時間軸"] }) + "\n");
      writeFileSync(f, `${DEMO}# ${t.url}\n\n## 一行要約\n（デモ）動画の主張の一行要約。\n\n## 観点\n### V1. ボトルネックの所在\n- **主張**: 詰まっているのは供給ではなく検証。\n- **根拠**: [01:23] 「…」\n\n### V2. 時間軸のずれ\n- **主張**: 設計者と利用者で時間軸が違う。\n- **根拠**: [05:40] 「…」\n`);
      outs.push(`${t.folder.replace(`projects/${p.id}/`, "")}/digest.md`);
    }
    if (round === 0) {
      return ask(
        (extra.transcripts || []).map((t, i) => ({
          id: `v${i + 1}`, kind: "confirm", title: `観点の確認: 動画 ${i + 1}`,
          body: "**三行要約**\n1. 問題提起\n2. 核心の主張\n3. 示唆\n\n**観点**\n- V1 ボトルネックの所在\n- V2 時間軸のずれ",
          recommendation: "この観点で確定",
        })),
        "ダイジェストを作成しました。観点を確認してください。", outs,
      );
    }
    return done("観点を確定しました。", outs);
  }

  if (stage === "lens") {
    const name = `demo-lens-${p.id.slice(-6)}`;
    await step("🔧 Skill lens-forge");
    const ldir = join(LENSES, name);
    mkdirSync(ldir, { recursive: true });
    writeFileSync(join(ldir, "SKILL.md"), `---\nname: ${name}\ndescription: "（デモ）作ることより確かめることが詰まっている箇所を探すレンズ。Use when a project stalls despite enough resources."\n---\n\n${DEMO}詰まりを供給ではなく検証として見よ。\n\n## 問い\n1. 作ることより確かめることが詰まっている箇所はどこか (V1)\n2. 設計者と利用者で時間軸はどう違うか (V2)\n\n## 使ってはいけない場面\n- 供給そのものが物理的に不足しているとき\n- 検証コストがゼロに近い領域\n`);
    await step("🔧 Skill lens-extend");
    writeFileSync(join(ldir, "EXTENSIONS.md"), `${DEMO}# 発展\n\n## E1. 検証の外部化\n- **操作**: 抽象度の上下\n- **命題**: 検証を外部化すると速度が上がるはずだ。\n`);
    writeFileSync(join(dir, "themes.json"), JSON.stringify({ themes: [
      { kind: "題材に近い", theme: "（デモ）確認待ちを減らす", problem: "早く出したいのに確認待ちで止まっている", usage: "担当者が週次の会議で使う", resultShape: ["実行チェックリスト"], why: "V1 が詰まりの場所を示す" },
      { kind: "他分野へ応用", theme: "（デモ）独学の答え合わせを仕組みにする", problem: "勉強しているのに正しいか分からない", usage: "学習者が毎日の終わりに使う", resultShape: ["学習計画"], why: "V2 の時間軸のずれが学習にも当てはまる" },
    ] }, null, 2));
    const outputs = [`skills/lenses/${name}/SKILL.md`, `skills/lenses/${name}/EXTENSIONS.md`];
    if (round === 0) {
      return ask([{ id: "lens", kind: "confirm", title: `レンズ「${name}」の確認`, body: "**核心命題**: 詰まりを供給ではなく検証として見よ。\n\n**問い**\n1. …\n2. …\n\n**最も強い発展**: E1 検証の外部化", recommendation: "このレンズで確定" }],
        "レンズを作成しました。", outputs, { lenses: [name] });
    }
    return done("レンズを確定しました。", outputs, { lenses: [name] });
  }

  if (stage === "frame") {
    await step("🔧 Skill frame-problem");
    if (round === 0) {
      return ask([
        { id: "q1", kind: "decision", title: "成功の判定", body: "何が観察されたら解けたと言えますか？", recommendation: "3 か月で処理時間が半分になる", options: ["3 か月で処理時間が半分になる", "関係者全員が同じ手順で動ける"] },
        { id: "q2", kind: "text", title: "変えられない制約", body: "予算・人員・期限など、変えられないものは？", recommendation: "追加予算なし、担当 1 名" },
      ], "フレームの第 1 ラウンドです。");
    }
    writeFileSync(join(dir, "FRAME.md"), `${DEMO}# Frame: ${p.purpose.theme || p.title}\n\n- **問題**: ${p.purpose.problem || "（デモ）"}\n- **結果の形**: ${(p.purpose.resultShape || []).join("、")}\n- **用法**: ${p.purpose.usage || "（デモ）"}\n- **回答**: ${JSON.stringify(history.at(-1)?.answers || {})}\n`);
    return done("FRAME.md を書きました。", ["FRAME.md"]);
  }

  if (stage === "usage") {
    await step("🔧 Skill skill-usage");
    writeFileSync(join(dir, "USAGE.md"), `${DEMO}# ${(p.lenses || []).join(", ")} の使い方 — ${p.purpose.theme || p.title}\n\n## 呼び出し方\n\n\`\`\`\n/${p.lenses?.[0] || "lens"} 〈状況〉で詰まっている箇所を洗い出して\n\`\`\`\n`);
    return done("USAGE.md を書きました。", ["USAGE.md"]);
  }

  if ((stage === "thesis" || stage === "blueprint") && extra.revise) {
    const target = stage === "thesis" ? "THESIS.md" : extra.revise.target;
    await step(`🔧 Read ${extra.revise.file}`);
    await step(`🔧 Edit ${target}`);
    const n = (extra.revise.findings || []).length;
    appendFileSync(join(dir, target), `\n## 改訂履歴\n- ${new Date().toISOString().slice(0, 10)}: 審査 ${extra.revise.file} の指摘 ${n} 件を反映（デモ）\n${(extra.revise.findings || []).map((f) => `  - ${f.section || ""} ${f.issue}`).join("\n")}\n`);
    return done(`審査の指摘 ${n} 件を反映して ${target} を改訂しました。`, [target]);
  }

  if (stage === "thesis") {
    await step("🔧 Skill thesis");
    mkdirSync(join(dir, "deliverable"), { recursive: true });
    writeFileSync(join(dir, "APPLY.md"), `${DEMO}# 適用ログ\n`);
    writeFileSync(join(dir, "THESIS.md"), `${DEMO}# 検証の外部化による停滞の解消\n\n## 要旨\n（デモ）\n\n## 3. 中心命題\n> 停滞の原因は作業量ではなく確認待ちである。\n\n## 7. 実現可能な用法\n| 段階 | 誰が | いつ | 何をする |\n|---|---|---|---|\n| 最初の一歩 | 担当者 | 24h 以内 | 確認待ちの一覧を作る |\n`);
    writeFileSync(join(dir, "deliverable", "checklist.md"), `${DEMO}# チェックリスト\n- [ ] 確認待ちの一覧を作る\n`);
    writeFileSync(join(dir, "trials.json"), JSON.stringify({ trials: [
      { title: "確認待ちの一覧を作る", action: "（デモ）担当者が、確認待ちを 1 枚の一覧にする", when: "今日", hypothesis: "停滞の半分以上が確認待ちである", metric: "停滞の件数と、そのうち確認待ちの件数", stop: "確認待ちが 2 割未満なら命題を見直す" },
      { title: "朝会で一覧を見る", action: "（デモ）朝会で 5 分だけ一覧を見る", when: "2 週間", hypothesis: "停滞が週 2 件減る", metric: "週ごとの停滞件数" },
    ] }));
    if (round === 0) {
      return ask([{ id: "t1", kind: "confirm", title: "中心命題の確認", body: "> 停滞の原因は作業量ではなく確認待ちである。\n\n**動画からの差分**: 動画は検証の重要性まで。本稿は外部化の手順を加える。\n\n**最初の一歩**: 確認待ちの一覧を作る", recommendation: "この論考で確定" }],
        "論考と成果物を作成しました。", ["THESIS.md", "APPLY.md", "deliverable/checklist.md"]);
    }
    return done("論考を確定しました。", ["THESIS.md", "APPLY.md", "deliverable/checklist.md"]);
  }

  if (stage === "blueprint") {
    await step("🔧 Skill blueprint");
    const bdir = join(dir, "blueprints");
    mkdirSync(bdir, { recursive: true });
    const n = existsSync(bdir) ? readdirSync(bdir).length + 1 : 1;
    const file = `blueprints/${String(n).padStart(2, "0")}-demo.md`;
    writeFileSync(join(dir, file), `---\ntitle: ${extra.request || "全体設計図"}\nkind: process\n---\n\n${DEMO}# ${extra.request || "全体設計図"}\n\n## 全体像\n\n\`\`\`mermaid\nflowchart LR\n  A[確認待ち一覧] --> B{外部化できる?}\n  B -- はい --> C[チェックリスト化]\n  B -- いいえ --> D[担当者を決める]\n  C --> E[週次で計測]\n  D --> E\n\`\`\`\n\n## 構成要素\n| 要素 | 責務 | 担当 |\n|---|---|---|\n| 一覧 | 確認待ちの可視化 | 担当者 |\n`);
    return done("設計図を作成しました。", [file]);
  }
}

const INTERACTIVE = new Set(["grilling", "grill-with-docs", "to-questionnaire", "wayfinder", "retro", "teach"]);

async function mockTool(p, run, round, { dir, ask, done, step }) {
  const t = run.tool;
  await step(`🔧 Skill ${t}`);
  if (t === "review") return mockReview(p, run, { dir, done, step });
  if (t === "learn") return mockLearn(p, round, { dir, ask, done, step });
  if (t === "navigator") {
    const next = ["digest", "lens", "frame", "usage", "thesis", "blueprint"].find((k) => p.stages[k].status !== "done");
    const thesisReview = p.reviews?.["THESIS.md"];
    const recs = [
      ...(next ? [{ type: "stage", key: next, title: `「${next}」段階を進める`, reason: "未完了の段階が残っています" }] : []),
      ...(p.stages.thesis.status === "done" && !thesisReview ? [{ type: "tool", key: "review", title: "論考を独立審査にかける", reason: "論考が完成していますが、まだ審査を受けていません", input: { target: "THESIS.md" } }] : []),
      ...(thesisReview?.verdict === "revise" ? [{ type: "stage", key: "thesis", title: "審査の指摘を反映する", reason: `審査の判定が revise です（重大 ${(thesisReview.findings || []).filter((f) => f.severity === "重大").length} 件）` }] : []),
      ...(p.stages.thesis.status === "done" && !p.outcomeCount ? [{ type: "stage", key: "outcomes", title: "最初の一歩を実行して結果を記録する", reason: "論考は仮説です。実行記録がまだありません" }] : []),
      ...(p.outcomeCount ? [{ type: "tool", key: "learn", title: "実行記録を検証してレンズに還元する", reason: `実行記録が ${p.outcomeCount} 件あります` }] : []),
      { type: "tool", key: "grilling", title: "目的（FRAME）を徹底質問で詰める", reason: "成功の判定がまだ観察可能な形になっていません", input: { target: "FRAME.md", topic: "成功の判定を観察可能にする" } },
      { type: "tool", key: "retro", title: "システムの振り返り", reason: "再実行が多い段階があります" },
    ].slice(0, 3);
    writeFileSync(join(dir, "NAVI.md"), `${DEMO}# 次の一手\n\n${recs.map((r, i) => `${i + 1}. **${r.title}** — ${r.reason}`).join("\n")}\n`);
    return done("診断しました。推奨は 3 つです。", ["NAVI.md"], { recommendations: recs });
  }
  if (INTERACTIVE.has(t) && round === 0) {
    return ask([
      { id: "q1", kind: "decision", title: "（デモ）最初の分かれ道", body: `**${t}** の第 1 ラウンドです。対象: ${run.input?.target || run.input?.topic || "案件全体"}`, recommendation: "A 案で進める", options: ["A 案で進める", "B 案で進める"] },
      { id: "q2", kind: "text", title: "（デモ）補足", body: "前提として押さえておくべきことは？", recommendation: "特になし" },
    ], `${t}: 第 1 ラウンドの質問です。`);
  }
  const out = { grilling: "grills/demo.md", "grill-with-docs": "GLOSSARY.md", "to-questionnaire": "questionnaires/demo.md", research: "research/demo.md", perspectives: `perspectives/${(run.input?.target || "FRAME.md").replace(/\//g, "_")}`, teach: "teach/MISSION.md", "wait-what": "explain/demo.md", wayfinder: ".scratch/demo/map.md", "to-spec": ".scratch/demo/spec.md", "to-tickets": ".scratch/demo/issues/01-demo.md", prototype: "prototypes/demo/README.md", wizard: "wizards/demo.sh", handoff: "HANDOFF.md", retro: "RETRO.md" }[t] || `tools/${t}.md`;
  mkdirSync(join(dir, out, ".."), { recursive: true });
  writeFileSync(join(dir, out), `${DEMO}# ${t}\n\n依頼: ${run.input?.topic || ""}\n対象: ${run.input?.target || ""}\n`);
  return done(`${t} を実行しました。`, [out]);
}

const AXES = ["traceability", "novelty", "argument", "feasibility", "testability"];

async function mockReview(p, run, { dir, done, step }) {
  const target = run.input?.target || "THESIS.md";
  await step(`🔧 Read ${target}`);
  await step("🔧 Read FRAME.md");
  const text = existsSync(join(dir, target)) ? readFileSync(join(dir, target), "utf8") : "";
  const revised = text.includes("改訂履歴") && process.env.SKILLSHACK_MOCK_REVIEW !== "revise"; // tests: a review that never passes
  const scores = Object.fromEntries(AXES.map((a, i) => [a, revised ? 4 : [4, 3, 2, 3, 2][i]]));
  const findings = revised
    ? [{ severity: "軽", section: "§要旨", issue: "要旨が長い", fix: "3 文に縮める" }]
    : [
        { severity: "重大", section: "§3 中心命題", issue: "反証条件が観察できない形で書かれている", fix: "「2 週間で確認待ちの件数が減らなければ誤り」のように、試行期間内に数えられる形にする" },
        { severity: "中", section: "§7 用法", issue: "最初の一歩の担当者が曖昧", fix: "役職か名前で 1 人に決める" },
        { severity: "軽", section: "§要旨", issue: "動画の言い換えに近い文がある", fix: "動画からの差分を要旨の 1 文目に置く" },
      ];
  const verdict = revised ? "pass" : "revise";
  const stamp = new Date().toISOString().replace(/[-:]/g, "").slice(0, 13).replace("T", "-");
  const file = `reviews/${target.replace(/\.md$/, "").replace(/\//g, "_")}-${stamp}.md`;
  mkdirSync(join(dir, "reviews"), { recursive: true });
  const total = Object.values(scores).reduce((a, b) => a + b, 0);
  writeFileSync(join(dir, file), `${DEMO}# 審査: ${target}\n\n- 判定: ${verdict}\n- 合計: ${total} / 25\n\n## 指摘\n${findings.map((f, i) => `${i + 1}. **${f.severity}** ${f.section}: ${f.issue} → ${f.fix}`).join("\n")}\n`);
  return done(`判定 ${verdict}（${total}/25）。${findings[0].issue}`, [file], { review: { target, file, verdict, scores, findings } });
}

async function mockLearn(p, round, { dir, ask, done, step }) {
  await step("🔧 Read outcomes.json");
  const lens = p.lenses?.[0];
  if (round === 0) {
    if (lens && existsSync(join(LENSES, lens))) {
      appendFileSync(join(LENSES, lens, "EVIDENCE.md"), `${existsSync(join(LENSES, lens, "EVIDENCE.md")) ? "" : `# ${lens} の実績\n\n`}- △ ${new Date().toISOString().slice(0, 10)} ${p.title}: 中心命題 → 記録 ${p.outcomeCount || 0} 件、まだ未確定（デモ）\n`);
    }
    writeFileSync(join(dir, "LEARNING.md"), `${DEMO}## ${new Date().toISOString().slice(0, 10)} 検証\n\n| 命題 | 判定 | 根拠 | 次に記録すべきこと |\n|---|---|---|---|\n| 停滞の原因は確認待ち | 未確定 | ${p.outcomeCount || 0} 件 | 確認待ちの件数を週次で |\n`);
    return ask([{ id: "l1", kind: "confirm", title: "レンズへの変更案", body: `**${lens || "レンズ"}** の「使ってはいけない場面」に追加:\n\n- 確認者が 1 人しかいない現場（外部化の相手がいない）`, recommendation: "この変更を適用" }],
      "検証しました。レンズへの変更案を確認してください。", ["LEARNING.md"]);
  }
  if (lens && existsSync(join(LENSES, lens, "SKILL.md"))) {
    appendFileSync(join(LENSES, lens, "SKILL.md"), "- 確認者が 1 人しかいない現場（外部化の相手がいない）（learn で追加・デモ）\n");
  }
  const recs = [
    { type: "stage", key: "outcomes", title: "確認待ちの件数を週次で記録する", reason: "中心命題が未確定。判定に必要な指標が足りません" },
    { type: "tool", key: "grilling", title: "撤退基準を詰め直す", reason: "記録から、撤退基準が曖昧なことが分かりました", input: { target: "THESIS.md", topic: "撤退基準を観察可能にする" } },
  ];
  return done("検証結果をレンズに還元しました。", ["LEARNING.md", ...(lens ? [`skills/lenses/${lens}/EVIDENCE.md`] : [])], { recommendations: recs });
}
