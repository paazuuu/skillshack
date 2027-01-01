// skillshack UI server. Start with: npm start  (then open http://localhost:4321)
import { createServer } from "node:http";
import { createHash } from "node:crypto";
import { readFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { join, extname } from "node:path";
import { ROOT, PUBLIC, LENSES, within } from "./lib/paths.mjs";
import { STAGES } from "./lib/stages.mjs";
import { listThemes,
  listProjects, createProject, getProject, updateProject, listFiles, readProjectFile,
  saveUpload, stageDir, readJSON, projectDir, listOutcomes, listTrials, addOutcome, deleteOutcome, VERDICTS,
} from "./lib/projects.mjs";
import { recorded, startAuto, stopAuto, events, status, startFresh, enqueue, cancel, answer, readLog, startTool, logLine, recover, shutdown } from "./lib/runner.mjs";
import { TOOLS } from "./lib/tools.mjs";
import { saveMediaUpload, startDownload, cancelDownload, mediaFor, mediaInfo, removeRow } from "./lib/media.mjs";
import { createReadStream } from "node:fs";
import { listVideos, sourceFor, linkTimestamps } from "./lib/videos.mjs";
import { exportProject } from "./lib/obsidian.mjs";
import { notionStatus, connectNotion, disconnectNotion, exportToNotion } from "./lib/notion.mjs";
import { startQr, pollQr, qrLogin, logoutQr } from "./lib/bililogin.mjs";
import { startSetup, setupState } from "./lib/setup.mjs";
import { toolsReady, getSettings, saveSettings, checkLogin, checkEnv, BROWSERS, WHISPER_MODELS, MODELS, MODEL_UNITS, MODEL_PRESET } from "./lib/settings.mjs";

const PORT = Number(process.env.PORT || 4321);
const HOST = process.env.HOST || "127.0.0.1";

/** The server's own code. The page is read from disk each time, so after an update it can ask for things an old server lacks. */
function codeHash() {
  const h = createHash("sha256");
  const lib = join(ROOT, "app", "lib");
  for (const f of [join(ROOT, "app", "server.mjs"), ...readdirSync(lib).filter((n) => n.endsWith(".mjs")).sort().map((n) => join(lib, n))]) h.update(f).update(readFileSync(f));
  return h.digest("hex");
}
const STARTED = codeHash();

const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".json": "application/json" };
const ASSETS = {
  "/vendor/marked.js": join(ROOT, "node_modules/marked/lib/marked.umd.js"),
  "/vendor/mermaid.js": join(ROOT, "node_modules/mermaid/dist/mermaid.min.js"),
};

const send = (res, code, body, type = "application/json; charset=utf-8") => {
  res.writeHead(code, { "Content-Type": type, "Cache-Control": "no-store" });
  res.end(typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body));
};

async function body(req) {
  let raw = "";
  for await (const c of req) {
    raw += c;
    if (raw.length > 20 * 1024 * 1024) throw Object.assign(new Error("too large"), { status: 413 });
  }
  return raw ? JSON.parse(raw) : {};
}

function projectView(id) {
  const p = getProject(id);
  const stages = {};
  for (const s of STAGES) {
    const dir = stageDir(id, s.key);
    stages[s.key] = {
      ...p.stages[s.key],
      questions: readJSON(join(dir, "questions.json"))?.questions || null,
      history: readJSON(join(dir, "history.json"), []),
    };
  }
  const tools = {};
  for (const [key, t] of Object.entries(p.tools || {})) {
    const dir = stageDir(id, key);
    tools[key] = { ...t, questions: readJSON(join(dir, "questions.json"))?.questions || null, history: readJSON(join(dir, "history.json"), []) };
  }
  const upDir = join(projectDir(id), "uploads");
  const uploads = existsSync(upDir) ? readdirSync(upDir).map((f) => Number(f.split(".")[0])).filter((n) => !Number.isNaN(n)) : [];
  const media = Object.fromEntries(p.urls.map((_, i) => [i, mediaInfo(id, i)]));
  const cost = [...Object.values(p.stages), ...Object.values(p.tools || {})].reduce((s, u) => s + (u?.cost || 0), 0);
  return {
    themes: listThemes(id), trials: listTrials(id), ...p, stages, tools, files: listFiles(id), uploads, media, outcomes: listOutcomes(id), reviews: p.reviews || {}, cost };
}

function costSummary() {
  const projects = listProjects().map((p) => ({ id: p.id, title: p.title, cost: p.costTotal || 0 })).filter((p) => p.cost > 0);
  return { total: projects.reduce((s, p) => s + p.cost, 0), projects };
}

function lensList() {
  if (!existsSync(LENSES)) return [];
  return readdirSync(LENSES, { withFileTypes: true })
    .filter((e) => e.isDirectory() && existsSync(join(LENSES, e.name, "SKILL.md")))
    .map((e) => {
      const md = readFileSync(join(LENSES, e.name, "SKILL.md"), "utf8");
      const desc = md.match(/^description:\s*"?(.*?)"?\s*$/m)?.[1] || "";
      const ev = existsSync(join(LENSES, e.name, "EVIDENCE.md")) ? readFileSync(join(LENSES, e.name, "EVIDENCE.md"), "utf8") : "";
      const evidence = { ok: (ev.match(/^- ✔/gm) || []).length, mixed: (ev.match(/^- △/gm) || []).length, ng: (ev.match(/^- ✖/gm) || []).length };
      return { name: e.name, description: desc, evidence, files: readdirSync(join(LENSES, e.name)).filter((f) => f.endsWith(".md")) };
    });
}

const routes = [
  ["GET", /^\/api\/status$/, () => ({ ...status(), outdated: codeHash() !== STARTED, stages: STAGES, tools: TOOLS })],
  ["POST", /^\/api\/projects\/([\w-]+)\/tools$/, async (req, [id]) => {
    const b = await body(req);
    return startTool(id, String(b.tool || ""), b.input || {});
  }],
  ["GET", /^\/api\/settings$/, () => ({ settings: getSettings(), browsers: BROWSERS, models: WHISPER_MODELS,
    claudeModels: MODELS, modelUnits: MODEL_UNITS, modelPreset: MODEL_PRESET, costs: costSummary() })],
  ["GET", /^\/api\/projects\/([\w-]+)\/outcomes$/, (_, [id]) => ({ outcomes: listOutcomes(id), verdicts: VERDICTS })],
  ["POST", /^\/api\/projects\/([\w-]+)\/outcomes$/, async (req, [id]) => {
    const o = addOutcome(id, await body(req));
    recorded(id);
    events.emit("event", { projectId: id, type: "project" });
    const checking = Object.values(getProject(id).tools || {}).some((r) => r.tool === "learn" && ["queued", "running"].includes(r.status));
    return { ...o, checking };
  }],
  ["DELETE", /^\/api\/projects\/([\w-]+)\/outcomes\/(o-\d+)$/, (_, [id, oid]) => {
    deleteOutcome(id, oid);
    events.emit("event", { projectId: id, type: "project" });
    return { ok: true };
  }],
  ["PUT", /^\/api\/settings$/, async (req) => saveSettings(await body(req))],
  ["GET", /^\/api\/env$/, () => checkEnv()],
  ["POST", /^\/api\/settings\/check-login$/, () => checkLogin()],
  ["GET", /^\/api\/setup$/, () => ({ ...setupState(), ready: setupState().status === "running" ? null : toolsReady() })],
  ["POST", /^\/api\/setup$/, async (req) => startSetup({ whisper: (await body(req)).whisper !== false })],
  ["GET", /^\/api\/notion$/, () => notionStatus()],
  ["PUT", /^\/api\/notion$/, async (req) => connectNotion(await body(req))],
  ["DELETE", /^\/api\/notion$/, () => (disconnectNotion(), notionStatus())],
  ["POST", /^\/api\/projects\/([\w-]+)\/export\/notion$/, (_, [id]) => exportToNotion(id)],
  ["GET", /^\/api\/bili\/qr$/, () => ({ login: qrLogin() })],
  ["POST", /^\/api\/bili\/qr$/, () => startQr()],
  ["GET", /^\/api\/bili\/qr\/([\w-]+)$/, (_, [key]) => pollQr(key)],
  ["DELETE", /^\/api\/bili\/qr$/, () => (logoutQr(), { ok: true })],
  ["GET", /^\/api\/projects$/, () => listProjects()],
  ["POST", /^\/api\/projects$/, async (req) => createProject(await body(req))],
  ["GET", /^\/api\/projects\/([\w-]+)$/, (_, [id]) => projectView(id)],
  ["PATCH", /^\/api\/projects\/([\w-]+)$/, async (req, [id]) => (updateProject(id, await body(req)), projectView(id))],
  ["GET", /^\/api\/projects\/([\w-]+)\/file$/, (_, [id], url) => {
    const path = url.searchParams.get("path");
    const content = readProjectFile(id, path);
    const source = path.endsWith(".md") ? sourceFor(id, path) : null;
    return { path, content, source, linked: source ? linkTimestamps(content, source) : null };
  }],
  ["GET", /^\/api\/videos$/, () => listVideos()],
  ["POST", /^\/api\/projects\/([\w-]+)\/export\/obsidian$/, (_, [id]) => exportProject(id, getSettings().obsidianVault)],
  ["POST", /^\/api\/projects\/([\w-]+)\/uploads$/, async (req, [id]) => {
    const b = await body(req);
    return { path: saveUpload(id, Number(b.index), String(b.filename || "pasted.txt"), String(b.content || "")) };
  }],
  ["GET", /^\/api\/projects\/([\w-]+)\/stages\/([\w-]+)\/log$/, (_, [id, st]) => readLog(id, st)],
  ["POST", /^\/api\/projects\/([\w-]+)\/stages\/([\w-]+)\/run$/, async (req, [id, st]) => (startFresh(id, st, await body(req)), { ok: true })],
  ["POST", /^\/api\/projects\/([\w-]+)\/stages\/([\w-]+)\/continue$/, async (req, [id, st]) => (enqueue(id, st, await body(req)), { ok: true })],
  ["POST", /^\/api\/projects\/([\w-]+)\/auto$/, async (req, [id]) => {
    const b = await body(req);
    if (b.on === false) stopAuto(id);
    else startAuto(id, b.until, { accept: b.accept === true });
    return projectView(id);
  }],
  ["POST", /^\/api\/projects\/([\w-]+)\/stages\/([\w-]+)\/answers$/, async (req, [id, st]) => answer(id, st, (await body(req)).answers || {})],
  ["POST", /^\/api\/projects\/([\w-]+)\/stages\/([\w-]+)\/cancel$/, (_, [id, st]) => (cancel(id, st), { ok: true })],
  ["POST", /^\/api\/projects\/([\w-]+)\/media\/(\d+)\/download$/, async (req, [id, i]) => {
    const b = await body(req);
    startDownload(id, Number(i), b.mode === "video" ? "video" : "audio",
      (line) => logLine(id, "digest", line), () => events.emit("event", { projectId: id, type: "project" }));
    return { ok: true };
  }],
  ["POST", /^\/api\/projects\/([\w-]+)\/media\/(\d+)\/cancel$/, (_, [id, i]) => (cancelDownload(id, Number(i)), { ok: true })],
  ["DELETE", /^\/api\/projects\/([\w-]+)\/rows\/(\d+)$/, (_, [id, i]) => (removeRow(id, Number(i)), projectView(id))],
  ["GET", /^\/api\/lenses$/, () => lensList()],
  ["GET", /^\/api\/lenses\/([\w-]+)\/file$/, (_, [name], url) => ({
    path: url.searchParams.get("path"),
    content: readFileSync(within(within(LENSES, name), url.searchParams.get("path") || "SKILL.md"), "utf8"),
  })],
];

const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  try {
    if (url.pathname === "/api/events") {
      res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store", Connection: "keep-alive" });
      res.write(": hi\n\n");
      const fn = (e) => res.write(`data: ${JSON.stringify(e)}\n\n`);
      events.on("event", fn);
      const ping = setInterval(() => res.write(": ping\n\n"), 25_000);
      req.on("close", () => (events.off("event", fn), clearInterval(ping)));
      return;
    }
    const up = url.pathname.match(/^\/api\/projects\/([\w-]+)\/media\/(\d+)$/);
    if (up && req.method === "POST") {
      const info = await saveMediaUpload(up[1], Number(up[2]), url.searchParams.get("filename") || "upload.mp4", req);
      events.emit("event", { projectId: up[1], type: "project" });
      return send(res, 200, info);
    }
    if (up && req.method === "GET") {
      const file = mediaFor(up[1], Number(up[2]));
      if (!file) return send(res, 404, { error: "not found" });
      const p = getProject(up[1]);
      const name = `${(p.title || up[1]).replace(/[\\/:*?"<>|]/g, "_")}-${Number(up[2]) + 1}.${file.split(".").pop()}`;
      res.writeHead(200, { "Content-Type": "application/octet-stream", "Content-Length": statSync(file).size,
        "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(name)}` });
      return createReadStream(file).pipe(res);
    }
    for (const [method, re, fn] of routes) {
      const m = url.pathname.match(re);
      if (m && req.method === method) return send(res, 200, await fn(req, m.slice(1), url));
    }
    if (url.pathname.startsWith("/api/")) return send(res, 404, { error: "not found" });
    if (ASSETS[url.pathname]) return send(res, 200, readFileSync(ASSETS[url.pathname]), MIME[".js"]);
    const file = within(PUBLIC, url.pathname === "/" || !extname(url.pathname) ? "index.html" : url.pathname.slice(1));
    if (existsSync(file) && statSync(file).isFile()) return send(res, 200, readFileSync(file), MIME[extname(file)] || "application/octet-stream");
    send(res, 404, "not found", "text/plain");
  } catch (e) {
    send(res, e.status || 500, { error: e.message });
  }
});

for (const sig of ["SIGINT", "SIGTERM"]) {
  process.on(sig, () => {
    shutdown();
    process.exit(0);
  });
}

server.on("error", (e) => {
  if (e.code !== "EADDRINUSE") throw e;
  console.error(`ポート ${PORT} は使用中です。前に起動した skillshack がまだ動いているようです。\nそのターミナルで Ctrl+C を押して止めてから、もう一度 npm start してください。`);
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  const r = recover();
  if (r.jobs || r.downloads) console.log(`再起動前の状態を復元: 実行 ${r.jobs} 件を再開、ダウンロード ${r.downloads} 件を中断扱い`);
  const s = status();
  console.log(`skillshack UI: http://${HOST === "0.0.0.0" ? "localhost" : HOST}:${PORT}  (engine: ${s.engine}, parallel: ${s.maxParallel})`);
});
