import { test } from "node:test";
import assert from "node:assert/strict";
import { runCost, countedCost } from "../lib/runner.mjs";

test("a resumed conversation is not counted twice", () => {
  // Totals reported by a real chain of five runs in one conversation.
  let counted = 0, sum = 0;
  for (const total of [0.227, 0.902, 1.093, 1.154, 1.178]) { sum += runCost(total, counted); counted = total; }
  assert.ok(Math.abs(sum - 1.178) < 1e-9);
  assert.equal(runCost(0.05, 1.178), 0.05); // a per-run figure is used as it is
});

test("what was counted is found for new and older projects", () => {
  assert.equal(countedCost({ sessionCosts: { a: 0.9 }, stages: { lens: { sessionId: "a", lastCost: 0.7 } } }, "a"), 0.9);
  assert.equal(countedCost({ stages: { digest: { sessionId: "a", lastCost: 0.2 }, lens: { sessionId: "a", lastCost: 0.9 }, frame: { sessionId: "b", lastCost: 3 } } }, "a"), 0.9);
  assert.equal(countedCost({ stages: {} }, undefined), 0);
});
