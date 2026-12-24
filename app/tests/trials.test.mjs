// trials.json is a plan written by the model; results only ever come from the user.
import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanTrials } from "../lib/projects.mjs";
import { shouldLearn } from "../lib/autopilot.mjs";

test("trials are cleaned, and anything that looks like a result is dropped", () => {
  assert.deepEqual(cleanTrials(null), []);
  assert.deepEqual(cleanTrials({ trials: [{ title: "A", action: " do ", result: "3 件減った", verdict: "worked" }, { title: "no action" }, null] }),
    [{ title: "A", action: "do", when: "", hypothesis: "", metric: "", stop: "" }]);
});

test("new records of a finished automatic project are checked once, one proposal at a time", () => {
  const auto = { finished: true, learnedAt: "2026-01-02" };
  const old = { createdAt: "2026-01-01" }, fresh = { createdAt: "2026-01-03" };
  assert.equal(shouldLearn(undefined, [fresh], []), false);
  assert.equal(shouldLearn({ on: true }, [fresh], []), false);
  assert.equal(shouldLearn(auto, [], []), false);
  assert.equal(shouldLearn(auto, [old], []), false);
  assert.equal(shouldLearn(auto, [old, fresh], [{ tool: "learn", status: "done" }]), true);
  assert.equal(shouldLearn(auto, [fresh], [{ tool: "learn", status: "needs-input" }]), false);
});
