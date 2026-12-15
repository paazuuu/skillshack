// Registers every skill under skills/ (including generated lenses):
//   1. rewrites the `skills` list in .claude-plugin/plugin.json
//   2. links each skill into .claude/skills/<name> so Claude Code in this repo can invoke it
// No dependencies. Run from anywhere: node scripts/sync-skills.mjs
import { readFileSync, writeFileSync, readdirSync, mkdirSync, rmSync, symlinkSync, lstatSync } from "node:fs";
import { join, relative, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));

function* skillDirs(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) yield* skillDirs(p);
    else if (e.name === "SKILL.md") yield dirname(p);
  }
}

const skills = [];
for (const dir of skillDirs(join(root, "skills"))) {
  const fm = readFileSync(join(dir, "SKILL.md"), "utf8").match(/^---\r?\n([\s\S]*?)\r?\n---/);
  const name = fm?.[1].match(/^name:\s*["']?([^"'\n]+)["']?\s*$/m)?.[1].trim();
  if (!name) {
    console.error(`skip (no name): ${relative(root, dir)}`);
    continue;
  }
  skills.push({ name, dir });
}
skills.sort((a, b) => relative(root, a.dir).localeCompare(relative(root, b.dir)));

const dupes = skills.filter((s, i) => skills.findIndex((t) => t.name === s.name) !== i);
if (dupes.length) {
  console.error(`duplicate skill names: ${dupes.map((d) => d.name).join(", ")}`);
  process.exit(1);
}

const pluginPath = join(root, ".claude-plugin", "plugin.json");
const plugin = JSON.parse(readFileSync(pluginPath, "utf8"));
plugin.skills = skills.map((s) => "./" + relative(root, s.dir).split("\\").join("/"));
writeFileSync(pluginPath, JSON.stringify(plugin, null, 2) + "\n");

const linkRoot = join(root, ".claude", "skills");
mkdirSync(linkRoot, { recursive: true });
const wanted = new Set(skills.map((s) => s.name));
for (const entry of readdirSync(linkRoot)) {
  const p = join(linkRoot, entry);
  if (!wanted.has(entry) && lstatSync(p).isSymbolicLink()) rmSync(p);
}
for (const { name, dir } of skills) {
  const target = join(linkRoot, name);
  rmSync(target, { force: true, recursive: false });
  symlinkSync(relative(linkRoot, dir), target);
}
console.log(`registered ${skills.length} skills: ${skills.map((s) => s.name).join(", ")}`);
