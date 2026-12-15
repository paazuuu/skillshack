// skillshack UI server. Start with: npm start  (then open http://localhost:4321)
import { createServer } from "node:http";
import { readFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { join, extname } from "node:path";
import { ROOT, PUBLIC, LENSES, within } from "./lib/paths.mjs";
import { STAGES } from "./lib/stages.mjs";
import {
  listProjects, createProject, getProject, updateProject, listFiles, readProjectFile,
  saveUpload, stageDir, readJSON, projectDir,
} from "./lib/projects.mjs";
import { events, status, startFresh, enqueue, cancel, answer, readLog, startTool, logLine } from "./lib/runner.mjs";
import { TOOLS } from "./lib/tools.mjs";
import { saveMediaUpload, startDownload, cancelDownload, mediaFor, mediaInfo, removeRow } from "./lib/media.mjs";
import { createReadStream } from "node:fs";
import { getSettings, saveSettings, checkLogin, checkEnv, BROWSERS, WHISPER_MODELS } from "./lib/settings.mjs";

const PORT = Number(process.env.PORT || 4321);
const HOST = process.env.HOST || "127.0.0.1";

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
  return { ...p, stages, tools, files: listFiles(id), uploads, media };
}

function lensList() {
  if (!existsSync(LENSES)) return [];
  return readdirSync(LENSES, { withFileTypes: true })
    .filter((e) => e.isDirectory() && existsSync(join(LENSES, e.name, "SKILL.md")))
    .map((e) => {
      const md = readFileSync(join(LENSES, e.name, "SKILL.md"), "utf8");
      const desc = md.match(/^description:\s*"?(.*?)"?\s*$/m)?.[1] || "";
      return { name: e.name, description: desc, files: readdirSync(join(LENSES, e.name)).filter((f) => f.endsWith(".md")) };
    });
}

const routes = [
  ["GET", /^\/api\/status$/, () => ({ ...status(), stages: STAGES, tools: TOOLS })],
  ["POST", /^\/api\/projects\/([\w-]+)\/tools$/, async (req, [id]) => {
    const b = await body(req);
    return startTool(id, String(b.tool || ""), b.input || {});
  }],
  ["GET", /^\/api\/settings$/, () => ({ settings: getSettings(), browsers: BROWSERS, models: WHISPER_MODELS })],
  ["PUT", /^\/api\/settings$/, async (req) => saveSettings(await body(req))],
  ["GET", /^\/api\/env$/, () => checkEnv()],
  ["POST", /^\/api\/settings\/check-login$/, () => checkLogin()],
  ["GET", /^\/api\/projects$/, () => listProjects()],
  ["POST", /^\/api\/projects$/, async (req) => createProject(await body(req))],
  ["GET", /^\/api\/projects\/([\w-]+)$/, (_, [id]) => projectView(id)],
  ["PATCH", /^\/api\/projects\/([\w-]+)$/, async (req, [id]) => (updateProject(id, await body(req)), projectView(id))],
  ["GET", /^\/api\/projects\/([\w-]+)\/file$/, (_, [id], url) => ({ path: url.searchParams.get("path"), content: readProjectFile(id, url.searchParams.get("path")) })],
  ["POST", /^\/api\/projects\/([\w-]+)\/uploads$/, async (req, [id]) => {
    const b = await body(req);
    return { path: saveUpload(id, Number(b.index), String(b.filename || "pasted.txt"), String(b.content || "")) };
  }],
  ["GET", /^\/api\/projects\/([\w-]+)\/stages\/([\w-]+)\/log$/, (_, [id, st]) => readLog(id, st)],
  ["POST", /^\/api\/projects\/([\w-]+)\/stages\/([\w-]+)\/run$/, async (req, [id, st]) => (startFresh(id, st, await body(req)), { ok: true })],
  ["POST", /^\/api\/projects\/([\w-]+)\/stages\/([\w-]+)\/continue$/, async (req, [id, st]) => (enqueue(id, st, await body(req)), { ok: true })],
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

server.listen(PORT, HOST, () => {
  const s = status();
  console.log(`skillshack UI: http://${HOST === "0.0.0.0" ? "localhost" : HOST}:${PORT}  (engine: ${s.engine}, parallel: ${s.maxParallel})`);
});
