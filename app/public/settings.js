// 設定画面: Bilibili ログイン（ブラウザ Cookie）、音声文字起こし、実行環境の確認。
import { qrLogin } from "./qr.js";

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
        <div class="qrbox" id="qrbox">
          <div class="grow">
            <b>QR コードでログイン（おすすめ）</b>
            <p class="meta" style="margin:4px 0 8px">スマホの Bilibili アプリで読み取って「确认登录」を押すだけ。パスワードは入力も保存もしません。ログインの Cookie はこの PC の <code>app/bili-cookies.txt</code> にだけ保存されます（Git には入りません）。ブラウザの設定より優先されます。</p>
            <div class="row" id="qrstate"></div>
          </div>
          <div id="qrimg"></div>
        </div>
        <p class="meta" style="margin:0">または、ログイン済みのブラウザから読む:</p>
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
        <label class="row"><input type="checkbox" name="asr" ${s.asr ? "checked" : ""}> 自動で音声をダウンロードして、この PC で文字起こしする（Whisper・推奨）</label>
        <div><label class="field">文字起こしモデル（大きいほど正確・遅い）</label>
          <select name="whisperModel">${models.map((m) => `<option value="${m}" ${m === s.whisperModel ? "selected" : ""}>${m === "auto" ? "自動（この PC に合わせる・推奨）" : m}</option>`).join("")}</select>
          ${env.asr ? `<p class="meta" style="margin:6px 0 0">この PC のおすすめ: <b>${esc(env.asr.backend)} / ${esc(env.asr.model)}</b>（${esc(env.asr.device || "")}${env.asr.compute_type ? ` · ${esc(env.asr.compute_type)}` : ""}）— ${esc(env.asr.reason || "")}<br>判定は同梱の video-to-notes（KIRVO-REPORTING）の表: Apple Silicon は MLX、NVIDIA は VRAM、CPU は RAM で選びます。</p>` : ""}</div>
        <label class="row"><input type="checkbox" name="deleteMedia" ${s.deleteMedia ? "checked" : ""}> 解析（観点）を確定したら、文字起こしに使った動画・音声ファイルを削除する（ディスクの節約）</label>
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
        <label class="row"><input type="checkbox" name="autoCheck" ${s.autoCheck ? "checked" : ""}> おまかせモードで独立審査も行う（要改訂なら直して再審査。改訂は最大 2 回）</label>
        <label class="row"><input type="checkbox" name="autoCouncil" ${s.autoCouncil ? "checked" : ""}> おまかせモードで、論考の前に視点会議を行う（案件に合う 2〜3 人の考え方で反論と盲点を出す）</label>
        <label class="row"><input type="checkbox" name="autoLearn" ${s.autoLearn ? "checked" : ""}> おまかせで作った案件は、実行結果を記録したら自動で検証する（スキルの変更は承認してから）</label>
        <div><label class="field">おまかせモードの費用の上限（USD。概算で、超えたら次の実行の前に止まります）</label><input type="text" inputmode="decimal" name="autoBudget" value="${esc(s.autoBudget)}"></div>
        <label class="row"><input type="checkbox" name="autoReview" ${s.autoReview ? "checked" : ""}> 論考・設計図ができたら自動で独立審査にかける（審査は常に新しい会話・書き手の過程を読まない）</label>
        <label class="row"><input type="checkbox" name="reuseCache" ${s.reuseCache ? "checked" : ""}> 同じ動画の字幕と確定済みダイジェストを、ほかの案件でも再利用する（<code>cache/videos/</code>）</label>
        <div class="row"><button class="btn primary">保存</button></div>
      </form>

      <form class="panel stack" id="sandbox">
        <h2>隔離環境（Docker Sandboxes・任意）</h2>
        <p class="sub" style="margin:0">Claude を、この PC から切り離した小さな仮想マシンの中で動かします。中から見えるのは案件・スキル・資料のフォルダだけで、ホームフォルダや、Cookie・Notion のトークンがある <code>app/</code> は見えません。動画の取得と文字起こしは、これまでどおりこの PC で行います。</p>
        <div id="sbxstate" class="meta">確認中…</div>
        <label class="row"><input type="checkbox" name="sandbox" ${s.sandbox ? "checked" : ""}> Claude を隔離環境で動かす</label>
        <div class="row"><button class="btn primary">保存</button><button type="button" class="btn" id="sbxcheck">動作を確認（Claude に一言だけ聞きます）</button><span id="sbxres" class="meta"></span></div>
      </form>

      <form class="panel stack" id="obs">
        <h2>Obsidian に書き出す</h2>
        <p class="sub" style="margin:0">案件の成果物（ダイジェスト・論考・設計図・審査・実行記録）とスキル（レンズ）を、Obsidian の Vault にノートとして書き出します。タグとプロパティ（frontmatter）付き、時刻は元動画へのリンクに、索引ノートから辿れます。書き出しは案件の「成果物」画面のボタンから。</p>
        <div><label class="field">Vault のフォルダ（例: /Users/you/Documents/MyVault）</label><input type="text" name="obsidianVault" value="${esc(s.obsidianVault)}" placeholder="空欄なら書き出しません"></div>
        <p class="meta" style="margin:0">Vault の中の <code>skillshack/</code> フォルダにだけ書き込みます。</p>
        <div class="row"><button class="btn primary">保存</button></div>
      </form>

      <form class="panel stack" id="notionform">
        <h2>Notion に書き出す</h2>
        <p class="sub" style="margin:0">指定したページの下にデータベース「skillshack 案件」を作り、案件ごとに 1 行、その中に成果物とスキルのページを入れます。書き出しは案件の「成果物」画面のボタンから。押したときだけ Notion に送ります。</p>
        <div id="notionstate" class="row"></div>
        <ol class="meta" style="margin:0;padding-left:20px">
          <li><a href="https://www.notion.so/profile/integrations" target="_blank" rel="noopener">Notion のインテグレーション画面</a>で新しい内部インテグレーションを作り、シークレット（トークン）をコピー</li>
          <li>書き出し先にするページを開き、右上「•••」→「接続」から、作ったインテグレーションを追加</li>
          <li>下にトークンとページのリンクを貼って「接続」</li>
        </ol>
        <div><label class="field">トークン（この PC の <code>app/notion.local.json</code> にだけ保存。Git には入りません）</label><input type="password" name="token" autocomplete="off" placeholder="ntn_…"></div>
        <div><label class="field">書き出し先のページのリンク</label><input type="text" name="page" placeholder="https://www.notion.so/..."></div>
        <div class="row"><button class="btn primary">接続</button></div>
      </form>

      <form class="panel stack" id="py">
        <h2>実行環境</h2>
        <div><label class="field">Python（yt-dlp を入れた Python。仮想環境ならそのパス）</label><input type="text" name="python" value="${esc(s.python)}"></div>
        <ul class="checks">
          ${check(env.python, "Python", "Python 3.10 以上をインストール")}
          ${check(env.ytdlp, "yt-dlp（ブラウザ Cookie の読み取り・字幕・音声。YouTube 対応込み）", `${s.python} -m pip install -U "yt-dlp[default]"`)}
          ${check(env.fasterWhisper || env.whisper || env.mlxWhisper, "Whisper（音声の文字起こし。使う場合のみ）", env.asr?.backend === "mlx" ? `${s.python} -m pip install -U mlx-whisper` : `${s.python} -m pip install -U faster-whisper`)}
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
    res.textContent = "確認中…";
    const r = await api("/api/settings/check-login", { method: "POST" });
    res.innerHTML = r.login
      ? `<span class="badge done">ログイン中: ${esc(r.uname)}${r.vip ? "（大会員）" : ""}</span>`
      : `<span class="badge error">未ログイン</span> ${esc(r.error || "QR コードでログインするか、ブラウザで bilibili.com にログインしているか・ブラウザ名とプロファイルを確認してください")}`;
  };
  // QR login: show the state, start a code, poll every 2 s until done / expired.
  const qrDraw = async () => {
    const { login } = await api("/api/bili/qr");
    $("#qrimg").innerHTML = "";
    $("#qrstate").innerHTML = login && !login.expired
      ? `<span class="badge done">QR ログイン済み</span>${login.expires ? ` <span class="meta">有効期限 ${new Date(login.expires).toLocaleDateString()}</span>` : ""}
         <button type="button" class="btn ghost" id="qrcheck">ログインを確認</button><button type="button" class="btn ghost" id="qrout">ログアウト（Cookie を削除）</button>`
      : `${login?.expired ? `<span class="badge error">期限切れ</span> ` : ""}<button type="button" class="btn primary" id="qrstart">QR コードを表示</button>`;
    $("#qrstart")?.addEventListener("click", qrStart);
    $("#qrout")?.addEventListener("click", async () => { await api("/api/bili/qr", { method: "DELETE" }); toast("QR ログインの Cookie を削除しました"); qrDraw(); });
    $("#qrcheck")?.addEventListener("click", () => $("#check").click());
  };
  const qrStart = async () => {
    $("#qrstate").innerHTML = `<span class="meta" id="qrmsg"></span><button type="button" class="btn ghost" id="qrcancel">やめる</button>`;
    let stop = () => {};
    $("#qrcancel").onclick = () => (stop(), qrDraw());
    stop = await qrLogin({
      api, esc, img: $("#qrimg"), say: (html) => ($("#qrmsg").innerHTML = html),
      onExpired: () => {
        $("#qrstate").innerHTML = `<span class="badge error">期限切れ</span> <button type="button" class="btn primary" id="qrstart">もう一度</button>`;
        $("#qrstart").onclick = qrStart;
      },
      onDone: async () => { toast("Bilibili にログインしました"); await qrDraw(); $("#check").click(); },
    });
  };
  qrDraw();

  const af = $("#asr");
  af.onsubmit = async (e) => {
    e.preventDefault();
    await save({ asr: af.asr.checked, whisperModel: af.whisperModel.value, deleteMedia: af.deleteMedia.checked });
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
      autoCheck: cf.autoCheck.checked,
      autoCouncil: cf.autoCouncil.checked,
      autoLearn: cf.autoLearn.checked,
      autoBudget: Number(cf.autoBudget.value) || s.autoBudget,
      autoReview: cf.autoReview.checked,
      reuseCache: cf.reuseCache.checked,
    });
    toast("Claude の設定を保存しました");
  };
  const sf = $("#sandbox");
  api("/api/sandbox").then((b) => {
    $("#sbxstate").innerHTML = `<ul class="checks">${check(b.version, "sbx")}${check(b.exists && "作成済み", "隔離環境 skillshack")}</ul>
      <details ${b.version && b.exists ? "" : "open"}><summary>最初に一度だけ行う準備</summary><ol style="padding-left:20px">
        <li>sbx を入れる: macOS（Apple シリコン、14 以降）は <code>brew trust docker/tap</code> のあと <code>brew install docker/tap/sbx</code>、Windows 11 は <code>winget install -h Docker.sbx</code>（<a href="https://docs.docker.com/sandboxes-cli/install/" target="_blank" rel="noopener">公式の手順</a>）</li>
        <li>Docker にログインする（無料のアカウントが必要）: <code>${esc(b.setup.login)}</code></li>
        <li>隔離環境を作る: <code>${esc(b.setup.create)}</code></li>
        <li>中の Claude にログインする: <code>${esc(b.setup.claude)}</code> で開き、<code>/login</code> を入力</li>
        <li>下の「動作を確認」が成功したら、チェックを入れて保存</li></ol></details>`;
  });
  sf.onsubmit = async (e) => {
    e.preventDefault();
    await save({ sandbox: sf.sandbox.checked });
    toast(sf.sandbox.checked ? "次の実行から、隔離環境で動かします" : "次の実行から、この PC で直接動かします");
  };
  $("#sbxcheck").onclick = async () => {
    $("#sbxres").textContent = "確認中…";
    const r = await api("/api/sandbox/check", { method: "POST" });
    $("#sbxres").innerHTML = r.ok ? `<span class="badge done">使えます</span>` : `<span class="badge error">使えません</span> ${esc(r.error)}`;
  };
  const nf = $("#notionform");
  const notionDraw = (n) => {
    $("#notionstate").innerHTML = n.connected ? `<span class="badge done">接続済み</span> <a href="${esc(n.url)}" target="_blank" rel="noopener">${esc(n.title)}</a>
      <button type="button" class="btn ghost" id="notionoff">接続を解除（トークンを削除）</button>` : "";
    nf.token.placeholder = n.connected ? "保存済み（変えるときだけ入力）" : "ntn_…";
    if (n.connected) $("#notionoff").onclick = async () => { notionDraw(await api("/api/notion", { method: "DELETE" })); toast("Notion の接続を解除しました"); };
  };
  api("/api/notion").then(notionDraw);
  nf.onsubmit = async (e) => {
    e.preventDefault();
    try {
      notionDraw(await api("/api/notion", { method: "PUT", body: { token: nf.token.value, page: nf.page.value } }));
      nf.reset();
      toast("Notion に接続しました");
    } catch (err) { toast(err.message); }
  };
  const of = $("#obs");
  of.onsubmit = async (e) => {
    e.preventDefault();
    await save({ obsidianVault: of.obsidianVault.value });
    toast("Obsidian の設定を保存しました");
  };
  const pf = $("#py");
  pf.onsubmit = async (e) => {
    e.preventDefault();
    await save({ python: pf.python.value });
    toast("保存しました");
    renderSettings({ view, $, esc, api, toast });
  };
}

const UNIT_LABEL = { digest: "解析", lens: "スキル化", frame: "目的", usage: "使い方", thesis: "論考", blueprint: "設計図", review: "独立審査", learn: "検証・還元", perspectives: "視点会議", nuwa: "視点を作る（女娲）", tools: "その他の道具" };
