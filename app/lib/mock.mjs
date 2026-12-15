// Demo engine: writes placeholder outputs so the UI can be tried without calling Claude.
// Enabled with SKILLSHACK_ENGINE=mock (or automatically when the `claude` CLI is missing).
// Every file it writes is marked as demo output.
import { mkdirSync, writeFileSync, existsSync, readdirSync } from "node:fs";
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
      await step(`🔧 Read ${t.folder}/transcript.md`);
      const f = join(ROOT, t.folder, "digest.md");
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

  if (stage === "thesis") {
    await step("🔧 Skill thesis");
    mkdirSync(join(dir, "deliverable"), { recursive: true });
    writeFileSync(join(dir, "APPLY.md"), `${DEMO}# 適用ログ\n`);
    writeFileSync(join(dir, "THESIS.md"), `${DEMO}# 検証の外部化による停滞の解消\n\n## 要旨\n（デモ）\n\n## 3. 中心命題\n> 停滞の原因は作業量ではなく確認待ちである。\n\n## 7. 実現可能な用法\n| 段階 | 誰が | いつ | 何をする |\n|---|---|---|---|\n| 最初の一歩 | 担当者 | 24h 以内 | 確認待ちの一覧を作る |\n`);
    writeFileSync(join(dir, "deliverable", "checklist.md"), `${DEMO}# チェックリスト\n- [ ] 確認待ちの一覧を作る\n`);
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
  if (t === "navigator") {
    const next = ["digest", "lens", "frame", "usage", "thesis", "blueprint"].find((k) => p.stages[k].status !== "done");
    const recs = [
      ...(next ? [{ type: "stage", key: next, title: `「${next}」段階を進める`, reason: "未完了の段階が残っています" }] : []),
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
  const out = { grilling: "grills/demo.md", "grill-with-docs": "GLOSSARY.md", "to-questionnaire": "questionnaires/demo.md", research: "research/demo.md", teach: "teach/MISSION.md", "wait-what": "explain/demo.md", wayfinder: ".scratch/demo/map.md", "to-spec": ".scratch/demo/spec.md", "to-tickets": ".scratch/demo/issues/01-demo.md", prototype: "prototypes/demo/README.md", wizard: "wizards/demo.sh", handoff: "HANDOFF.md", retro: "RETRO.md" }[t] || `tools/${t}.md`;
  mkdirSync(join(dir, out, ".."), { recursive: true });
  writeFileSync(join(dir, out), `${DEMO}# ${t}\n\n依頼: ${run.input?.topic || ""}\n対象: ${run.input?.target || ""}\n`);
  return done(`${t} を実行しました。`, [out]);
}
