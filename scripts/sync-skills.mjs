// Registers every skill under skills/ (including generated lenses), plus the
// vendored skills listed in vendor/*/.claude-plugin/plugin.json:
//   1. rewrites the `skills` list in .claude-plugin/plugin.json
//   2. links each skill into .claude/skills/<name> so Claude Code in this repo can invoke it
// No dependencies. Run from anywhere: node scripts/sync-skills.mjs
import { readFileSync, writeFileSync, readdirSync, mkdirSync, rmSync, symlinkSync, lstatSync, existsSync } from "node:fs";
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

function skillName(dir) {
  const fm = readFileSync(join(dir, "SKILL.md"), "utf8").match(/^---\r?\n([\s\S]*?)\r?\n---/);
  return fm?.[1].match(/^name:\s*["']?([^"'\n]+)["']?\s*$/m)?.[1].trim();
}

const own = [];
for (const dir of skillDirs(join(root, "skills"))) {
  const name = skillName(dir);
  if (name) own.push({ name, dir });
  else console.error(`skip (no name): ${relative(root, dir)}`);
}
own.sort((a, b) => relative(root, a.dir).localeCompare(relative(root, b.dir)));

// Vendored skills: only those the vendored plugin itself promotes. Own skills win on name clashes.
// EXTRA: vendored repositories without a manifest of their own (nuwa: only the maker; its examples are read by path).
const EXTRA = { "nuwa-skill": ["."] };
const vendored = [];
const vendorRoot = join(root, "vendor");
if (existsSync(vendorRoot)) {
  for (const pkg of readdirSync(vendorRoot, { withFileTypes: true })) {
    const manifest = join(vendorRoot, pkg.name, ".claude-plugin", "plugin.json");
    if (!pkg.isDirectory()) continue;
    const promoted = existsSync(manifest) ? JSON.parse(readFileSync(manifest, "utf8")).skills ?? [] : EXTRA[pkg.name] ?? [];
    for (const rel of promoted) {
      const dir = join(vendorRoot, pkg.name, rel);
      const name = existsSync(join(dir, "SKILL.md")) && skillName(dir);
      if (!name) continue;
      if (own.some((s) => s.name === name)) console.error(`vendor skill shadowed by own skill: ${name}`);
      else vendored.push({ name, dir });
    }
  }
}
const skills = [...own, ...vendored];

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
