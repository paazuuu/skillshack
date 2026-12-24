// 入力画面: 動画ごとの行（URL・URL からのダウンロード・ファイル添付）。
export const SUB_EXT = ["srt", "vtt", "json", "txt"];
export const MEDIA_EXT = ["mp4", "mkv", "webm", "flv", "mov", "m4a", "mp3", "wav", "aac", "ogg", "opus", "flac", "m4s"];
export const ACCEPT = [...SUB_EXT, ...MEDIA_EXT].map((e) => `.${e}`).join(",") + ",video/*,audio/*";
const fmtMB = (n) => (n < 1048576 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1048576).toFixed(1)} MB`);

/** Attach a file to row `index`: subtitles go to uploads/, video/audio stream to media/ with progress. */
export async function attachFile(api, projectId, index, file, onProgress) {
  const ext = file.name.split(".").pop().toLowerCase();
  if (SUB_EXT.includes(ext)) {
    await api(`/api/projects/${projectId}/uploads`, { method: "POST", body: { index, filename: file.name, content: await file.text() } });
    return "subtitle";
  }
  if (!MEDIA_EXT.includes(ext)) throw new Error(`対応していない形式です: .${ext}`);
  await new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `/api/projects/${projectId}/media/${index}?filename=${encodeURIComponent(file.name)}`);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () => (xhr.status < 300 ? resolve() : reject(new Error(JSON.parse(xhr.responseText || "{}").error || xhr.statusText)));
    xhr.onerror = () => reject(new Error("アップロードに失敗しました"));
    xhr.send(file);
  });
  return "media";
}

export function renderInput(main, p, { api, esc, toast, $, $$, reload }) {
  const rows = p.urls.length ? p.urls : [""];
  const status = (i) => {
    const m = p.media?.[i] || {};
    const parts = [];
    if (p.uploads?.includes(i)) parts.push(`<span class="badge done">✔ 字幕ファイル添付済み</span>`);
    if (m.status === "downloading") parts.push(`<span class="badge running">ダウンロード中 ${Math.round(m.progress || 0)}%</span> <button class="btn ghost" data-act="cancel">中止</button>`);
    if (m.status === "done") parts.push(`<span class="badge done">✔ ${esc(m.source === "upload" ? m.name || m.file : m.file)}${m.size ? `（${fmtMB(m.size)}）` : ""}</span> <a class="btn ghost" href="/api/projects/${p.id}/media/${i}">PC に保存</a>`);
    if (m.status === "deleted") parts.push(`<span class="badge">文字起こし済み・ファイルは削除</span> <span class="meta">${esc(m.name || "")}</span>`);
    if (m.status === "error") parts.push(`<span class="badge error">ダウンロード失敗</span> <span class="meta">${esc(m.error || "")}</span>`);
    return parts.join(" ");
  };
  main.innerHTML = `
    <div class="panel stack">
      <div><h2>動画</h2>
        <p class="sub" style="margin:0">1 行 = 1 本の動画。次のどれでも解析に回せます（優先順: 字幕ファイル → 動画・音声ファイル → URL から自動取得）。</p>
        <ul class="hint">
          <li><b>URL</b>: Bilibili の URL・BV 番号・b23.tv 短縮リンク、または YouTube・TED など yt-dlp が対応するサイトの URL。字幕を自動取得します（人の字幕 → 自動字幕の順）。</li>
          <li><b>⬇ 音声 / ⬇ 動画</b>: URL からファイルをダウンロードして案件に保存（「設定」のブラウザのログインを使用）。保存したファイルは文字起こしに使われ、PC にも保存できます。</li>
          <li><b>📎 添付</b>: 自分でダウンロードした動画・音声（mp4 / m4a / mp3 など）か、字幕ファイル（srt / vtt / json / txt）。URL なしでも使えます。</li>
        </ul>
      </div>
      <div id="rows">${rows.map((u, i) => `
        <div class="vrow" data-i="${i}">
          <div class="urlrow">
            <span class="i">${i + 1}</span>
            <input type="text" class="u" value="${esc(u)}" placeholder="Bilibili / YouTube の URL（ファイルだけなら空欄）">
            <button class="btn" data-act="dl-audio" title="URL から音声だけをダウンロード">⬇ 音声</button>
            <button class="btn" data-act="dl-video" title="URL から動画をダウンロード（ffmpeg が必要）">⬇ 動画</button>
            <label class="btn" title="動画・音声・字幕ファイルを添付">📎 添付<input type="file" accept="${ACCEPT}" hidden></label>
            <button class="btn ghost danger" data-act="del">削除</button>
          </div>
          <div class="vstatus">${status(i)}</div>
        </div>`).join("")}</div>
      <div class="row">
        <button class="btn" id="add">＋ 行を追加</button>
        <span class="grow"></span>
        <button class="btn" id="save">保存</button>
        <button class="btn primary" id="saverun">保存して解析を開始</button>
      </div>
    </div>`;

  const urls = () => $$(".u", main).map((x) => x.value.trim());
  const save = () => api(`/api/projects/${p.id}`, { method: "PATCH", body: { urls: urls() } });

  $("#add", main).onclick = async () => {
    await api(`/api/projects/${p.id}`, { method: "PATCH", body: { urls: [...urls(), ""] } });
    reload();
  };
  main.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-act]");
    if (!b) return;
    const i = Number(b.closest(".vrow").dataset.i);
    try {
      if (b.dataset.act === "del") {
        if (!confirm(`行 ${i + 1} と、その添付・ダウンロード済みファイルを削除しますか？`)) return;
        await save();
        await api(`/api/projects/${p.id}/rows/${i}`, { method: "DELETE" });
        return reload();
      }
      if (b.dataset.act === "cancel") return void (await api(`/api/projects/${p.id}/media/${i}/cancel`, { method: "POST" }));
      if (b.dataset.act.startsWith("dl-")) {
        if (!urls()[i]) return toast("URL を入力してください");
        await save();
        await api(`/api/projects/${p.id}/media/${i}/download`, { method: "POST", body: { mode: b.dataset.act === "dl-video" ? "video" : "audio" } });
        toast("ダウンロードを開始しました（進み具合はこの画面と解析のログに表示）");
        reload();
      }
    } catch (err) { toast(err.message); }
  });
  main.addEventListener("change", async (e) => {
    if (e.target.type !== "file" || !e.target.files[0]) return;
    const row = e.target.closest(".vrow");
    const i = Number(row.dataset.i);
    const st = $(".vstatus", row);
    try {
      await save();
      const kind = await attachFile(api, p.id, i, e.target.files[0], (pct) => (st.innerHTML = `<span class="badge running">アップロード中 ${pct}%</span>`));
      toast(kind === "subtitle" ? `行 ${i + 1} に字幕を添付しました` : `行 ${i + 1} に動画・音声を添付しました`);
      reload();
    } catch (err) {
      st.innerHTML = `<span class="badge error">${esc(err.message)}</span>`;
    }
  });
  $("#save", main).onclick = async () => (await save(), toast("保存しました"));
  $("#saverun", main).onclick = async () => {
    try {
      await save();
      await api(`/api/projects/${p.id}/stages/digest/run`, { method: "POST", body: {} });
      location.hash = `#/p/${p.id}/digest`;
    } catch (err) { toast(err.message); }
  };
}
