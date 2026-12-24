// QR login against a fake passport server; the saved file must be readable by the fetch script.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

const dir = mkdtempSync(join(tmpdir(), "biliqr-"));
let polls = 0;
const server = createServer((req, res) => {
  res.setHeader("Content-Type", "application/json");
  if (req.url.startsWith("/x/passport-login/web/qrcode/generate")) {
    return res.end(JSON.stringify({ code: 0, data: { url: "https://account.bilibili.com/h5/account-h5/auth/scan-web?qrcode_key=abcdef0123456789", qrcode_key: "abcdef0123456789" } }));
  }
  if (req.url.startsWith("/x/passport-login/web/qrcode/poll")) {
    polls++;
    const code = [86101, 86090, 0][Math.min(polls - 1, 2)];
    if (code === 0) {
      res.setHeader("Set-Cookie", [
        "SESSDATA=sess%2Cvalue; Path=/; Domain=bilibili.com; Expires=Tue, 22 Jun 2027 00:00:00 GMT; HttpOnly; Secure",
        "bili_jct=csrf123; Path=/; Domain=bilibili.com; Expires=Tue, 22 Jun 2027 00:00:00 GMT",
        "DedeUserID=42; Path=/; Domain=bilibili.com; Expires=Tue, 22 Jun 2027 00:00:00 GMT",
      ]);
    }
    return res.end(JSON.stringify({ code: 0, data: { code, message: "", url: "" } }));
  }
  res.statusCode = 404;
  res.end("{}");
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
process.env.SKILLSHACK_BILI_PASSPORT = `http://127.0.0.1:${server.address().port}`;
process.env.SKILLSHACK_BILI_COOKIES = join(dir, "cookies.txt");
const { startQr, pollQr, qrLogin, logoutQr, cookieArgs } = await import("../lib/bililogin.mjs");
after(() => (server.close(), rmSync(dir, { recursive: true, force: true })));

test("QR login: code, waiting → scanned → done, cookie file the fetch script can read", async () => {
  const q = await startQr();
  assert.equal(q.key, "abcdef0123456789");
  assert.match(q.svg, /^<svg/);
  assert.equal((await pollQr(q.key)).state, "waiting");
  assert.equal((await pollQr(q.key)).state, "scanned");
  const done = await pollQr(q.key);
  assert.equal(done.state, "done");
  assert.deepEqual(done.saved, ["SESSDATA", "bili_jct", "DedeUserID"]);

  const file = process.env.SKILLSHACK_BILI_COOKIES;
  assert.equal(statSync(file).mode & 0o777, 0o600);
  assert.equal(qrLogin().expires, "2027-06-22T00:00:00.000Z");
  assert.deepEqual(cookieArgs({ browser: "chrome" }), ["--cookies", file]); // QR login wins over the browser

  const py = spawnSync("python3", ["-I", "-c", `
import http.cookiejar, sys
j = http.cookiejar.MozillaCookieJar(sys.argv[1]); j.load(ignore_discard=True, ignore_expires=True)
print(",".join(f"{c.name}@{c.domain}" for c in j))`, file], { encoding: "utf8" });
  assert.equal(py.stdout.trim(), "SESSDATA@.bilibili.com,bili_jct@.bilibili.com,DedeUserID@.bilibili.com", py.stderr);
  assert.doesNotMatch(JSON.stringify(qrLogin()), /sess%2Cvalue/); // the API never returns the values

  logoutQr();
  assert.equal(qrLogin(), null);
  assert.deepEqual(cookieArgs({ browser: "chrome", profile: "" }), ["--cookies-from-browser", "chrome"]);
  await assert.rejects(pollQr("../../etc"), /不正/);
});
