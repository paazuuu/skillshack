// Bilibili QR login flow, shared by the settings page and the "no subtitles" card.
/** Show a QR code in `img`, report progress through `say(html)`, call onDone when logged in. Returns stop(). */
export async function qrLogin({ api, esc, img, say, onDone, onExpired }) {
  let timer = null;
  const stop = () => { clearInterval(timer); img.innerHTML = ""; };
  const fail = (e) => { stop(); say(`<span class="badge error">${esc(e.message)}</span>`); };
  let q;
  try { q = await api("/api/bili/qr", { method: "POST" }); } catch (e) { fail(e); return stop; }
  img.innerHTML = q.svg;
  say("スマホの Bilibili アプリで読み取ってください（約 3 分有効）");
  let busy = false;
  timer = setInterval(async () => {
    if (!img.isConnected) return stop();
    if (busy) return;
    busy = true;
    try {
      const r = await api(`/api/bili/qr/${q.key}`);
      if (r.state === "scanned") say("読み取りました。アプリで「确认登录」を押してください");
      if (r.state === "expired") { stop(); onExpired(); }
      if (r.state === "done") { stop(); await onDone(); }
    } catch (e) { fail(e); }
    busy = false;
  }, 2000);
  return stop;
}
