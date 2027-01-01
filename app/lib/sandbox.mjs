// Runs Claude inside a Docker Sandbox (sbx, a microVM) instead of directly on this machine. Optional.
// Only the folders below are shared with it: app/ (cookies, the Notion token, this server) is not.
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { ROOT } from "./paths.mjs";

export const SANDBOX = "skillshack";
/** The first one is where commands start; its parent stands for the repository inside the sandbox. */
const SHARED = ["projects", "skills", "digests", "theses", "cache", "vendor:ro", ".claude:ro", "docs:ro", "scripts:ro"];

/** The one-time setup, as commands the user runs in a terminal. */
export function setupCommands(root = ROOT) {
  const paths = SHARED.map((d) => {
    const ro = d.endsWith(":ro");
    return `"${join(root, ro ? d.slice(0, -3) : d)}${ro ? ":ro" : ""}"`;
  });
  return { login: "sbx login", create: `sbx create --name ${SANDBOX} claude ${paths.join(" ")}`, claude: `sbx run --name ${SANDBOX}` };
}

/** sbx arguments that run `claude <args>` in the sandbox, leaving its process id where stopCommand finds it. */
export function claudeCommand(args, id) {
  return ["exec", "-i", SANDBOX, "bash", "-c", 'echo $$ > "/tmp/skillshack-$0.pid"; cd .. && exec claude "$@"', id, ...args];
}

export function stopCommand(id) {
  return ["exec", SANDBOX, "bash", "-c", 'f="/tmp/skillshack-$0.pid"; [ -f "$f" ] && kill "$(cat "$f")"; rm -f "$f"', id];
}

/** Start Claude here or in the sandbox. `child.stop()` ends it in both cases. */
export function spawnClaude(args, { sandbox } = {}) {
  if (!sandbox) {
    const child = spawn("claude", args, { cwd: ROOT, env: process.env });
    child.stop = () => child.kill("SIGTERM");
    return child;
  }
  const id = randomBytes(6).toString("hex");
  const child = spawn("sbx", claudeCommand(args, id), { cwd: ROOT, env: process.env });
  child.stop = () => {
    // Ending sbx alone may leave Claude working (and costing) inside the sandbox.
    spawn("sbx", stopCommand(id), { stdio: "ignore", detached: true }).on("error", () => {}).unref();
    child.kill("SIGTERM");
  };
  return child;
}

/** What to do when the sandbox itself could not run the command. */
export function sandboxProblem(code, stderr = "") {
  if (code === "ENOENT") return "sbx（Docker Sandboxes）が見つかりません。設定の「隔離環境」の手順で入れるか、隔離をオフにしてください";
  if (code === 125) return `隔離環境「${SANDBOX}」を使えません。設定の「隔離環境」の手順で作ってください。${stderr.trim().slice(-300)}`;
  return null;
}

export function sandboxState() {
  for (const d of ["projects", "digests", "theses", "cache"]) mkdirSync(join(ROOT, d), { recursive: true }); // sbx create needs them to exist
  const run = (args) => spawnSync("sbx", args, { encoding: "utf8", timeout: 15_000 });
  const v = run(["version"]);
  if (v.status !== 0) return { version: null, exists: false };
  const ls = run(["ls", "-q"]);
  return { version: v.stdout.trim().split("\n")[0], exists: ls.status === 0 && ls.stdout.split("\n").some((l) => l.trim() === SANDBOX) };
}

const collect = (child, ms) => new Promise((resolve) => {
  let stdout = "", stderr = "";
  const timer = setTimeout(() => (child.stop ? child.stop() : child.kill("SIGTERM")), ms);
  child.stdout.on("data", (c) => (stdout += c));
  child.stderr.on("data", (c) => (stderr += c));
  child.on("error", (e) => (clearTimeout(timer), resolve({ code: e.code, stdout, stderr })));
  child.on("close", (code) => (clearTimeout(timer), resolve({ code, stdout, stderr })));
});

/** Try it for real: the files are there, app/ is not, and Claude answers (one tiny request). */
export async function checkSandbox() {
  const files = await collect(spawn("sbx", ["exec", SANDBOX, "bash", "-c", "cd .. && [ -d skills/video-thinking ] && [ -d .claude/skills ] && { [ -e app ] && echo EXPOSED || echo OK; }"]), 120_000);
  const bad = sandboxProblem(files.code, files.stderr);
  if (bad) return { ok: false, error: bad };
  if (files.stdout.includes("EXPOSED")) return { ok: false, error: "隔離環境から app フォルダ（Cookie などの鍵）が見えています。手順のコマンドで作り直してください" };
  if (!files.stdout.includes("OK")) return { ok: false, error: `隔離環境に必要なフォルダがありません。手順のコマンドで作り直してください。${files.stderr.trim().slice(-300)}` };
  const child = spawnClaude(["-p", "--model", "haiku", "--output-format", "json"], { sandbox: true });
  child.stdin.on("error", () => {});
  child.stdin.end("OK とだけ答えて");
  const r = await collect(child, 120_000);
  let said = null;
  try { said = JSON.parse(r.stdout.trim().split("\n").pop()); } catch { /* not JSON: show what it printed */ }
  if (r.code === 0 && said && !said.is_error) return { ok: true };
  return { ok: false, error: `隔離環境の Claude が応答しません。「sbx run --name ${SANDBOX}」で開き、/login でログインしてください。${String(said?.result || r.stderr || r.stdout || "").trim().slice(-300)}` };
}
