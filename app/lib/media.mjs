// Per-row media of a project: uploaded or downloaded video/audio files, and subtitle uploads.
// Files live in projects/<id>/media/<index>.<ext> and projects/<id>/uploads/<index>.<ext>.
import { cookieArgs } from "./bililogin.mjs";
import { spawn } from "node:child_process";
import { createWriteStream, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from "node:fs";
import { join, extname } from "node:path";
import { pipeline } from "node:stream/promises";
import { projectDir, getProject, saveProject, listProjects } from "./projects.mjs";

const listProjectIds = () => listProjects().map((p) => p.id);
import { getSettings, ytdlpCommand } from "./settings.mjs";

export const MEDIA_EXT = ["mp4", "mkv", "webm", "flv", "mov", "m4a", "mp3", "wav", "aac", "ogg", "opus", "flac", "m4s"];
export const SUB_EXT = ["srt", "vtt", "json", "txt"];

const mediaDir = (id) => join(projectDir(id), "media");

export function mediaFor(id, index) {
  const dir = mediaDir(id);
  if (!existsSync(dir)) return null;
  const f = readdirSync(dir).find((n) => n.startsWith(`${index}.`) && !n.endsWith(".part") && MEDIA_EXT.includes(n.split(".").pop()));
  return f ? join(dir, f) : null;
}

function clearMedia(id, index) {
  const dir = mediaDir(id);
  if (!existsSync(dir)) return;
  for (const f of readdirSync(dir)) if (f.startsWith(`${index}.`)) rmSync(join(dir, f), { force: true });
}

export function mediaInfo(id, index) {
  const file = mediaFor(id, index);
  const state = getProject(id).media?.[index] || {};
  return file ? { ...state, status: "done", file: file.split("/").pop(), size: statSync(file).size } : state;
}

function setMedia(id, index, fields) {
  const p = getProject(id);
  p.media ||= {};
  p.media[index] = { ...p.media[index], ...fields };
  saveProject(p);
}

/** Stream an uploaded video/audio body to disk. */
export async function saveMediaUpload(id, index, filename, req) {
  const ext = extname(filename).slice(1).toLowerCase();
  if (!MEDIA_EXT.includes(ext)) throw Object.assign(new Error(`対応していない形式です: .${ext}`), { status: 400 });
  mkdirSync(mediaDir(id), { recursive: true });
  clearMedia(id, index);
  const tmp = join(mediaDir(id), `${index}.${ext}.part`);
  await pipeline(req, createWriteStream(tmp));
  renameSync(tmp, join(mediaDir(id), `${index}.${ext}`));
  setMedia(id, index, { status: "done", source: "upload", name: filename, error: null, progress: 100 });
  return mediaInfo(id, index);
}

const downloads = new Map(); // `${id}:${index}` -> child

/** Download the row's URL with yt-dlp (reusing the browser login from the settings). */
export function startDownload(id, index, mode, onLog, onChange) {
  const p = getProject(id);
  const url = p.urls[index];
  if (!url) throw Object.assign(new Error("この行には URL がありません"), { status: 400 });
  const key = `${id}:${index}`;
  if (downloads.has(key)) throw Object.assign(new Error("ダウンロード中です"), { status: 409 });

  const s = getSettings();
  const cmd = ytdlpCommand();
  if (!cmd) throw Object.assign(new Error("yt-dlp が見つかりません。「設定」画面の手順で入れてください"), { status: 400 });
  mkdirSync(mediaDir(id), { recursive: true });
  clearMedia(id, index);
  const format = mode === "video"
    ? ["-f", "bv*[ext=mp4]+ba[ext=m4a]/b[ext=mp4]/bv*+ba/b", "--merge-output-format", "mp4"]
    : ["-f", "ba[ext=m4a]/ba/b"];
  const cookies = cookieArgs(s);
  // YouTube needs a JavaScript runtime for its challenges (as video-to-notes does): Node.js 22+ is this server.
  const js = /(^|\.)youtube\.com|youtu\.be/.test(new URL(url, "https://x").hostname) ? ["--js-runtimes", `node:${process.execPath}`] : [];
  const args = [...cmd.slice(1), ...cookies, ...js, ...format, "--no-playlist", "--newline", "--no-warnings",
    "-o", join(mediaDir(id), `${index}.%(ext)s`), url];

  setMedia(id, index, { status: "downloading", mode, progress: 0, error: null, source: "download" });
  onChange();
  onLog(`⬇ ${mode === "video" ? "動画" : "音声"}をダウンロード開始（行 ${index + 1}${cookies[0] === "--cookies" ? "、QR ログインを使用" : cookies.length ? `、${s.browser} のログインを使用` : ""}）`);
  const child = spawn(cmd[0], args, { env: process.env });
  downloads.set(key, child);
  let last = 0, lastPct = 0, err = "";
  const onData = (chunk) => {
    for (const line of String(chunk).split("\n")) {
      const m = line.match(/\[download\]\s+([\d.]+)%/);
      if (m) {
        lastPct = Number(m[1]);
        if (Date.now() - last > 1500) {
          last = Date.now();
          setMedia(id, index, { progress: lastPct });
          onChange();
        }
      } else if (/ERROR|error/.test(line)) err = line.trim();
    }
  };
  child.stdout.on("data", onData);
  child.stderr.on("data", (c) => (onData(c), (err = String(c).trim().split("\n").pop() || err)));
  child.on("error", (e) => (err = e.message));
  child.on("close", (code) => {
    downloads.delete(key);
    const file = mediaFor(id, index);
    if (code === 0 && file) {
      const size = statSync(file).size;
      const human = size < 1048576 ? `${Math.max(1, Math.round(size / 1024))} KB` : `${(size / 1048576).toFixed(1)} MB`;
      setMedia(id, index, { status: "done", progress: 100, name: file.split("/").pop() });
      onLog(`✔ ダウンロード完了（行 ${index + 1}: ${file.split("/").pop()}, ${human}）`);
    } else {
      setMedia(id, index, { status: "error", error: err || `yt-dlp exit ${code}` });
      onLog(`✖ ダウンロード失敗（行 ${index + 1}）: ${err || `exit ${code}`}`);
    }
    onChange();
  });
}

export function cancelDownload(id, index) {
  downloads.get(`${id}:${index}`)?.kill("SIGTERM");
}

/** Remove one row (URL + its files) and shift the later rows' files down by one. */
export function removeRow(id, index) {
  const p = getProject(id);
  cancelDownload(id, index);
  p.urls.splice(index, 1);
  const media = p.media || {};
  const next = {};
  for (const [k, v] of Object.entries(media)) {
    const n = Number(k);
    if (n < index) next[n] = v;
    else if (n > index) next[n - 1] = v;
  }
  p.media = next;
  saveProject(p);
  for (const dir of [mediaDir(id), join(projectDir(id), "uploads")]) {
    if (!existsSync(dir)) continue;
    const files = readdirSync(dir);
    for (const f of files) if (f.startsWith(`${index}.`)) rmSync(join(dir, f), { force: true });
    for (const f of files.sort((a, b) => parseInt(a) - parseInt(b))) {
      const n = Number(f.split(".")[0]);
      if (n > index && existsSync(join(dir, f))) renameSync(join(dir, f), join(dir, `${n - 1}${f.slice(String(n).length)}`));
    }
  }
}

/** After a restart no yt-dlp is running: mark half-finished downloads as interrupted. */
export function recoverDownloads() {
  let n = 0;
  for (const id of listProjectIds()) {
    const p = getProject(id);
    for (const [index, m] of Object.entries(p.media || {})) {
      if (m?.status !== "downloading" || mediaFor(id, index)) continue;
      const dir = mediaDir(id);
      if (existsSync(dir)) for (const f of readdirSync(dir)) if (f.startsWith(`${index}.`) && /\.(part|ytdl)$|\.f\d+\./.test(f)) rmSync(join(dir, f), { force: true });
      setMedia(id, Number(index), { status: "error", error: "サーバーの再起動で中断しました。もう一度ダウンロードしてください。" });
      n++;
    }
  }
  return n;
}

/** After the digest is confirmed: the transcript is kept, the bulky media files are not (as video-to-notes does). */
export function deleteMediaFiles(id) {
  const p = getProject(id);
  const removed = [];
  for (const index of Object.keys(p.urls)) {
    const file = mediaFor(id, index);
    if (!file) continue;
    const name = p.media?.[index]?.name || file.split("/").pop();
    rmSync(file, { force: true });
    setMedia(id, Number(index), { status: "deleted", name, deletedAt: new Date().toISOString() });
    removed.push(name);
  }
  return removed;
}
