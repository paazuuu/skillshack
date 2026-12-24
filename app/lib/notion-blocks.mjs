// Markdown -> Notion blocks, within the API's limits: 2000 characters per text, 100 texts per
// block, 100 blocks per request, two levels of nesting per request.
import { marked } from "marked";

const TEXT = 2000, ITEMS = 100;
const LANGS = new Set("bash c c++ c# css diff docker go graphql html java javascript json kotlin latex markdown mermaid php powershell python ruby rust scala shell sql swift typescript xml yaml".split(" "));
const ALIAS = { js: "javascript", mjs: "javascript", ts: "typescript", py: "python", sh: "shell", yml: "yaml", md: "markdown", rb: "ruby" };

const chunk = (list, n) => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, (i + 1) * n));
const unescape = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");

function webLink(href) {
  try {
    const u = new URL(href);
    return /^https?:$/.test(u.protocol) && u.href.length <= TEXT ? u.href : null;
  } catch {
    return null; // a relative link means nothing inside Notion
  }
}

/** Plain text -> Notion rich text, split by code point so that emoji survive. */
export function rich(text, style = {}, url = null) {
  const out = [];
  let part = "";
  for (const ch of String(text ?? "")) {
    if (part.length + ch.length > TEXT) (out.push(part), (part = ""));
    part += ch;
  }
  if (part) out.push(part);
  return out.map((content) => ({
    type: "text", text: { content, ...(url ? { link: { url } } : {}) },
    ...(Object.keys(style).length ? { annotations: style } : {}),
  }));
}

function inline(tokens, style = {}, url = null) {
  return merge((tokens || []).flatMap((t) => {
    if (t.type === "strong") return inline(t.tokens, { ...style, bold: true }, url);
    if (t.type === "em") return inline(t.tokens, { ...style, italic: true }, url);
    if (t.type === "del") return inline(t.tokens, { ...style, strikethrough: true }, url);
    if (t.type === "codespan") return rich(unescape(t.text), { ...style, code: true }, url);
    if (t.type === "link") return inline(t.tokens, style, webLink(t.href) || url);
    if (t.type === "image") return rich(t.text || t.href, style, webLink(t.href) || url);
    if (t.type === "br") return rich("\n", style, url);
    if (t.type === "html") return /^<br/i.test(t.raw) ? rich("\n", style, url) : [];
    if (t.type === "checkbox") return [];
    return t.tokens ? inline(t.tokens, style, url) : rich(unescape(t.text ?? t.raw ?? ""), style, url);
  }));
}

/** Join neighbours with the same look: fewer items, so fewer blocks. */
function merge(items) {
  const out = [];
  const look = (x) => JSON.stringify([x.annotations, x.text.link]);
  for (const x of items) {
    const last = out.at(-1);
    if (last && look(last) === look(x) && last.text.content.length + x.text.content.length <= TEXT) last.text.content += x.text.content;
    else out.push({ ...x, text: { ...x.text } });
  }
  return out;
}

const block = (type, rich_text, more = {}) => ({ object: "block", type, [type]: { rich_text, ...more } });
/** One block, or several when the text has more items than one block may hold. */
const blocksOf = (type, items) => (items.length ? chunk(items, ITEMS).map((c) => block(type, c)) : []);
/** A block that cannot be split: too many items become plain text. */
const fit = (items) => (items.length <= ITEMS ? items : rich(items.map((i) => i.text.content).join("")).slice(0, ITEMS));

function code(text, lang = "") {
  const l = ALIAS[lang.toLowerCase()] || lang.toLowerCase();
  return chunk(rich(text), ITEMS).map((c) => block("code", c, { language: LANGS.has(l) ? l : "plain text" }));
}

function table(t) {
  const width = t.header.length;
  const row = (cells) => ({ object: "block", type: "table_row", table_row: { cells: Array.from({ length: width }, (_, i) => fit(inline(cells[i]?.tokens))) } });
  const groups = t.rows.length ? chunk(t.rows, ITEMS - 1) : [[]];
  return groups.map((rows) => ({ object: "block", type: "table", table: { table_width: width, has_column_header: true, has_row_header: false, children: [row(t.header), ...rows.map(row)] } }));
}

function list(t, depth) {
  return t.items.flatMap((item) => {
    const [first, ...rest] = item.tokens.filter((x) => x.type !== "space" && x.type !== "checkbox");
    const own = first && (first.type === "text" || first.type === "paragraph");
    const type = item.task ? "to_do" : t.ordered ? "numbered_list_item" : "bulleted_list_item";
    const head = chunk(own ? inline(first.tokens) : [], ITEMS);
    const b = block(type, head[0] || [], item.task ? { checked: !!item.checked } : {});
    const inner = [...head.slice(1).map((c) => block("paragraph", c)), ...convert(own ? rest : [first, ...rest].filter(Boolean), depth + 1)];
    if (!inner.length) return [b];
    if (depth >= 1) return [b, ...inner]; // Notion takes two levels per request: deeper ones line up here
    b[type].children = inner.slice(0, ITEMS);
    return [b, ...inner.slice(ITEMS)];
  });
}

function convert(tokens, depth) {
  return (tokens || []).flatMap((t) => {
    switch (t.type) {
      case "space": case "def": return [];
      case "heading": return depth ? blocksOf("paragraph", inline(t.tokens, { bold: true })) : [block(`heading_${Math.min(t.depth, 3)}`, fit(inline(t.tokens)))];
      case "hr": return [{ object: "block", type: "divider", divider: {} }];
      case "code": return code(t.text, t.lang || "");
      case "table": return depth ? code(t.raw.trim()) : table(t); // table rows need a nesting level of their own
      case "list": return list(t, depth);
      case "blockquote": return convert(t.tokens, Math.max(depth, 1)).map((b) => (b.type === "paragraph" ? block("quote", b.paragraph.rich_text) : b));
      case "html": return /^\s*<!--/.test(t.raw) ? [] : blocksOf("paragraph", rich(t.raw.replace(/<[^>]+>/g, "").trim()));
      default: return blocksOf("paragraph", inline(t.tokens || [t]));
    }
  });
}

export const toBlocks = (markdown) => convert(marked.lexer(markdown), 0);
