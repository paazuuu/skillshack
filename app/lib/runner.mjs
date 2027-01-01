// Job queue: runs stages for many projects in parallel (one job per project at a time).
//
// State lives on disk, so a restart loses nothing: each job's input is in stages/<key>/extra.json
// and its status in project.json. recover() re-queues whatever was queued or running.
// Cost: each run records its Claude session, model and cost; later rounds (and, by default, later
// stages of the same project) resume that session instead of starting cold.
import { spawn, spawnSync } from "node:child_process";
import { EventEmitter } from "node:events";
import { createHash, randomBytes } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { ROOT } from "./paths.mjs";
import { buildPrompt, continuePrompt, stageOf } from "./stages.mjs";
import { buildToolPrompt, councilFile, toolOf } from "./tools.mjs";
import {
  getProject, saveProject, setStage, markDownstreamStale, projectDir, stageDir,
  uploadFor, readJSON, writeJSON, isTool, createToolRun, listProjects, listThemes, listOutcomes,
} from "./projects.mjs";
import { AUTO_BLUEPRINT, CHECKED, MAX_REVISIONS, autoStages, checkStep, decide, pickTheme, shouldLearn } from "./autopilot.mjs";
import { mockRun } from "./mock.mjs";
import { spawnClaude, sandboxProblem } from "./sandbox.mjs";
import { fetchOptions, getSettings, modelFor, toolsReady } from "./settings.mjs";
import { mediaFor, recoverDownloads, deleteMediaFiles } from "./media.mjs";
import { videoKey, restore, storeTranscript, storeDigests, chunkTranscript } from "./cache.mjs";

export const events = new EventEmitter();
events.setMaxListeners(100);

const CFG = {
  engine: process.env.SKILLSHACK_ENGINE || (getSettings().sandbox || hasClaude() ? "claude" : "mock"),
  maxParallel: Math.max(1, Number(process.env.SKILLSHACK_PARALLEL || 2)),
  timeoutMin: Number(process.env.SKILLSHACK_TIMEOUT_MIN || 30),
  model: process.env.CLAUDE_MODEL || "",
  allowedTools: (process.env.CLAUDE_ALLOWED_TOOLS ||
    "Read,Write,Edit,Glob,Grep,Skill,WebSearch,WebFetch,Bash(python3:*),Bash(node:*),Bash(ls:*),Bash(mkdir:*),Bash(cat:*),Bash(bash -n:*)")
    .split(",").map((s) => s.trim()).filter(Boolean),
};

function hasClaude() {
  try {
    return spawnSync("claude", ["--version"], { stdio: "ignore" }).status === 0;
  } catch {
    return false;
  }
}

const queue = []; // { projectId, stage, extra }
const running = new Map(); // projectId -> { stage, child, startedAt }

export function status() {
  return {
    engine: CFG.engine,
    maxParallel: CFG.maxParallel,
    running: [...running.entries()].map(([projectId, r]) => ({ projectId, stage: r.stage, startedAt: r.startedAt })),
    queued: queue.map(({ projectId, stage }) => ({ projectId, stage })),
  };
}

function emit(projectId, type, data = {}) {
  events.emit("event", { projectId, type, ...data });
}

function log(projectId, stage, line) {
  const dir = stageDir(projectId, stage);
  mkdirSync(dir, { recursive: true });
  const entry = { t: new Date().toISOString(), line };
  appendFileSync(join(dir, "log.jsonl"), JSON.stringify(entry) + "\n");
  emit(projectId, "log", { stage, entry });
}

export const logLine = (projectId, stage, line) => log(projectId, stage, line);

export function readLog(projectId, stage) {
  const p = join(stageDir(projectId, stage), "log.jsonl");
  if (!existsSync(p)) return [];
  return readFileSync(p, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));
}

const unitOf = (p, key) => (isTool(key) ? p.tools[key] : p.stages[key]) || {};

function push(projectId, stage, extra) {
  const dir = stageDir(projectId, stage);
  mkdirSync(dir, { recursive: true });
  writeJSON(join(dir, "extra.json"), extra); // persisted: a restart re-queues with the same input
  queue.push({ projectId, stage, extra });
  setStage(projectId, stage, { status: "queued", error: null });
  emit(projectId, "project");
}

export function enqueue(projectId, stage, extra = {}) {
  const p = getProject(projectId);
  if (isTool(stage)) {
    if (!p.tools[stage]) throw Object.assign(new Error("unknown tool run"), { status: 404 });
    push(projectId, stage, extra);
    return pump();
  }
  const def = stageOf(stage);
  if (!def) throw Object.assign(new Error("unknown stage"), { status: 400 });
  for (const n of def.needs) {
    if (p.stages[n]?.status !== "done") {
      throw Object.assign(new Error(`先に「${stageOf(n).label}」を完了してください`), { status: 409 });
    }
  }
  if (stage === "digest" && !p.urls.some((u, i) => u || uploadFor(projectId, i) || mediaFor(projectId, i))) {
    throw Object.assign(new Error("URL かファイルを 1 つ以上入力してください"), { status: 400 });
  }
  if (running.get(projectId)?.stage === stage || queue.some((j) => j.projectId === projectId && j.stage === stage)) {
    throw Object.assign(new Error("この段階はすでに実行中です"), { status: 409 });
  }
  push(projectId, stage, extra);
  pump();
}

/** Start a fresh run: clears the question history unless continuing a round. */
export function startFresh(projectId, stage, extra = {}) {
  const dir = stageDir(projectId, stage);
  for (const f of ["history.json", "questions.json", "result.json", "log.jsonl"]) rmSync(join(dir, f), { force: true });
  enqueue(projectId, stage, extra);
}

/** Start a mattpocock (or own) tool run for a project. */
export function startTool(projectId, tool, input = {}) {
  if (!toolOf(tool)) throw Object.assign(new Error("unknown tool"), { status: 400 });
  if (tool === "learn" && getProject(projectId).auto) setAuto(projectId, { learnedAt: new Date().toISOString() });
  const run = createToolRun(projectId, tool, input);
  enqueue(projectId, run.key, {});
  return run;
}

export function cancel(projectId, stage) {
  if (getProject(projectId).auto?.on) setAuto(projectId, { on: false, waiting: null, ended: "中止しました" });
  const i = queue.findIndex((j) => j.projectId === projectId && j.stage === stage);
  if (i >= 0) queue.splice(i, 1);
  const r = running.get(projectId);
  if (r?.stage === stage && r.child) {
    r.cancelled = true;
    r.child.stop ? r.child.stop() : r.child.kill("SIGTERM");
  }
  setStage(projectId, stage, { status: "idle", error: "中止しました" });
  emit(projectId, "project");
}

/** Record the user's answers; finish without re-running when they only approved confirmations. */
export function answer(projectId, stage, answers) {
  const dir = stageDir(projectId, stage);
  const q = readJSON(join(dir, "questions.json"));
  if (!q) throw Object.assign(new Error("未回答の質問はありません"), { status: 409 });
  const history = readJSON(join(dir, "history.json"), []);
  history.push({ questions: q.questions, answers, answeredAt: new Date().toISOString() });
  writeJSON(join(dir, "history.json"), history);
  rmSync(join(dir, "questions.json"), { force: true });

  const onlyApprovals = q.questions.every(
    (qq) => qq.kind === "confirm" && answers[qq.id]?.accept === true && !answers[qq.id]?.value,
  );
  // learn applies lens changes, and nuwa builds the skill, only after approval: an approval there still needs a run.
  const needsRun = isTool(stage) && ["learn", "nuwa"].includes(getProject(projectId).tools[stage]?.tool);
  if (onlyApprovals && !needsRun) {
    if (getProject(projectId).auto?.on) acceptAsIs(projectId, stage);
    const result = readJSON(join(dir, "result.json"), {});
    writeJSON(join(dir, "result.json"), { ...result, status: "done" });
    setStage(projectId, stage, { status: "done", summary: result.summary || "承認しました" });
    afterDone(projectId, stage, result);
    emit(projectId, "project");
    advance(projectId);
    return { rerun: false };
  }
  enqueue(projectId, stage, readJSON(join(dir, "extra.json"), {}));
  return { rerun: true };
}

// ------------------------------------------------------------ おまかせ --

function setAuto(projectId, fields) {
  const p = getProject(projectId);
  p.auto = { ...p.auto, ...fields };
  saveProject(p);
  emit(projectId, "project");
}

/** Run by itself to the thesis or the blueprint, taking each recommendation (resuming keeps the list of decisions). */
export function startAuto(projectId, target, { accept = false } = {}) {
  const p = getProject(projectId);
  const until = target === "blueprint" || (!target && p.auto?.until === "blueprint") ? "blueprint" : "thesis";
  if (accept) acceptAsIs(projectId, "thesis"); // "go on with this thesis": the user has seen it
  if (autoStages(until).every((k) => p.stages[k].status === "done") && !nextCheck(getProject(projectId), until)) throw Object.assign(new Error(`${stageOf(until).label}まで完了しています`), { status: 409 });
  setAuto(projectId, { on: true, until, waiting: null, ended: null, finished: false, tried: {}, revisions: {}, costStart: p.costTotal || 0, decisions: p.auto?.decisions || [] });
  advance(projectId);
}

export function stopAuto(projectId) {
  setAuto(projectId, { on: false, waiting: null, ended: "手動に切り替えました" });
}

/** The document a review of this stage reads, and its fingerprint (null while there is none). */
function checkTarget(p, stage) {
  const target = stage === "thesis" ? "THESIS.md"
    : (p.stages[stage].outputs || []).find((o) => o.startsWith("blueprints/"))
      || readJSON(join(stageDir(p.id, stage), "extra.json"), {}).revise?.target;
  return { target, hash: target ? hashOf(p.id, target) : null };
}
function hashOf(projectId, target) {
  const f = join(projectDir(projectId), target);
  return existsSync(f) ? createHash("sha256").update(readFileSync(f)).digest("hex").slice(0, 16) : null;
}

/** The user takes this version whatever the review said: it is not reviewed or revised again. */
function acceptAsIs(projectId, stage) {
  if (!CHECKED.includes(stage)) return;
  const p = getProject(projectId);
  setAuto(projectId, { accepted: { ...p.auto?.accepted, [stage]: checkTarget(p, stage).hash } });
}

/** The first finished document that still has to pass its review: { stage, target, hash, step }, or null. */
function nextCheck(p, until) {
  if (!getSettings().autoCheck) return null;
  for (const stage of CHECKED.filter((k) => autoStages(until).includes(k))) {
    const { status } = p.stages[stage];
    const questions = status === "needs-input" ? readJSON(join(stageDir(p.id, stage), "questions.json"), {})?.questions : null;
    const written = status === "done" || (questions?.length && questions.every((q) => q.kind === "confirm"));
    if (!written) continue;
    const { target, hash } = checkTarget(p, stage);
    const step = checkStep({ hash, review: p.reviews?.[target], accepted: p.auto?.accepted?.[stage], tried: p.auto?.tried?.[stage], revisions: p.auto?.revisions?.[stage] });
    if (step !== "ok") return { stage, target, hash, step };
  }
  return null;
}

const points = (r) => {
  const v = Object.values(r?.scores || {}).map(Number).filter(Number.isFinite);
  return v.length ? `（${v.reduce((a, b) => a + b, 0)}/${v.length * 5}）` : "";
};

/** Start the review, or the revision it asked for. */
function runCheck(projectId, { stage, target, hash, step }) {
  const p = getProject(projectId);
  if (step === "review") {
    setAuto(projectId, { tried: { ...p.auto.tried, [stage]: hash } });
    startTool(projectId, "review", { target });
    return log(projectId, stage, `🤖 おまかせ: 独立審査を開始します（${target}）`);
  }
  const n = (p.auto.revisions?.[stage] || 0) + 1;
  const r = p.reviews[target];
  setAuto(projectId, { revisions: { ...p.auto.revisions, [stage]: n } });
  startFresh(projectId, stage, { revise: { file: r.file, target, findings: step.revise, note: "" } });
  takeDecisions(projectId, [{ stage, title: `独立審査で要改訂${points(r)}`, answer: `指摘 ${step.revise.length} 件を反映して改訂（${n} 回目）` }]);
}

function finishAuto(projectId, until) {
  const p = getProject(projectId);
  const left = autoStages(until).filter((k) => CHECKED.includes(k)).some((k) => {
    const { target, hash } = checkTarget(p, k);
    const r = p.reviews?.[target];
    return r && r.hash === hash && r.verdict !== "pass";
  });
  const what = until === "blueprint" ? "設計図までできました。論考と設計図" : "論考ができました。内容";
  setAuto(projectId, { on: false, waiting: null, finished: true, ended: `${what}を確認してください${left ? "（独立審査の指摘が残っています）" : ""}` });
  learnFromRecords(projectId); // recorded while it was still running
}

/** Check newly recorded results. Changes to a lens stay a question to the user: lenses are shared by all projects. */
function learnFromRecords(projectId) {
  const p = getProject(projectId);
  if (!getSettings().autoLearn || !shouldLearn(p.auto, listOutcomes(projectId), Object.values(p.tools || {}))) return;
  const run = startTool(projectId, "learn");
  log(projectId, run.key, "🤖 おまかせ: 記録された結果の検証を開始します");
}

/** A result was recorded: go on by itself when this is an automatic project. */
export const recorded = (projectId) => advance(projectId);

function takeDecisions(projectId, taken) {
  const at = new Date().toISOString();
  setAuto(projectId, { decisions: [...(getProject(projectId).auto.decisions || []), ...taken.map((t) => ({ ...t, at }))] });
  for (const t of taken) log(projectId, t.stage, `🤖 おまかせ: ${t.title} → ${t.answer.replace(/\s+/g, " ").slice(0, 120)}`);
}

/** Before the thesis: other viewpoints on the frame, once per version of it. A failed one never blocks the thesis. */
function startCouncil(projectId, p) {
  const hash = hashOf(projectId, "FRAME.md");
  if (!getSettings().autoCouncil || !hash || p.auto.council === hash) return false;
  const file = join(projectDir(projectId), "perspectives", councilFile("FRAME.md"));
  if (existsSync(file) && statSync(file).mtimeMs > statSync(join(projectDir(projectId), "FRAME.md")).mtimeMs) return false; // held by hand
  setAuto(projectId, { council: hash });
  startTool(projectId, "perspectives", { target: "FRAME.md" });
  log(projectId, "thesis", "🤖 おまかせ: 論考の前に視点会議を開始します");
  return true;
}

function overBudget(projectId, p) {
  const limit = getSettings().autoBudget;
  if ((p.costTotal || 0) - (p.auto.costStart || 0) < limit) return false;
  setAuto(projectId, { on: false, waiting: null, ended: `費用が上限（$${limit}）に達したため止めました` });
  return true;
}

/** Take the next automatic step, if any. Called whenever a project's run ends or a question is answered. */
function advance(projectId) {
  const p = getProject(projectId);
  if (!p.auto || running.has(projectId) || queue.some((j) => j.projectId === projectId)) return;
  if (!p.auto.on) return learnFromRecords(projectId);
  const wait = (stage, reason, more) => setAuto(projectId, { waiting: { stage, reason, ...more } });
  const { until } = p.auto;
  const stage = autoStages(until).find((k) => p.stages[k].status !== "done");
  try {
    const check = nextCheck(p, until);
    if (check?.step === "failed") return wait(check.stage, "独立審査が完了しませんでした。もう一度審査するか、このまま進めるかを選んでください", { review: true });
    if (check?.step === "left" && check.stage === "thesis" && until === "blueprint") {
      return wait("thesis", `${MAX_REVISIONS} 回まで改訂しましたが、独立審査の指摘が残っています。設計図に進む前に論考を確認してください`, { review: true });
    }
    const left = check?.step === "left"; // the user reads it now, with the findings beside it
    if (!stage && (!check || left)) return finishAuto(projectId, until);
    const st = stage && p.stages[stage];
    if (check && !left) {
      if (overBudget(projectId, p)) return;
      if (p.auto.waiting) setAuto(projectId, { waiting: null });
      return runCheck(projectId, check);
    }
    if (st.status === "error") return wait(stage, st.error || "エラーで止まりました");
    const dir = stageDir(projectId, stage);
    let d = null;
    if (st.status === "needs-input") {
      d = decide(stage, readJSON(join(dir, "questions.json"), {})?.questions, readJSON(join(dir, "history.json"), []).length, until);
      if (d.final) return finishAuto(projectId, until);
      if (d.stop) return wait(stage, d.stop);
    }
    if (overBudget(projectId, p)) return;
    if (p.auto.waiting) setAuto(projectId, { waiting: null });
    if (d) {
      takeDecisions(projectId, d.taken);
      answer(projectId, stage, d.answers);
      return;
    }
    if (stage === "thesis" && startCouncil(projectId, p)) return;
    const purpose = stage === "frame" && pickTheme(p.purpose, listThemes(projectId));
    if (purpose) {
      const q = getProject(projectId);
      q.purpose = purpose; // before the start: the prompt is built from it
      saveProject(q);
    }
    startFresh(projectId, stage, stage === "blueprint" ? { request: AUTO_BLUEPRINT } : {});
    if (purpose) {
      takeDecisions(projectId, [{ stage, title: "テーマ（この動画の候補の先頭）", answer: purpose.theme }]);
    }
  } catch (e) {
    wait(stage || until, e.message);
  }
}

/**
 * After a restart: re-queue stages and tool runs left queued or running (running ones resume
 * their Claude session with a "you were interrupted" prompt). SKILLSHACK_RECOVER=off only marks them.
 */
export function recover() {
  const mode = process.env.SKILLSHACK_RECOVER || "resume";
  const jobs = [];
  for (const p of listProjects()) {
    const units = [...Object.entries(p.stages || {}), ...Object.entries(p.tools || {})];
    for (const [key, st] of units) {
      if (!["running", "queued"].includes(st?.status)) continue;
      const dir = stageDir(p.id, key);
      if (existsSync(join(dir, "questions.json"))) {
        setStage(p.id, key, { status: "needs-input" });
        continue;
      }
      if (mode === "off") {
        setStage(p.id, key, { status: "error", error: "サーバーの再起動で中断しました。再実行してください。" });
        continue;
      }
      jobs.push({ projectId: p.id, stage: key, at: st.updatedAt || "", extra: { ...readJSON(join(dir, "extra.json"), {}), _recovered: st.status === "running" } });
    }
  }
  jobs.sort((a, b) => a.at.localeCompare(b.at));
  for (const j of jobs) {
    log(j.projectId, j.stage, `♻ サーバーの再起動で${j.extra._recovered ? "中断" : "待機"}していた実行を再開します`);
    queue.push({ projectId: j.projectId, stage: j.stage, extra: j.extra });
    setStage(j.projectId, j.stage, { status: "queued", error: null });
  }
  const downloads = recoverDownloads();
  pump();
  for (const p of listProjects()) if (p.auto) advance(p.id);
  return { jobs: jobs.length, downloads };
}

/** Stop child processes on shutdown; their status stays "running" so recover() picks them up. */
export function shutdown() {
  for (const { child } of running.values()) child?.stop ? child.stop() : child?.kill("SIGTERM");
}

function pump() {
  while (running.size < CFG.maxParallel) {
    const idx = queue.findIndex((j) => !running.has(j.projectId));
    if (idx < 0) return;
    const job = queue.splice(idx, 1)[0];
    running.set(job.projectId, { stage: job.stage, startedAt: new Date().toISOString() });
    run(job)
      .catch((e) => {
        log(job.projectId, job.stage, `❌ ${e.message}`);
        setStage(job.projectId, job.stage, { status: "error", error: e.message });
      })
      .finally(() => {
        running.delete(job.projectId);
        emit(job.projectId, "project");
        advance(job.projectId);
        pump();
      });
  }
}

/** Which model, whether to resume a session, and which prompt to send. */
function plan(p, stage, extra, history) {
  const s = getSettings();
  const unit = unitOf(p, stage);
  const tool = isTool(stage) ? toolOf(unit.tool) : null;
  const model = modelFor(tool ? tool.key : stage) || CFG.model;
  const full = () => (tool ? buildToolPrompt(p, unit) : buildPrompt(p, stage, extra));
  if (tool?.fresh || s.sessionMode === "off") return { model, prompt: full(), full, why: tool?.fresh ? "新規（独立審査のため）" : "新規" };
  if (unit.sessionId && extra._recovered) return { model, resume: unit.sessionId, prompt: continuePrompt(p, stage, "recover"), full, why: "中断した会話を再開" };
  if (unit.sessionId && history.length) return { model, resume: unit.sessionId, prompt: continuePrompt(p, stage), full, why: "この段階の会話を継続" };
  const chain = p.session;
  if (s.sessionMode === "project" && chain?.id && chain.length < s.maxChain && stage !== "digest" && !extra.revise) {
    return { model, resume: chain.id, prompt: full(), full, why: `案件の会話を継続（${chain.length + 1}/${s.maxChain}）`, chained: true };
  }
  return { model, prompt: full(), full, why: "新規" };
}

async function run({ projectId, stage, extra }) {
  const dir = stageDir(projectId, stage);
  mkdirSync(dir, { recursive: true });
  const { _recovered, ...persist } = extra;
  writeJSON(join(dir, "extra.json"), persist);
  rmSync(join(dir, "result.json"), { force: true });
  setStage(projectId, stage, { status: "running", error: null, startedAt: new Date().toISOString() });
  emit(projectId, "project");
  log(projectId, stage, `▶ 開始（エンジン: ${CFG.engine}）`);

  const history = readJSON(join(dir, "history.json"), []);
  if (stage === "digest") {
    const reuse = history.length && extra.transcripts?.length && extra.transcripts.every((t) => t.ok);
    const fetched = reuse ? extra.transcripts : await fetchTranscripts(projectId);
    const missing = fetched.filter((f) => !f.ok);
    if (missing.length) {
      writeJSON(join(dir, "questions.json"), {
        questions: missing.map((f) => ({
          id: `upload-${f.index}`,
          kind: "upload",
          index: f.index,
          title: `字幕が取得できません: 動画 ${f.index + 1}`,
          url: f.url || "",
          body: `${f.url || "（URL なし）"}\n\n理由: ${f.error}`,
        })),
      });
      writeJSON(join(dir, "result.json"), { status: "needs-input", summary: `${missing.length} 本の字幕が必要です` });
      return finish(projectId, stage);
    }
    extra = { ...extra, transcripts: fetched };
    writeJSON(join(dir, "extra.json"), { ...persist, transcripts: fetched });
  }

  const p = getProject(projectId);
  const pl = plan(p, stage, extra, history);
  writeFileSync(join(dir, "prompt.md"), pl.prompt);
  log(projectId, stage, `🧠 モデル: ${pl.model || "既定"} / ${pl.why}${pl.resume ? `（${pl.resume.slice(0, 8)}…）` : ""}`);
  let meta;
  if (CFG.engine === "mock") {
    await mockRun(p, stage, extra, (l) => log(projectId, stage, l));
    meta = mockMeta(pl);
    log(projectId, stage, `🏁 success / $${meta.cost.toFixed(3)}（デモの見積り）`);
  } else {
    meta = await runClaude(projectId, stage, pl.prompt, pl);
    if (meta.failed && pl.resume && !existsSync(join(dir, "result.json")) && !running.get(projectId)?.cancelled) {
      log(projectId, stage, "↻ 会話を継続できなかったため、新しい会話でやり直します");
      const prompt = pl.full();
      writeFileSync(join(dir, "prompt.md"), prompt);
      const again = await runClaude(projectId, stage, prompt, { model: pl.model });
      meta = { ...again, cost: (again.cost || 0) + (meta.cost || 0), resumed: false };
      pl.chained = false;
      pl.resume = null;
    }
    if (meta.failed && !existsSync(join(dir, "result.json"))) {
      record(projectId, stage, meta, pl);
      throw new Error(meta.error);
    }
  }
  record(projectId, stage, meta, pl);
  return finish(projectId, stage);
}

const FACTOR = { haiku: 0.25, sonnet: 1, opus: 1.7, "": 1 };
function mockMeta(pl) {
  const base = pl.resume ? 0.04 : 0.18;
  return { sessionId: pl.resume || `mock-${randomBytes(6).toString("hex")}`, cost: base * (FACTOR[pl.model] ?? 1), durationMs: 400, resumed: !!pl.resume };
}

/** Store the session, model and cost of a run on the unit, and the project's session chain. */
function record(projectId, stage, meta, pl) {
  const p = getProject(projectId);
  const u = isTool(stage) ? p.tools[stage] : p.stages[stage];
  if (!u) return;
  u.cost = round((u.cost || 0) + (meta.cost || 0));
  u.lastCost = round(meta.cost || 0);
  u.runs = (u.runs || 0) + 1;
  u.model = pl.model || "";
  if (meta.sessionId) u.sessionId = meta.sessionId;
  if (meta.sessionId && meta.total) p.sessionCosts = { ...p.sessionCosts, [meta.sessionId]: meta.total };
  if (meta.tokens) u.tokens = meta.tokens;
  const tool = isTool(stage) ? toolOf(u.tool) : null;
  if (meta.sessionId && !tool?.fresh) {
    if (pl.chained) p.session = { id: meta.sessionId, length: (p.session?.length || 0) + 1, at: new Date().toISOString() };
    else if (!pl.resume) p.session = { id: meta.sessionId, length: 1, at: new Date().toISOString() };
  }
  p.costTotal = round((p.costTotal || 0) + (meta.cost || 0));
  saveProject(p);
}
const round = (n) => Math.round(n * 10000) / 10000;

function finish(projectId, stage) {
  const dir = stageDir(projectId, stage);
  const result = readJSON(join(dir, "result.json"));
  const hasQuestions = existsSync(join(dir, "questions.json"));
  if (!result) {
    setStage(projectId, stage, { status: "error", error: "result.json が書かれませんでした（ログを確認）" });
    return;
  }
  const status = hasQuestions ? "needs-input" : result.status === "needs-input" ? "error" : result.status;
  if (stage === "lens" && Array.isArray(result.lenses) && result.lenses.length) {
    const p = getProject(projectId);
    p.lenses = [...new Set([...(p.lenses || []), ...result.lenses])];
    saveProject(p);
    const r = spawnSync("node", ["scripts/sync-skills.mjs"], { cwd: ROOT, encoding: "utf8" });
    log(projectId, stage, r.status === 0 ? `🔗 ${r.stdout.trim()}` : `⚠ sync-skills 失敗: ${r.stderr}`);
  }
  if (isTool(stage) && status === "done" && getProject(projectId).tools[stage]?.tool === "nuwa") {
    const r = spawnSync("node", ["scripts/sync-skills.mjs"], { cwd: ROOT, encoding: "utf8" }); // the new perspective
    log(projectId, stage, r.status === 0 ? "🔗 新しい視点を登録しました" : `⚠ sync-skills 失敗: ${r.stderr}`);
  }
  setStage(projectId, stage, {
    status,
    summary: result.summary || "",
    outputs: result.outputs || [],
    ...(Array.isArray(result.recommendations) ? { recommendations: result.recommendations } : {}),
    ...(result.review ? { review: result.review } : {}),
    error: status === "error" ? result.summary || "needs-input なのに questions.json がありません" : null,
  });
  if (!isTool(stage) && (status === "done" || status === "needs-input")) markDownstreamStale(projectId, stage);
  if (status === "done") afterDone(projectId, stage, result);
  log(projectId, stage, `■ 終了: ${status}`);
}

/** Side effects of a finished unit: cache digests, file reviews, start the automatic review. */
function afterDone(projectId, stage, result) {
  const p = getProject(projectId);
  if (stage === "digest" && getSettings().reuseCache) {
    const keys = storeDigests(join(projectDir(projectId), "digests"));
    if (keys.length) log(projectId, stage, `🗃 確定したダイジェストを他の案件のために保存: ${keys.join(", ")}`);
  }
  if (stage === "digest" && getSettings().deleteMedia) {
    const removed = deleteMediaFiles(projectId);
    if (removed.length) log(projectId, stage, `🧹 文字起こし済みの動画・音声ファイルを削除しました: ${removed.join(", ")}（設定で変更可）`);
  }
  if (isTool(stage) && result.review) {
    const r = result.review;
    const target = String(p.tools[stage].input?.target || r.target || "THESIS.md").replace(`projects/${projectId}/`, "");
    p.reviews ||= {};
    p.reviews[target] = { ...r, target, hash: hashOf(projectId, target), runKey: stage, at: new Date().toISOString() };
    saveProject(p);
  }
  const isRevision = !!readJSON(join(stageDir(projectId, stage), "extra.json"), {}).revise;
  const checkedByAuto = p.auto?.on && getSettings().autoCheck; // advance() starts that review itself
  if (getSettings().autoReview && !checkedByAuto && (stage === "thesis" || stage === "blueprint")) {
    const target = stage === "thesis" ? "THESIS.md" : (result.outputs || []).find((o) => o.startsWith("blueprints/"));
    if (target && p.reviews?.[target]?.hash !== hashOf(projectId, target)) {
      log(projectId, stage, `🧑‍⚖️ 自動審査を開始します: ${target}${isRevision ? "（改訂後の再審査）" : ""}`);
      startTool(projectId, "review", { target });
    }
  }
}

function runProcess(cmd, args, opts, onLine) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, opts);
    let stdout = "", stderr = "", buf = "";
    const timer = setTimeout(() => child.kill("SIGTERM"), opts.timeout || 600_000);
    child.stdout.on("data", (c) => (stdout += c));
    child.stderr.on("data", (c) => {
      stderr += c;
      buf += c;
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        onLine?.(buf.slice(0, i));
        buf = buf.slice(i + 1);
      }
    });
    child.on("error", (e) => (clearTimeout(timer), resolve({ status: -1, stdout, stderr: stderr + e.message })));
    child.on("close", (status) => (clearTimeout(timer), resolve({ status, stdout, stderr })));
  });
}

async function fetchTranscripts(projectId) {
  const p = getProject(projectId);
  const opt = fetchOptions();
  const reuse = getSettings().reuseCache;
  if (opt.asr && process.env.SKILLSHACK_OFFLINE !== "1") {
    const has = toolsReady();
    if (!has.ytdlp || !has.whisper) {
      opt.args = opt.args.filter((a) => a !== "--asr");
      opt.asr = false;
      log(projectId, "digest", "ℹ 音声からの文字起こしは部品が未導入です（字幕が取れないときに、画面のボタンで準備できます）");
    }
  }
  const digests = join(projectDir(projectId), "digests");
  const out = [];
  if (opt.args.length && process.env.SKILLSHACK_OFFLINE !== "1") log(projectId, "digest", `🔑 設定: ${opt.args.join(" ")}`);
  for (const [index, url] of p.urls.entries()) {
    const up = uploadFor(projectId, index);
    const media = !up && mediaFor(projectId, index);
    if (!url && !up && !media) continue;
    const key = !up && !media && videoKey(url);
    const hit = reuse && key && restore(key, join(digests, key));
    if (hit) {
      log(projectId, "digest", `♻ キャッシュから再利用 ${index + 1}/${p.urls.length}: ${key}（字幕${hit.digest ? "＋確定済みダイジェスト" : ""}。取得と文字起こしを省略）`);
      out.push(withParts(projectId, { index, url, ok: true, folder: relative(ROOT, join(digests, key)), cachedDigest: hit.digest }));
      continue;
    }
    const args = ["skills/video-thinking/bili-digest/scripts/fetch_bilibili.py", url, "--out", relative(ROOT, digests)];
    args.push("--id", `row-${index + 1}`);
    const name = p.media?.[index]?.source === "upload" ? p.media[index].name : "";
    if (name) args.push("--title", name.replace(/\.[^.]+$/, ""));
    if (up) args.push("--transcript-file", up);
    else if (media) args.push("--media-file", media);
    if (process.env.SKILLSHACK_OFFLINE === "1") args.push("--offline");
    else if (!up && !media) args.push(...opt.args);
    const via = up ? "（添付の字幕を使用）" : media ? `（動画・音声ファイルを文字起こし: ${media.split("/").pop()}）` : "";
    log(projectId, "digest", `⬇ 字幕取得 ${index + 1}/${p.urls.length}: ${url || "（URL なし）"}${via}`);
    const r = await runProcess(opt.python, args, { cwd: ROOT, env: opt.env, timeout: (media || opt.asr ? 120 : 10) * 60_000 },
      (line) => /^\[(info|warn)\]/.test(line) && log(projectId, "digest", `  ${line}`));
    if (r.status === 0) {
      const info = JSON.parse(r.stdout.trim().split("\n").pop());
      const folder = info.folder.startsWith("/") ? info.folder : join(ROOT, info.folder);
      log(projectId, "digest", `✔ ${info.title}（${info.source}, ${info.cues} 行${info.login ? ", ログイン済み" : ""}）`);
      if (reuse && storeTranscript(folder)) log(projectId, "digest", "🗃 字幕を他の案件のために保存しました");
      out.push(withParts(projectId, { index, url, ok: true, folder: relative(ROOT, folder) }));
    } else {
      const lines = (r.stderr || "").trim().split("\n");
      const err = lines.filter((l) => /^\[(error|warn)\]/.test(l)).slice(-2).join(" / ") || lines.slice(-1)[0];
      log(projectId, "digest", `✖ 失敗 (exit ${r.status}): ${err}`);
      out.push({ index, url, ok: false, error: err || `exit ${r.status}` });
    }
  }
  return out;
}

/** Long transcripts are split so the digest can be written part by part. */
function withParts(projectId, t) {
  const parts = chunkTranscript(join(ROOT, t.folder));
  if (parts.length) log(projectId, "digest", `✂ 長い字幕を ${parts.length} 分割しました（部分ごとに要約してから統合）`);
  return parts.length ? { ...t, parts } : t;
}

/** Why Claude Code gave up, in words the user can act on. It reports this on stdout, not stderr. */
export function failureReason(ev) {
  const said = [...(Array.isArray(ev.errors) ? ev.errors : []), typeof ev.result === "string" ? ev.result : ""].map((s) => String(s).trim()).filter(Boolean).join(" / ").slice(0, 400);
  if (ev.subtype === "error_during_execution" && !said) return "Claude に接続できなかったか、途中で切れました。ネットワークと `claude` のログインを確かめて、再実行してください";
  return said || ev.subtype || "理由は報告されませんでした";
}

/**
 * What one run cost. A resumed conversation reports its total since the first run, so what was
 * already counted is taken off. A total below that can only be a per-run figure.
 */
export function runCost(total, counted = 0) {
  return total >= counted ? total - counted : total;
}

/** What was already counted for a conversation. Projects from before `sessionCosts` kept the total in `lastCost`. */
export function countedCost(p, sessionId) {
  if (!sessionId) return 0;
  if (p.sessionCosts?.[sessionId] != null) return p.sessionCosts[sessionId];
  return Math.max(0, ...[...Object.values(p.stages || {}), ...Object.values(p.tools || {})].filter((u) => u?.sessionId === sessionId).map((u) => u.lastCost || 0));
}

/** One `claude -p` invocation. Resolves with { sessionId, cost, durationMs, tokens, failed, error }. */
function runClaude(projectId, stage, prompt, { model, resume } = {}) {
  return new Promise((resolveRun) => {
    const headless = readFileSync(join(ROOT, "app", "HEADLESS.md"), "utf8");
    const args = ["-p", "--output-format", "stream-json", "--verbose", "--permission-mode", "acceptEdits",
      "--append-system-prompt", headless];
    if (resume) args.push("--resume", resume);
    if (model) args.push("--model", model);
    args.push("--allowedTools", ...CFG.allowedTools);
    const { sandbox } = getSettings();
    if (sandbox) log(projectId, stage, "🔒 隔離環境（Docker Sandboxes）で実行します");
    const child = spawnClaude(args, { sandbox });
    child.stdin.on("error", () => {}); // it ended before reading; "close" says why
    const slot = running.get(projectId);
    if (slot) slot.child = child;
    child.stdin.end(prompt);
    const meta = { sessionId: null, cost: 0, durationMs: 0, tokens: null, resumed: !!resume, counted: countedCost(getProject(projectId), resume) };
    const timer = setTimeout(() => {
      log(projectId, stage, `⏱ ${CFG.timeoutMin} 分を超えたため中止`);
      child.stop();
    }, CFG.timeoutMin * 60_000);

    let buf = "";
    child.stdout.on("data", (chunk) => {
      buf += chunk;
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (line) describe(projectId, stage, line, meta);
      }
    });
    let stderr = "";
    child.stderr.on("data", (c) => (stderr += c));
    child.on("error", (e) => {
      clearTimeout(timer);
      resolveRun({ ...meta, failed: true, error: (sandbox && sandboxProblem(e.code)) || `claude を起動できません: ${e.message}` });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      const failed = code !== 0;
      resolveRun({ ...meta, failed, error: failed ? (sandbox && sandboxProblem(code, stderr)) || `claude が終了コード ${code} で終了: ${meta.reason || stderr.trim().slice(-400) || "理由は報告されませんでした（ログを確認）"}` : null });
    });
  });
}

function describe(projectId, stage, line, meta) {
  let ev;
  try {
    ev = JSON.parse(line);
  } catch {
    return log(projectId, stage, line.slice(0, 300));
  }
  if (ev.session_id && !meta.sessionId) {
    meta.sessionId = ev.session_id;
    // Saved at once, so a run cut off by a restart can be resumed.
    setStage(projectId, stage, { sessionId: ev.session_id });
  }
  if (ev.type === "assistant") {
    for (const c of ev.message?.content || []) {
      if (c.type === "text" && c.text.trim()) log(projectId, stage, `💬 ${c.text.trim().slice(0, 400)}`);
      if (c.type === "tool_use") {
        const inp = c.input || {};
        const hint = inp.file_path || inp.command || inp.pattern || inp.skill || inp.url || "";
        log(projectId, stage, `🔧 ${c.name} ${String(hint).slice(0, 160)}`);
      }
    }
  } else if (ev.type === "result") {
    meta.total = Number(ev.total_cost_usd || 0);
    meta.cost = runCost(meta.total, meta.counted);
    meta.durationMs = ev.duration_ms || 0;
    const u = ev.usage || {};
    meta.tokens = { input: u.input_tokens || 0, output: u.output_tokens || 0, cacheRead: u.cache_read_input_tokens || 0, cacheWrite: u.cache_creation_input_tokens || 0 };
    const cost = ev.total_cost_usd != null ? ` / $${meta.cost.toFixed(3)}` : "";
    const cache = meta.tokens.cacheRead ? ` / キャッシュ読込 ${Math.round(meta.tokens.cacheRead / 1000)}k` : "";
    if (ev.is_error || ev.subtype !== "success") meta.reason = failureReason(ev);
    log(projectId, stage, `🏁 ${ev.subtype}${cost} / ${Math.round(meta.durationMs / 1000)}s${cache}`);
  }
}
