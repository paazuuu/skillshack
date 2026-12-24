// "No subtitles" card: get them automatically, without files. Each button fixes one thing
// (tools, or the Bilibili login) and then runs the stage again by itself.
import { qrLogin } from "./qr.js";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const BROWSER = /Edg\//.test(navigator.userAgent) ? "edge" : /Firefox\//.test(navigator.userAgent) ? "firefox"
  : /Chrome\//.test(navigator.userAgent) ? "chrome" : /Safari\//.test(navigator.userAgent) ? "safari" : "";

export const autoBox = () => `<div class="panel stack autobox"><h2 style="margin:0">自動で取得する</h2><p class="meta" style="margin:0">確認中…</p></div>`;

export async function bindAutoBox(box, { api, esc, toast, bili, rerun }) {
  const $ = (s) => box.querySelector(s);
  const [{ ready }, { settings }, { login }] = await Promise.all([api("/api/setup"), api("/api/settings"), api("/api/bili/qr")]);
  const tools = ready?.ytdlp && ready?.whisper;
  const loggedIn = login && !login.expired;
  box.innerHTML = `
    <h2 style="margin:0">自動で取得する</h2>
    <p class="sub" style="margin:0">ファイルを用意する必要はありません。どれかを押すと、終わりしだい解析を自動で再開します。</p>
    ${bili ? `<div class="qrbox"><div class="grow"><b>Bilibili に${loggedIn ? "ログインし直して" : "ログインして"}字幕を取る（速い）</b>
      <p class="meta" style="margin:4px 0 8px">Bilibili の AI 字幕をそのまま使います。ログインは一度だけ。パスワードは入力しません。</p>
      <div class="row" style="flex-wrap:wrap"><button type="button" class="btn ${loggedIn ? "" : "primary"}" data-a="qr">QR コードでログイン</button>
      ${BROWSER ? `<button type="button" class="btn" data-a="browser">この ${esc(BROWSER)} のログインを使う</button>` : ""}</div></div><div class="qrimg"></div></div>` : ""}
    <div class="qrbox"><div class="grow"><b>音声から文字起こしする（ログイン不要）</b>
      <p class="meta" style="margin:4px 0 8px">${tools ? "音声をダウンロードして、この PC で文字起こしします。" : "初回だけ、必要な部品（yt-dlp と Whisper、数百 MB）をこのフォルダの中に入れます。次からは字幕がない動画でも自動で進みます。"}</p>
      <button type="button" class="btn ${bili && !loggedIn ? "" : "primary"}" data-a="asr">${!tools ? "準備して文字起こしする" : settings.asr ? "もう一度試す" : "文字起こしする"}</button></div></div>
    <div class="autosay meta" role="status"></div>`;
  const say = (html) => ($(".autosay").innerHTML = html);
  const lock = (on) => box.querySelectorAll("button").forEach((b) => (b.disabled = on));

  const setup = async (whisper) => {
    await api("/api/setup", { method: "POST", body: { whisper } });
    for (;;) {
      const s = await api("/api/setup");
      if (s.status === "error") throw new Error(s.error);
      if (s.status === "done") return;
      say(`準備中（数分かかります）… <code>${esc(s.line)}</code>`);
      await sleep(1500);
    }
  };
  const act = {
    asr: async () => {
      if (!tools) await setup(true);
      await api("/api/settings", { method: "PUT", body: { asr: true } });
      await rerun();
    },
    browser: async () => {
      if (!ready?.ytdlpModule) await setup(false);
      say("ブラウザのログインを確認中…（鍵の確認ダイアログが出たら許可してください）");
      await api("/api/settings", { method: "PUT", body: { browser: BROWSER, profile: settings.browser === BROWSER ? settings.profile : "" } });
      const r = await api("/api/settings/check-login", { method: "POST" });
      if (!r.login) {
        await api("/api/settings", { method: "PUT", body: { browser: settings.browser, profile: settings.profile } });
        throw new Error(`${BROWSER} のログインを使えませんでした。QR コードでログインしてください${r.error ? `（${r.error}）` : ""}`);
      }
      toast(`${r.uname} でログインしました`);
      await rerun();
    },
    qr: () => qrLogin({ api, esc, img: $(".qrimg"), say,
      onExpired: () => { say("QR コードの期限が切れました。もう一度押してください"); lock(false); },
      onDone: async () => { toast("Bilibili にログインしました"); await rerun(); } }),
  };
  box.onclick = async (e) => {
    const b = e.target.closest("[data-a]");
    if (!b) return;
    lock(true);
    try {
      await act[b.dataset.a]();
      if (b.dataset.a === "qr" && !$(".qrimg")?.innerHTML) lock(false);
    } catch (err) { say(`<span class="badge error">できませんでした</span> ${esc(err.message)}`); lock(false); }
  };
}
