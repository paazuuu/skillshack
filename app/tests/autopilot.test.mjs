import { test } from "node:test";
import assert from "node:assert/strict";
import { MAX_REVISIONS, autoStages, checkStep, decide, pickTheme, MAX_ROUNDS } from "../lib/autopilot.mjs";

const confirm = { id: "c", kind: "confirm", title: "確認" };

test("recommendations are taken and recorded", () => {
  const d = decide("frame", [confirm, { id: "d", kind: "decision", title: "形", recommendation: "企画書", options: ["企画書", "メモ"] }, { id: "t", kind: "text", title: "期限", recommendation: " 1 か月 " }]);
  assert.deepEqual(d.answers, { c: { accept: true }, d: { value: "企画書" }, t: { value: "1 か月" } });
  assert.deepEqual(d.taken.map((t) => t.answer), ["承認", "企画書", "1 か月"]);
});

test("it stops for what only the user can give", () => {
  assert.match(decide("digest", [{ id: "u", kind: "upload" }]).stop, /字幕/);
  assert.match(decide("thesis", [{ id: "t", kind: "text", title: "売上" }]).stop, /売上/);
  assert.match(decide("lens", [confirm], MAX_ROUNDS).stop, /続いた/);
  assert.ok(decide("lens", []).stop);
  assert.equal(decide("thesis", [confirm]).final, true);
  assert.ok(decide("lens", [confirm]).answers);
});

test("the theme comes from the video's candidates, never over the user's own", () => {
  const themes = [{ theme: "A", problem: "p", usage: "u", resultShape: ["x"] }, { theme: "B" }];
  assert.equal(pickTheme({ theme: "自分の" }, themes), null);
  assert.equal(pickTheme({ theme: "" }, []), null);
  assert.deepEqual(pickTheme({ theme: "", problem: "私の問題", usage: "", resultShape: [] }, themes), { theme: "A", problem: "私の問題", usage: "u", resultShape: ["x"] });
});

test("going on to the blueprint approves the thesis too; otherwise the thesis stays with the user", () => {
  assert.equal(autoStages("blueprint").at(-1), "blueprint");
  assert.equal(autoStages(undefined).at(-1), "thesis");
  assert.deepEqual(decide("thesis", [confirm], 0, "blueprint").answers, { c: { accept: true } });
  assert.equal(decide("thesis", [confirm], 0, undefined).final, true);
});

test("a document is reviewed once per version, revised when it fails, and handed over when that does not help", () => {
  const bad = { hash: "v1", verdict: "revise", findings: [{ severity: "軽" }, { severity: "重大" }] };
  assert.equal(checkStep({ hash: null }), "ok");
  assert.equal(checkStep({ hash: "v1" }), "review");
  assert.equal(checkStep({ hash: "v1", tried: "v1" }), "failed");
  assert.equal(checkStep({ hash: "v1", review: { hash: "v1", verdict: "pass" } }), "ok");
  assert.equal(checkStep({ hash: "v2", review: { hash: "v1", verdict: "pass" }, tried: "v1" }), "review");
  assert.deepEqual(checkStep({ hash: "v1", review: bad }).revise, [{ severity: "重大" }]);
  assert.equal(checkStep({ hash: "v1", review: bad, revisions: MAX_REVISIONS }), "left");
  assert.equal(checkStep({ hash: "v1", review: { hash: "v1", verdict: "revise" } }), "left");
  assert.equal(checkStep({ hash: "v1", review: bad, accepted: "v1" }), "ok");
});
