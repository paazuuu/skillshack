// skillshack UI — vanilla JS single-page app.
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
import { renderSettings as settingsView } from "./settings.js";
const view = $("#view");
const renderSettings = () => settingsView({ view, $, esc, api, toast });
view.addEventListener("input", (e) => { if (e.target.id !== "ptitle") state.dirty = true; });

const STATUS = { idle: "未実行", queued: "待機中", running: "実行中", "needs-input": "要回答", done: "完了", error: "エラー", stale: "要再実行" };
const RESULT_SHAPES = ["論文調の論考", "企画書", "意思決定メモ", "実行チェックリスト", "実験計画", "業務手順書", "コード・ツール", "スライド"];
const BLUEPRINT_KINDS = ["システム構成", "業務フロー", "組織・役割", "ロードマップ", "製品仕様", "学習計画"];

let STAGES = [];
let TOOLS = [];
let state = { route: [], project: null, dirty: false, sig: "" };

// ------------------------------------------------------------ utilities --
async function api(path, opts = {}) {
  const res = await fetch(path, {
    ...opts,
    headers: { "Content-Type": "application/json" },
    body: opts.body && typeof opts.body !== "string" ? JSON.stringify(opts.body) : opts.body,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}
function toast(msg, onClick) {
  const t = $("#toast");
  t.textContent = msg;
  t.hidden = false;
  t.style.cursor = onClick ? "pointer" : "default";
  t.onclick = onClick ? () => ((t.hidden = true), onClick()) : null;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => (t.hidden = true), onClick ? 10000 : 3500);
}
const badge = (st) => `<span class="badge ${esc(st || "idle")}">${STATUS[st] || STATUS.idle}</span>`;
const fmtDate = (s) => (s ? new Date(s).toLocaleString("ja-JP", { dateStyle: "short", timeStyle: "short" }) : "");

marked.use({ renderer: { html: (t) => esc(t.text ?? t.raw ?? "") } });
mermaid.initialize({ startOnLoad: false, theme: "neutral", securityLevel: "strict" });
function md(text) {
  return marked.parse(String(text || "").replace(/^---\n[\s\S]*?\n---\n/, ""));
}
async function hydrate(el) {
  const nodes = [];
  for (const code of $$("pre code.language-mermaid", el)) {
    const div = document.createElement("div");
    div.className = "mermaid";
    div.textContent = code.textContent;
    code.parentElement.replaceWith(div);
    nodes.push(div);
  }
  if (nodes.length) await mermaid.run({ nodes }).catch(() => {});
}

// --------------------------------------------------------------- router --
window.addEventListener("hashchange", route);
async function route() {
  state.route = location.hash.replace(/^#\/?/, "").split("/").filter(Boolean);
  state.dirty = false;
  $$(".topnav a").forEach((a) => a.classList.toggle("active", a.getAttribute("href") === `#/${["lenses", "settings"].includes(state.route[0]) ? state.route[0] : ""}`));
  try {
    if (state.route[0] === "p") await renderProject(state.route[1], state.route[2]);
    else if (state.route[0] === "lenses") await renderLenses();
    else if (state.route[0] === "settings") await renderSettings();
    else await renderHome();
  } catch (e) {
    view.innerHTML = `<div class="errorbox">${esc(e.message)}</div><p><a href="#/">← 案件一覧へ</a></p>`;
  }
}

// ----------------------------------------------------------------- home --
async function renderHome() {
  const projects = await api("/api/projects");
  state.dirty = false;
  view.innerHTML = `
  <section class="hero">
    <div>
      <h1>動画の観点を、<br>自分の問題を解く道具に。</h1>
      <p class="sub">Bilibili の動画から観点を抽出し、思考スキルとして梱包・発展させ、あなたの目的に適用して論考と設計図まで作ります。案件はいくつでも並行して進められます。</p>
      <ol class="flow">${["URL", ...STAGES.map((s) => s.label)].map((l) => `<li>${l}</li>`).join("")}</ol>
    </div>
    <form class="panel stack" id="newp">
      <h2>新しい案件</h2>
      <div><label class="field">Bilibili の URL（改行で複数）</label>
        <textarea name="urls" class="code" placeholder="https://www.bilibili.com/video/BV...&#10;https://b23.tv/..." required></textarea></div>
      <div><label class="field">案件名</label><input type="text" name="title" placeholder="例: 現場の確認待ちを減らす"></div>
      <div class="row">
        <button class="btn primary" name="go" value="run">作成して解析を開始</button>
        <button class="btn" name="go" value="create">作成のみ</button>
      </div>
    </form>
  </section>
  <section>
    <div class="row" style="margin-bottom:12px"><h2 style="margin:0">案件</h2><span class="badge">${projects.length}</span></div>
    ${projects.length ? `<div class="cards">${projects.map(card).join("")}</div>` : `<div class="empty">まだ案件がありません。上のフォームに URL を貼って始めましょう。</div>`}
  </section>`;

  $("#newp").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target;
    const go = e.submitter?.value;
    const urls = f.urls.value.split(/\s+/).filter(Boolean);
    const title = f.title.value.trim() || `案件 ${new Date().toLocaleDateString("ja-JP")}`;
    try {
      const p = await api("/api/projects", { method: "POST", body: { title, urls } });
      if (go === "run") await api(`/api/projects/${p.id}/stages/digest/run`, { method: "POST", body: {} });
      location.hash = `#/p/${p.id}/${go === "run" ? "digest" : "input"}`;
    } catch (err) {
      toast(err.message);
    }
  });
}

function card(p) {
  const st = STAGES.map((s) => p.stages?.[s.key]?.status || "idle");
  const current = STAGES.find((s) => !["done"].includes(p.stages?.[s.key]?.status));
  const active = st.find((s) => ["running", "queued", "needs-input", "error"].includes(s));
  return `<a class="card" href="#/p/${p.id}">
    <h3>${esc(p.title)}</h3>
    <div class="meta">${p.urls.length} 本の動画 · 更新 ${fmtDate(p.updatedAt)}</div>
    <div class="dots">${st.map((s) => `<span class="dot ${s}"></span>`).join("")}</div>
    <div class="row" style="justify-content:space-between">
      <span class="meta">${current ? `次: ${current.label}` : "すべて完了"}</span>
      ${active ? badge(active) : ""}
    </div>
  </a>`;
}

// --------------------------------------------------------------- lenses --
async function renderLenses() {
  const lenses = await api("/api/lenses");
  view.innerHTML = `
    <h1>スキル（レンズ）ライブラリ</h1>
    <p class="sub">動画から作られた思考スキル。すべての案件で共有され、Claude Code では <span class="cmd">/名前</span> で呼び出せます。</p>
    ${lenses.length ? `<div class="cards">${lenses.map((l) => `
      <div class="card" data-lens="${esc(l.name)}" style="cursor:pointer">
        <h3>${esc(l.name)}</h3>
        <div class="meta">${esc(l.description)}</div>
        <div class="row" style="margin-top:10px"><span class="cmd">/${esc(l.name)}</span><span class="meta">${l.files.map(esc).join(" · ")}</span></div>
      </div>`).join("")}</div>` : `<div class="empty">まだスキルがありません。案件の「スキル化」段階で作られます。</div>`}
    <div id="lensview" style="margin-top:20px"></div>`;
  for (const c of $$("[data-lens]")) {
    c.onclick = async () => {
      const l = lenses.find((x) => x.name === c.dataset.lens);
      const box = $("#lensview");
      box.innerHTML = `<div class="panel"><h2>${esc(l.name)}</h2><div id="lv"></div></div>`;
      await fileTabs($("#lv"), l.files.map((f) => ({ label: f, load: () => api(`/api/lenses/${l.name}/file?path=${encodeURIComponent(f)}`) })));
      box.scrollIntoView({ behavior: "smooth" });
    };
  }
}

// -------------------------------------------------------------- project --
const STEPS = () => [{ key: "input", label: "入力", desc: "URL と字幕" }, ...STAGES, { key: "tools", label: "ナビ・道具", desc: "次の一手と mattpocock スキル" }, { key: "files", label: "成果物", desc: "すべてのファイル" }];
const toolRuns = (p) => Object.values(p.tools || {}).sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));

function signature(p) {
  return [...STAGES.map((s) => p.stages[s.key]), ...toolRuns(p)].map((s) => `${s.status}:${!!s.questions}:${s.updatedAt || ""}`).join("|") + p.files.length;
}

async function renderProject(id, stepKey) {
  const p = await api(`/api/projects/${id}`);
  state.dirty = false;
  state.project = p;
  state.sig = signature(p);
  if (!stepKey) {
    const next = STAGES.find((s) => p.stages[s.key].status !== "done");
    location.replace(`#/p/${id}/${p.urls.length ? next?.key || "files" : "input"}`);
    return;
  }
  const steps = STEPS();
  const step = steps.find((s) => s.key === stepKey) || steps[0];
  const runKey = step.key === "tools" ? state.route[3] : null;
  const isStage = STAGES.some((s) => s.key === step.key) || !!runKey;

  view.innerHTML = `
    <div class="phead">
      <a href="#/" class="btn ghost">← 案件</a>
      <input class="title grow" id="ptitle" value="${esc(p.title)}">
      <span class="meta" style="color:var(--muted);font-size:12px">${esc(p.id)}</span>
    </div>
    <nav class="stepper">${steps.map((s, i) => {
      const st = p.stages[s.key]?.status;
      const def = STAGES.find((d) => d.key === s.key);
      const locked = def && def.needs.some((n) => p.stages[n].status !== "done") && st === "idle";
      return `<a class="step ${s.key === step.key ? "active" : ""} ${locked ? "locked" : ""}" href="#/p/${p.id}/${s.key}">
        <div class="n">${s.key === "input" ? "START" : s.key === "files" ? "OUTPUT" : s.key === "tools" ? "NAVI" : `STEP ${i}`}</div>
        <div class="t">${s.label}</div>
        <div class="s">${st ? badge(st) : stepInfo(p, s.key)}</div>
      </a>`;
    }).join("")}</nav>
    <div class="${isStage ? "layout" : ""}">
      <section id="main" class="stack"></section>
      ${isStage ? `<aside class="side panel"><h3>実行ログ</h3><div class="log" id="log"></div></aside>` : ""}
    </div>`;

  $("#ptitle").onchange = async (e) => {
    await api(`/api/projects/${p.id}`, { method: "PATCH", body: { title: e.target.value } });
    toast("案件名を保存しました");
  };

  const main = $("#main");
  if (step.key === "input") return renderInput(main, p);
  if (step.key === "files") return renderFiles(main, p);
  if (step.key === "tools") {
    if (!runKey) return renderTools(main, p);
    await renderRun(main, p, runKey);
    return loadLog(p.id, runKey);
  }
  await renderStage(main, p, step.key);
  await loadLog(p.id, step.key);
}

function stepInfo(p, key) {
  if (key === "input") return `<span class="badge">${p.urls.length} URL</span>`;
  if (key === "files") return `<span class="badge">${p.files.length} 件</span>`;
  const runs = toolRuns(p);
  const waiting = runs.filter((r) => r.status === "needs-input").length;
  const busy = runs.filter((r) => ["running", "queued"].includes(r.status)).length;
  return waiting ? badge("needs-input") : busy ? badge("running") : `<span class="badge">${runs.length} 回</span>`;
}

async function loadLog(id, stage) {
  const lines = await api(`/api/projects/${id}/stages/${stage}/log`);
  const el = $("#log");
  if (!el) return;
  el.innerHTML = lines.length ? lines.map(logLine).join("") : `<span class="t">まだログはありません</span>`;
  el.scrollTop = el.scrollHeight;
}
const logLine = (e) => `<div><span class="t">${new Date(e.t).toLocaleTimeString("ja-JP")}</span> ${esc(e.line)}</div>`;

// ---------------------------------------------------------------- input --
function renderInput(main, p) {
  const rows = (urls) => urls.map((u, i) => `
    <div class="urlrow" data-i="${i}">
      <span class="i">${i + 1}</span>
      <input type="text" class="u" value="${esc(u)}" placeholder="https://www.bilibili.com/video/BV...">
      <label class="btn" title="字幕が自動取得できないとき">${p.uploads?.includes(i) ? "✔ 字幕あり" : "字幕ファイル"}<input type="file" accept=".srt,.vtt,.json,.txt" hidden></label>
      <button class="btn ghost danger" data-del>削除</button>
    </div>`).join("");
  main.innerHTML = `
    <div class="panel stack">
      <div><h2>動画</h2><p class="sub" style="margin:0">Bilibili の URL・BV 番号・b23.tv 短縮リンクに対応。字幕は自動取得し、取れない場合は字幕ファイル（.srt / .vtt / .json / .txt）を添付できます。</p></div>
      <div id="rows">${rows(p.urls.length ? p.urls : [""])}</div>
      <div class="row">
        <button class="btn" id="add">＋ URL を追加</button>
        <span class="grow"></span>
        <button class="btn" id="save">保存</button>
        <button class="btn primary" id="saverun">保存して解析を開始</button>
      </div>
    </div>`;
  const urls = () => $$(".u", main).map((i) => i.value.trim());
  $("#add", main).onclick = () => $("#rows", main).insertAdjacentHTML("beforeend", rows([""]).replace(/data-i="0"/, `data-i="${$$(".urlrow", main).length}"`).replace(/>1</, `>${$$(".urlrow", main).length + 1}<`));
  main.addEventListener("click", (e) => { if (e.target.matches("[data-del]")) e.target.closest(".urlrow").remove(); });
  main.addEventListener("change", async (e) => {
    if (e.target.type !== "file") return;
    const file = e.target.files[0];
    const i = Number(e.target.closest(".urlrow").dataset.i);
    await api(`/api/projects/${p.id}/uploads`, { method: "POST", body: { index: i, filename: file.name, content: await file.text() } });
    e.target.parentElement.firstChild.textContent = "✔ 字幕あり";
    toast(`動画 ${i + 1} の字幕を保存しました`);
  });
  const save = () => api(`/api/projects/${p.id}`, { method: "PATCH", body: { urls: urls() } });
  $("#save", main).onclick = async () => (await save(), (state.dirty = false), toast("保存しました"));
  $("#saverun", main).onclick = async () => {
    try {
      await save();
      await api(`/api/projects/${p.id}/stages/digest/run`, { method: "POST", body: {} });
      location.hash = `#/p/${p.id}/digest`;
    } catch (e) { toast(e.message); }
  };
}

// ---------------------------------------------------------------- stage --
const STAGE_FILES = {
  digest: (f) => /^digests\/[^/]+\/digest\.md$/.test(f),
  frame: (f) => f === "FRAME.md",
  usage: (f) => f === "USAGE.md",
  thesis: (f) => f === "THESIS.md" || f === "APPLY.md" || f.startsWith("deliverable/") || f.startsWith("research/"),
  blueprint: (f) => f.startsWith("blueprints/"),
};

async function renderStage(main, p, key) {
  const def = STAGES.find((s) => s.key === key);
  const s = p.stages[key];
  const blockedBy = def.needs.filter((n) => p.stages[n].status !== "done").map((n) => STAGES.find((x) => x.key === n).label);
  const busy = ["running", "queued"].includes(s.status);
  const ran = s.status !== "idle";

  main.innerHTML = `
    <div class="panel stack">
      <div class="row"><h2 style="margin:0">${def.label}</h2>${badge(s.status)}<span class="grow"></span>
        ${busy ? `<button class="btn danger" id="cancel">中止</button>` : ""}
        ${!busy && !def.repeatable ? `<button class="btn ${ran ? "" : "primary"}" id="run" ${blockedBy.length ? "disabled" : ""}>${ran ? "再実行" : "実行"}</button>` : ""}
      </div>
      <p class="sub" style="margin:0">${def.desc}</p>
      ${blockedBy.length ? `<div class="empty">先に「${blockedBy.join("」「")}」を完了してください。</div>` : ""}
      ${s.status === "stale" ? `<div class="errorbox" style="background:var(--warn-soft);color:var(--warn)">前の段階がやり直されたため、この結果は古い可能性があります。再実行してください。</div>` : ""}
      ${s.summary && !busy ? `<div class="summary">${esc(s.summary)}</div>` : ""}
      ${s.error ? `<div class="errorbox">${esc(s.error)}</div>` : ""}
      ${busy ? `<div class="empty">${s.status === "queued" ? "順番待ちです（他の案件が実行中）" : "Claude が作業中です。右のログで進み具合を確認できます。このページを離れても処理は続きます。"}</div>` : ""}
    </div>
    ${quickActions(p, key)}
    <div id="extra"></div>
    <div id="questions"></div>
    <div id="outputs"></div>
    ${s.history?.length ? `<details class="panel"><summary>これまでの質問と回答（${s.history.length} ラウンド）</summary>${s.history.map(historyRound).join("")}</details>` : ""}`;

  $("#run", main)?.addEventListener("click", () => runStage(p, key));
  $("#cancel", main)?.addEventListener("click", async () => (await api(`/api/projects/${p.id}/stages/${key}/cancel`, { method: "POST" }), reload()));

  if (key === "frame") renderPurpose($("#extra"), p);
  if (key === "blueprint") renderBlueprintForm($("#extra"), p, blockedBy.length || busy);
  if (s.questions) renderQuestions($("#questions"), p, key, s.questions);

  const out = $("#outputs");
  if (key === "lens") return renderLensOutputs(out, p);
  const files = p.files.filter((f) => STAGE_FILES[key]?.(f.path));
  if (files.length) {
    out.innerHTML = `<div class="panel"><h3>出力</h3><div id="ft"></div></div>`;
    await fileTabs($("#ft"), files.map((f) => ({ label: f.path, load: () => api(`/api/projects/${p.id}/file?path=${encodeURIComponent(f.path)}`) })), key === "blueprint" ? files.length - 1 : 0);
  }
}

const MAIN_FILE = {
  digest: (p) => p.files.find((f) => STAGE_FILES.digest(f.path))?.path,
  frame: () => "FRAME.md", usage: () => "USAGE.md", thesis: () => "THESIS.md",
  blueprint: (p) => p.files.filter((f) => STAGE_FILES.blueprint(f.path)).at(-1)?.path,
};
function quickActions(p, key) {
  const target = MAIN_FILE[key]?.(p);
  if (!target || !p.files.some((f) => f.path === target) || p.stages[key].status !== "done") return "";
  const btn = (tool, label, topic) => `<button class="btn" data-quick="${tool}" data-target="${esc(target)}" data-topic="${esc(topic)}">${label}</button>`;
  return `<div class="panel row"><span class="meta grow">この結果を mattpocock スキルで磨く:</span>
    ${btn("grilling", "徹底質問で叩く", `${target} の内容を徹底的に質問して詰める`)}
    ${btn("grill-with-docs", "質問＋用語・決定を記録", `${target} の用語と決定を固める`)}
    ${btn("wait-what", "やさしく説明し直す", "")}
    ${key === "blueprint" ? btn("to-spec", "仕様書にする", `${target} を実装用の仕様にする`) : ""}
  </div>`;
}
document.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-quick]");
  if (!b || !state.project) return;
  await startToolRun(state.project, b.dataset.quick, { target: b.dataset.target, topic: b.dataset.topic });
});
async function startToolRun(p, tool, input) {
  try {
    const run = await api(`/api/projects/${p.id}/tools`, { method: "POST", body: { tool, input } });
    toast("開始しました");
    location.hash = `#/p/${p.id}/tools/${run.key}`;
  } catch (e) { toast(e.message); }
}

async function runStage(p, key, extra = {}) {
  try {
    if (key === "frame") await savePurpose(p);
    await api(`/api/projects/${p.id}/stages/${key}/run`, { method: "POST", body: extra });
    toast("実行を開始しました");
    reload();
  } catch (e) { toast(e.message); }
}

function historyRound(h, i) {
  return `<div style="margin-top:12px"><b>ラウンド ${i + 1}</b> <span class="meta">${fmtDate(h.answeredAt)}</span>
    <ul>${h.questions.map((q) => {
      const a = h.answers[q.id] || {};
      return `<li>${esc(q.title)} → ${a.accept ? "承認" : esc(a.value || "（回答なし）")}</li>`;
    }).join("")}</ul></div>`;
}

// ------------------------------------------------------------ questions --
function renderQuestions(box, p, key, questions) {
  box.innerHTML = `<form class="panel stack" id="qform">
    <div class="row"><h2 style="margin:0">あなたの判断が必要です</h2><span class="badge needs-input">${questions.length} 問</span><span class="grow"></span>
      <button type="button" class="btn" id="acceptall">すべて推奨どおり</button></div>
    ${questions.map((q) => `<div class="q" data-q="${esc(q.id)}" data-kind="${esc(q.kind)}">
      <h3>${esc(q.title)}</h3>
      <div class="md">${md(q.body)}</div>
      ${q.recommendation ? `<div class="rec">推奨: <b>${esc(q.recommendation)}</b></div>` : ""}
      ${control(q)}
    </div>`).join("")}
    <div class="row"><span class="grow"></span><button class="btn primary">回答を送信</button></div>
  </form>`;
  hydrate(box);
  const form = $("#qform", box);
  form.addEventListener("change", (e) => {
    const q = e.target.closest(".q");
    if (q && e.target.type === "radio") {
      const t = $("textarea", q);
      if (t && q.dataset.kind !== "upload") t.hidden = !(e.target.value === "__edit" || e.target.value === "__other");
    }
  });
  $("#acceptall", form).onclick = () => {
    for (const q of $$(".q", form)) {
      const kind = q.dataset.kind;
      if (kind === "confirm") $('input[value="__accept"]', q).checked = true, ($("textarea", q).hidden = true);
      if (kind === "decision") { const r = $("input[data-rec]", q) || $('input[type="radio"]', q); r.checked = true; }
      if (kind === "text") { const t = $("textarea", q); if (!t.value) t.value = t.dataset.rec; }
    }
  };
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const answers = {};
    try {
      for (const qel of $$(".q", form)) {
        const q = questions.find((x) => x.id === qel.dataset.q);
        const t = $("textarea", qel);
        if (q.kind === "confirm") {
          const v = $("input[type=radio]:checked", qel)?.value;
          answers[q.id] = v === "__edit" ? { accept: false, value: t.value.trim() } : { accept: true };
        } else if (q.kind === "decision") {
          const v = $("input[type=radio]:checked", qel)?.value;
          answers[q.id] = { value: v === "__other" ? t.value.trim() : v };
        } else if (q.kind === "text") {
          answers[q.id] = { value: t.value.trim() };
        } else if (q.kind === "upload") {
          const file = $("input[type=file]", qel).files[0];
          const text = t.value.trim();
          if (!file && !text) throw new Error(`「${q.title}」の字幕を添付するか貼り付けてください`);
          await api(`/api/projects/${p.id}/uploads`, { method: "POST", body: { index: q.index, filename: file?.name || "pasted.txt", content: file ? await file.text() : text } });
          answers[q.id] = { value: "uploaded" };
        }
      }
      const r = await api(`/api/projects/${p.id}/stages/${key}/answers`, { method: "POST", body: { answers } });
      toast(r.rerun ? "回答を反映して再実行します" : "承認しました");
      state.dirty = false;
      reload();
    } catch (err) { toast(err.message); }
  });
}

function control(q) {
  const name = `r-${esc(q.id)}`;
  if (q.kind === "confirm") {
    return `<div class="opts">
      <label><input type="radio" name="${name}" value="__accept" checked> 承認（この内容で確定）</label>
      <label><input type="radio" name="${name}" value="__edit"> 修正を指示する</label></div>
      <textarea hidden placeholder="どこをどう直すか"></textarea>`;
  }
  if (q.kind === "decision") {
    const opts = q.options?.length ? q.options : [q.recommendation].filter(Boolean);
    return `<div class="opts">${opts.map((o) => `<label><input type="radio" name="${name}" value="${esc(o)}" ${o === q.recommendation ? "checked data-rec" : ""}> ${esc(o)}</label>`).join("")}
      <label><input type="radio" name="${name}" value="__other" ${opts.includes(q.recommendation) ? "" : "checked"}> その他</label></div>
      <textarea ${opts.includes(q.recommendation) ? "hidden" : ""} placeholder="自由に記入"></textarea>`;
  }
  if (q.kind === "upload") {
    return `<input type="file" accept=".srt,.vtt,.json,.txt"><p class="meta" style="margin:8px 0 4px">または文字起こしを貼り付け:</p><textarea class="code" placeholder="字幕・文字起こしのテキスト"></textarea>`;
  }
  return `<textarea data-rec="${esc(q.recommendation || "")}" placeholder="${esc(q.recommendation || "")}">${esc(q.recommendation || "")}</textarea>`;
}

// -------------------------------------------------------------- purpose --
function renderPurpose(box, p) {
  const pu = p.purpose || {};
  const shapes = new Set(pu.resultShape || []);
  const all = [...new Set([...RESULT_SHAPES, ...shapes])];
  box.innerHTML = `<form class="panel stack" id="purpose">
    <h2>目的</h2>
    <p class="sub" style="margin:0">ここに書いた内容をもとに、足りない点だけを Claude が質問します。空欄があっても始められます。</p>
    <div><label class="field">テーマ</label><input type="text" name="theme" value="${esc(pu.theme)}" placeholder="例: 小さな設計事務所の受注を安定させる"></div>
    <div><label class="field">解きたい問題（〜したいのに〜になっている）</label><textarea name="problem">${esc(pu.problem)}</textarea></div>
    <div><label class="field">求める結果の形（複数可）</label>
      <div class="chips" id="shapes">${all.map((s) => `<span class="chip ${shapes.has(s) ? "on" : ""}">${esc(s)}</span>`).join("")}</div>
      <input type="text" name="custom" placeholder="その他の形を追加して Enter" style="margin-top:8px"></div>
    <div><label class="field">用法（誰が・いつ・どんな場面で使うか）</label><textarea name="usage">${esc(pu.usage)}</textarea></div>
    <div class="row"><span class="grow"></span><button class="btn" type="submit">目的を保存</button></div>
  </form>`;
  const form = $("#purpose", box);
  $("#shapes", form).onclick = (e) => { if (e.target.classList.contains("chip")) (e.target.classList.toggle("on"), (state.dirty = true)); };
  form.custom.onkeydown = (e) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const v = e.target.value.trim();
    if (v) $("#shapes", form).insertAdjacentHTML("beforeend", `<span class="chip on">${esc(v)}</span>`);
    e.target.value = "";
  };
  form.onsubmit = async (e) => (e.preventDefault(), await savePurpose(p), (state.dirty = false), toast("目的を保存しました"));
}
async function savePurpose(p) {
  const form = $("#purpose");
  if (!form) return;
  const purpose = {
    theme: form.theme.value.trim(),
    problem: form.problem.value.trim(),
    usage: form.usage.value.trim(),
    resultShape: $$(".chip.on", form).map((c) => c.textContent),
  };
  await api(`/api/projects/${p.id}`, { method: "PATCH", body: { purpose } });
}

// ------------------------------------------------------------ blueprint --
function renderBlueprintForm(box, p, disabled) {
  box.innerHTML = `<form class="panel stack" id="bp">
    <h2>新しい設計図</h2>
    <p class="sub" style="margin:0">論考とスキルをもとに、何枚でも設計図を作れます。作りたい設計図を書いてください。</p>
    <div class="chips">${BLUEPRINT_KINDS.map((k) => `<span class="chip">${k}</span>`).join("")}</div>
    <textarea name="request" placeholder="例: 提案を社内で回すための業務フローと役割分担"></textarea>
    <div class="row"><span class="grow"></span><button class="btn primary" ${disabled ? "disabled" : ""}>設計図を生成</button></div>
  </form>`;
  const form = $("#bp", box);
  form.onclick = (e) => {
    if (!e.target.classList.contains("chip")) return;
    form.request.value = `${e.target.textContent}の設計図: ` + form.request.value.replace(/^.*?の設計図: /, "");
    form.request.focus();
  };
  form.onsubmit = (e) => (e.preventDefault(), runStage(p, "blueprint", { request: form.request.value.trim() }));
}

// --------------------------------------------------------------- lenses --
async function renderLensOutputs(box, p) {
  if (!p.lenses?.length) return;
  box.innerHTML = `<div class="panel stack"><h3>この案件で作られたスキル</h3>
    ${p.lenses.map((n) => `<div class="row"><span class="cmd">/${esc(n)}</span><span class="meta">Claude Code でこのまま呼び出せます · 全案件で共有</span></div>`).join("")}
    <div id="lt"></div></div>`;
  const tabs = p.lenses.flatMap((n) => ["SKILL.md", "EXTENSIONS.md"].map((f) => ({ label: `${n}/${f}`, load: () => api(`/api/lenses/${n}/file?path=${f}`) })));
  await fileTabs($("#lt", box), tabs);
}

// ---------------------------------------------------------------- tools --
function renderTools(main, p) {
  const runs = toolRuns(p);
  const navi = runs.find((r) => r.tool === "navigator");
  const groups = [...new Set(TOOLS.filter((t) => t.key !== "navigator").map((t) => t.group))];
  main.innerHTML = `
    <div class="panel stack navi">
      <div class="row"><h2 style="margin:0">次の一手</h2>${navi ? badge(navi.status) : ""}<span class="grow"></span>
        <button class="btn primary" id="navi">${navi ? "もう一度相談する" : "次の一手を相談する"}</button></div>
      <p class="sub" style="margin:0">案件の状態を診断し、パイプラインの段階か mattpocock スキルの中から、今やるべきことを理由付きで推奨します（ask-matt の地図を使用）。</p>
      ${navi?.recommendations?.length ? `<ol class="recs">${navi.recommendations.map((r, i) => `
        <li><div class="grow"><b>${esc(r.title)}</b><div class="meta">${esc(r.reason || "")}</div></div>
        <button class="btn ${i === 0 ? "primary" : ""}" data-rec="${i}">${r.type === "stage" ? "段階へ" : "実行"}</button></li>`).join("")}</ol>`
        : navi && ["running", "queued"].includes(navi.status) ? `<div class="empty">診断中…</div>` : ""}
    </div>
    ${groups.map((g) => `<section><h2 style="margin:20px 0 10px">${esc(g)}</h2><div class="cards">${TOOLS.filter((t) => t.group === g).map((t) => `
      <div class="card tool" data-tool="${t.key}">
        <div class="row"><h3 class="grow">${esc(t.label)}</h3><span class="cmd">/${esc(t.skill)}</span></div>
        <div class="meta">${esc(t.desc)}</div>
        ${t.out ? `<div class="meta" style="margin-top:6px">出力: <code>${esc(t.out)}</code></div>` : ""}
      </div>`).join("")}</div></section>`).join("")}
    <div id="toolform"></div>
    <section><h2 style="margin:24px 0 10px">実行履歴</h2>
      ${runs.length ? `<div class="panel"><table class="runs">${runs.map((r) => `<tr>
        <td><a href="#/p/${p.id}/tools/${r.key}">${esc(TOOLS.find((t) => t.key === r.tool)?.label || r.tool)}</a></td>
        <td class="meta">${esc(r.input?.topic || r.input?.target || "")}</td>
        <td>${badge(r.status)}</td><td class="meta">${fmtDate(r.createdAt)}</td></tr>`).join("")}</table></div>`
        : `<div class="empty">まだ実行していません。</div>`}
    </section>`;

  $("#navi", main).onclick = () => startToolRun(p, "navigator", {});
  for (const b of $$("[data-rec]", main)) {
    b.onclick = async () => {
      const r = navi.recommendations[Number(b.dataset.rec)];
      if (r.type === "stage") {
        location.hash = `#/p/${p.id}/${r.key}`;
      } else await startToolRun(p, r.key, r.input || {});
    };
  }
  for (const c of $$("[data-tool]", main)) c.onclick = () => toolForm(p, TOOLS.find((t) => t.key === c.dataset.tool));
}

function toolForm(p, t) {
  const box = $("#toolform");
  const files = p.files.filter((f) => f.path.endsWith(".md"));
  box.innerHTML = `<form class="panel stack" id="tf" style="margin-top:20px">
    <div class="row"><h2 style="margin:0">${esc(t.label)}</h2><span class="cmd">/${esc(t.skill)}</span></div>
    <p class="sub" style="margin:0">${esc(t.desc)}</p>
    ${t.fields.includes("target") ? `<div><label class="field">対象ファイル</label><select name="target"><option value="">（案件全体）</option>
      ${files.map((f) => `<option ${f.path === "THESIS.md" ? "selected" : ""}>${esc(f.path)}</option>`).join("")}</select></div>` : ""}
    ${t.fields.includes("topic") ? `<div><label class="field">依頼・テーマ</label><textarea name="topic" placeholder="何について？（空でも可）"></textarea></div>` : ""}
    <div class="row"><span class="grow"></span><button type="button" class="btn ghost" id="tfx">閉じる</button><button class="btn primary">開始</button></div>
  </form>`;
  const f = $("#tf", box);
  $("#tfx", f).onclick = () => (box.innerHTML = "");
  f.onsubmit = (e) => (e.preventDefault(), startToolRun(p, t.key, { target: f.target?.value || "", topic: f.topic?.value.trim() || "" }));
  box.scrollIntoView({ behavior: "smooth" });
}

async function renderRun(main, p, key) {
  const r = p.tools[key];
  if (!r) return (main.innerHTML = `<div class="errorbox">実行が見つかりません</div>`);
  const t = TOOLS.find((x) => x.key === r.tool) || { label: r.tool, skill: r.tool, desc: "" };
  const busy = ["running", "queued"].includes(r.status);
  main.innerHTML = `
    <div class="panel stack">
      <div class="row"><a class="btn ghost" href="#/p/${p.id}/tools">← 道具</a><h2 style="margin:0">${esc(t.label)}</h2><span class="cmd">/${esc(t.skill)}</span>${badge(r.status)}<span class="grow"></span>
        ${busy ? `<button class="btn danger" id="cancel">中止</button>` : `<button class="btn" id="again">同じ内容で新しく実行</button>`}</div>
      ${r.input?.target ? `<div class="meta">対象: <code>${esc(r.input.target)}</code></div>` : ""}
      ${r.input?.topic ? `<div class="meta">依頼: ${esc(r.input.topic)}</div>` : ""}
      ${r.summary && !busy ? `<div class="summary">${esc(r.summary)}</div>` : ""}
      ${r.error ? `<div class="errorbox">${esc(r.error)}</div>` : ""}
      ${busy ? `<div class="empty">${r.status === "queued" ? "順番待ちです" : "実行中です。右のログで進み具合を確認できます。"}</div>` : ""}
    </div>
    <div id="questions"></div>
    <div id="outputs"></div>
    ${r.history?.length ? `<details class="panel"><summary>これまでの質問と回答（${r.history.length} ラウンド）</summary>${r.history.map(historyRound).join("")}</details>` : ""}`;
  $("#cancel", main)?.addEventListener("click", async () => (await api(`/api/projects/${p.id}/stages/${key}/cancel`, { method: "POST" }), reload()));
  $("#again", main)?.addEventListener("click", () => startToolRun(p, r.tool, r.input || {}));
  if (r.questions) renderQuestions($("#questions"), p, key, r.questions);
  const outs = (r.outputs || []).flatMap((o) => p.files.filter((f) => f.path === o || f.path.startsWith(o.replace(/\/?$/, "/"))).map((f) => f.path));
  if (r.tool === "navigator" && p.files.some((f) => f.path === "NAVI.md")) outs.unshift("NAVI.md");
  const uniq = [...new Set(outs)];
  if (uniq.length) {
    $("#outputs").innerHTML = `<div class="panel"><h3>出力</h3><div id="ft"></div></div>`;
    await fileTabs($("#ft"), uniq.map((path) => ({ label: path, load: () => api(`/api/projects/${p.id}/file?path=${encodeURIComponent(path)}`) })));
  }
}

// ---------------------------------------------------------------- files --
async function renderFiles(main, p) {
  if (!p.files.length) return (main.innerHTML = `<div class="empty">まだ成果物はありません。</div>`);
  main.innerHTML = `<div class="panel"><h2>成果物</h2><p class="sub">案件フォルダ <code>projects/${esc(p.id)}/</code> のファイル。</p><div id="ft"></div></div>`;
  await fileTabs($("#ft"), p.files.map((f) => ({ label: f.path, load: () => api(`/api/projects/${p.id}/file?path=${encodeURIComponent(f.path)}`) })));
}

async function fileTabs(box, tabs, initial = 0) {
  box.innerHTML = `<div class="tabs">${tabs.map((t, i) => `<button type="button" class="tab" data-i="${i}">${esc(t.label)}</button>`).join("")}</div>
    <div class="row" style="justify-content:flex-end"><button type="button" class="btn ghost" id="dl">↓ ダウンロード</button></div><div class="md" id="mdv"></div>`;
  let current = null;
  const show = async (i) => {
    $$(".tab", box).forEach((b) => b.classList.toggle("active", Number(b.dataset.i) === i));
    const mdv = $("#mdv", box);
    try {
      current = { ...(await tabs[i].load()), label: tabs[i].label };
      mdv.innerHTML = current.path?.endsWith(".json") ? `<pre><code>${esc(current.content)}</code></pre>` : md(current.content);
      await hydrate(mdv);
    } catch (e) {
      current = null;
      mdv.innerHTML = `<div class="empty">${esc(e.message.includes("ENOENT") ? "まだありません" : e.message)}</div>`;
    }
  };
  box.onclick = (e) => { if (e.target.matches(".tab")) show(Number(e.target.dataset.i)); };
  $("#dl", box).onclick = () => {
    if (!current) return;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([current.content], { type: "text/markdown" }));
    a.download = current.label.split("/").pop();
    a.click();
  };
  await show(Math.min(initial, tabs.length - 1));
}

// ----------------------------------------------------------------- live --
async function reload() {
  if (state.route[0] === "p") await renderProject(state.route[1], state.route[2]);
  else if (!state.route[0]) await renderHome();
}

async function refreshEngine() {
  const s = await api("/api/status");
  STAGES = s.stages;
  TOOLS = s.tools;
  $("#engine").innerHTML = `<span class="badge ${s.engine}">${s.engine === "claude" ? "Claude Code" : "デモエンジン"}</span>
    <span>実行中 ${s.running.length}/${s.maxParallel}</span>${s.queued.length ? `<span>· 待機 ${s.queued.length}</span>` : ""}`;
}

const es = new EventSource("/api/events");
let pending = null;
es.onmessage = (m) => {
  const e = JSON.parse(m.data);
  if (e.type === "log") {
    if (state.route[0] === "p" && state.route[1] === e.projectId && (state.route[2] === e.stage || state.route[3] === e.stage)) {
      const el = $("#log");
      if (el) {
        if (el.querySelector(".t:only-child")) el.innerHTML = "";
        el.insertAdjacentHTML("beforeend", logLine(e.entry));
        el.scrollTop = el.scrollHeight;
      }
    }
    return;
  }
  clearTimeout(pending);
  pending = setTimeout(async () => {
    await refreshEngine();
    const onProject = state.route[0] === "p" && state.route[1] === e.projectId;
    if (!onProject && state.route[0]) return;
    if (onProject) {
      const p = await api(`/api/projects/${e.projectId}`);
      if (signature(p) === state.sig) return;
    }
    if (state.dirty) toast("更新があります。クリックで表示を更新（入力中の内容は消えます）", reload);
    else reload();
  }, 250);
};

await refreshEngine();
route();
