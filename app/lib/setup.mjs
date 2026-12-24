// One-click preparation for fully automatic transcripts: a private .venv with yt-dlp and the
// Whisper backend that suits this machine. The system Python is never modified.
import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "./paths.mjs";
import { asrProfile, getSettings, saveSettings } from "./settings.mjs";

const VENV = join(ROOT, ".venv");
const VENV_PY = process.platform === "win32" ? join(VENV, "Scripts", "python.exe") : join(VENV, "bin", "python");
let job = { status: "idle", line: "", error: null };

export const setupState = () => job;

const ok = (cmd, args) => spawnSync(cmd, args, { stdio: "ignore", timeout: 20_000 }).status === 0;

function step(cmd, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { cwd: ROOT });
    let tail = "";
    const take = (c) => {
      tail = (tail + c).slice(-2000);
      const line = tail.trim().split("\n").pop();
      if (line) job.line = line.slice(0, 160);
    };
    child.stdout.on("data", take);
    child.stderr.on("data", take);
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(tail.trim().slice(-500) || `exit ${code}`))));
  });
}

async function venvPython() {
  if (existsSync(VENV_PY) && ok(VENV_PY, ["-m", "pip", "--version"])) return VENV_PY;
  const modern = ["-c", "import sys; raise SystemExit(0 if sys.version_info[:2] >= (3, 10) else 1)"];
  const base = [getSettings().python, "python3", "python3.13", "python3.12", "python3.11", "python3.10", "python"].find((c) => ok(c, modern));
  if (!base) throw new Error("Python 3.10 以上が見つかりません。インストールしてから、もう一度押してください");
  job.line = "専用の Python 環境（.venv）を作成中";
  try {
    await step(base, ["-m", "venv", "--clear", VENV]);
  } catch (e) {
    if (/ensurepip|python3-venv/.test(e.message)) {
      throw new Error("Python の venv がありません。ターミナルで sudo apt install -y python3-venv を実行してから、もう一度押してください");
    }
    throw e;
  }
  return VENV_PY;
}

/** Start (or join) the installation. `whisper: false` installs only yt-dlp. */
export function startSetup({ whisper = true } = {}) {
  if (job.status === "running") return job;
  job = { status: "running", line: "準備を始めています", error: null };
  const mine = job;
  (async () => {
    const python = await venvPython();
    // On Linux, reading Chrome's cookies needs the keyring library as well.
    const ytdlp = process.platform === "linux" ? "yt-dlp[default,secretstorage]" : "yt-dlp[default]";
    const pkgs = [ytdlp, ...(whisper ? [asrProfile()?.backend === "mlx" ? "mlx-whisper" : "faster-whisper"] : [])];
    job.line = `インストール中: ${pkgs.join("、")}`;
    await step(python, ["-m", "pip", "install", "--upgrade", "--disable-pip-version-check", ...pkgs]);
    saveSettings({ python, ...(whisper ? { asr: true } : {}) });
    Object.assign(mine, { status: "done", line: "準備ができました" });
  })().catch((e) => Object.assign(mine, { status: "error", error: e.message }));
  return job;
}
