// themes.json is written by the model: tolerate anything, return clean candidates.
import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanThemes } from "../lib/projects.mjs";

test("theme candidates are cleaned", () => {
  assert.deepEqual(cleanThemes({}), []);
  assert.deepEqual(cleanThemes(null), []);
  assert.deepEqual(cleanThemes({ themes: "x" }), []);
  assert.deepEqual(cleanThemes({ themes: [{ theme: " A ", resultShape: "x", problem: 3 }, { problem: "no theme" }, null] }),
    [{ theme: "A", problem: "", usage: "", why: "", kind: "", resultShape: [] }]);
});
