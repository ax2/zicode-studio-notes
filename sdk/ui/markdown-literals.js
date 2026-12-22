// Protect literal punctuation before Markdown rules, then restore escaped HTML text.
// Code spans keep their own literal semantics. Only the common named entities used
// by our text exporters are decoded; this is not a general HTML parser.
export function protectMarkdownLiterals(text, escapeHtml) {
  let prefix = "\uE000";
  while (text.includes(prefix)) prefix += "\uE000";
  const values = [];
  const entities = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&apos;": "'" };
  const protectedText = text.replace(/`[^`]+`|\\([!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~])|&(amp|lt|gt|quot|apos);/g, (match, punctuation) => {
    if (match.startsWith("`")) return match;
    const index = values.push(punctuation ?? entities[match]) - 1;
    return `${prefix}${index}\uE001`;
  });
  const token = new RegExp(`${prefix}(\\d+)\uE001`, "g");
  return { text: protectedText, restore: value => value.replace(token, (_, index) => escapeHtml(values[Number(index)])) };
}

export function renderMarkdownTableCell(text, renderInline) {
  // Treat only a bare <br> outside escaped text and code spans as a cell break.
  const lines = [];
  let start = 0;
  for (const token of text.matchAll(/\\.|`[^`]+`|<br>/g)) {
    if (token[0] !== "<br>") continue;
    lines.push(renderInline(text.slice(start, token.index)));
    start = token.index + token[0].length;
  }
  lines.push(renderInline(text.slice(start)));
  return lines.join("<br>");
}
