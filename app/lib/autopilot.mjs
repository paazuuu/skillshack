// おまかせモード: which recommendations may be taken without the user, and when to stop for them.
// Pure decisions only; runner.mjs acts on them.
const TO_THESIS = ["digest", "lens", "frame", "usage", "thesis"];
/** The stages to run: up to the thesis, or on to one blueprint. */
export const autoStages = (until) => (until === "blueprint" ? [...TO_THESIS, "blueprint"] : TO_THESIS);
/** The kind of drawing differs with each video and theme, so it is chosen from the thesis. */
export const AUTO_BLUEPRINT = "論考の提案を実行するための全体設計図。図の種類（学習計画・業務フロー・システム構成・ロードマップなど）は、この案件のテーマと求める結果の形に最も合うものを選ぶ";
export const MAX_ROUNDS = 6;

const text = (v) => (typeof v === "string" ? v.trim() : "");

/** { answers, taken } when every question can take its recommendation, else { stop } with the reason. */
export function decide(stage, questions, rounds = 0, until = "thesis") {
  if (!questions?.length) return { stop: "質問の内容を読めませんでした" };
  if (questions.some((q) => q.kind === "upload")) return { stop: "字幕を取れなかった動画があります" };
  // The finished thesis stays with the user, unless they asked to go on to the blueprint.
  if (stage === "thesis" && until !== "blueprint" && questions.every((q) => q.kind === "confirm")) return { final: true };
  if (rounds >= MAX_ROUNDS) return { stop: `質問が ${MAX_ROUNDS} 回続いたため、確認をお願いします` };
  const answers = {}, taken = [];
  for (const q of questions) {
    if (q.kind === "confirm") answers[q.id] = { accept: true };
    else if (text(q.recommendation)) answers[q.id] = { value: text(q.recommendation) };
    else return { stop: `推奨のない質問があります: ${q.title || q.id}` };
    taken.push({ stage, title: text(q.title) || q.id, answer: q.kind === "confirm" ? "承認" : text(q.recommendation) });
  }
  return { answers, taken };
}

/** The first theme candidate fills only what the user left empty; null when there is nothing to fill. */
export function pickTheme(purpose, themes) {
  if (text(purpose?.theme) || !themes?.length) return null;
  const t = themes[0];
  return {
    ...purpose, theme: t.theme,
    problem: text(purpose?.problem) || t.problem,
    usage: text(purpose?.usage) || t.usage,
    resultShape: purpose?.resultShape?.length ? purpose.resultShape : t.resultShape,
  };
}

/** Stages whose document an independent reviewer checks, and how often a failed one is revised. */
export const CHECKED = ["thesis", "blueprint"];
export const MAX_REVISIONS = 2;

/**
 * What the review of a document asks for next. `hash` is the document as it is now, so an edit or a
 * revision calls for a new review and an unchanged one is never reviewed twice.
 * → "ok" | "review" | "failed" (a review ran but gave no result) | "left" (findings remain) | { revise: findings }
 */
export function checkStep({ hash, review, accepted, tried, revisions = 0 }) {
  if (!hash || accepted === hash) return "ok";
  if (review?.hash !== hash) return tried === hash ? "failed" : "review";
  if (review.verdict === "pass") return "ok";
  const all = review.findings || [];
  const heavy = all.filter((f) => f.severity !== "軽");
  const picked = heavy.length ? heavy : all;
  return picked.length && revisions < MAX_REVISIONS ? { revise: picked } : "left";
}

/** After an automatic run, results the user has recorded since the last check are checked by themselves. */
export function shouldLearn(auto, outcomes, runs) {
  if (!auto?.finished || auto.on) return false;
  // One lens proposal at a time: the user answers it before the next check.
  if (runs.some((r) => r.tool === "learn" && ["queued", "running", "needs-input"].includes(r.status))) return false;
  return outcomes.some((o) => (o.createdAt || "") > (auto.learnedAt || ""));
}
