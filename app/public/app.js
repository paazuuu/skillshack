// skillshack UI — vanilla JS single-page app.
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
import { renderSettings as settingsView } from "./settings.js";
import { autoBox, bindAutoBox } from "./auto.js";
import { renderInput as inputView, attachFile, ACCEPT } from "./input.js";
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
const usd = (n) => `$${(n || 0) < 0.995 ? (n || 0).toFixed(3) : (n || 0).toFixed(2)}`;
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
  for (const a of $$('a[href^="http"]', el)) (a.target = "_blank"), (a.rel = "noopener");
  if (nodes.length) await mermaid.run({ nodes }).catch(() => {});
}

// --------------------------------------------------------------- router --
window.addEventListener("hashchange", route);
async function route() {
  state.route = location.hash.replace(/^#\/?/, "").split("/").filter(Boolean);
  state.dirty = false;
  $$(".topnav a").forEach((a) => a.classList.toggle("active", a.getAttribute("href") === `#/${["lenses", "settings", "videos"].includes(state.route[0]) ? state.route[0] : ""}`));
  try {
    if (state.route[0] === "p") await renderProject(state.route[1], state.route[2]);
    else if (state.route[0] === "lenses") await renderLenses();
    else if (state.route[0] === "videos") await renderVideos();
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
      <p class="sub">Bilibili や YouTube の動画から観点を抽出し、思考スキルとして梱包・発展させ、あなたの目的に適用して論考と設計図まで作ります。案件はいくつでも並行して進められます。</p>
      <ol class="flow">${["URL", ...STAGES.map((s) => s.label)].map((l) => `<li>${l}</li>`).join("")}</ol>
    </div>
    <form class="panel stack" id="newp">
      <h2>新しい案件</h2>
      <div><label class="field">動画の URL（Bilibili・YouTube など。改行で複数）</label>
        <textarea name="urls" class="code" placeholder="https://www.bilibili.com/video/BV...&#10;https://b23.tv/...&#10;https://www.youtube.com/watch?v=..." required></textarea></div>
      <div><label class="field">案件名</label><input type="text" name="title" placeholder="例: 現場の確認待ちを減らす"></div>
      <div class="row">
        <button class="btn primary" name="go" value="run">作成して解析を開始</button>
        <button class="btn" name="go" value="thesis">おまかせで論考まで</button>
        <button class="btn" name="go" value="blueprint">おまかせで設計図まで</button>
        <button class="btn ghost" name="go" value="create">作成のみ</button>
      </div>
      <p class="meta" style="margin:0"><b>おまかせ</b>: 確認の質問に推奨どおり答えながら、自動で進みます。テーマは動画に合わせて選び、最後にまとめて確認します。「設計図まで」では論考も自動で承認します。</p>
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
      if (["thesis", "blueprint"].includes(go)) await api(`/api/projects/${p.id}/auto`, { method: "POST", body: { on: true, until: go } });
      location.hash = `#/p/${p.id}/${go === "create" ? "input" : "digest"}`;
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
    <div class="meta">${p.urls.length} 本の動画 · 更新 ${fmtDate(p.updatedAt)}${p.costTotal ? ` · ${usd(p.costTotal)}` : ""}${p.outcomeCount ? ` · 実行記録 ${p.outcomeCount}` : ""}</div>
    <div class="dots">${st.map((s) => `<span class="dot ${s}"></span>`).join("")}</div>
    <div class="row" style="justify-content:space-between">
      <span class="meta">${p.auto?.on ? (p.auto.waiting ? "おまかせ（対応待ち） · " : "おまかせ中 · ") : ""}${current ? `次: ${current.label}` : "すべて完了"}</span>
      ${p.reviews?.["THESIS.md"] ? verdictBadge(p.reviews["THESIS.md"]) : ""}${active ? badge(active) : ""}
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
        ${l.evidence.ok + l.evidence.mixed + l.evidence.ng ? `<div class="meta" style="margin-top:6px" title="実際に使った結果（EVIDENCE.md）">実績: ✔ ${l.evidence.ok} · △ ${l.evidence.mixed} · ✖ ${l.evidence.ng}</div>` : ""}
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

// --------------------------------------------------------------- videos --
const PLATFORM = { bilibili: "Bilibili", youtube: "YouTube", file: "ファイル", ted: "TED" };
const fmtDur = (s) => (s ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}` : "");

async function renderVideos() {
  const videos = await api("/api/videos");
  const tags = [...videos.flatMap((v) => v.tags).reduce((m, t) => m.set(t, (m.get(t) || 0) + 1), new Map())].sort((a, b) => b[1] - a[1]);
  view.innerHTML = `
    <h1>動画ライブラリ</h1>
    <p class="sub">これまでに解析したすべての動画（案件をまたいで）。同じ動画は字幕と確定済みダイジェストが再利用されます。タグは各動画の主題タグ（<code>tags.json</code>）。</p>
    <div class="panel stack">
      <input type="text" id="vq" placeholder="題名・投稿者・タグで検索">
      ${tags.length ? `<div class="chips" id="vtags">${tags.slice(0, 40).map(([t, n]) => `<span class="chip" data-t="${esc(t)}">${esc(t)} <span class="meta">${n}</span></span>`).join("")}</div>` : ""}
    </div>
    <div id="vlist" style="margin-top:16px"></div>`;
  let active = "";
  const draw = () => {
    const q = $("#vq").value.trim().toLowerCase();
    const list = videos.filter((v) => (!active || v.tags.includes(active)) &&
      (!q || [v.title, v.owner, ...v.tags].join(" ").toLowerCase().includes(q)));
    $("#vlist").innerHTML = list.length ? `<div class="cards">${list.map((v) => `
      <div class="card video">
        <h3>${esc(v.title)}</h3>
        <div class="meta">${esc(PLATFORM[v.platform] || v.platform)}${v.owner ? ` · ${esc(v.owner)}` : ""}${v.duration ? ` · ${fmtDur(v.duration)}` : ""}${v.hasDigest ? " · ダイジェスト済み" : v.hasTranscript ? " · 字幕のみ" : ""}</div>
        ${v.tags.length ? `<div class="chips small">${v.tags.map((t) => `<span class="chip">${esc(t)}</span>`).join("")}</div>` : ""}
        <div class="row" style="margin-top:10px;flex-wrap:wrap">
          ${v.url ? `<a class="btn ghost" href="${esc(v.url)}" target="_blank" rel="noopener">元の動画 ↗</a>` : ""}
          ${v.projects.map((p) => `<a class="btn ghost" href="#/p/${p.id}/digest">${esc(p.title)}</a>`).join("")}
          ${v.url ? `<button class="btn" data-newp="${esc(v.url)}" data-title="${esc(v.title)}">この動画で新しい案件</button>` : ""}
        </div>
      </div>`).join("")}</div>` : `<div class="empty">${videos.length ? "該当する動画がありません。" : "まだ動画がありません。案件を作って解析すると、ここに集まります。"}</div>`;
  };
  $("#vq").oninput = draw;
  $("#vtags")?.addEventListener("click", (e) => {
    const c = e.target.closest(".chip");
    if (!c) return;
    active = active === c.dataset.t ? "" : c.dataset.t;
    $$("#vtags .chip").forEach((x) => x.classList.toggle("on", x.dataset.t === active));
    draw();
  });
  $("#vlist").onclick = async (e) => {
    const b = e.target.closest("[data-newp]");
    if (!b) return;
    const p = await api("/api/projects", { method: "POST", body: { title: b.dataset.title, urls: [b.dataset.newp] } });
    await api(`/api/projects/${p.id}/stages/digest/run`, { method: "POST", body: {} }).catch((err) => toast(err.message));
    location.hash = `#/p/${p.id}/digest`;
  };
  draw();
}

// -------------------------------------------------------------- project --
const STEPS = () => [{ key: "input", label: "入力", desc: "URL と字幕" }, ...STAGES, { key: "outcomes", label: "実行・検証", desc: "結果を記録しレンズに還元" }, { key: "tools", label: "ナビ・道具", desc: "次の一手と mattpocock スキル" }, { key: "files", label: "成果物", desc: "すべてのファイル" }];
const toolRuns = (p) => Object.values(p.tools || {}).sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));

function signature(p) {
  return [...STAGES.map((s) => p.stages[s.key]), ...toolRuns(p)].map((s) => `${s.status}:${!!s.questions}:${s.updatedAt || ""}`).join("|") + p.files.length
    + JSON.stringify(p.media || {}) + (p.uploads || []).join(",") + p.urls.length + (p.outcomes || []).length + JSON.stringify(p.reviews || {}) + JSON.stringify(p.auto || {});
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
      <span class="meta" style="color:var(--muted);font-size:12px" title="この案件で Claude に使った費用（概算）">${p.cost ? `費用 ${usd(p.cost)} · ` : ""}${esc(p.id)}</span>
    </div>
    <nav class="stepper">${steps.map((s, i) => {
      const st = p.stages[s.key]?.status;
      const def = STAGES.find((d) => d.key === s.key);
      const locked = def && def.needs.some((n) => p.stages[n].status !== "done") && st === "idle";
      return `<a class="step ${s.key === step.key ? "active" : ""} ${locked ? "locked" : ""}" href="#/p/${p.id}/${s.key}">
        <div class="n">${s.key === "input" ? "START" : s.key === "files" ? "OUTPUT" : s.key === "tools" ? "NAVI" : s.key === "outcomes" ? "LOOP" : `STEP ${i}`}</div>
        <div class="t">${s.label}</div>
        <div class="s">${st ? badge(st) : stepInfo(p, s.key)}</div>
      </a>`;
    }).join("")}</nav>
    ${autoBanner(p, step.key)}
    <div class="${isStage ? "layout" : ""}">
      <section id="main" class="stack"></section>
      ${isStage ? `<aside class="side panel"><h3>実行ログ</h3><div class="log" id="log"></div></aside>` : ""}
    </div>`;

  $("#ptitle").onchange = async (e) => {
    await api(`/api/projects/${p.id}`, { method: "PATCH", body: { title: e.target.value } });
    toast("案件名を保存しました");
  };

  for (const b of $$("[data-auto]")) b.addEventListener("click", async () => {
    const on = b.dataset.auto === "on";
    try {
      if (step.key === "frame") await savePurpose(p);
      await api(`/api/projects/${p.id}/auto`, { method: "POST", body: { on, until: b.dataset.until, accept: "accept" in b.dataset } });
      state.dirty = false;
      reload();
    } catch (err) { toast(err.message); }
  });

  const main = $("#main");
  if (step.key === "input") return inputView(main, p, { api, esc, toast, $, $$, reload });
  if (step.key === "files") return renderFiles(main, p);
  if (step.key === "outcomes") return renderOutcomes(main, p);
  if (step.key === "tools") {
    if (!runKey) return renderTools(main, p);
    await renderRun(main, p, runKey);
    return loadLog(p.id, runKey);
  }
  await renderStage(main, p, step.key);
  await loadLog(p.id, step.key);
}

/** The part after the thesis: what to try, and what became of the results. */
function learnState(p) {
  const learn = toolRuns(p).find((r) => r.tool === "learn");
  if (learn?.status === "needs-input") return "実行・検証: スキルへの変更案があなたの承認待ちです";
  if (["running", "queued"].includes(learn?.status)) return "実行・検証: 記録された結果を検証中です";
  if (learn?.status === "error") return "実行・検証: 検証がエラーで止まりました";
  const n = (p.outcomes || []).length, left = (p.trials || []).filter((t) => !trialDone(p, t)).length;
  return `実行・検証: 記録 ${n} 件${left ? `・まだ試していないこと ${left} 件` : ""}`;
}

const CHECKED_FILES = (p) => ["THESIS.md", ...(p.stages.blueprint.outputs || []).filter((o) => o.startsWith("blueprints/"))];

/** おまかせモード: start it, watch it, and afterwards see what it decided. */
function autoBanner(p, here) {
  const a = p.auto || {};
  const label = (k) => STAGES.find((s) => s.key === k)?.label || k;
  const link = (k, text) => (k && k !== here ? `<a class="btn" href="#/p/${p.id}/${k}">${text}</a>` : "");
  const list = a.decisions?.length ? `<details class="autolog"><summary>自動で決めたこと（${a.decisions.length} 件）</summary>
    <ul>${a.decisions.map((d) => `<li><b>${esc(label(d.stage))}</b>: ${esc(d.title)} → ${esc(d.answer)}</li>`).join("")}</ul>
    <p class="meta" style="margin:0">違うものがあれば、その段階を「再実行」して直せます（後の段階も作り直しになります）。</p></details>` : "";
  const box = (cls, body) => `<div class="panel autobar ${cls}"><div class="row">${body}</div>${list}</div>`;
  const next = STAGES.find((s) => p.stages[s.key].status !== "done")?.key;
  const active = (s) => ["running", "queued"].includes(s?.status);
  const reviewing = toolRuns(p).find((r) => r.tool === "review" && active(r));
  const council = toolRuns(p).find((r) => r.tool === "perspectives" && active(r));
  const busy = a.waiting && (reviewing || active(p.stages[a.waiting.stage])); // being fixed right now
  const reviewed = CHECKED_FILES(p).map((f) => p.reviews?.[f] && `${esc(f)} ${verdictBadge(p.reviews[f])}`).filter(Boolean).join("　");
  if (a.on && a.waiting && !busy) return box("wait", `<span class="grow"><b>おまかせ: あなたの対応待ちです（${esc(label(a.waiting.stage))}）</b><br>${esc(a.waiting.reason)}<br><span class="meta">対応すると、続きは自動で進みます。</span></span>${link(a.waiting.stage, "対応する")}${a.waiting.review && a.waiting.stage === "thesis" ? `<button class="btn" data-auto="on" data-until="${a.until}" data-accept>この論考のまま進める</button>` : ""}<button class="btn ghost" data-auto="off">手動に切り替える</button>`);
  if (a.on) return box("on", `<span class="grow"><b>おまかせで進行中</b>（いま: ${reviewing ? `独立審査 — ${esc(reviewing.input?.target)}` : council ? "視点会議" : esc(label(next || a.until))}）<br><span class="meta">推奨どおりに承認しながら${a.until === "blueprint" ? "設計図" : "論考"}まで進みます。このページを離れても続きます。</span></span>${link(next, "今の段階を見る")}<button class="btn ghost" data-auto="off">手動に切り替える</button>`);
  const st = (k) => p.stages[k].status;
  const start = (until, text, accept) => `<button class="btn" data-auto="on" data-until="${until}" ${accept ? "data-accept" : ""}>${text}</button>`;
  // The thesis is there and no blueprint yet: one click goes on (and approves a thesis still waiting for it).
  const draw = ["done", "needs-input"].includes(st("thesis")) && ["idle", "stale"].includes(st("blueprint"))
    ? start("blueprint", st("thesis") === "done" ? "おまかせで設計図も作る" : "この論考を承認して設計図も作る", true) : "";
  const resume = a.ended && !a.finished ? start(a.until, "おまかせを再開") : "";
  if (a.finished) return box("fin", `<span class="grow"><b>おまかせ: ${esc(a.ended)}</b>${reviewed ? `<br><span class="meta">独立審査: ${reviewed}</span>` : ""}<br><span class="meta">${learnState(p)}</span></span>${link("outcomes", "試して結果を記録")}${link("thesis", "論考を見る")}${st("blueprint") === "done" ? link("blueprint", "設計図を見る") : ""}${draw}`);
  if (resume && st("thesis") === "done" && st("blueprint") === "done") return box("", `<span class="grow"><b>おまかせ: ${esc(a.ended)}</b></span>${resume}`);
  if (st("blueprint") === "done" || !(p.urls.length || p.uploads?.length)) return "";
  const why = a.ended ? `<b>おまかせ: ${esc(a.ended)}</b><br>` : "";
  if (draw) return box("", `<span class="grow">${why}<span class="meta">論考をもとに、この案件に合った設計図を自動で作れます。</span></span>${st("thesis") === "done" && a.until !== "blueprint" ? "" : resume}${draw}`);
  if (["running", "queued"].includes(st("blueprint"))) return "";
  const thesis = st("thesis") === "done" ? "" : start("thesis", "おまかせで論考まで");
  return box("", `<span class="grow">${why}<span class="meta">確認の質問に推奨どおり答えながら、自動で進めます。</span></span>${thesis}${start("blueprint", "おまかせで設計図まで")}`);
}

function stepInfo(p, key) {
  if (key === "input") return `<span class="badge">${p.urls.length} 本</span>`;
  if (key === "files") return `<span class="badge">${p.files.length} 件</span>`;
  if (key === "outcomes") {
    const learn = toolRuns(p).find((r) => r.tool === "learn");
    return learn?.status === "needs-input" ? badge("needs-input") : `<span class="badge">${(p.outcomes || []).length} 件</span>`;
  }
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

// ---------------------------------------------------------------- stage --
const STAGE_FILES = {
  digest: (f) => /^digests\/[^/]+\/digest\.md$/.test(f),
  frame: (f) => f === "FRAME.md",
  usage: (f) => f === "USAGE.md",
  thesis: (f) => f === "THESIS.md" || f === "APPLY.md" || f.startsWith("perspectives/") || f.startsWith("deliverable/") || f.startsWith("research/"),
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
      ${costLine(s)}
      ${busy ? `<div class="empty">${s.status === "queued" ? "順番待ちです（他の案件が実行中）" : "Claude が作業中です。右のログで進み具合を確認できます。このページを離れても処理は続きます。"}</div>` : ""}
    </div>
    ${quickActions(p, key)}
    <div id="review"></div>
    <div id="extra"></div>
    <div id="questions"></div>
    <div id="outputs"></div>
    ${s.history?.length ? `<details class="panel"><summary>これまでの質問と回答（${s.history.length} ラウンド）</summary>${s.history.map(historyRound).join("")}</details>` : ""}`;

  $("#run", main)?.addEventListener("click", () => runStage(p, key));
  $("#cancel", main)?.addEventListener("click", async () => (await api(`/api/projects/${p.id}/stages/${key}/cancel`, { method: "POST" }), reload()));

  if (key === "frame") renderPurpose($("#extra"), p);
  if (key === "blueprint") renderBlueprintForm($("#extra"), p, blockedBy.length || busy);
  if (s.questions) renderQuestions($("#questions"), p, key, s.questions);
  if (key === "thesis" && p.files.some((f) => f.path === "THESIS.md")) renderReview($("#review"), p, "thesis", "THESIS.md");
  if (key === "blueprint") {
    const bps = p.files.filter((f) => STAGE_FILES.blueprint(f.path)).map((f) => f.path);
    if (bps.length) renderReview($("#review"), p, "blueprint", bps.at(-1), bps);
  }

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
  return `<div class="panel row"><span class="meta grow">この結果をスキルで磨く:</span>
    ${btn("grilling", "徹底質問で叩く", `${target} の内容を徹底的に質問して詰める`)}
    ${btn("grill-with-docs", "質問＋用語・決定を記録", `${target} の用語と決定を固める`)}
    ${["frame", "thesis", "blueprint"].includes(key) ? btn("perspectives", "別の人の視点で見る", "") : ""}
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
  const auto = questions.filter((q) => q.kind === "upload" && q.url);
  const onlyAuto = auto.length > 0 && auto.length === questions.length;
  box.innerHTML = `${auto.length ? autoBox() : ""}<form class="panel stack" id="qform">
    <div class="row"><h2 style="margin:0">${onlyAuto ? "字幕を取れなかった動画" : "あなたの判断が必要です"}</h2><span class="badge needs-input">${questions.length} 問</span><span class="grow"></span>
      <button type="button" class="btn" id="acceptall" ${onlyAuto ? "hidden" : ""}>すべて推奨どおり</button></div>
    ${questions.map((q) => `<div class="q" data-q="${esc(q.id)}" data-kind="${esc(q.kind)}">
      <h3>${esc(q.title)}</h3>
      <div class="md">${md(q.body)}</div>
      ${q.recommendation ? `<div class="rec">推奨: <b>${esc(q.recommendation)}</b></div>` : ""}
      ${control(q)}
    </div>`).join("")}
    <div class="row" id="qsend" ${onlyAuto ? "hidden" : ""}><span class="grow"></span><button class="btn primary">回答を送信</button></div>
  </form>`;
  hydrate(box);
  for (const d of $$("details.manual", box)) d.ontoggle = () => { if (d.open) $("#qsend", box).hidden = false; };
  if (auto.length) bindAutoBox($(".autobox", box), { api, esc, toast, bili: auto.some((q) => /bilibili\.com|b23\.tv|^BV|^av\d/i.test(q.url)),
    rerun: async () => { await api(`/api/projects/${p.id}/stages/${key}/run`, { method: "POST", body: {} }); state.dirty = false; reload(); } });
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
          if (!file && !text) throw new Error(`「${q.title}」の動画・音声・字幕を添付するか、文字起こしを貼り付けてください`);
          const st = $(".upst", qel);
          if (file) await attachFile(api, p.id, q.index, file, (pct) => (st.textContent = `アップロード中 ${pct}%`));
          else await api(`/api/projects/${p.id}/uploads`, { method: "POST", body: { index: q.index, filename: "pasted.txt", content: text } });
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
    return `<details class="manual" ${q.url ? "" : "open"}><summary>自分のファイルや文字起こしを使う</summary>
      <label class="field">動画・音声（mp4 / m4a / mp3 など）または字幕（srt / vtt / json / txt）</label>
      <input type="file" accept="${ACCEPT}"> <span class="upst meta"></span>
      <p class="meta" style="margin:8px 0 4px">または文字起こしを貼り付け:</p><textarea class="code" placeholder="字幕・文字起こしのテキスト"></textarea></details>`;
  }
  return `<textarea data-rec="${esc(q.recommendation || "")}" placeholder="${esc(q.recommendation || "")}">${esc(q.recommendation || "")}</textarea>`;
}

// -------------------------------------------------------------- purpose --
function renderPurpose(box, p) {
  const pu = p.purpose || {};
  const shapes = new Set(pu.resultShape || []);
  const all = [...new Set([...RESULT_SHAPES, ...shapes])];
  const themes = p.themes || [];
  box.innerHTML = `<form class="panel stack" id="purpose">
    <h2>目的</h2>
    ${themes.length ? `<div><label class="field">この動画から考えたテーマ候補（選ぶと下の欄に入ります。直して使えます）</label>
      <div class="themes">${themes.map((t, i) => `<button type="button" class="theme ${t.theme === pu.theme ? "on" : ""}" data-theme="${i}">
        ${t.kind ? `<span class="badge">${esc(t.kind)}</span>` : ""}<b>${esc(t.theme)}</b>
        ${t.problem ? `<span>${esc(t.problem)}</span>` : ""}${t.why ? `<span class="meta">${esc(t.why)}</span>` : ""}</button>`).join("")}</div></div>` : ""}
    <p class="sub" style="margin:0">ここに書いた内容をもとに、足りない点だけを Claude が質問します。空欄があっても始められます。</p>
    <div><label class="field">テーマ</label><input type="text" name="theme" value="${esc(pu.theme)}" placeholder="${themes.length ? "上の候補から選ぶか、自分のテーマを書く" : "空欄なら、動画に合わせた候補を Claude が出します"}"></div>
    <div><label class="field">解きたい問題（〜したいのに〜になっている）</label><textarea name="problem">${esc(pu.problem)}</textarea></div>
    <div><label class="field">求める結果の形（複数可）</label>
      <div class="chips" id="shapes">${all.map((s) => `<span class="chip ${shapes.has(s) ? "on" : ""}">${esc(s)}</span>`).join("")}</div>
      <input type="text" name="custom" placeholder="その他の形を追加して Enter" style="margin-top:8px"></div>
    <div><label class="field">用法（誰が・いつ・どんな場面で使うか）</label><textarea name="usage">${esc(pu.usage)}</textarea></div>
    <div class="row"><span class="grow"></span><button class="btn" type="submit">目的を保存</button></div>
  </form>`;
  const form = $("#purpose", box);
  $("#shapes", form).onclick = (e) => { if (e.target.classList.contains("chip")) (e.target.classList.toggle("on"), (state.dirty = true)); };
  for (const b of $$("[data-theme]", form)) b.onclick = () => {
    const t = themes[b.dataset.theme];
    const own = [form.theme, form.problem, form.usage].some((f) => f.value.trim() && !themes.some((x) => [x.theme, x.problem, x.usage].includes(f.value.trim())));
    if (own && !confirm("入力した内容を、この候補で置き換えますか？")) return;
    form.theme.value = t.theme;
    form.problem.value = t.problem;
    form.usage.value = t.usage;
    const chips = $$("#shapes .chip", form);
    for (const c of chips) c.classList.toggle("on", t.resultShape.includes(c.textContent));
    for (const s of t.resultShape.filter((x) => !chips.some((c) => c.textContent === x))) {
      $("#shapes", form).insertAdjacentHTML("beforeend", `<span class="chip on">${esc(s)}</span>`);
    }
    for (const x of $$("[data-theme]", form)) x.classList.toggle("on", x === b);
    state.dirty = true;
  };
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
      ${navi?.recommendations?.length ? recsHTML(navi.recommendations)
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
  bindRecs(main, p, navi?.recommendations);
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
      ${costLine(r)}
      ${r.review ? reviewCard(r.review) : ""}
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

function bindRecs(box, p, recs) {
  for (const b of $$("[data-rec]", box)) {
    b.onclick = async () => {
      const r = recs[Number(b.dataset.rec)];
      if (r.type === "stage") location.hash = `#/p/${p.id}/${r.key}`;
      else await startToolRun(p, r.key, r.input || {});
    };
  }
}
const recsHTML = (recs) => `<ol class="recs">${recs.map((r, i) => `
  <li><div class="grow"><b>${esc(r.title)}</b><div class="meta">${esc(r.reason || "")}</div></div>
  <button class="btn ${i === 0 ? "primary" : ""}" data-rec="${i}">${r.type === "stage" ? "段階へ" : "実行"}</button></li>`).join("")}</ol>`;

function costLine(u) {
  if (!u?.runs) return "";
  const t = u.tokens;
  return `<div class="meta costline">費用 ${usd(u.cost)}（${u.runs} 回、直近 ${usd(u.lastCost)}）· モデル ${esc(u.model || "既定")}${u.sessionId ? ` · 会話 <code>${esc(u.sessionId.slice(0, 8))}</code>` : ""}${t?.cacheRead ? ` · キャッシュ読込 ${Math.round(t.cacheRead / 1000)}k トークン` : ""}</div>`;
}

// --------------------------------------------------------------- review --
const AXES = [
  ["traceability", "追跡可能性"], ["novelty", "動画からの差分"], ["argument", "論証の強さ"],
  ["feasibility", "実現可能性"], ["testability", "検証可能性（撤退基準）"],
];
const verdictBadge = (r) => `<span class="badge ${r.verdict === "pass" ? "done" : "needs-input"}">審査 ${r.verdict === "pass" ? "合格" : "要改訂"}</span>`;

function reviewCard(r) {
  const scores = r.scores || {};
  const total = AXES.reduce((s, [k]) => s + (Number(scores[k]) || 0), 0);
  return `<div class="scores">
    <div class="row">${verdictBadge(r)}<b>${total} / 25</b>${r.file ? `<span class="meta">${esc(r.file)}</span>` : ""}</div>
    ${AXES.map(([k, label]) => {
      const v = Number(scores[k]) || 0;
      return `<div class="score"><span>${label}</span><span class="bar"><i style="width:${v * 20}%" class="${v <= 2 ? "low" : v >= 4 ? "high" : ""}"></i></span><b>${v}</b></div>`;
    }).join("")}
  </div>`;
}

function renderReview(box, p, stage, target, choices = null) {
  const r = p.reviews?.[target];
  const runs = toolRuns(p).filter((x) => x.tool === "review" && x.input?.target === target);
  const busy = runs.find((x) => ["running", "queued"].includes(x.status));
  const stageBusy = ["running", "queued"].includes(p.stages[stage].status);
  const findings = r?.findings || [];
  box.innerHTML = `<div class="panel stack reviewpanel">
    <div class="row"><h2 style="margin:0">独立審査</h2>${r ? verdictBadge(r) : ""}<span class="grow"></span>
      ${choices ? `<select id="rvtarget" style="width:auto">${choices.map((c) => `<option ${c === target ? "selected" : ""}>${esc(c)}</option>`).join("")}</select>` : ""}
      <button class="btn ${r ? "" : "primary"}" id="rvstart" ${busy || stageBusy ? "disabled" : ""}>${busy ? "審査中…" : r ? "もう一度審査" : "審査する"}</button></div>
    <p class="sub" style="margin:0">書き手とは別の Claude が、新しい文脈で <code>${esc(target)}</code> を採点します。書き手の途中経過は読ませません。</p>
    ${r ? reviewCard(r) : ""}
    ${findings.length ? `<form id="rvform" class="stack">
      <h3 style="margin:8px 0 0">指摘（反映するものを選ぶ）</h3>
      ${findings.map((f, i) => `<label class="finding sev-${esc(f.severity)}"><input type="checkbox" value="${i}" ${f.severity !== "軽" ? "checked" : ""}>
        <span><b>${esc(f.severity || "")}</b> ${esc(f.section || "")} — ${esc(f.issue)}<br><span class="meta">→ ${esc(f.fix || "")}</span></span></label>`).join("")}
      <textarea name="note" placeholder="補足（任意）: 例「担当者は自分にする」"></textarea>
      <div class="row"><span class="grow"></span><button class="btn primary" ${stageBusy ? "disabled" : ""}>選んだ指摘を反映して改訂</button></div>
    </form>` : ""}
  </div>`;
  $("#rvtarget", box)?.addEventListener("change", (e) => renderReview(box, p, stage, e.target.value, choices));
  $("#rvstart", box).onclick = () => startToolRun(p, "review", { target });
  const form = $("#rvform", box);
  if (form) form.onsubmit = async (e) => {
    e.preventDefault();
    const picked = $$("input[type=checkbox]:checked", form).map((c) => findings[Number(c.value)]);
    if (!picked.length) return toast("反映する指摘を 1 つ以上選んでください");
    await runStage(p, stage, { revise: { file: r.file, target, findings: picked, note: form.note.value.trim() } });
  };
}

// ------------------------------------------------------------- outcomes --
const VERDICT_LABEL = { worked: "うまくいった", partial: "部分的", failed: "うまくいかなかった", unknown: "まだ分からない" };

/** What to try next, from the thesis. A click fills the plan into the form; the result is always the user's own. */
const trialDone = (p, t) => (p.outcomes || []).filter((o) => o.trial === t.title).length;
function trialList(p) {
  if (!p.trials?.length) return "";
  return `<section class="panel stack">
    <div class="row"><h2 style="margin:0">試すこと</h2><span class="badge">${p.trials.filter((t) => trialDone(p, t)).length} / ${p.trials.length} 記録済み</span></div>
    <p class="sub" style="margin:0">論考から取り出した予定です。やってみたら「結果を記録」を押すと、下の欄に予定が入ります。結果はあなたが書いてください。</p>
    ${p.trials.map((t, i) => { const n = trialDone(p, t); return `<div class="trial row">
      <div class="grow"><b>${n ? "✔ " : ""}${esc(t.title)}</b>${t.when ? ` <span class="badge">${esc(t.when)}</span>` : ""}
        <div>${esc(t.action)}</div>
        ${t.hypothesis ? `<div class="meta">確かめる予測: ${esc(t.hypothesis)}</div>` : ""}
        ${t.metric ? `<div class="meta">見るもの: ${esc(t.metric)}</div>` : ""}
        ${t.stop ? `<div class="meta">やめる条件: ${esc(t.stop)}</div>` : ""}</div>
      <button class="btn ${n ? "ghost" : ""}" data-trial="${i}">${n ? `もう一度記録（${n} 件）` : "結果を記録"}</button></div>`; }).join("")}
  </section>`;
}

async function renderOutcomes(main, p) {
  const list = p.outcomes || [];
  const learn = toolRuns(p).find((r) => r.tool === "learn");
  const thesisDone = p.stages.thesis?.status === "done";
  const learnBusy = learn && ["running", "queued"].includes(learn.status);
  main.innerHTML = `
    <div class="panel stack">
      <h2 style="margin:0">実行・検証</h2>
      <p class="sub" style="margin:0">論考は仮説です。「最初の一歩」などを実際にやってみたら、結果をここに記録してください。記録を論考の命題と突き合わせ、分かったことを<b>スキル（レンズ）に戻す</b>ことで、次の案件でのスキルが賢くなります。</p>
      ${thesisDone ? `<div class="row"><a class="btn ghost" href="#/p/${p.id}/thesis">論考（最初の一歩・撤退基準）を見る →</a></div>` : `<div class="empty">まだ論考がありません。論考の前に試したことを記録しても構いません。</div>`}
    </div>
    ${trialList(p)}
    <form class="panel stack" id="oform">
      <h2 style="margin:0">結果を記録</h2>
      <p class="meta" id="otrial" style="margin:0" hidden></p>
      <div class="row">
        <div><label class="field">日付</label><input type="date" name="date" value="${new Date().toISOString().slice(0, 10)}"></div>
        <div class="grow"><label class="field">確かめたかった命題・予測（任意）</label><input type="text" name="hypothesis" placeholder="例: 確認待ちを一覧にすると、停滞が週 2 件減る"></div>
      </div>
      <div><label class="field">やったこと *</label><textarea name="action" required placeholder="例: チームの確認待ちを一覧にし、朝会で 5 分だけ見た（2 週間）"></textarea></div>
      <div><label class="field">結果（観察したこと） *</label><textarea name="result" required placeholder="例: 2 週目に停滞が 6 件 → 3 件。ただし 1 人に確認が集中した"></textarea></div>
      <div class="row">
        <div class="grow"><label class="field">指標（任意）</label><input type="text" name="metric" placeholder="例: 停滞件数 6 → 3"></div>
        <div class="grow"><label class="field">自己評価</label><div class="chips" id="verdict">${Object.entries(VERDICT_LABEL).map(([k, v]) => `<span class="chip ${k === "unknown" ? "on" : ""}" data-v="${k}">${v}</span>`).join("")}</div></div>
      </div>
      <div><label class="field">意外だったこと・メモ（任意）</label><textarea name="notes"></textarea></div>
      <div class="row"><span class="grow"></span><button class="btn primary">記録する</button></div>
    </form>
    <section class="panel stack">
      <div class="row"><h2 style="margin:0">実行記録</h2><span class="badge">${list.length} 件</span><span class="grow"></span>
        <button class="btn ${list.length ? "primary" : ""}" id="learn" ${!list.length || learnBusy ? "disabled" : ""}>${learnBusy ? "検証中…" : "検証してレンズに還元"}</button></div>
      ${list.length ? `<table class="runs outcomes">${[...list].reverse().map((o) => `<tr>
        <td class="meta">${esc(o.date)}<br><span class="badge v-${esc(o.verdict)}">${VERDICT_LABEL[o.verdict] || ""}</span></td>
        <td><b>${esc(o.action)}</b><div>${esc(o.result)}</div>${o.metric ? `<div class="meta">指標: ${esc(o.metric)}</div>` : ""}${o.hypothesis ? `<div class="meta">命題: ${esc(o.hypothesis)}</div>` : ""}${o.notes ? `<div class="meta">メモ: ${esc(o.notes)}</div>` : ""}</td>
        <td><button class="btn ghost" data-del="${esc(o.id)}" title="削除">✕</button></td></tr>`).join("")}</table>`
        : `<div class="empty">まだ記録がありません。</div>`}
    </section>
    <div id="learnbox"></div>`;

  const form = $("#oform", main);
  for (const b of $$("[data-trial]", main)) b.onclick = () => {
    const t = p.trials[Number(b.dataset.trial)];
    form.dataset.trial = t.title;
    form.action.value = t.action;
    form.hypothesis.value = t.hypothesis;
    form.metric.placeholder = t.metric ? `見るもの: ${t.metric}` : form.metric.placeholder;
    const note = $("#otrial", form);
    note.hidden = false;
    note.textContent = `「${t.title}」の記録。予定と違うことをしたら「やったこと」を直してください。`;
    state.dirty = true; // a finished run elsewhere must not clear the form
    form.scrollIntoView({ behavior: "smooth" });
    form.result.focus({ preventScroll: true });
  };
  $("#verdict", form).onclick = (e) => {
    const c = e.target.closest(".chip");
    if (!c) return;
    $$(".chip", form).forEach((x) => x.classList.toggle("on", x === c));
  };
  form.onsubmit = async (e) => {
    e.preventDefault();
    try {
      const saved = await api(`/api/projects/${p.id}/outcomes`, { method: "POST", body: {
        date: form.date.value, hypothesis: form.hypothesis.value, action: form.action.value, result: form.result.value,
        metric: form.metric.value, notes: form.notes.value, verdict: $(".chip.on", form)?.dataset.v, trial: form.dataset.trial || "",
      } });
      state.dirty = false;
      toast(saved.checking ? "記録しました。検証は自動で進みます" : "記録しました。たまったら「検証してレンズに還元」を押してください");
      reload();
    } catch (err) { toast(err.message); }
  };
  for (const b of $$("[data-del]", main)) {
    b.onclick = async () => {
      if (!confirm("この記録を削除しますか？")) return;
      await api(`/api/projects/${p.id}/outcomes/${b.dataset.del}`, { method: "DELETE" });
      reload();
    };
  }
  $("#learn", main).onclick = () => startToolRun(p, "learn", {});

  if (learn) {
    const box = $("#learnbox", main);
    box.innerHTML = `<div class="panel stack">
      <div class="row"><h2 style="margin:0">直近の検証</h2>${badge(learn.status)}<span class="grow"></span><a class="btn ghost" href="#/p/${p.id}/tools/${learn.key}">詳細・回答 →</a></div>
      ${learn.summary ? `<div class="summary">${esc(learn.summary)}</div>` : ""}
      ${learn.status === "needs-input" ? `<div class="empty">レンズへの変更案の承認待ちです。「詳細・回答」から確認してください。</div>` : ""}
      ${learn.recommendations?.length ? `<h3 style="margin:4px 0 0">次の一手</h3>${recsHTML(learn.recommendations)}` : ""}
      ${p.files.some((f) => f.path === "LEARNING.md") ? `<div id="lf"></div>` : ""}
    </div>`;
    bindRecs(box, p, learn.recommendations || []);
    if ($("#lf", box)) await fileTabs($("#lf", box), [{ label: "LEARNING.md", load: () => api(`/api/projects/${p.id}/file?path=LEARNING.md`) }]);
  }
}

// ---------------------------------------------------------------- files --
async function renderFiles(main, p) {
  if (!p.files.length) return (main.innerHTML = `<div class="empty">まだ成果物はありません。</div>`);
  main.innerHTML = `<div class="panel"><div class="row"><h2 class="grow" style="margin:0">成果物</h2>
    <button class="btn" id="obsidian" title="設定画面で指定した Vault の skillshack/ に書き出します">Obsidian に書き出す</button>
    <button class="btn" id="notion" title="設定画面で接続した Notion のページに書き出します">Notion に書き出す</button></div>
    <p class="sub">案件フォルダ <code>projects/${esc(p.id)}/</code> のファイル。</p><div id="obsres"></div><div id="ft"></div></div>`;
  $("#notion", main).onclick = async (e) => {
    const b = e.currentTarget;
    b.disabled = true;
    b.textContent = "Notion に書き出し中…";
    try {
      const r = await api(`/api/projects/${p.id}/export/notion`, { method: "POST" });
      $("#obsres", main).innerHTML = `<div class="summary">Notion に書き出しました（新規 ${r.created}・更新 ${r.updated}・変更なし ${r.unchanged}）· <a href="${esc(r.url)}" target="_blank" rel="noopener">Notion で開く</a></div>`;
    } catch (err) {
      toast(err.message, err.message.includes("設定") ? () => (location.hash = "#/settings") : null);
    }
    b.disabled = false;
    b.textContent = "Notion に書き出す";
  };
  $("#obsidian", main).onclick = async () => {
    try {
      const r = await api(`/api/projects/${p.id}/export/obsidian`, { method: "POST" });
      $("#obsres", main).innerHTML = `<div class="summary">${r.notes} 件のノートを書き出しました: <code>${esc(r.dir)}</code> · <a href="${esc(r.uri)}">Obsidian で開く</a></div>`;
    } catch (e) {
      toast(e.message, e.message.includes("設定") ? () => (location.hash = "#/settings") : null);
    }
  };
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
      mdv.innerHTML = current.path?.endsWith(".json") ? `<pre><code>${esc(current.content)}</code></pre>` : md(current.linked || current.content);
      if (current.source) mdv.insertAdjacentHTML("afterbegin", `<p class="meta srcline">⏱ 時刻を押すと元の動画のその場面が開きます · <a href="${esc(current.source)}" target="_blank" rel="noopener">元の動画</a></p>`);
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
  // A server from before this check says nothing about it, which means the same.
  const old = s.outdated !== false;
  $("#outdated").hidden = !old;
  if (old) $("#outdated").innerHTML = `<b>アプリが更新されましたが、古いサーバーが動いたままです。</b>ボタンを押しても動かないことがあります。<code>npm start</code> を実行したターミナルで Ctrl+C を押して止め、もう一度 <code>npm start</code> してから、このページを再読み込みしてください。`;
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
