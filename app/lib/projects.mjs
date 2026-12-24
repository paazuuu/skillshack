// File-backed project (案件) store. Each project lives in projects/<id>/.
import { mkdirSync, readFileSync, writeFileSync, readdirSync, existsSync, rmSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { randomBytes } from "node:crypto";
import { PROJECTS, within } from "./paths.mjs";
import { STAGE_KEYS, downstream } from "./stages.mjs";

export const readJSON = (p, fallback = null) => {
  try {
    return JSON.parse(readFileSync(p, "utf8"));
  } catch {
    return fallback;
  }
};
export const writeJSON = (p, v) => writeFileSync(p, JSON.stringify(v, null, 2) + "\n");

const now = () => new Date().toISOString();

export function projectDir(id) {
  if (!/^[a-z0-9-]{3,64}$/.test(id)) throw Object.assign(new Error("bad project id"), { status: 400 });
  return join(PROJECTS, id);
}
export const stageDir = (id, stage) => join(projectDir(id), "stages", stage);

function slugify(text) {
  const ascii = text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 32);
  return ascii || "project";
}

export function listProjects() {
  if (!existsSync(PROJECTS)) return [];
  return readdirSync(PROJECTS, { withFileTypes: true })
    .filter((e) => e.isDirectory() && existsSync(join(PROJECTS, e.name, "project.json")))
    .map((e) => readJSON(join(PROJECTS, e.name, "project.json")))
    .filter(Boolean)
    .sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || ""));
}

export function createProject({ title, urls = [], purpose = {} }) {
  const id = `${slugify(title || "")}-${randomBytes(3).toString("hex")}`;
  const dir = projectDir(id);
  mkdirSync(join(dir, "stages"), { recursive: true });
  const p = {
    id,
    title: title?.trim() || "無題の案件",
    createdAt: now(),
    updatedAt: now(),
    urls: urls.map((u) => u.trim()).filter(Boolean),
    purpose: { theme: "", problem: "", resultShape: [], usage: "", ...purpose },
    lenses: [],
    stages: Object.fromEntries(STAGE_KEYS.map((k) => [k, { status: "idle" }])),
    tools: {},
  };
  writeJSON(join(dir, "project.json"), p);
  return p;
}

export function getProject(id) {
  const p = readJSON(join(projectDir(id), "project.json"));
  if (!p) throw Object.assign(new Error("project not found"), { status: 404 });
  p.tools ||= {};
  return p;
}

export function saveProject(p) {
  p.updatedAt = now();
  writeJSON(join(projectDir(p.id), "project.json"), p);
  return p;
}

export function updateProject(id, patch) {
  const p = getProject(id);
  if (typeof patch.title === "string") p.title = patch.title.trim() || p.title;
  if (Array.isArray(patch.urls)) p.urls = patch.urls.map((u) => String(u).trim());
  if (patch.purpose && typeof patch.purpose === "object") p.purpose = { ...p.purpose, ...patch.purpose };
  return saveProject(p);
}

export const isTool = (key) => key.startsWith("t-");

/** Update a stage's or a tool run's state (tool runs have keys t-<id>). */
export function setStage(id, key, fields) {
  const p = getProject(id);
  const box = isTool(key) ? p.tools : p.stages;
  box[key] = { ...box[key], ...fields, updatedAt: now() };
  return saveProject(p);
}

export function createToolRun(id, tool, input = {}) {
  const p = getProject(id);
  const key = `t-${Date.now().toString(36)}${randomBytes(2).toString("hex")}`;
  p.tools[key] = { key, tool, input, status: "idle", createdAt: now() };
  saveProject(p);
  return p.tools[key];
}

/** Mark stages after `stage` as stale if they had run. */
export function markDownstreamStale(id, stage) {
  const p = getProject(id);
  for (const k of downstream(stage)) {
    if (["done", "needs-input", "error"].includes(p.stages[k]?.status)) p.stages[k].status = "stale";
  }
  return saveProject(p);
}

export function saveUpload(id, index, filename, content) {
  const dir = join(projectDir(id), "uploads");
  mkdirSync(dir, { recursive: true });
  const ext = (filename.match(/\.(srt|vtt|json|txt)$/i)?.[1] || "txt").toLowerCase();
  for (const f of readdirSync(dir)) if (f.startsWith(`${index}.`)) rmSync(join(dir, f));
  const path = join(dir, `${index}.${ext}`);
  writeFileSync(path, content);
  return relative(projectDir(id), path);
}

export function uploadFor(id, index) {
  const dir = join(projectDir(id), "uploads");
  if (!existsSync(dir)) return null;
  const f = readdirSync(dir).find((n) => n.startsWith(`${index}.`));
  return f ? join(dir, f) : null;
}

/** Markdown/JSON files of a project, for the UI's file browser. */
/** The model writes themes.json: accept anything, return only clean candidates. */
export function cleanThemes(raw) {
  const text = (v) => (typeof v === "string" ? v.trim() : "");
  return (Array.isArray(raw?.themes) ? raw.themes : []).filter((t) => text(t?.theme)).slice(0, 6).map((t) => ({
    theme: text(t.theme), problem: text(t.problem), usage: text(t.usage), why: text(t.why), kind: text(t.kind),
    resultShape: (Array.isArray(t.resultShape) ? t.resultShape : []).map(text).filter(Boolean),
  }));
}

/** Theme candidates made with the lens, from this project's own videos. */
export const listThemes = (id) => cleanThemes(readJSON(join(projectDir(id), "themes.json"), {}));

/** trials.json: what to try and what to watch, written with the thesis. A plan only, never a result. */
export function cleanTrials(raw) {
  const text = (v) => (typeof v === "string" ? v.trim() : "");
  return (Array.isArray(raw?.trials) ? raw.trials : []).filter((t) => text(t?.title) && text(t?.action)).slice(0, 8).map((t) => ({
    title: text(t.title), action: text(t.action), when: text(t.when), hypothesis: text(t.hypothesis), metric: text(t.metric), stop: text(t.stop),
  }));
}
export const listTrials = (id) => cleanTrials(readJSON(join(projectDir(id), "trials.json"), {}));

export function listFiles(id) {
  const base = projectDir(id);
  const out = [];
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      const rel = relative(base, p);
      if (e.isDirectory()) {
        if (rel === "stages" || rel === "uploads" || e.name === "node_modules") continue;
        walk(p);
      } else if (/\.(md|json|txt|csv|html|mmd|sh)$/i.test(e.name) && rel !== "project.json" && !/^transcript\.part-/.test(e.name)) {
        out.push({ path: rel, size: statSync(p).size });
      }
    }
  };
  if (existsSync(base)) walk(base);
  return out.sort((a, b) => a.path.localeCompare(b.path));
}

export function readProjectFile(id, rel) {
  return readFileSync(within(projectDir(id), rel), "utf8");
}

// ------------------------------------------------------------- outcomes --
// 実行記録: what the user actually did with the thesis, and what happened.
// outcomes.json is the source of truth; OUTCOMES.md is a readable copy for people and Claude.

export const VERDICTS = { worked: "うまくいった", partial: "部分的", failed: "うまくいかなかった", unknown: "まだ分からない" };

export function listOutcomes(id) {
  return readJSON(join(projectDir(id), "outcomes.json"), []);
}

function saveOutcomes(id, list) {
  writeJSON(join(projectDir(id), "outcomes.json"), list);
  const p = getProject(id);
  const md = [`# 実行記録: ${p.title}`, "", "> UI の「実行・検証」で記録。`learn` スキルがこれを論考の命題と突き合わせる。", ""];
  for (const o of list) {
    md.push(`## ${o.id} — ${o.date} ${VERDICTS[o.verdict] || ""}`, "", `- **やったこと**: ${o.action}`);
    if (o.trial) md.push(`- **予定していた試行**: ${o.trial}`);
    if (o.hypothesis) md.push(`- **確かめたかった命題・予測**: ${o.hypothesis}`);
    md.push(`- **結果**: ${o.result}`);
    if (o.metric) md.push(`- **指標**: ${o.metric}`);
    if (o.notes) md.push(`- **意外だったこと・メモ**: ${o.notes}`);
    md.push("");
  }
  writeFileSync(join(projectDir(id), "OUTCOMES.md"), md.join("\n"));
  p.outcomeCount = list.length;
  p.lastOutcomeAt = list.at(-1)?.createdAt || null;
  saveProject(p);
}

export function addOutcome(id, o) {
  const clean = (v, n = 4000) => String(v ?? "").trim().slice(0, n);
  const action = clean(o.action);
  const result = clean(o.result);
  if (!action || !result) throw Object.assign(new Error("「やったこと」と「結果」は必須です"), { status: 400 });
  const list = listOutcomes(id);
  const n = list.reduce((m, x) => Math.max(m, Number(x.id.slice(2)) || 0), 0) + 1;
  const item = {
    id: `o-${n}`,
    date: /^\d{4}-\d{2}-\d{2}$/.test(o.date) ? o.date : now().slice(0, 10),
    action, result,
    hypothesis: clean(o.hypothesis), metric: clean(o.metric, 500), notes: clean(o.notes),
    verdict: VERDICTS[o.verdict] ? o.verdict : "unknown",
    ...(clean(o.trial, 300) ? { trial: clean(o.trial, 300) } : {}), // title of the planned trial it answers
    createdAt: now(),
  };
  list.push(item);
  saveOutcomes(id, list);
  return item;
}

export function deleteOutcome(id, oid) {
  saveOutcomes(id, listOutcomes(id).filter((o) => o.id !== oid));
}
