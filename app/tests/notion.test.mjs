// Notion export against a fake API that enforces the real one's limits.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "notion-"));
const PARENT = "11111111-2222-3333-4444-555555555555";
const pages = new Map([[PARENT, { id: PARENT, url: "https://notion.so/p", properties: { title: { type: "title", title: [{ plain_text: "親ページ" }] } }, blocks: [] }]]);
const dbs = new Map();
let n = 0, throttled = false, failAppend = false;

function check(children, depth = 1) {
  assert.ok(children.length <= 100, "at most 100 children");
  assert.ok(depth <= 2, "at most two levels");
  for (const b of children) {
    const v = b[b.type];
    for (const list of [v.rich_text, ...(v.cells || [])].filter(Boolean)) {
      assert.ok(list.length <= 100, "at most 100 texts");
      for (const t of list) assert.ok(t.text.content.length <= 2000 && t.text.content.length > 0, "text length");
    }
    if (b.type === "table") for (const r of v.children) assert.equal(r.table_row.cells.length, v.table_width);
    if (v.children) check(v.children, depth + 1);
  }
}

const server = createServer(async (req, res) => {
  let raw = "";
  for await (const c of req) raw += c;
  const body = raw ? JSON.parse(raw) : {};
  const send = (code, j, h = {}) => { res.writeHead(code, { "Content-Type": "application/json", ...h }); res.end(JSON.stringify(j)); };
  if (req.headers.authorization !== "Bearer ntn_good") return send(401, { message: "unauthorized" });
  if (!throttled) { throttled = true; return send(429, { message: "slow down" }, { "Retry-After": "0.01" }); }
  try {
    const [, kind, id, sub] = req.url.split("/");
    const store = kind === "databases" ? dbs : pages;
    if (req.method === "POST") {
      const x = { id: `id-${++n}`, url: `https://notion.so/${n}`, parent: body.parent, blocks: body.children || [], properties: {} };
      if (kind === "databases") for (const [k, v] of Object.entries(body.properties)) x.properties[k] = { type: Object.keys(v)[0] };
      else { check(x.blocks); x.sent = body.properties; }
      store.set(x.id, x);
      return send(200, x);
    }
    const x = store.get(id) || (kind === "blocks" && pages.get(id));
    if (!x) return send(404, { message: "not found" });
    if (sub === "children") {
      if (failAppend) return send(500, { message: "boom" });
      check(body.children);
      x.blocks.push(...body.children);
    } else if (req.method === "PATCH") { if (body.archived) x.archived = true; if (body.properties) x.sent = body.properties; }
    send(200, x);
  } catch (e) { send(400, { message: e.message }); }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
process.env.SKILLSHACK_NOTION_API = `http://127.0.0.1:${server.address().port}`;
process.env.SKILLSHACK_NOTION_FILE = join(dir, "notion.json");
const { toBlocks } = await import("../lib/notion-blocks.mjs");
const { pageId, connectNotion, notionStatus, exportToNotion } = await import("../lib/notion.mjs");
const { createProject, projectDir } = await import("../lib/projects.mjs");
let project;
after(() => {
  server.close();
  rmSync(dir, { recursive: true, force: true });
  if (project) rmSync(projectDir(project.id), { recursive: true, force: true });
});

test("page ids are read from links", () => {
  assert.equal(pageId("https://www.notion.so/me/My-page-11111111222233334444555555555555?pvs=4"), PARENT);
  assert.equal(pageId(PARENT), PARENT);
  assert.equal(pageId("https://example.com/x"), null);
});

test("Markdown becomes blocks within the limits", () => {
  const long = Array.from({ length: 300 }, (_, i) => `[[${i}]](https://a.b/v?t=${i}) line ${i}`).join("\n");
  const rows = Array.from({ length: 150 }, (_, i) => `| ${i} | **b** |`).join("\n");
  const md = `# T\n\n${long}\n\n| a | b |\n|-|-|\n${rows}\n\n- one\n  - two\n    - three\n      - four\n- [x] done\n\n> 引用\n\n\`\`\`mermaid\nflowchart LR\n\`\`\`\n\n${"あ😀".repeat(3000)}\n\n[rel](./x.md) <!-- c -->\n`;
  const b = toBlocks(md);
  for (let i = 0; i < b.length; i += 100) check(b.slice(i, i + 100));
  const text = JSON.stringify(b);
  assert.equal(b.filter((x) => x.type === "table").length, 2);
  assert.equal(b.find((x) => x.type === "code").code.language, "mermaid");
  assert.ok(b.some((x) => x.type === "to_do" && x.to_do.checked));
  assert.ok(b.some((x) => x.type === "quote"));
  for (const w of ["line 299", "four", "https://a.b/v?t=299", "rel"]) assert.ok(text.includes(w), w);
  assert.ok(!text.includes("./x.md"));
  assert.doesNotMatch(b.flatMap((x) => x.paragraph?.rich_text || []).map((t) => t.text.content).join("|"), /[\ud800-\udbff]\||\|[\udc00-\udfff]/);
});

test("connect, export, re-export only what changed", async () => {
  await assert.rejects(connectNotion({ token: "bad", page: PARENT }), /トークンが正しくありません/);
  await assert.rejects(connectNotion({ token: "ntn_good", page: "99999999222233334444555555555555" }), /接続/);
  assert.equal(notionStatus().connected, false);
  await connectNotion({ token: "ntn_good", page: PARENT });
  assert.deepEqual(notionStatus(), { connected: true, title: "親ページ", url: "https://notion.so/p" });
  assert.equal(statSync(process.env.SKILLSHACK_NOTION_FILE).mode & 0o777, 0o600);

  project = createProject({ title: "後置修飾", urls: ["https://www.bilibili.com/video/BV16yUWzgEjs"] });
  const d = join(projectDir(project.id), "digests", "BV16yUWzgEjs");
  mkdirSync(d, { recursive: true });
  writeFileSync(join(d, "meta.json"), JSON.stringify({ title: "动画", url: "https://www.bilibili.com/video/BV16yUWzgEjs" }));
  writeFileSync(join(d, "tags.json"), JSON.stringify({ tags: ["語順", "a,b"] }));
  writeFileSync(join(d, "digest.md"), "# D\n\n- [02:10] 主張");
  writeFileSync(join(projectDir(project.id), "THESIS.md"), Array.from({ length: 250 }, (_, i) => `段落 ${i}`).join("\n\n"));

  const r = await exportToNotion(project.id);
  assert.deepEqual([r.created, r.updated, r.unchanged], [2, 0, 0]);
  const row = [...pages.values()].find((x) => x.parent?.database_id);
  assert.deepEqual(row.sent.タグ.multi_select, [{ name: "語順" }, { name: "a b" }]);
  const byTitle = (t) => [...pages.values()].filter((x) => x.sent?.title?.title[0].text.content === t);
  assert.equal(byTitle("論考")[0].blocks.length, 250); // sent in three requests
  assert.match(JSON.stringify(byTitle("ダイジェスト: 动画")[0].blocks), /\?t=130/);

  const again = await exportToNotion(project.id);
  assert.deepEqual([again.created, again.updated, again.unchanged], [0, 0, 2]);
  assert.equal(again.url, r.url);
  assert.equal(dbs.size, 1);

  // A failure halfway keeps the old page and leaves no half-written one.
  writeFileSync(join(projectDir(project.id), "THESIS.md"), Array.from({ length: 150 }, (_, i) => `新 ${i}`).join("\n\n"));
  failAppend = true;
  await assert.rejects(exportToNotion(project.id), /boom/);
  assert.deepEqual(byTitle("論考").map((x) => !!x.archived), [false, true]);
  failAppend = false;
  const fixed = await exportToNotion(project.id);
  assert.deepEqual([fixed.created, fixed.updated, fixed.unchanged], [0, 1, 1]);
  assert.deepEqual(byTitle("論考").map((x) => !!x.archived), [true, true, false]);
  assert.doesNotMatch(JSON.stringify(notionStatus()) + readFileSync(join(projectDir(project.id), "project.json"), "utf8"), /ntn_good/);
});
