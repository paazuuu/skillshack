// The index of bundled viewpoints is hand-written: keep it in step with what is vendored.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "../lib/paths.mjs";
import { buildToolPrompt, councilFile } from "../lib/tools.mjs";

const EXAMPLES = join(ROOT, "vendor/nuwa-skill/examples");

test("INDEX.md lists exactly the vendored viewpoints and which have a casebook", () => {
  const rows = [...readFileSync(join(ROOT, "skills/video-thinking/perspectives/INDEX.md"), "utf8").matchAll(/^\| `([\w-]+)` \|(.*)\|$/gm)];
  assert.deepEqual(rows.map((r) => r[1]).sort(), readdirSync(EXAMPLES).sort());
  for (const [, name, rest] of rows) {
    assert.equal(rest.includes("○"), existsSync(join(EXAMPLES, name, "references/casebook.md")), name);
  }
});

test("each tool prompt points at a skill file that exists", () => {
  const p = { id: "x", title: "t", lenses: ["l"] };
  for (const [tool, path] of [["perspectives", "skills/video-thinking/perspectives/SKILL.md"], ["nuwa", "vendor/nuwa-skill/SKILL.md"]]) {
    assert.ok(buildToolPrompt(p, { tool, key: "t-1", input: {} }).includes(path));
    assert.ok(existsSync(join(ROOT, path)));
  }
  assert.equal(councilFile("blueprints/a.md"), "blueprints_a.md");
  assert.equal(councilFile(""), "FRAME.md");
});
