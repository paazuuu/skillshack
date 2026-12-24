// Shared video cache: a video's transcript (and its confirmed digest) is fetched once and
// reused by every project that uses the same video. Lives in cache/videos/<key>/ (not committed).
// Also splits long transcripts into parts so the digest can be written chunk by chunk.
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { ROOT } from "./paths.mjs";

export const CACHE = join(ROOT, "cache", "videos");
const FILES = ["meta.json", "transcript.md"];
const DEMO_MARK = "デモエンジンの出力";

/** The folder key fetch_bilibili.py uses for a URL (BVxxxx, BVxxxx-p2, av123, youtube-<id>), or null. */
export function videoKey(url) {
  const text = String(url || "");
  const yt = text.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|live\/|embed\/))([\w-]{11})/)?.[1];
  if (yt) return `youtube-${yt}`;
  const bv = text.match(/BV[0-9A-Za-z]{10}/)?.[0];
  const av = !bv && text.match(/(?:^|[^\w])av(\d+)/i)?.[1];
  if (!bv && !av) return null;
  const page = Number(text.match(/[?&]p=(\d+)/)?.[1] || 1);
  const base = bv || `av${av}`;
  return page > 1 ? `${base}-p${page}` : base;
}

// Bilibili keys, or <extractor>-<id> from other sites; never row-N (a local file).
const isVideoKey = (k) => /^(BV[0-9A-Za-z]{10}|av\d+)(-p\d+)?$/.test(k) || (/^[a-z0-9]+-[\w-]+$/.test(k) && !/^row-\d+$/.test(k));

export function cached(key) {
  if (!key) return null;
  const dir = join(CACHE, key);
  if (!existsSync(join(dir, "transcript.md"))) return null;
  return { dir, digest: existsSync(join(dir, "digest.md")) };
}

/** Copy a cached video into a project's digests folder. Returns { digest } or null. */
export function restore(key, dest) {
  const c = cached(key);
  if (!c) return null;
  mkdirSync(dest, { recursive: true });
  for (const f of [...FILES, ...(c.digest ? ["digest.md", "tags.json"] : [])]) {
    if (existsSync(join(c.dir, f))) copyFileSync(join(c.dir, f), join(dest, f));
  }
  return { digest: c.digest };
}

/** After a successful fetch: keep the transcript for other projects. */
export function storeTranscript(folder) {
  const key = basename(folder);
  if (!isVideoKey(key) || !existsSync(join(folder, "transcript.md"))) return false;
  const dir = join(CACHE, key);
  mkdirSync(dir, { recursive: true });
  for (const f of FILES) if (existsSync(join(folder, f))) copyFileSync(join(folder, f), join(dir, f));
  rmSync(join(dir, "digest.md"), { force: true }); // a new transcript invalidates the old digest
  return true;
}

/** After the digest stage is confirmed: keep each video's digest (demo output is never cached). */
export function storeDigests(digestsDir) {
  if (!existsSync(digestsDir)) return [];
  const out = [];
  for (const key of readdirSync(digestsDir)) {
    const f = join(digestsDir, key, "digest.md");
    if (!isVideoKey(key) || !existsSync(f) || !existsSync(join(CACHE, key))) continue;
    if (readFileSync(f, "utf8").includes(DEMO_MARK)) continue;
    copyFileSync(f, join(CACHE, key, "digest.md"));
    if (existsSync(join(digestsDir, key, "tags.json"))) copyFileSync(join(digestsDir, key, "tags.json"), join(CACHE, key, "tags.json"));
    out.push(key);
  }
  return out;
}

/**
 * Split a long transcript.md into transcript.part-NN.md at line boundaries.
 * Returns the part file names ([] when the transcript is short enough to read at once).
 */
export function chunkTranscript(folder, maxChars = Number(process.env.SKILLSHACK_CHUNK_CHARS || 40000)) {
  for (const f of existsSync(folder) ? readdirSync(folder) : []) {
    if (/^transcript\.part-\d+\.md$/.test(f)) rmSync(join(folder, f));
  }
  const file = join(folder, "transcript.md");
  if (!existsSync(file)) return [];
  const text = readFileSync(file, "utf8");
  if (text.length <= maxChars) return [];
  const parts = [];
  let cur = "";
  for (const line of text.split("\n")) {
    if (cur.length + line.length + 1 > maxChars && cur) {
      parts.push(cur);
      cur = "";
    }
    cur += line + "\n";
  }
  if (cur.trim()) parts.push(cur);
  return parts.map((body, i) => {
    const name = `transcript.part-${String(i + 1).padStart(2, "0")}.md`;
    writeFileSync(join(folder, name), `<!-- ${i + 1}/${parts.length} -->\n${body}`);
    return name;
  });
}
