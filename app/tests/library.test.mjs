// node --test app/tests/  — timestamp links, video library, cache keys, Obsidian export.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { linkTimestamps, urlAt, sourceFor, listVideos } from "../lib/videos.mjs";
import { videoKey } from "../lib/cache.mjs";
import { createProject, projectDir } from "../lib/projects.mjs";
import { exportProject } from "../lib/obsidian.mjs";

const made = [];
after(() => made.forEach((d) => rmSync(d, { recursive: true, force: true })));

test("timestamps become links to the moment in the source", () => {
  const url = "https://www.bilibili.com/video/BV16yUWzgEjs";
  const md = "- [01:05] 主張\n- [1:02:03–1:02:10] 範囲\n```\n[00:10] code\n```\n[already](x) [00:07](http://y)";
  const out = linkTimestamps(md, url);
  assert.match(out, /\[\\\[01:05\\\]\]\(https:\/\/www\.bilibili\.com\/video\/BV16yUWzgEjs\?t=65\)/);
  assert.match(out, /\[\\\[1:02:03–1:02:10\\\]\]\([^)]*t=3723\)/);
  assert.match(out, /\n\[00:10\] code\n/); // fenced code untouched
  assert.match(out, /\[00:07\]\(http:\/\/y\)/); // existing link untouched
  assert.equal(urlAt("https://www.youtube.com/watch?v=abc", 83.9), "https://www.youtube.com/watch?v=abc&t=83");
  assert.equal(linkTimestamps("[00:01]", null), "[00:01]");
});

test("cache keys match the fetch script's folders", () => {
  assert.equal(videoKey("https://b23.tv/CO9v7BG"), null);
  assert.equal(videoKey("https://www.bilibili.com/video/BV16yUWzgEjs/?p=2"), "BV16yUWzgEjs-p2");
  assert.equal(videoKey("https://youtu.be/dQw4w9WgXcQ"), "youtube-dQw4w9WgXcQ");
  assert.equal(videoKey("https://www.youtube.com/shorts/dQw4w9WgXcQ"), "youtube-dQw4w9WgXcQ");
});

test("library lists project videos with tags; Obsidian export writes linked, tagged notes inside the vault", () => {
  const p = createProject({ title: "テスト: 後置修飾", urls: ["https://www.bilibili.com/video/BV16yUWzgEjs"] });
  made.push(projectDir(p.id));
  const d = join(projectDir(p.id), "digests", "BV16yUWzgEjs");
  mkdirSync(d, { recursive: true });
  writeFileSync(join(d, "meta.json"), JSON.stringify({ title: "英语为什么喜欢后置修饰名词？", owner: "莎士比亚鸭", url: "https://www.bilibili.com/video/BV16yUWzgEjs", duration: 631 }));
  writeFileSync(join(d, "tags.json"), JSON.stringify({ tags: ["後置修飾", "英語の語順"] }));
  writeFileSync(join(d, "digest.md"), "# D\n\n- [02:10] 情報は後ろに足す");
  writeFileSync(join(projectDir(p.id), "THESIS.md"), "---\nx: 1\n---\n# 論考\n根拠 [02:10]");

  const v = listVideos().find((x) => x.key === "BV16yUWzgEjs");
  assert.ok(v);
  assert.deepEqual(v.tags, ["後置修飾", "英語の語順"]);
  assert.equal(v.projects[0].id, p.id);
  assert.equal(sourceFor(p.id, "THESIS.md"), "https://www.bilibili.com/video/BV16yUWzgEjs"); // the project's only video

  const vault = mkdtempSync(join(tmpdir(), "vault-"));
  made.push(vault);
  const r = exportProject(p.id, vault);
  const note = readFileSync(join(r.dir, "digests", "BV16yUWzgEjs", "digest.md"), "utf8");
  assert.match(note, /^---\nskillshack: "ダイジェスト"/);
  assert.match(note, /tags: \["skillshack", "後置修飾", "英語の語順"\]/);
  assert.match(note, /\[\\\[02:10\\\]\]\(https:\/\/www\.bilibili\.com\/video\/BV16yUWzgEjs\?t=130\)/);
  const thesis = readFileSync(join(r.dir, "THESIS.md"), "utf8");
  assert.doesNotMatch(thesis, /\nx: 1\n/); // the source frontmatter is replaced
  const hub = readFileSync(r.hub, "utf8");
  assert.match(hub, /\[\[skillshack\/案件\/テスト_ 後置修飾\/THESIS\|THESIS\.md\]\]/);
  assert.ok(existsSync(join(vault, "skillshack", "索引.md")));
  assert.throws(() => exportProject(p.id, join(vault, "missing")), /見つかりません/);
  assert.throws(() => exportProject(p.id, ""), /Vault/);
});
