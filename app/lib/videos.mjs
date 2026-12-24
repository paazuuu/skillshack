// 動画ライブラリ: every video seen by any project (and the shared cache), with its subject tags.
// Also: the source URL at a given second, for timestamp links back to the video.
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { CACHE } from "./cache.mjs";
import { listProjects, projectDir, readJSON } from "./projects.mjs";

const isKey = (k) => !k.startsWith(".");

function platformOf(meta, key) {
  if (meta.platform) return meta.platform;
  if (meta.bvid || /^(BV|av)/.test(key)) return "bilibili";
  if (/^row-/.test(key)) return "file";
  return key.split("-")[0];
}

function entry(dir, key) {
  const meta = readJSON(join(dir, "meta.json"), {}) || {};
  const tags = readJSON(join(dir, "tags.json"), {})?.tags || [];
  return {
    key,
    title: meta.title || key,
    owner: meta.owner || "",
    duration: meta.duration || null,
    url: meta.url || "",
    platform: platformOf(meta, key),
    tags: Array.isArray(tags) ? tags.filter((t) => typeof t === "string").slice(0, 8) : [],
    hasTranscript: existsSync(join(dir, "transcript.md")),
    hasDigest: existsSync(join(dir, "digest.md")),
  };
}

export function listVideos() {
  const map = new Map();
  const merge = (e, project) => {
    const cur = map.get(e.key) || { ...e, projects: [], cached: false };
    for (const f of ["title", "owner", "duration", "url"]) if (!cur[f] || cur[f] === cur.key) cur[f] = e[f] || cur[f];
    cur.tags = [...new Set([...cur.tags, ...e.tags])].slice(0, 8);
    cur.hasDigest ||= e.hasDigest;
    cur.hasTranscript ||= e.hasTranscript;
    if (project) cur.projects.push(project);
    else cur.cached = true;
    map.set(e.key, cur);
  };
  if (existsSync(CACHE)) for (const k of readdirSync(CACHE).filter(isKey)) merge(entry(join(CACHE, k), k));
  for (const p of listProjects()) {
    const d = join(projectDir(p.id), "digests");
    if (!existsSync(d)) continue;
    for (const k of readdirSync(d).filter(isKey)) {
      if (!existsSync(join(d, k, "meta.json"))) continue;
      merge(entry(join(d, k), k), { id: p.id, title: p.title, digest: existsSync(join(d, k, "digest.md")) ? `digests/${k}/digest.md` : null });
    }
  }
  return [...map.values()].sort((a, b) => b.projects.length - a.projects.length || a.title.localeCompare(b.title));
}

/** The source URL of a file's video, when it can be known: a digest folder's meta.json, or the project's only video. */
export function sourceFor(projectId, rel) {
  const m = String(rel || "").match(/^digests\/([^/]+)\//);
  const dir = join(projectDir(projectId), "digests");
  if (m) return readJSON(join(dir, m[1], "meta.json"), {})?.url || null;
  if (!existsSync(dir)) return null;
  const urls = readdirSync(dir).filter(isKey).map((k) => readJSON(join(dir, k, "meta.json"), {})?.url).filter(Boolean);
  return urls.length === 1 ? urls[0] : null;
}

/** The video at `seconds` (YouTube, Bilibili and most players read `t`). */
export function urlAt(url, seconds) {
  if (!url) return null;
  const u = new URL(url);
  u.searchParams.set("t", String(Math.max(0, Math.floor(seconds))));
  return u.toString();
}

const TS = /\[((?:\d{1,2}:)?\d{1,2}:\d{2})(?:\s*[-–~]\s*(?:\d{1,2}:)?\d{1,2}:\d{2})?\]/g;
export const toSeconds = (ts) => ts.split(":").reduce((s, n) => s * 60 + Number(n), 0);

/** Turn [mm:ss] / [mm:ss-mm:ss] into Markdown links to the source at that moment (outside code fences). */
export function linkTimestamps(markdown, url) {
  if (!url) return markdown;
  let fence = false;
  return markdown.split("\n").map((line) => {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence;
    if (fence) return line;
    return line.replace(TS, (all, start, offset, str) => (str[offset + all.length] === "(" ? all : `[\\[${all.slice(1, -1)}\\]](${urlAt(url, toSeconds(start))})`));
  }).join("\n");
}
