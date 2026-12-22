/**
 * Lightweight Markdown renderer — no dependencies.
 * Handles: headings, bold, italic, inline code, code blocks with language,
 * links, unordered/ordered lists, blockquotes, horizontal rules, tables,
 * task lists, images, paragraphs.
 */

import { protectMarkdownLiterals, renderMarkdownTableCell } from "./markdown-literals.js";
import { t } from "../i18n.js";
import remend from "remend";
import { copyText } from "./copy.js";
import { setCopyLabel } from "./localized-copy-label.js";

/**
 * Streaming-tolerant renderer for partial markdown. remend closes unterminated
 * inline syntax (bold, italic, inline code, links, strikethrough) so mid-stream
 * text previews cleanly instead of showing raw markers. Falls back to escaped
 * plain text if repair or rendering throws.
 */
export function renderStreamingMarkdown(text) {
  if (!text) return "";
  if (typeof text !== "string") text = String(text);
  try {
    let repaired = remend(text);
    // remend marks links whose URL hasn't finished streaming; show just the
    // label until the URL is complete.
    repaired = repaired.replace(/\[([^\]]*)\]\(streamdown:incomplete-link\)/g, "$1");
    // remend leaves an unterminated ``` fence open (remark-style renderers
    // tolerate that), but renderMarkdown only matches paired fences.
    const fences = repaired.match(/```/g);
    if (fences && fences.length % 2 === 1) {
      repaired += "\n```";
    }
    return renderMarkdown(repaired);
  } catch {
    return `<p>${escapeHtml(text)}</p>`;
  }
}

export function renderMarkdown(text, prepareInline = null) {
  const inline = prepareInline ? (value) => renderInline(prepareInline(value)) : renderInline;
  if (!text) return "";
  if (typeof text !== "string") text = String(text);

  // Normalize line endings
  text = text.replace(/\r\n/g, "\n");

  // Extract code blocks first to protect them
  const codeBlocks = [];
  text = text.replace(/^([ \t]*(?:(?:[-*+]|\d+\.)[ \t]+)?)(`{3,}|~{3,})([\w-]*)[ \t]*\n([\s\S]*?)^[ \t]*\2[\x60~]*[ \t]*(?=\n|$)/gm, (_, indent, _fence, lang, code) => {
    const idx = codeBlocks.length;
    codeBlocks.push({ lang, code: code.replace(/\n$/, "") });
    return `${indent}%%CODEBLOCK_${idx}%%`;
  });

  // Split into lines and process block-level elements
  const lines = text.split("\n");
  let html = "";
  let inList = false;
  let listType = "";
  let inBlockquote = false;
  let blockquoteLines = [];

  function flushBlockquote() {
    if (inBlockquote) {
      html += `<blockquote>${blockquoteLines.map((l) => inline(l)).join("<br>")}</blockquote>`;
      inBlockquote = false;
      blockquoteLines = [];
    }
  }

  function flushList() {
    if (inList) {
      html += `</${listType}>`;
      inList = false;
    }
  }

  // Check if a line is a table separator (e.g. |---|---|)
  function isTableSeparator(line) {
    return /^\|\s*:?-{3,}:?\s*\|\s*$/.test(line) || /^\|?(\s*:?-{3,}:?\s*\|)+\s*:?-{3,}:?\s*\|?\s*$/.test(line);
  }

  // Check if a line looks like a table row
  function isTableRow(line) {
    return /(^|[^\\])\|/.test(line);
  }

  function splitTableCells(line) {
    const cells = [""];
    let escaped = false;
    const row = line.trim().replace(/^\|/, "").replace(/(?<!\\)\|$/, "");
    for (const char of row) {
      if (char === "|" && !escaped) cells.push("");
      else cells[cells.length - 1] += char;
      escaped = char === "\\" && !escaped;
    }
    return cells;
  }

  // Parse alignment from separator row
  function parseAlignments(line) {
    return line
      .split("|")
      .filter((c) => c.trim())
      .map((cell) => {
        const trimmed = cell.trim();
        if (trimmed.startsWith(":") && trimmed.endsWith(":")) return "center";
        if (trimmed.endsWith(":")) return "right";
        return "left";
      });
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    // Code block placeholder. Fenced blocks are sometimes nested directly
    // under a list marker (`- ```...```), which leaves the marker in front of
    // our internal placeholder after extraction. Treat that as a block rather
    // than leaking the implementation token into rendered output.
    const codeMatch = line.match(/^\s*(?:(?:[-*+]|\d+\.)\s+)?%%CODEBLOCK_(\d+)%%\s*$/);
    if (codeMatch && codeBlocks[Number(codeMatch[1])]) {
      flushList();
      flushBlockquote();
      const block = codeBlocks[parseInt(codeMatch[1], 10)];
      const langLabel = block.lang || "code";
      html += `<div class="code-block-wrapper">`;
      html += `<div class="code-block-header"><span class="code-language">${escapeHtml(langLabel)}</span><div class="code-copy-actions" translate="yes"><span class="code-copy-status" role="status" aria-live="polite" aria-atomic="true"></span><button type="button" class="copy-btn" data-copy-code data-i18n-text="Copy" data-i18n-aria-label="Copy code" data-i18n-title="Copy code" aria-label="${t("Copy code")}" title="${t("Copy code")}">${t("Copy")}</button></div></div>`;
      html += `<pre><code>${highlightCode(block.code, block.lang)}</code></pre></div>`;
      continue;
    }

    // Table detection: look ahead for header + separator pattern
    if (isTableRow(line) && i + 1 < lines.length && isTableSeparator(lines[i + 1]) &&
        splitTableCells(line).length === splitTableCells(lines[i + 1]).length) {
      flushList();
      flushBlockquote();

      const alignments = parseAlignments(lines[i + 1]);

      // Parse header
      const headerRow = splitTableCells(line);

      html += `<div class="table-wrapper" tabindex="0" role="region" aria-label="${t("Scrollable table")}"><table><thead><tr>`;
      headerRow.forEach((cell, idx) => {
        const align = alignments[idx] || "left";
        html += `<th style="text-align:${align}">${renderMarkdownTableCell(cell.trim(), inline)}</th>`;
      });
      html += "</tr></thead><tbody>";

      // Skip separator
      i += 2;

      // Parse body rows
      while (i < lines.length && isTableRow(lines[i])) {
        const rowCells = splitTableCells(lines[i]);
        html += "<tr>";
        rowCells.forEach((cell, idx) => {
          const align = alignments[idx] || "left";
          html += `<td style="text-align:${align}">${renderMarkdownTableCell(cell.trim(), inline)}</td>`;
        });
        html += "</tr>";
        i++;
      }

      html += "</tbody></table></div>";
      i--; // back up since the for loop will increment
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
      flushList();
      flushBlockquote();
      html += "<hr>";
      continue;
    }

    // Headings
    const headingMatch = line.match(/^(#{1,6})\s+(.+)$/);
    if (headingMatch) {
      flushList();
      flushBlockquote();
      const level = headingMatch[1].length;
      html += `<h${level}>${inline(headingMatch[2])}</h${level}>`;
      continue;
    }

    // Blockquote — handle `>` with or without trailing space, and empty `>` lines
    if (/^>\s?/.test(line)) {
      flushList();
      if (!inBlockquote) {
        inBlockquote = true;
        blockquoteLines = [];
      }
      const content = line.replace(/^>\s?/, "");
      if (content === "") {
        // Empty blockquote line acts as paragraph break within quote
        blockquoteLines.push("");
      } else {
        blockquoteLines.push(content);
      }
      continue;
    } else if (inBlockquote) {
      flushBlockquote();
    }

    // Task list (must check before regular list)
    const taskMatch = line.match(/^(\s*)[*\-+]\s+\[([ xX])\]\s+(.+)$/);
    if (taskMatch) {
      if (!inList || listType !== "ul") {
        flushList();
        html += '<ul class="task-list">';
        inList = true;
        listType = "ul";
      }
      const checked = taskMatch[2] !== " ";
      html += `<li class="task-list-item"><input type="checkbox" disabled ${checked ? "checked" : ""}> ${inline(taskMatch[3])}</li>`;
      continue;
    }

    // Unordered list
    const ulMatch = line.match(/^(\s*)[*\-+]\s+(.+)$/);
    if (ulMatch) {
      flushBlockquote();
      if (!inList || listType !== "ul") {
        if (inList) html += `</${listType}>`;
        html += "<ul>";
        inList = true;
        listType = "ul";
      }
      html += `<li>${inline(ulMatch[2])}</li>`;
      continue;
    }

    // Ordered list
    const olMatch = line.match(/^(\s*)\d+\.\s+(.+)$/);
    if (olMatch) {
      flushBlockquote();
      if (!inList || listType !== "ol") {
        if (inList) html += `</${listType}>`;
        html += "<ol>";
        inList = true;
        listType = "ol";
      }
      html += `<li>${inline(olMatch[2])}</li>`;
      continue;
    }

    // Close list if we're out of list items
    flushList();

    // Empty line
    if (line.trim() === "") {
      continue;
    }

    // Regular paragraph
    html += `<p>${inline(line)}</p>`;
  }

  // Close any open blocks
  flushList();
  flushBlockquote();

  return html;
}

/**
 * Lightweight user-message renderer — inline formatting + blockquotes only.
 * Preserves whitespace/newlines for everything else.
 */
export function renderUserMarkdown(text) {
  if (!text) return "";
  if (typeof text !== "string") text = String(text);
  text = text.replace(/\r\n/g, "\n");

  const lines = text.split("\n");
  let html = "";
  let inBlockquote = false;
  let bqLines = [];

  function flushBq() {
    if (inBlockquote) {
      html += `<blockquote>${bqLines.map((l) => renderInline(l)).join("<br>")}</blockquote>`;
      inBlockquote = false;
      bqLines = [];
    }
  }

  for (const line of lines) {
    if (/^>\s?/.test(line)) {
      if (!inBlockquote) {
        inBlockquote = true;
        bqLines = [];
      }
      bqLines.push(line.replace(/^>\s?/, ""));
      continue;
    }
    flushBq();
    html += `${renderInline(line)}\n`;
  }
  flushBq();

  return html.replace(/\n$/, "");
}

function renderInline(text) {
  const literals = protectMarkdownLiterals(text, escapeHtml);
  text = literals.text;
  // Escape HTML entities up front so raw `<script>` / `<img onerror>` text
  // cannot be injected through the rendered preview. Markdown syntax (`*`,
  // `_`, `~`, `` ` ``, `[]()`, `!`) does not use these characters, so the
  // inline rules below keep working on the already-escaped text.
  text = escapeHtml(text);

  // Inline code (must come first to protect content)
  const codeSpans = [];
  text = text.replace(/`([^`]+)`/g, (_, code) => {
    const idx = codeSpans.length;
    codeSpans.push(`<code>${code}</code>`);
    return `%%ICODE${idx}%%`;
  });

  // Images (before links so ![...](...) isn't caught by link regex)
  text = text.replace(
    /!\[([^\]]*)\]\(([^)]+)\)/g,
    (_, alt, src) =>
      `<img src="${safeUrl(literals.restore(src))}" alt="${alt}" class="inline-image" loading="lazy" decoding="async" referrerpolicy="no-referrer">`,
  );

  // Bold + italic
  text = text.replace(/\*\*\*(.+?)\*\*\*/g, "<strong><em>$1</em></strong>");

  // Bold
  text = text.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
  text = text.replace(/__(.+?)__/g, "<strong>$1</strong>");

  // Italic
  text = text.replace(/\*(.+?)\*/g, "<em>$1</em>");
  text = text.replace(/_(.+?)_/g, "<em>$1</em>");

  // Strikethrough
  text = text.replace(/~~(.+?)~~/g, "<del>$1</del>");

  // Links
  text = text.replace(
    /\[([^\]]+)\]\(([^)]+)\)/g,
    (_, label, href) =>
      `<a href="${safeUrl(literals.restore(href))}" target="_blank" rel="noopener">${label}</a>`,
  );

  // Auto-link bare URLs
  text = text.replace(
    /(^|[^"'])(https?:\/\/[^\s<]+)/g,
    (_, prefix, url) =>
      `${prefix}<a href="${url}" target="_blank" rel="noopener">${url}</a>`,
  );

  // Restore inline code
  text = text.replace(/%%ICODE(\d+)%%/g, (_, idx) => codeSpans[parseInt(idx, 10)]);

  return literals.restore(text);
}

function escapeHtml(text) {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const HIGHLIGHT_LANG_ALIASES = {
  js: "javascript",
  javascript: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  jsx: "javascript",
  ts: "typescript",
  typescript: "typescript",
  tsx: "typescript",
  json: "json",
  sh: "shell",
  shell: "shell",
  bash: "shell",
  zsh: "shell",
  py: "python",
  python: "python",
  python3: "python",
  sql: "sql",
};

const HIGHLIGHT_KEYWORDS = {
  javascript: [
    "const",
    "let",
    "var",
    "function",
    "return",
    "if",
    "else",
    "for",
    "while",
    "do",
    "class",
    "extends",
    "import",
    "export",
    "from",
    "new",
    "this",
    "true",
    "false",
    "null",
    "undefined",
    "async",
    "await",
    "try",
    "catch",
    "finally",
    "throw",
    "typeof",
    "instanceof",
    "in",
    "of",
    "switch",
    "case",
    "break",
    "continue",
  ],
  typescript: [
    "const",
    "let",
    "var",
    "function",
    "return",
    "if",
    "else",
    "for",
    "while",
    "do",
    "class",
    "extends",
    "implements",
    "interface",
    "type",
    "enum",
    "import",
    "export",
    "from",
    "new",
    "this",
    "true",
    "false",
    "null",
    "undefined",
    "async",
    "await",
    "try",
    "catch",
    "finally",
    "throw",
    "typeof",
    "instanceof",
    "in",
    "of",
    "switch",
    "case",
    "break",
    "continue",
  ],
  json: ["true", "false", "null"],
  shell: [
    "if",
    "then",
    "else",
    "elif",
    "fi",
    "for",
    "do",
    "done",
    "while",
    "case",
    "esac",
    "function",
    "return",
    "echo",
    "export",
    "cd",
    "local",
  ],
  python: [
    "def",
    "return",
    "if",
    "elif",
    "else",
    "for",
    "while",
    "import",
    "from",
    "class",
    "try",
    "except",
    "finally",
    "with",
    "as",
    "lambda",
    "not",
    "and",
    "or",
    "in",
    "is",
    "None",
    "True",
    "False",
    "pass",
    "break",
    "continue",
    "yield",
    "async",
    "await",
  ],
  sql: [
    "select",
    "from",
    "where",
    "and",
    "or",
    "not",
    "insert",
    "into",
    "values",
    "update",
    "set",
    "delete",
    "create",
    "table",
    "drop",
    "join",
    "left",
    "right",
    "inner",
    "outer",
    "on",
    "group",
    "by",
    "order",
    "having",
    "limit",
    "offset",
    "as",
    "null",
    "true",
    "false",
  ],
};

/**
 * Lightweight, dependency-free syntax highlighting for fenced code blocks.
 * Tokenizes the raw code and escapes each token before wrapping it, so the
 * output stays injection-safe. Unknown languages fall back to plain escaped
 * text.
 */
function highlightCode(code, lang) {
  const language = HIGHLIGHT_LANG_ALIASES[(lang || "").toLowerCase()];
  const keywords = language ? HIGHLIGHT_KEYWORDS[language] : null;
  if (!keywords || !code) return escapeHtml(code);

  const keywordPattern = `(?:${keywords.join("|")})`;
  const rules = [
    { type: "comment", re: /\/\*[\s\S]*?\*\// },
    { type: "comment", re: /\/\/[^\n]*/ },
    { type: "comment", re: /#[^\n]*/ },
    { type: "string", re: /"(?:\\.|[^"\\])*"/ },
    { type: "string", re: /'(?:\\.|[^'\\])*'/ },
    { type: "string", re: /`(?:\\.|[^`\\])*`/ },
    { type: "number", re: /\b\d[\w.]*(?:[eE][+-]?\d+)?/ },
    { type: "keyword", re: new RegExp(`\\b${keywordPattern}\\b`) },
  ];

  let output = "";
  let index = 0;
  while (index < code.length) {
    const remaining = code.slice(index);
    let matched = false;
    for (const { type, re } of rules) {
      const match = re.exec(remaining);
      if (match && match.index === 0) {
        output += `<span class="code-token code-token--${type}">${escapeHtml(
          match[0],
        )}</span>`;
        index += match[0].length;
        matched = true;
        break;
      }
    }
    if (!matched) {
      output += escapeHtml(code[index]);
      index += 1;
    }
  }
  return output;
}

/**
 * Reject executable URL schemes so a markdown link/image cannot smuggle
 * `javascript:` or non-image `data:` payloads into rendered HTML.
 */
function safeUrl(value) {
  const url = String(value ?? "").trim();
  if (/^(javascript|vbscript):/i.test(url)) return "";
  if (/^data:/i.test(url) && !/^data:image\//i.test(url)) return "";
  return url;
}

/**
 * Wire up code-block copy buttons via event delegation.
 * Call once on the messages container so all current and future
 * code blocks (including streamed ones) are handled without
 * inline onclick handlers or global functions.
 */
export function initCodeCopyDelegation(container) {
  container.addEventListener("click", async (e) => {
    const btn = e.target.closest("button[data-copy-code]");
    if (!btn || btn.disabled) return;
    const codeBlock = btn.closest(".code-block-wrapper")?.querySelector("code");
    if (!codeBlock) return;
    const status = btn.closest(".code-copy-actions")?.querySelector(".code-copy-status");
    btn.disabled = true;
    setCopyLabel(btn, "Copying…");
    btn.classList.remove("copied", "failed");
    setCopyLabel(status, "");
    try {
      const ok = await copyText(codeBlock.textContent);
      if (!ok) throw new Error("Clipboard unavailable");
      setCopyLabel(btn, "Copied");
      btn.classList.add("copied");
      setCopyLabel(status, "Code copied");
    } catch {
      setCopyLabel(btn, "Copy failed");
      btn.classList.add("failed");
      setCopyLabel(status, "Unable to copy code. Check browser clipboard permission.");
    }
    const resetDelay = btn.classList.contains("failed") ? 5000 : 2400;
    setTimeout(() => {
      setCopyLabel(btn, "Copy");
      btn.classList.remove("copied", "failed");
      btn.disabled = false;
      setCopyLabel(status, "");
    }, resetDelay);
  });
}
