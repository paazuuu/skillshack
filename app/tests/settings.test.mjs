// Defaults, and the move from the old default asr:false to automatic transcription.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "settings-"));
process.env.SKILLSHACK_SETTINGS = join(dir, "s.json");
process.env.SKILLSHACK_BILI_COOKIES = join(dir, "none.txt");
const { getSettings, saveSettings, fetchOptions } = await import("../lib/settings.mjs");
after(() => rmSync(dir, { recursive: true, force: true }));

test("a fresh install transcribes audio automatically", () => {
  const s = getSettings();
  assert.equal(s.python, "python3");
  assert.equal(s.whisperModel, "auto");
  assert.deepEqual(fetchOptions().args, ["--asr"]);
});

test("asr:false from an old settings file becomes the new default; a later choice is kept", () => {
  writeFileSync(process.env.SKILLSHACK_SETTINGS, JSON.stringify({ asr: false, browser: "chrome", python: "/x/python" }));
  assert.equal(getSettings().asr, true);
  assert.equal(getSettings().browser, "chrome");
  assert.equal(getSettings().python, "/x/python");
  saveSettings({ asr: false });
  assert.equal(getSettings().asr, false);
});
