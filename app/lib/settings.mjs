// Local, per-machine settings (not committed): which browser login to reuse, ASR, Python.
import { cookieArgs } from "./bililogin.mjs";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { spawn, spawnSync } from "node:child_process";
import { join } from "node:path";
import { ROOT } from "./paths.mjs";

const FILE = process.env.SKILLSHACK_SETTINGS || join(ROOT, "app", "settings.local.json");
export const BROWSERS = ["chrome", "chromium", "edge", "brave", "firefox", "vivaldi", "opera", "safari", "whale"];
export const WHISPER_MODELS = ["auto", "tiny", "base", "small", "medium", "large-v3"];
export const MODELS = ["", "haiku", "sonnet", "opus"];
/** Units that can get their own model: the six stages, the reviewer, learn, and every other tool. */
export const MODEL_UNITS = ["digest", "lens", "frame", "usage", "thesis", "blueprint", "review", "learn", "perspectives", "nuwa", "tools"];
/** A balanced preset: strong model where the thinking happens, a cheap one for formatting work. */
export const MODEL_PRESET = { digest: "sonnet", lens: "opus", frame: "sonnet", usage: "haiku", thesis: "opus", blueprint: "sonnet", review: "opus", learn: "sonnet", perspectives: "opus", nuwa: "sonnet", tools: "sonnet" };
const DEFAULTS = {
  v: 2,
  browser: "", profile: "", whisperModel: "auto", python: "python3",
  asr: true,             // no subtitles -> download the audio and transcribe it here
  obsidianVault: "",     // Obsidian Vault folder for the export
  deleteMedia: true,     // delete video/audio files once the digest is confirmed
  models: {},            // unit -> "" (CLI default) | haiku | sonnet | opus
  sessionMode: "project", // project: continue one Claude session per project / stage: only within a stage's rounds / off
  maxChain: 4,           // start a fresh session after this many stages in one chain
  autoCheck: true,       // おまかせモード has the thesis and blueprint reviewed, and revised when they fail
  autoCouncil: true,     // おまかせモード asks other thinkers' viewpoints (視点会議) before the thesis
  autoLearn: true,       // after an automatic run, recorded results are checked by themselves
  autoBudget: 10,        // おまかせモード stops once it has spent this much (USD, estimated)
  autoReview: false,     // review THESIS.md / new blueprints automatically when they are done
  sandbox: false,        // run Claude in a Docker Sandbox (sbx) instead of directly on this machine
  reuseCache: true,      // reuse transcripts and digests of the same video across projects
};

export function getSettings() {
  try {
    const saved = JSON.parse(readFileSync(FILE, "utf8"));
    // Before v2 every save wrote the old default asr:false, so it was not a choice: use the new default.
    if (!(saved.v >= 2)) (delete saved.asr, delete saved.v);
    const s = { ...DEFAULTS, ...saved };
    s.models = { ...(s.models || {}) };
    return s;
  } catch {
    return { ...DEFAULTS };
  }
}

export function saveSettings(patch) {
  const s = getSettings();
  if (typeof patch.browser === "string") s.browser = BROWSERS.includes(patch.browser) ? patch.browser : "";
  if (typeof patch.profile === "string") s.profile = patch.profile.trim().replace(/[\n\r]/g, "");
  if (typeof patch.asr === "boolean") s.asr = patch.asr;
  if (WHISPER_MODELS.includes(patch.whisperModel)) s.whisperModel = patch.whisperModel;
  if (typeof patch.python === "string" && patch.python.trim()) s.python = patch.python.trim();
  if (patch.models && typeof patch.models === "object") {
    for (const u of MODEL_UNITS) if (MODELS.includes(patch.models[u])) s.models[u] = patch.models[u];
  }
  if (["project", "stage", "off"].includes(patch.sessionMode)) s.sessionMode = patch.sessionMode;
  if (Number.isInteger(patch.maxChain) && patch.maxChain >= 1 && patch.maxChain <= 20) s.maxChain = patch.maxChain;
  if (typeof patch.autoCheck === "boolean") s.autoCheck = patch.autoCheck;
  if (typeof patch.autoCouncil === "boolean") s.autoCouncil = patch.autoCouncil;
  if (typeof patch.autoLearn === "boolean") s.autoLearn = patch.autoLearn;
  if (Number.isFinite(patch.autoBudget) && patch.autoBudget > 0 && patch.autoBudget <= 1000) s.autoBudget = patch.autoBudget;
  if (typeof patch.autoReview === "boolean") s.autoReview = patch.autoReview;
  if (typeof patch.sandbox === "boolean") s.sandbox = patch.sandbox;
  if (typeof patch.reuseCache === "boolean") s.reuseCache = patch.reuseCache;
  if (typeof patch.deleteMedia === "boolean") s.deleteMedia = patch.deleteMedia;
  if (typeof patch.obsidianVault === "string") s.obsidianVault = patch.obsidianVault.trim().replace(/[\n\r]/g, "");
  writeFileSync(FILE, JSON.stringify(s, null, 2) + "\n");
  return s;
}

/** Arguments and env for fetch_bilibili.py from the settings. */
export function fetchOptions() {
  const s = getSettings();
  const args = [];
  args.push(...cookieArgs(s));
  if (s.asr) args.push("--asr");
  return { python: s.python, args, env: { ...process.env, WHISPER_MODEL: s.whisperModel }, asr: s.asr };
}

/** The model alias for a stage key or tool name ("" = the CLI's default). */
export function modelFor(unit) {
  const m = getSettings().models;
  return m[MODEL_UNITS.includes(unit) ? unit : "tools"] || "";
}

/** How to run yt-dlp: the binary on PATH, else the configured Python's module. */
export function ytdlpCommand() {
  // The configured Python first: a yt-dlp from the OS package is often too old for today's sites.
  const { python } = getSettings();
  if (spawnSync(python, ["-c", "import yt_dlp"], { stdio: "ignore" }).status === 0) return [python, "-m", "yt_dlp"];
  if (spawnSync("yt-dlp", ["--version"], { stdio: "ignore" }).status === 0) return ["yt-dlp"];
  return null;
}

/** What automatic transcripts need: yt-dlp (audio, browser cookies) and a Whisper backend. */
export function toolsReady() {
  const { python } = getSettings();
  const r = spawnSync(python, ["-c", `
import importlib.util as u, json
has = lambda *names: any(u.find_spec(n) for n in names)
print(json.dumps({"ytdlpModule": has("yt_dlp"), "whisper": has("faster_whisper", "whisper", "mlx_whisper")}))`], { encoding: "utf8", timeout: 20_000 });
  let has = { ytdlpModule: false, whisper: false };
  try { has = JSON.parse(r.stdout); } catch { /* no Python */ }
  return { ...has, ytdlp: has.ytdlpModule || !!ytdlpCommand() };
}

const SCRIPT = "skills/video-thinking/bili-digest/scripts/fetch_bilibili.py";

export async function checkLogin() {
  const { python, args, env } = fetchOptions();
  const r = await new Promise((resolve) => {
    const child = spawn(python, [SCRIPT, "--check-login", ...args.filter((a) => a !== "--asr")], { cwd: ROOT, env });
    let stdout = "", stderr = "";
    const timer = setTimeout(() => child.kill("SIGTERM"), 60_000);
    child.stdout.on("data", (c) => (stdout += c));
    child.stderr.on("data", (c) => (stderr += c));
    child.on("error", (error) => (clearTimeout(timer), resolve({ stdout, stderr, error })));
    child.on("close", () => (clearTimeout(timer), resolve({ stdout, stderr })));
  });
  try {
    return { ...JSON.parse(r.stdout.trim().split("\n").pop()), log: r.stderr.trim().split("\n").slice(-3).join("\n") };
  } catch {
    return { login: false, error: (r.stderr || r.error?.message || "起動できません").trim().slice(-400) };
  }
}

/** This machine's Whisper recommendation, from the vendored video-to-notes (via the fetch script). */
export function asrProfile() {
  const { python, env } = fetchOptions();
  const r = spawnSync(python, [SCRIPT, "--probe-asr"], { cwd: ROOT, env, encoding: "utf8", timeout: 20_000 });
  try {
    return JSON.parse(r.stdout.trim().split("\n").pop());
  } catch {
    return null;
  }
}

export function checkEnv() {
  const { python } = getSettings();
  const py = (code) => spawnSync(python, ["-c", code], { encoding: "utf8", timeout: 20_000 });
  const mod = (m) => {
    const r = py(`import importlib.metadata as md, ${m.split(".")[0]}; print(md.version("${m.replace("_", "-")}"))`);
    return r.status === 0 ? r.stdout.trim() : null;
  };
  const version = py("import sys; print(sys.version.split()[0])");
  const ff = spawnSync("ffmpeg", ["-version"], { encoding: "utf8" });
  const claude = spawnSync("claude", ["--version"], { encoding: "utf8" });
  return {
    python: version.status === 0 ? version.stdout.trim() : null,
    ytdlp: mod("yt_dlp"),
    fasterWhisper: mod("faster_whisper"),
    whisper: py("import whisper").status === 0 ? "openai-whisper" : null,
    ffmpeg: ff.status === 0 ? ff.stdout.split("\n")[0].split(" ")[2] : null,
    claude: claude.status === 0 ? claude.stdout.trim() : null,
    mlxWhisper: mod("mlx_whisper"),
    asr: asrProfile(),
    settingsFile: existsSync(FILE),
  };
}
