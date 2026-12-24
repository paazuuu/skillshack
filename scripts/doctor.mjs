// npm run doctor: what this machine has, what each missing piece is for, and how to add it.
import { checkEnv, getSettings } from "../app/lib/settings.mjs";

const s = getSettings();
const env = checkEnv();
const node = Number(process.versions.node.split(".")[0]);
const rows = [
  [node >= 22, `Node.js ${process.versions.node}`, "サーバーと画面（22 以上。YouTube の字幕取得にも使う）", "https://nodejs.org/"],
  [!!env.python, `Python ${env.python || ""}`, "字幕取得スクリプト", "Python 3.10+ を入れて ./install.sh"],
  [!!env.ytdlp, `yt-dlp ${env.ytdlp || ""}`, "ブラウザのログイン・字幕・音声・YouTube", `${s.python} -m pip install -U "yt-dlp[default]"`],
  [!!(env.fasterWhisper || env.whisper || env.mlxWhisper), "Whisper", "字幕のない動画の文字起こし（任意）",
    env.asr?.backend === "mlx" ? `${s.python} -m pip install -U mlx-whisper` : `${s.python} -m pip install -U faster-whisper`],
  [!!env.ffmpeg, `ffmpeg ${env.ffmpeg || ""}`, "音声の変換（任意）", `${s.python} -m pip install -U imageio-ffmpeg、または OS のパッケージ`],
  [!!env.claude, `Claude Code ${env.claude || ""}`, "解析の実行（ないとデモエンジン）", "npm install -g @anthropic-ai/claude-code"],
];
let bad = 0;
for (const [ok, label, why, fix] of rows) {
  console.log(`${ok ? "✔" : "✖"} ${label.padEnd(28)} ${why}${ok ? "" : `\n    → ${fix}`}`);
  if (!ok && !/任意/.test(why)) bad++;
}
if (env.asr) console.log(`\n文字起こしのおすすめ（この PC）: ${env.asr.backend} / ${env.asr.model}（${env.asr.reason}）`);
console.log(`設定: ブラウザのログイン ${s.browser || "未設定"} / 文字起こし ${s.asr ? "オン" : "オフ"}（${s.whisperModel}） / Obsidian ${s.obsidianVault || "未設定"}`);
process.exitCode = bad ? 1 : 0;
