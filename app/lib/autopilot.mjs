// おまかせモード: which recommendations may be taken without the user, and when to stop for them.
// Pure decisions only; runner.mjs acts on them.
export const AUTO_STAGES = ["digest", "lens", "frame", "usage", "thesis"];
export const MAX_ROUNDS = 6;

const text = (v) => (typeof v === "string" ? v.trim() : "");

/** { answers, taken } when every question can take its recommendation, else { stop } with the reason. */
export function decide(stage, questions, rounds = 0) {
  if (!questions?.length) return { stop: "質問の内容を読めませんでした" };
  if (questions.some((q) => q.kind === "upload")) return { stop: "字幕を取れなかった動画があります" };
  // The one gate that always stays with the user: the finished thesis.
  if (stage === "thesis" && questions.every((q) => q.kind === "confirm")) return { final: true };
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
