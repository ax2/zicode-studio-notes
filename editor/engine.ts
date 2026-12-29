// Adapted from ax2/zicode-studio-blog editor/engine.ts (MIT, see LICENSE).
import {
  Editor, rootCtx, defaultValueCtx, editorViewCtx, editorViewOptionsCtx, preserveSourceCtx,
  documentSerializerCtx, parserCtx, markdownSourceKey, commandsCtx,
} from "@milkdown/kit/core";
import {
  commonmark, wrapInHeadingCommand, toggleStrongCommand, toggleEmphasisCommand,
  wrapInBulletListCommand, createCodeBlockCommand,
} from "@milkdown/kit/preset/commonmark";
import { gfm, insertTableCommand } from "@milkdown/kit/preset/gfm";
import { $remark } from "@milkdown/kit/utils";
import { history } from "@milkdown/kit/plugin/history";
import { Slice } from "@milkdown/kit/prose/model";
import type { RootContent } from "mdast";
import type { EditorView } from "@milkdown/kit/prose/view";
import type { VisualEditor, VisualOptions } from "../src/visualTypes";

// CommonMark leaves the opening tag, text and closing tag as separate siblings.
// Map only bare, matched formatting tags to editable Milkdown marks. Attributes,
// unmatched tags and literal code must never become live DOM from the article.
function inlineFormatting(nodes: RootContent[]) {
  for (let i = 0; i < nodes.length; i++) {
    const open = nodes[i];
    if ("children" in open) inlineFormatting(open.children);
    if (open.type !== "html") continue;
    const tag = /^<(strong|em|code)>$/i.exec(open.value)?.[1].toLowerCase();
    const text = nodes[i + 1], close = nodes[i + 2];
    if (!tag || text?.type !== "text" || close?.type !== "html" ||
        close.value.toLowerCase() !== `</${tag}>` || !text.value.trim()) continue;
    const position = open.position && close.position && { start: open.position.start, end: close.position.end };
    nodes.splice(i, 3, tag === "code"
      ? { type: "inlineCode", value: text.value, position }
      : { type: tag === "strong" ? "strong" : "emphasis", children: [text], position });
  }
}

// Treat existing wiki links as literal inline atoms, not Markdown link
// labels. CommonMark otherwise escapes their brackets on an unrelated edit.
// Check the source so escaped examples never become active destinations.
function preserveWiki(nodes: RootContent[], source: string) {
  for (let i = nodes.length - 1; i >= 0; i--) {
    const node = nodes[i];
    if ("children" in node && node.type !== "link") preserveWiki(node.children, source);
    if (node.type !== "text" || !node.value.includes("[[")) continue;
    const start = node.position?.start.offset, end = node.position?.end.offset;
    if (start === undefined || end === undefined || source.slice(start, end) !== node.value) continue;
    let cursor = 0;
    const parts: RootContent[] = [];
    for (const match of node.value.matchAll(/\[\[(?:[^[\]\r\n]|\[(?!\[))+\]\]/g)) {
      if (match.index > cursor) parts.push({ type: "text", value: node.value.slice(cursor, match.index) });
      parts.push({ type: "html", value: match[0] });
      cursor = match.index + match[0].length;
    }
    if (!cursor) continue;
    if (cursor < node.value.length) parts.push({ type: "text", value: node.value.slice(cursor) });
    nodes.splice(i, 1, ...parts);
  }
}

const formatting = $remark("notesFormatting", () => () => (tree, file) => {
  preserveWiki(tree.children, String(file.value));
  inlineFormatting(tree.children);
});

// Untrusted HTML and image paths are text only. The preview owns attachment access.
function placeholder(raw: string) {
  const dom = document.createElement("span");
  dom.className = "notes-visual-token";
  dom.textContent = raw;
  return { dom };
}

export async function mount(root: HTMLElement, markdown: string, options: VisualOptions): Promise<VisualEditor> {
  let locked = false;
  const editor = Editor.make().config(ctx => {
    ctx.set(rootCtx, root);
    ctx.set(defaultValueCtx, markdown);
    ctx.set(preserveSourceCtx, true);
    ctx.set(editorViewOptionsCtx, {
      attributes: { role: "textbox", "aria-label": options.label, "aria-multiline": "true", spellcheck: "false" },
      editable: () => !locked,
      nodeViews: {
        image: node => placeholder("▧ " + (node.attrs.alt || node.attrs.src || options.unavailable)),
        html: node => placeholder(node.attrs.value),
      },
      handleDOMEvents: {
        paste(view, event) {
          const html = event.clipboardData?.getData("text/html");
          if (!html || locked) return false;
          event.preventDefault();
          const text = options.paste(html) || event.clipboardData?.getData("text/plain");
          if (text) {
            const doc = ctx.get(parserCtx)(text);
            view.dispatch(view.state.tr.replaceSelection(Slice.maxOpen(doc.content)).scrollIntoView());
          }
          return true;
        },
      },
      handleClick: (_, __, event) => {
        if (!(event.target instanceof Element && event.target.closest("a"))) return false;
        event.preventDefault();
        return true;
      },
      handleKeyDown(view, event) {
        if (!event.isComposing && (event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === "k" && !view.composing) {
          return ctx.get(commandsCtx).call(createCodeBlockCommand.key);
        }
        return false;
      },
      // Commit before React sees a Save, preview or mode-switch click. The
      // debounced listener would race with all three and with switching posts.
      dispatchTransaction(this: EditorView, tr) {
        if (locked && tr.docChanged) return;
        const next = this.state.apply(tr);
        if (!next.doc.eq(this.state.doc)) {
          try {
            const value = ctx.get(documentSerializerCtx)(next.doc, markdownSourceKey.getState(next));
            options.changed(value);
          } catch {
            options.failed();
            return;
          }
        }
        this.updateState(next);
      },
    });
  }).use(formatting).use(commonmark).use(gfm).use(history);
  try { await editor.create(); }
  catch (error) { await editor.destroy(); throw error; }
  const view = editor.ctx.get(editorViewCtx);
  const commands = editor.ctx.get(commandsCtx);
  return {
    update(disabled, label) {
      view.dom.setAttribute("aria-label", label);
      if (locked !== disabled) {
        locked = disabled;
        view.setProps({ editable: () => !locked });
      }
    },
    focus() { view.focus(); },
    selected() {
      const { from, to } = view.state.selection;
      return view.state.doc.textBetween(from, to, " ");
    },
    format(action, url, text) {
      if (locked || view.composing) return;
      const { state } = view;
      switch (action) {
        case "heading": commands.call(wrapInHeadingCommand.key, state.selection.$from.parent.type.name === "heading" ? 0 : 2); break;
        case "bold": commands.call(toggleStrongCommand.key); break;
        case "italic": commands.call(toggleEmphasisCommand.key); break;
        case "list": commands.call(wrapInBulletListCommand.key); break;
        case "table": commands.call(insertTableCommand.key, { row: 3, col: 2 }); break;
        case "code": commands.call(createCodeBlockCommand.key); break;
        case "link": {
          if (!url) return;
          const mark = state.schema.marks.link.create({ href: url });
          const { from, to } = state.selection;
          const tr = state.tr;
          if (from !== to && state.doc.textBetween(from, to, " ") === text)
            tr.addMark(from, to, mark);
          else tr.replaceSelectionWith(state.schema.text(text || url, [mark]), false);
          view.dispatch(tr);
        }
      }
      view.focus();
    },
    async destroy() { locked = true; await editor.destroy(); },
  };
}
