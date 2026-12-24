// Bilibili login by QR code (the web site's own "scan with the app" login): no password is
// typed or stored. The login cookies land in app/bili-cookies.txt (Netscape format, mode 600,
// not committed), which the fetch script and yt-dlp read with --cookies.
import { chmodSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import QRCode from "qrcode";
import { ROOT } from "./paths.mjs";

export const COOKIE_FILE = process.env.SKILLSHACK_BILI_COOKIES || join(ROOT, "app", "bili-cookies.txt");
const PASSPORT = process.env.SKILLSHACK_BILI_PASSPORT || "https://passport.bilibili.com";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36";
const HEADERS = { "User-Agent": UA, Referer: "https://www.bilibili.com/" };

const fail = (message, status = 502) => Object.assign(new Error(message), { status });

async function getJSON(path) {
  let r;
  try {
    r = await fetch(PASSPORT + path, { headers: HEADERS, signal: AbortSignal.timeout(15_000) });
  } catch (e) {
    throw fail(`Bilibili のログインサーバーに接続できません（${e.cause?.code || e.message}）`);
  }
  const j = await r.json().catch(() => null);
  if (!r.ok || !j || j.code !== 0) throw fail(`Bilibili がエラーを返しました: ${j?.message || r.status}`);
  return { data: j.data, cookies: r.headers.getSetCookie?.() || [] };
}

/** A new QR code: { key, svg, url }. The key is only for polling; it expires after about 3 minutes. */
export async function startQr() {
  const { data } = await getJSON("/x/passport-login/web/qrcode/generate");
  const svg = await QRCode.toString(data.url, { type: "svg", margin: 1, width: 220 });
  return { key: data.qrcode_key, svg, url: data.url };
}

const STATES = { 0: "done", 86101: "waiting", 86090: "scanned", 86038: "expired" };

/** Where the scan stands: waiting | scanned | expired | done (cookies saved). */
export async function pollQr(key) {
  if (!/^[\w-]{8,64}$/.test(String(key || ""))) throw fail("QR のキーが不正です", 400);
  const { data, cookies } = await getJSON(`/x/passport-login/web/qrcode/poll?qrcode_key=${encodeURIComponent(key)}`);
  const state = STATES[data.code] || "error";
  if (state !== "done") return { state, message: data.message || "" };
  const jar = parseSetCookies(cookies);
  // Some responses carry the cookies only in the cross-domain URL's query.
  if (!jar.some((c) => c.name === "SESSDATA") && data.url) {
    const q = new URL(data.url).searchParams;
    const exp = Number(q.get("Expires")) || 0;
    for (const name of ["SESSDATA", "bili_jct", "DedeUserID", "DedeUserID__ckMd5"]) {
      if (q.get(name)) jar.push({ name, value: q.get(name), domain: ".bilibili.com", path: "/", expires: exp ? Math.floor(Date.now() / 1000) + exp : 0 });
    }
  }
  if (!jar.some((c) => c.name === "SESSDATA")) throw fail("ログインは承認されましたが、Cookie を受け取れませんでした。もう一度お試しください");
  saveCookies(jar);
  return { state, saved: jar.map((c) => c.name) };
}

export function parseSetCookies(lines) {
  return lines.map((line) => {
    const [pair, ...attrs] = line.split(";").map((s) => s.trim());
    const i = pair.indexOf("=");
    const c = { name: pair.slice(0, i), value: pair.slice(i + 1), domain: ".bilibili.com", path: "/", expires: 0 };
    for (const a of attrs) {
      const [k, v = ""] = a.split("=");
      if (/^domain$/i.test(k) && v) c.domain = v.startsWith(".") ? v : `.${v}`;
      else if (/^path$/i.test(k) && v) c.path = v;
      else if (/^expires$/i.test(k)) c.expires = Math.floor(Date.parse(v) / 1000) || 0;
      else if (/^max-age$/i.test(k)) c.expires = Math.floor(Date.now() / 1000) + Number(v);
    }
    return c;
  }).filter((c) => c.name && /bilibili\.com$/.test(c.domain));
}

function saveCookies(jar) {
  const lines = jar.map((c) => [c.domain, "TRUE", c.path, "TRUE", String(c.expires || 0), c.name, c.value].join("\t"));
  writeFileSync(COOKIE_FILE, `# Netscape HTTP Cookie File\n# skillshack: Bilibili QR login. Secret: do not share or commit.\n${lines.join("\n")}\n`, { mode: 0o600 });
  chmodSync(COOKIE_FILE, 0o600);
}

/** The saved QR login, if any: { file, expires } (never the values). */
export function qrLogin() {
  if (!existsSync(COOKIE_FILE)) return null;
  const sess = readFileSync(COOKIE_FILE, "utf8").split("\n").find((l) => l.split("\t")[5] === "SESSDATA");
  if (!sess) return null;
  const exp = Number(sess.split("\t")[4]) || 0;
  return { file: COOKIE_FILE, expires: exp ? new Date(exp * 1000).toISOString() : null, expired: exp > 0 && exp * 1000 < Date.now() };
}

export function logoutQr() {
  rmSync(COOKIE_FILE, { force: true });
}

/** Cookie arguments for the fetch script and yt-dlp: the QR login first, else the browser's. */
export function cookieArgs(s) {
  const q = qrLogin();
  if (q && !q.expired) return ["--cookies", q.file];
  return s.browser ? ["--cookies-from-browser", s.profile ? `${s.browser}:${s.profile}` : s.browser] : [];
}
