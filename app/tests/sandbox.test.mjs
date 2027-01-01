import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, delimiter } from "node:path";

const bin = mkdtempSync(join(tmpdir(), "sbx-"));
const calls = join(bin, "calls");
// A stand-in sbx: runs the command here, in projects/, as the real one does in the microVM.
writeFileSync(join(bin, "sbx"), `#!/bin/bash\necho "$*" >> "${calls}"\n[ "$1" = exec ] || exit 2\nshift; [ "$1" = -i ] && shift\n[ "$1" = skillshack ] || exit 125\nshift; cd "${join(import.meta.dirname, "..", "..", "projects")}"; exec "$@"\n`, { mode: 0o755 });
writeFileSync(join(bin, "claude"), `#!/bin/bash\nif [ "$1" = wait ]; then exec sleep 30; fi\nbasename "$PWD" >&2; printf '%s|' "$@"; cat\n`, { mode: 0o755 });
process.env.PATH = bin + delimiter + process.env.PATH;
const { setupCommands, spawnClaude, sandboxProblem } = await import("../lib/sandbox.mjs");

test("app/, where the keys are, is never shared", () => {
  const { create } = setupCommands("/r");
  assert.match(create, /claude "\/r\/projects" /);
  assert.match(create, /"\/r\/vendor:ro"/);
  assert.doesNotMatch(create, /"\/r"|\/r\/app/);
});

test("arguments and the prompt arrive unchanged", async () => {
  const child = spawnClaude(["-p", 'a "b" $HOME\n日本語'], { sandbox: true });
  let out = "";
  child.stdout.on("data", (c) => (out += c));
  child.stdin.end("prompt");
  assert.equal(await new Promise((r) => child.on("close", r)), 0);
  assert.equal(out, '-p|a "b" $HOME\n日本語|prompt');
});

test("stop ends Claude inside the sandbox too", async () => {
  const child = spawnClaude(["wait"], { sandbox: true });
  await new Promise((r) => setTimeout(r, 300));
  const id = readFileSync(calls, "utf8").trim().split("\n").pop().match(/claude "\$@" (\w+) wait/)[1];
  const pid = Number(readFileSync(`/tmp/skillshack-${id}.pid`, "utf8"));
  child.stop();
  await new Promise((r) => child.on("close", r));
  await new Promise((r) => setTimeout(r, 400));
  assert.throws(() => process.kill(pid, 0));
  assert.equal(existsSync(`/tmp/skillshack-${id}.pid`), false);
});

test("a missing sandbox is explained, never skipped", () => {
  assert.match(sandboxProblem("ENOENT"), /sbx/);
  assert.match(sandboxProblem(125, "no such sandbox"), /no such sandbox/);
  assert.equal(sandboxProblem(1), null);
});
