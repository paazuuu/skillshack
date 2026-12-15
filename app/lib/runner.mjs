// Job queue: runs stages for many projects in parallel (one job per project at a time).
import { spawn, spawnSync } from "node:child_process";
import { EventEmitter } from "node:events";
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { ROOT } from "./paths.mjs";
import { buildPrompt, stageOf } from "./stages.mjs";
import { buildToolPrompt, toolOf } from "./tools.mjs";
import {
  getProject, saveProject, setStage, markDownstreamStale, projectDir, stageDir,
  uploadFor, readJSON, writeJSON, isTool, createToolRun,
} from "./projects.mjs";
import { mockRun } from "./mock.mjs";
import { fetchOptions } from "./settings.mjs";
import { mediaFor } from "./media.mjs";

export const events = new EventEmitter();
events.setMaxListeners(100);

const CFG = {
  engine: process.env.SKILLSHACK_ENGINE || (hasClaude() ? "claude" : "mock"),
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

export function enqueue(projectId, stage, extra = {}) {
  const p = getProject(projectId);
  if (isTool(stage)) {
    if (!p.tools[stage]) throw Object.assign(new Error("unknown tool run"), { status: 404 });
    queue.push({ projectId, stage, extra });
    setStage(projectId, stage, { status: "queued", error: null });
    emit(projectId, "project");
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
  queue.push({ projectId, stage, extra });
  setStage(projectId, stage, { status: "queued", error: null });
  emit(projectId, "project");
  pump();
}

/** Start a fresh run: clears the question history unless continuing a round. */
export function startFresh(projectId, stage, extra = {}) {
  const dir = stageDir(projectId, stage);
  for (const f of ["history.json", "questions.json", "result.json", "log.jsonl"]) rmSync(join(dir, f), { force: true });
  enqueue(projectId, stage, extra);
}

/** Start a mattpocock (or navigator) tool run for a project. */
export function startTool(projectId, tool, input = {}) {
  if (!toolOf(tool)) throw Object.assign(new Error("unknown tool"), { status: 400 });
  const run = createToolRun(projectId, tool, input);
  enqueue(projectId, run.key, {});
  return run;
}

export function cancel(projectId, stage) {
  const i = queue.findIndex((j) => j.projectId === projectId && j.stage === stage);
  if (i >= 0) queue.splice(i, 1);
  const r = running.get(projectId);
  if (r?.stage === stage && r.child) r.child.kill("SIGTERM");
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
  if (onlyApprovals) {
    const result = readJSON(join(dir, "result.json"), {});
    writeJSON(join(dir, "result.json"), { ...result, status: "done" });
    setStage(projectId, stage, { status: "done", summary: result.summary || "承認しました" });
    emit(projectId, "project");
    return { rerun: false };
  }
  enqueue(projectId, stage, readJSON(join(dir, "extra.json"), {}));
  return { rerun: true };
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
        pump();
      });
  }
}

async function run({ projectId, stage, extra }) {
  const dir = stageDir(projectId, stage);
  mkdirSync(dir, { recursive: true });
  writeJSON(join(dir, "extra.json"), extra);
  rmSync(join(dir, "result.json"), { force: true });
  setStage(projectId, stage, { status: "running", error: null, startedAt: new Date().toISOString() });
  emit(projectId, "project");
  log(projectId, stage, `▶ 開始（エンジン: ${CFG.engine}）`);

  if (stage === "digest") {
    const fetched = await fetchTranscripts(projectId);
    const missing = fetched.filter((f) => !f.ok);
    if (missing.length) {
      writeJSON(join(dir, "questions.json"), {
        questions: missing.map((f) => ({
          id: `upload-${f.index}`,
          kind: "upload",
          index: f.index,
          title: `字幕が取得できません: 動画 ${f.index + 1}`,
          body: `${f.url || "（URL なし）"}\n\n理由: ${f.error}\n\n次のどれかで続けられます:\n` +
            "- **自分でダウンロードした動画・音声**（mp4 / m4a / mp3 など）をここに添付 → この PC で文字起こし\n" +
            "- **字幕ファイル**（.srt / .vtt / .json / .txt）を添付、または文字起こしを貼り付け\n" +
            "- 「入力」画面の **⬇ 音声 / ⬇ 動画** ボタンで URL からダウンロードしてから再実行" +
            "\n\n**自動で取る方法**: 画面上部の「設定」で、Bilibili にログイン済みのブラウザを選ぶ（AI 字幕と 412 エラーの対策）／「音声から文字起こし」をオンにする。設定後、この段階を「再実行」してください。",
          recommendation: "字幕ファイルをアップロード",
        })),
      });
      writeJSON(join(dir, "result.json"), { status: "needs-input", summary: `${missing.length} 本の字幕が必要です` });
      return finish(projectId, stage);
    }
    extra = { ...extra, transcripts: fetched };
  }

  const p = getProject(projectId);
  const prompt = isTool(stage) ? buildToolPrompt(p, p.tools[stage]) : buildPrompt(p, stage, extra);
  writeFileSync(join(dir, "prompt.md"), prompt);
  if (CFG.engine === "mock") await mockRun(p, stage, extra, (l) => log(projectId, stage, l));
  else await runClaude(projectId, stage, prompt);
  return finish(projectId, stage);
}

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
  setStage(projectId, stage, {
    status,
    summary: result.summary || "",
    outputs: result.outputs || [],
    ...(Array.isArray(result.recommendations) ? { recommendations: result.recommendations } : {}),
    error: status === "error" ? result.summary || "needs-input なのに questions.json がありません" : null,
  });
  if (!isTool(stage) && (status === "done" || status === "needs-input")) markDownstreamStale(projectId, stage);
  log(projectId, stage, `■ 終了: ${status}`);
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
  const out = [];
  if (opt.args.length && process.env.SKILLSHACK_OFFLINE !== "1") log(projectId, "digest", `🔑 設定: ${opt.args.join(" ")}`);
  for (const [index, url] of p.urls.entries()) {
    const args = ["skills/video-thinking/bili-digest/scripts/fetch_bilibili.py", url, "--out", relative(ROOT, join(projectDir(projectId), "digests"))];
    const up = uploadFor(projectId, index);
    const media = !up && mediaFor(projectId, index);
    if (!url && !up && !media) continue;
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
      log(projectId, "digest", `✔ ${info.title}（${info.source}, ${info.cues} 行${info.login ? ", ログイン済み" : ""}）`);
      out.push({ index, url, ok: true, folder: relative(ROOT, info.folder.startsWith("/") ? info.folder : join(ROOT, info.folder)) });
    } else {
      const lines = (r.stderr || "").trim().split("\n");
      const err = lines.filter((l) => /^\[(error|warn)\]/.test(l)).slice(-2).join(" / ") || lines.slice(-1)[0];
      log(projectId, "digest", `✖ 失敗 (exit ${r.status}): ${err}`);
      out.push({ index, url, ok: false, error: err || `exit ${r.status}` });
    }
  }
  return out;
}

function runClaude(projectId, stage, prompt) {
  return new Promise((resolveRun, reject) => {
    const headless = readFileSync(join(ROOT, "app", "HEADLESS.md"), "utf8");
    const args = ["-p", "--output-format", "stream-json", "--verbose", "--permission-mode", "acceptEdits",
      "--append-system-prompt", headless];
    if (CFG.model) args.push("--model", CFG.model);
    args.push("--allowedTools", ...CFG.allowedTools);
    const child = spawn("claude", args, { cwd: ROOT, env: process.env });
    running.get(projectId).child = child;
    child.stdin.end(prompt);
    const timer = setTimeout(() => {
      log(projectId, stage, `⏱ ${CFG.timeoutMin} 分を超えたため中止`);
      child.kill("SIGTERM");
    }, CFG.timeoutMin * 60_000);

    let buf = "";
    child.stdout.on("data", (chunk) => {
      buf += chunk;
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (line) describe(projectId, stage, line);
      }
    });
    let stderr = "";
    child.stderr.on("data", (c) => (stderr += c));
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0 && !existsSync(join(stageDir(projectId, stage), "result.json"))) {
        reject(new Error(`claude が終了コード ${code} で終了: ${stderr.trim().slice(-400)}`));
      } else resolveRun();
    });
  });
}

function describe(projectId, stage, line) {
  let ev;
  try {
    ev = JSON.parse(line);
  } catch {
    return log(projectId, stage, line.slice(0, 300));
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
    const cost = ev.total_cost_usd != null ? ` / $${ev.total_cost_usd.toFixed(3)}` : "";
    log(projectId, stage, `🏁 ${ev.subtype}${cost} / ${Math.round((ev.duration_ms || 0) / 1000)}s`);
  }
}
