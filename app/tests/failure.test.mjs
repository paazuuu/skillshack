import { test } from "node:test";
import assert from "node:assert/strict";
import { failureReason } from "../lib/runner.mjs";

test("a failed run always says why", () => {
  assert.match(failureReason({ subtype: "error_during_execution", errors: ["Connection error."] }), /Connection error/);
  assert.match(failureReason({ subtype: "error_during_execution" }), /接続/);
  assert.match(failureReason({ subtype: "success", is_error: true, result: "Credit balance is too low" }), /Credit/);
  assert.equal(failureReason({ subtype: "error_max_turns" }), "error_max_turns");
});
