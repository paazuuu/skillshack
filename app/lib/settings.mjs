// Local, per-machine settings (not committed): which browser login to reuse, ASR, Python.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { spawn, spawnSync } from "node:child_process";
import { join } from "node:path";
import { ROOT } from "./paths.mjs";

const FILE = join(ROOT, "app", "settings.local.json");
export const BROWSERS = ["chrome", "chromium", "edge", "brave", "firefox", "vivaldi", "opera", "safari", "whale"];
export const WHISPER_MODELS = ["tiny", "base", "small", "medium", "large-v3"];
const DEFAULTS = { browser: "", profile: "", asr: false, whisperModel: "small", python: "python3" };

export function getSettings() {
  try {
    return { ...DEFAULTS, ...JSON.parse(readFileSync(FILE, "utf8")) };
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
  writeFileSync(FILE, JSON.stringify(s, null, 2) + "\n");
  return s;
}

/** Arguments and env for fetch_bilibili.py from the settings. */
export function fetchOptions() {
  const s = getSettings();
  const args = [];
  if (s.browser) args.push("--cookies-from-browser", s.profile ? `${s.browser}:${s.profile}` : s.browser);
  if (s.asr) args.push("--asr");
  return { python: s.python, args, env: { ...process.env, WHISPER_MODEL: s.whisperModel }, asr: s.asr };
}

/** How to run yt-dlp: the binary on PATH, else the configured Python's module. */
export function ytdlpCommand() {
  if (spawnSync("yt-dlp", ["--version"], { stdio: "ignore" }).status === 0) return ["yt-dlp"];
  const { python } = getSettings();
  if (spawnSync(python, ["-c", "import yt_dlp"], { stdio: "ignore" }).status === 0) return [python, "-m", "yt_dlp"];
  return null;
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
    whisper: mod("openai_whisper") ? mod("openai_whisper") : null,
    ffmpeg: ff.status === 0 ? ff.stdout.split("\n")[0].split(" ")[2] : null,
    claude: claude.status === 0 ? claude.stdout.trim() : null,
    settingsFile: existsSync(FILE),
  };
}
