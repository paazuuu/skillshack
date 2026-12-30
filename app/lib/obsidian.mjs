// Obsidian export (after KIRVO-REPORTING/video-to-notes' publisher): a project's Markdown and the
// project's lenses become notes in <vault>/skillshack/, with frontmatter properties, tags from
// tags.json, timestamps linked to the source video, and index notes built from wiki links.
// It writes only inside <vault>/skillshack/ and overwrites its own notes on re-export.
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { LENSES } from "./paths.mjs";
import { getProject, listFiles, listProjects, projectDir, readJSON } from "./projects.mjs";
import { linkTimestamps, sourceFor } from "./videos.mjs";

const ROOT_DIR = "skillshack";
const KIND = [
  [/^digests\/[^/]+\/digest\.md$/, "ダイジェスト"], [/^digests\/[^/]+\/transcript\.md$/, "字幕"],
  [/^FRAME\.md$/, "フレーム"], [/^USAGE\.md$/, "使い方"], [/^THESIS\.md$/, "論考"], [/^APPLY\.md$/, "適用ログ"],
  [/^blueprints\//, "設計図"], [/^reviews\//, "審査"], [/^OUTCOMES\.md$/, "実行記録"], [/^LEARNING\.md$/, "検証"],
  [/^deliverable\//, "成果物"], [/^NAVI\.md$/, "ナビ"], [/^perspectives\//, "視点会議"],
];
export const kindOf = (rel) => KIND.find(([re]) => re.test(rel))?.[1] || "資料";

const safeName = (s) => String(s || "").replace(/[\\/:*?"<>|#^[\]]+/g, "_").replace(/\s+/g, " ").trim().slice(0, 100) || "untitled";
const tagOf = (t) => String(t).trim().replace(/\s+/g, "_").replace(/[#,]/g, "");
const yaml = (v) => (Array.isArray(v) ? `[${v.map(yaml).join(", ")}]` : JSON.stringify(v ?? ""));

function frontmatter(data) {
  const lines = Object.entries(data).filter(([, v]) => v !== undefined && v !== null && v !== "" && !(Array.isArray(v) && !v.length));
  return `---\n${lines.map(([k, v]) => `${k}: ${yaml(v)}`).join("\n")}\n---\n\n`;
}

export function stripFrontmatter(md) {
  const m = md.match(/^---\n([\s\S]*?)\n---\n/);
  return { body: m ? md.slice(m[0].length) : md, head: m ? m[1] : "" };
}

function inVault(vault, ...parts) {
  const base = resolve(vault, ROOT_DIR);
  const p = resolve(base, ...parts);
  if (p !== base && !p.startsWith(base + sep)) throw Object.assign(new Error("Vault の外には書き出せません"), { status: 400 });
  return p;
}

function write(path, text) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}

const wiki = (vault, path, label) => `[[${relative(resolve(vault), path).split(sep).join("/").replace(/\.md$/, "")}|${label}]]`;

function checkVault(vault) {
  if (!vault) throw Object.assign(new Error("設定画面で Obsidian の Vault フォルダを指定してください"), { status: 400 });
  if (!existsSync(vault) || !statSync(vault).isDirectory()) throw Object.assign(new Error(`Vault が見つかりません: ${vault}`), { status: 400 });
}

/** Export one project and its lenses. Returns { dir, notes, hub, uri }. */
export function exportProject(id, vault) {
  checkVault(vault);
  const p = getProject(id);
  const base = inVault(vault, "案件", safeName(p.title));
  const tagsAll = new Set();
  const notes = [];
  const exported = new Date().toISOString();
  for (const f of listFiles(id).filter((x) => x.path.endsWith(".md"))) {
    const src = join(projectDir(id), f.path);
    const folder = f.path.match(/^digests\/([^/]+)\//)?.[1];
    const tags = folder ? readJSON(join(projectDir(id), "digests", folder, "tags.json"), {})?.tags || [] : [];
    tags.forEach((t) => tagsAll.add(tagOf(t)));
    const { body } = stripFrontmatter(readFileSync(src, "utf8"));
    const source = sourceFor(id, f.path);
    const title = folder ? readJSON(join(projectDir(id), "digests", folder, "meta.json"), {})?.title : null;
    const target = inVault(vault, "案件", safeName(p.title), f.path);
    write(target, frontmatter({
      skillshack: kindOf(f.path), project: p.title, project_id: p.id, video: title || undefined, source: source || undefined,
      tags: ["skillshack", ...tags.map(tagOf)], exported,
    }) + linkTimestamps(body, source));
    notes.push({ path: target, rel: f.path, kind: kindOf(f.path), title: title ? `${kindOf(f.path)}: ${title}` : f.path });
  }
  const lensNotes = exportLenses(vault, p.lenses || []);
  const review = p.reviews?.["THESIS.md"];
  const hub = join(base, `${safeName(p.title)}.md`);
  const order = KIND.map(([, k]) => k).concat("資料");
  const byKind = order.map((k) => [k, notes.filter((n) => n.kind === k)]).filter(([, list]) => list.length);
  write(hub, frontmatter({ skillshack: "案件", project_id: p.id, theme: p.purpose?.theme, tags: ["skillshack", ...tagsAll], exported }) +
    `# ${p.title}\n\n` +
    (p.purpose?.theme ? `- **テーマ**: ${p.purpose.theme}\n` : "") +
    (p.purpose?.problem ? `- **解きたい問題**: ${p.purpose.problem}\n` : "") +
    (review ? `- **審査**: ${review.verdict === "pass" ? "合格" : "要改訂"}\n` : "") +
    (p.outcomeCount ? `- **実行記録**: ${p.outcomeCount} 件\n` : "") +
    `\n${byKind.map(([k, list]) => `## ${k}\n\n${list.map((n) => `- ${wiki(vault, n.path, n.title)}`).join("\n")}`).join("\n\n")}\n` +
    (lensNotes.length ? `\n## スキル（レンズ）\n\n${lensNotes.map((l) => `- ${wiki(vault, l.path, l.name)}`).join("\n")}\n` : ""));
  writeIndex(vault);
  return { dir: base, notes: notes.length + lensNotes.length, hub, uri: `obsidian://open?path=${encodeURIComponent(hub)}` };
}

/** A lens as one document: SKILL.md, then EXTENSIONS, EVIDENCE and USAGE. Null when it does not exist. */
export function lensMarkdown(name) {
  const dir = join(LENSES, name);
  if (!/^[\w-]+$/.test(name) || !existsSync(join(dir, "SKILL.md"))) return null;
  const { body, head } = stripFrontmatter(readFileSync(join(dir, "SKILL.md"), "utf8"));
  const extra = ["EXTENSIONS.md", "EVIDENCE.md", "USAGE.md"].filter((f) => existsSync(join(dir, f)))
    .map((f) => `\n\n---\n\n<!-- ${f} -->\n${stripFrontmatter(readFileSync(join(dir, f), "utf8")).body}`).join("");
  return { description: head.match(/^description:\s*"?(.*?)"?\s*$/m)?.[1] || "", markdown: body + extra };
}

/** Lenses go to <vault>/skillshack/レンズ/<name>.md: SKILL.md, then EXTENSIONS and EVIDENCE as sections. */
export function exportLenses(vault, names) {
  const out = [];
  for (const name of names) {
    const lens = lensMarkdown(name);
    if (!lens) continue;
    const path = inVault(vault, "レンズ", `${safeName(name)}.md`);
    write(path, frontmatter({ skillshack: "レンズ", lens: name, description: lens.description, call: `/${name}`, tags: ["skillshack", "レンズ"] }) + lens.markdown);
    out.push({ name, path });
  }
  return out;
}

function writeIndex(vault) {
  const projects = listProjects().map((p) => ({ p, hub: inVault(vault, "案件", safeName(p.title), `${safeName(p.title)}.md`) })).filter((x) => existsSync(x.hub));
  const lensDir = inVault(vault, "レンズ");
  const lenses = existsSync(lensDir) ? readdirSync(lensDir).filter((f) => f.endsWith(".md")) : [];
  write(inVault(vault, "索引.md"), frontmatter({ skillshack: "索引", tags: ["skillshack"] }) +
    "# skillshack 索引\n\n## 案件\n\n" + (projects.map(({ p, hub }) => `- ${wiki(vault, hub, p.title)}${p.purpose?.theme ? ` — ${p.purpose.theme}` : ""}`).join("\n") || "（なし）") +
    "\n\n## スキル（レンズ）\n\n" + (lenses.map((f) => `- ${wiki(vault, join(lensDir, f), f.replace(/\.md$/, ""))}`).join("\n") || "（なし）") + "\n");
}
