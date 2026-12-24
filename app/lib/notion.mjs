// Notion export: one database under a page the user picked, one row per project, and one page per
// Markdown file inside the row. The token stays in app/notion.local.json (mode 600, not committed)
// and is never returned by the API. Re-exporting replaces only the pages whose text changed.
import { createHash } from "node:crypto";
import { chmodSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { toBlocks, rich } from "./notion-blocks.mjs";
import { kindOf, lensMarkdown, stripFrontmatter } from "./obsidian.mjs";
import { ROOT } from "./paths.mjs";
import { getProject, listFiles, projectDir, readJSON } from "./projects.mjs";
import { linkTimestamps, sourceFor } from "./videos.mjs";

const FILE = process.env.SKILLSHACK_NOTION_FILE || join(ROOT, "app", "notion.local.json");
const API = process.env.SKILLSHACK_NOTION_API || "https://api.notion.com/v1";
const VERSION = "2022-06-28";
const BATCH = 100;

const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const load = () => (existsSync(FILE) ? readJSON(FILE, {}) || {} : {});
function store(c) {
  writeFileSync(FILE, JSON.stringify(c, null, 2) + "\n", { mode: 0o600 });
  chmodSync(FILE, 0o600);
}

async function call(token, method, path, body) {
  for (let tries = 0; ; tries++) {
    let r;
    try {
      r = await fetch(API + path, {
        method, signal: AbortSignal.timeout(60_000), body: body && JSON.stringify(body),
        headers: { Authorization: `Bearer ${token}`, "Notion-Version": VERSION, "Content-Type": "application/json" },
      });
    } catch (e) {
      throw fail(`Notion に接続できません（${e.cause?.code || e.message}）`, 502);
    }
    if (r.status === 429 && tries < 6) {
      await sleep(Math.min(Number(r.headers.get("retry-after")) || 1, 30) * 1000);
      continue;
    }
    const j = await r.json().catch(() => ({}));
    if (r.ok) return j;
    const e = r.status === 401 ? fail("Notion のトークンが正しくありません。「設定」で入れ直してください")
      : r.status === 403 ? fail("Notion のインテグレーションに書き込みの権限がありません（「コンテンツを挿入」「コンテンツを更新」を許可してください）")
      : fail(`Notion がエラーを返しました: ${j.message || r.status}`, 502);
    throw Object.assign(e, { notion: r.status });
  }
}

/** The page id inside a Notion link, or a bare id. */
export function pageId(text) {
  const path = String(text || "").trim().split(/[?#]/)[0].replace(/\/+$/, "");
  const id = path.match(/([0-9a-f]{32}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i)?.[1]?.replace(/-/g, "").toLowerCase();
  return id ? id.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5") : null;
}

const titleOf = (page) => Object.values(page.properties || {}).find((x) => x.type === "title")?.title?.map((t) => t.plain_text).join("") || "無題";

/** What the UI may know: never the token. */
export function notionStatus() {
  const c = load();
  return c.token && c.parent ? { connected: true, title: c.title, url: c.url } : { connected: false };
}

/** Check the token and the page with Notion, then save them. An empty token keeps the saved one. */
export async function connectNotion({ token, page }) {
  const old = load();
  const t = String(token || "").trim() || old.token;
  if (!t) throw fail("Notion のトークンを入れてください");
  if (/\s/.test(t)) throw fail("トークンに空白が混ざっています");
  const parent = pageId(page) || (String(page || "").trim() ? null : old.parent);
  if (!parent) throw fail("Notion のページのリンクを入れてください（ページ右上の「共有」→「リンクをコピー」）");
  let info;
  try {
    info = await call(t, "GET", `/pages/${parent}`);
  } catch (e) {
    if (e.notion === 404 || e.notion === 400) throw fail("そのページが見えません。Notion でページ右上の「•••」→「接続」から、作ったインテグレーションを追加してください（データベースではなく、ふつうのページを指定します）");
    throw e;
  }
  const same = old.parent === parent;
  store({ token: t, parent, title: titleOf(info), url: info.url, database: same ? old.database : undefined, projects: same ? old.projects || {} : {} });
  return notionStatus();
}

export function disconnectNotion() {
  rmSync(FILE, { force: true });
}

/** Still there? (null when it was deleted, trashed or unshared.) */
async function alive(token, path) {
  try {
    const x = await call(token, "GET", path);
    return x.archived || x.in_trash ? null : x;
  } catch (e) {
    if (e.notion === 404) return null;
    throw e;
  }
}

const SCHEMA = { 案件: { title: {} }, テーマ: { rich_text: {} }, 問題: { rich_text: {} }, 動画: { url: {} }, タグ: { multi_select: {} }, 審査: { select: {} }, 実行記録: { number: {} }, 書き出し: { date: {} } };

function rowProperties(p, tags, url, schema) {
  const review = p.reviews?.["THESIS.md"];
  const all = {
    案件: { title: rich(p.title).slice(0, 1) },
    テーマ: { rich_text: rich(p.purpose?.theme || "").slice(0, 10) },
    問題: { rich_text: rich(p.purpose?.problem || "").slice(0, 10) },
    動画: { url },
    タグ: { multi_select: tags.map((name) => ({ name })) },
    審査: { select: review ? { name: review.verdict === "pass" ? "合格" : "要改訂" } : null },
    実行記録: { number: p.outcomeCount || 0 },
    書き出し: { date: { start: new Date().toISOString() } },
  };
  // Columns the user renamed, retyped or removed are left alone; the title is found by its type.
  const out = Object.fromEntries(Object.entries(all).filter(([k]) => k !== "案件" && schema[k]?.type === Object.keys(SCHEMA[k])[0]));
  const title = Object.keys(schema).find((k) => schema[k].type === "title") || "案件";
  return { ...out, [title]: all.案件 };
}

/** The project's Markdown and its lenses, ready to publish. */
function documents(id, p) {
  const docs = listFiles(id).filter((f) => f.path.endsWith(".md")).map((f) => {
    const folder = f.path.match(/^digests\/([^/]+)\//)?.[1];
    const video = folder && readJSON(join(projectDir(id), "digests", folder, "meta.json"), {})?.title;
    const body = stripFrontmatter(readFileSync(join(projectDir(id), f.path), "utf8")).body;
    const kind = kindOf(f.path);
    const name = video || (kind === "資料" || /\//.test(f.path) ? f.path.split("/").pop().replace(/\.md$/, "") : "");
    return { key: f.path, title: name ? `${kind}: ${name}` : kind, markdown: linkTimestamps(body, sourceFor(id, f.path)) };
  });
  for (const name of p.lenses || []) {
    const lens = lensMarkdown(name);
    if (lens) docs.push({ key: `lens:${name}`, title: `スキル: ${name}`, markdown: lens.markdown });
  }
  return docs;
}

const trash = (token, id) => call(token, "PATCH", `/pages/${id}`, { archived: true });

async function createPage(token, parent, title, blocks) {
  const page = await call(token, "POST", "/pages", { parent: { page_id: parent }, properties: { title: { title: rich(title).slice(0, 1) } }, children: blocks.slice(0, BATCH) });
  try {
    for (let i = BATCH; i < blocks.length; i += BATCH) await call(token, "PATCH", `/blocks/${page.id}/children`, { children: blocks.slice(i, i + BATCH) });
  } catch (e) {
    await trash(token, page.id).catch(() => {}); // no half-written pages
    throw e;
  }
  return page.id;
}

let busy = false;

/** Export one project. Returns { url, created, updated, unchanged }. */
export async function exportToNotion(id) {
  if (busy) throw fail("Notion に書き出し中です。終わるまでお待ちください", 409);
  busy = true;
  try {
    return await run(id);
  } finally {
    busy = false;
  }
}

async function run(id) {
  const c = load();
  if (!c.token || !c.parent) throw fail("設定画面で Notion を接続してください");
  const p = getProject(id);
  c.projects ||= {};

  let db = c.database && (await alive(c.token, `/databases/${c.database}`));
  if (!db) {
    db = await call(c.token, "POST", "/databases", { parent: { type: "page_id", page_id: c.parent }, title: rich("skillshack 案件"), properties: SCHEMA });
    c.database = db.id;
    c.projects = {};
    store(c);
  }

  const videos = p.urls.map((_, i) => p.urls[i]).filter((u) => /^https?:/.test(u || ""));
  const tags = [...new Set(listFiles(id).filter((f) => /^digests\/[^/]+\/tags\.json$/.test(f.path))
    .flatMap((f) => readJSON(join(projectDir(id), f.path), {})?.tags || [])
    .map((t) => String(t).replace(/,/g, " ").trim().slice(0, 100)).filter(Boolean))].slice(0, 100);
  const properties = rowProperties(p, tags, videos[0] || null, db.properties || {});

  const known = c.projects[id];
  let row = known && (await alive(c.token, `/pages/${known.page}`));
  if (row) row = await call(c.token, "PATCH", `/pages/${row.id}`, { properties });
  else {
    row = await call(c.token, "POST", "/pages", { parent: { database_id: db.id }, properties });
    c.projects[id] = { page: row.id, files: {} };
    store(c);
  }

  const files = c.projects[id].files;
  const count = { created: 0, updated: 0, unchanged: 0 };
  for (const d of documents(id, p)) {
    const hash = createHash("sha256").update(`${d.title}\n${d.markdown}`).digest("hex");
    const old = files[d.key] && (await alive(c.token, `/pages/${files[d.key].page}`));
    if (old && files[d.key].hash === hash) {
      count.unchanged++;
      continue;
    }
    // The new page first, then the old one to Notion's trash: a failure never loses the page.
    files[d.key] = { page: await createPage(c.token, row.id, d.title, toBlocks(d.markdown)), hash };
    store(c); // saved per file, so an interrupted export continues where it stopped
    if (old) await trash(c.token, old.id);
    count[old ? "updated" : "created"]++;
  }
  return { url: row.url, ...count };
}
