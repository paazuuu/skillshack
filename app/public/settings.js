// 設定画面: Bilibili ログイン（ブラウザ Cookie）、音声文字起こし、実行環境の確認。
export async function renderSettings({ view, $, esc, api, toast }) {
  const [{ settings: s, browsers, models, claudeModels, modelUnits, modelPreset, costs }, env] = await Promise.all([api("/api/settings"), api("/api/env")]);
  const check = (value, label, fix) => `<li class="${value ? "ok" : "ng"}"><span>${value ? "✔" : "✖"}</span><b>${label}</b>
    <span class="meta">${value ? esc(value) : ""}</span>${!value && fix ? `<div class="meta">→ <code>${esc(fix)}</code></div>` : ""}</li>`;

  view.innerHTML = `
    <h1>設定</h1>
    <p class="sub">この PC だけの設定です（<code>app/settings.local.json</code>、Git には入りません）。</p>
    <div class="stack" style="max-width:820px">
      <form class="panel stack" id="login">
        <h2>Bilibili のログイン</h2>
        <p class="sub" style="margin:0">ブラウザに保存されている Bilibili のログイン（Cookie）をそのまま使い、字幕・AI 字幕・音声を自動で取得します。412 エラー（リスク制御）の対策にもなります。Cookie はこの PC の中で読み、Bilibili への接続にだけ使います。</p>
        <div class="row">
          <div class="grow"><label class="field">ブラウザ</label>
            <select name="browser"><option value="">使わない</option>${browsers.map((b) => `<option ${b === s.browser ? "selected" : ""}>${b}</option>`).join("")}</select></div>
          <div class="grow"><label class="field">プロファイル（通常は空欄。例: Profile 1）</label><input type="text" name="profile" value="${esc(s.profile)}"></div>
        </div>
        <div class="row"><button class="btn primary">保存</button><button type="button" class="btn" id="check">ログインを確認</button><span id="loginres" class="meta"></span></div>
      </form>

      <form class="panel stack" id="asr">
        <h2>字幕がない動画</h2>
        <label class="row"><input type="checkbox" name="asr" ${s.asr ? "checked" : ""}> 音声だけをダウンロードして、この PC で文字起こしする（Whisper）</label>
        <div><label class="field">文字起こしモデル（大きいほど正確・遅い）</label>
          <select name="whisperModel">${models.map((m) => `<option ${m === s.whisperModel ? "selected" : ""}>${m}</option>`).join("")}</select></div>
        <p class="meta" style="margin:0">ダウンロードした音声は文字起こし後に削除されます。取得した内容は自分の解析のためだけに使い、再配布しないでください。</p>
        <div class="row"><button class="btn primary">保存</button></div>
      </form>

      <form class="panel stack" id="claude">
        <h2>Claude の使い方と費用</h2>
        <p class="sub" style="margin:0">これまでの費用: <b>$${costs.total.toFixed(2)}</b>${costs.projects.length ? `（${costs.projects.map((p) => `${esc(p.title)} $${p.cost.toFixed(2)}`).join(" · ")}）` : ""}</p>
        <div><label class="field">段階ごとのモデル（考える段階は強いモデル、整える段階は軽いモデルにすると費用が下がります）</label>
          <table class="models">${modelUnits.map((u) => `<tr><td>${UNIT_LABEL[u] || u}</td><td><select name="m-${u}">${claudeModels.map((m) => `<option value="${m}" ${(s.models[u] || "") === m ? "selected" : ""}>${m || "既定（CLI の設定）"}</option>`).join("")}</select></td></tr>`).join("")}</table>
          <button type="button" class="btn" id="preset" style="margin-top:8px">推奨の組み合わせにする</button></div>
        <div><label class="field">会話の継続（同じ文脈を読み直さないので安く・速くなります）</label>
          <div class="opts">
            <label><input type="radio" name="sessionMode" value="project" ${s.sessionMode === "project" ? "checked" : ""}> 案件ごとに 1 つの会話を続ける（推奨。<input type="number" name="maxChain" min="1" max="20" value="${s.maxChain}" style="width:56px"> 段階ごとに新しい会話へ）</label>
            <label><input type="radio" name="sessionMode" value="stage" ${s.sessionMode === "stage" ? "checked" : ""}> 段階の中の質疑だけ続ける</label>
            <label><input type="radio" name="sessionMode" value="off" ${s.sessionMode === "off" ? "checked" : ""}> 毎回新しい会話（最も高い）</label>
          </div></div>
        <label class="row"><input type="checkbox" name="autoReview" ${s.autoReview ? "checked" : ""}> 論考・設計図ができたら自動で独立審査にかける（審査は常に新しい会話・書き手の過程を読まない）</label>
        <label class="row"><input type="checkbox" name="reuseCache" ${s.reuseCache ? "checked" : ""}> 同じ動画の字幕と確定済みダイジェストを、ほかの案件でも再利用する（<code>cache/videos/</code>）</label>
        <div class="row"><button class="btn primary">保存</button></div>
      </form>

      <form class="panel stack" id="py">
        <h2>実行環境</h2>
        <div><label class="field">Python（yt-dlp を入れた Python。仮想環境ならそのパス）</label><input type="text" name="python" value="${esc(s.python)}"></div>
        <ul class="checks">
          ${check(env.python, "Python", "Python 3.10 以上をインストール")}
          ${check(env.ytdlp, "yt-dlp（ブラウザ Cookie の読み取り・字幕・音声）", `${s.python} -m pip install -U yt-dlp`)}
          ${check(env.fasterWhisper || env.whisper, "Whisper（音声の文字起こし。使う場合のみ）", `${s.python} -m pip install -U faster-whisper`)}
          ${check(env.ffmpeg, "ffmpeg（音声の変換。使う場合のみ）", "sudo apt install ffmpeg")}
          ${check(env.claude, "Claude Code CLI（解析の実行）", "npm install -g @anthropic-ai/claude-code")}
        </ul>
        <div class="row"><button class="btn primary">保存して再確認</button></div>
      </form>
    </div>`;

  const save = (patch) => api("/api/settings", { method: "PUT", body: patch });
  const lf = $("#login");
  lf.onsubmit = async (e) => {
    e.preventDefault();
    await save({ browser: lf.browser.value, profile: lf.profile.value });
    toast("ログイン設定を保存しました");
  };
  $("#check").onclick = async () => {
    await save({ browser: lf.browser.value, profile: lf.profile.value });
    const res = $("#loginres");
    res.textContent = "確認中…（OS の鍵の確認ダイアログが出たら許可してください）";
    const r = await api("/api/settings/check-login", { method: "POST" });
    res.innerHTML = r.login
      ? `<span class="badge done">ログイン中: ${esc(r.uname)}${r.vip ? "（大会員）" : ""}</span>`
      : `<span class="badge error">未ログイン</span> ${esc(r.error || "ブラウザで bilibili.com にログインしているか、ブラウザ名・プロファイルを確認してください")}`;
  };
  const af = $("#asr");
  af.onsubmit = async (e) => {
    e.preventDefault();
    await save({ asr: af.asr.checked, whisperModel: af.whisperModel.value });
    toast("文字起こし設定を保存しました");
  };
  const cf = $("#claude");
  $("#preset").onclick = () => {
    for (const [u, m] of Object.entries(modelPreset)) cf[`m-${u}`].value = m;
    toast("推奨の組み合わせにしました（保存で確定）");
  };
  cf.onsubmit = async (e) => {
    e.preventDefault();
    await save({
      models: Object.fromEntries(modelUnits.map((u) => [u, cf[`m-${u}`].value])),
      sessionMode: cf.sessionMode.value,
      maxChain: Number(cf.maxChain.value) || 4,
      autoReview: cf.autoReview.checked,
      reuseCache: cf.reuseCache.checked,
    });
    toast("Claude の設定を保存しました");
  };
  const pf = $("#py");
  pf.onsubmit = async (e) => {
    e.preventDefault();
    await save({ python: pf.python.value });
    toast("保存しました");
    renderSettings({ view, $, esc, api, toast });
  };
}

const UNIT_LABEL = { digest: "解析", lens: "スキル化", frame: "目的", usage: "使い方", thesis: "論考", blueprint: "設計図", review: "独立審査", learn: "検証・還元", tools: "その他の道具" };
