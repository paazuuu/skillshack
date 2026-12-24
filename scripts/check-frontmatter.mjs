// Adapted from mattpocock/skills (MIT).
// Parses every SKILL.md's frontmatter with `yaml`, the parser the `skills`
// installer uses, so a skill that would be skipped on install fails here first.
import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { parseDocument } from "yaml";

const root = fileURLToPath(new URL("..", import.meta.url));

function* skillFiles(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* skillFiles(path);
    else if (entry.name === "SKILL.md") yield path;
  }
}

const failures = [];
const names = new Set();

for (const file of skillFiles(join(root, "skills"))) {
  const where = relative(root, file);
  const match = readFileSync(file, "utf8").match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!match) {
    failures.push(`${where}: no frontmatter block`);
    continue;
  }
  const doc = parseDocument(match[1], { strict: true, uniqueKeys: true });
  if (doc.errors.length > 0) {
    failures.push(`${where}: ${doc.errors[0].message.split("\n")[0]}`);
    continue;
  }
  const data = doc.toJS();
  if (data?.name) names.add(data.name);
  for (const key of ["name", "description"]) {
    if (typeof data?.[key] !== "string" || data[key].trim() === "") {
      failures.push(`${where}: missing \`${key}\``);
    }
  }
}

// evals/evals.json: valid JSON, unique ids, every skill it names exists.
const evals = JSON.parse(readFileSync(join(root, "evals", "evals.json"), "utf8")).evals;
const ids = new Set();
for (const e of evals) {
  if (ids.has(e.id)) failures.push(`evals/evals.json: duplicate id ${e.id}`);
  ids.add(e.id);
  if (!names.has(e.skill)) failures.push(`evals/evals.json: eval ${e.id} names unknown skill \`${e.skill}\``);
  if (!e.prompt || !e.expected_output) failures.push(`evals/evals.json: eval ${e.id} needs prompt and expected_output`);
}

if (failures.length > 0) {
  console.error(failures.join("\n"));
  console.error(
    `\n${failures.length} SKILL.md frontmatter error(s). Quote any value containing ": " or starting with a YAML indicator character.`,
  );
  process.exit(1);
}
console.log(`All SKILL.md frontmatter parses; ${evals.length} evals name existing skills.`);
