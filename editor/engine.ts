// Adapted from ax2/zicode-studio-blog editor/engine.ts (MIT, see LICENSE).
import {
  Editor, rootCtx, defaultValueCtx, editorViewCtx, editorViewOptionsCtx, preserveSourceCtx,
  documentSerializerCtx, parserCtx, markdownSourceKey, commandsCtx,
} from "@milkdown/kit/core";
import {
  commonmark, wrapInHeadingCommand, toggleStrongCommand, toggleEmphasisCommand,
  wrapInBulletListCommand, createCodeBlockCommand,
} from "@milkdown/kit/preset/commonmark";
import { gfm, insertTableCommand, taskCheckboxPlugin } from "@milkdown/kit/preset/gfm";
import { $remark } from "@milkdown/kit/utils";
import { history } from "@milkdown/kit/plugin/history";
import { Slice } from "@milkdown/kit/prose/model";
import type { RootContent } from "mdast";
import type { EditorView } from "@milkdown/kit/prose/view";
import type { VisualEditor, VisualOptions } from "../src/visualTypes";
import { setupTaskCheckboxes } from "./task-checkboxes";
import { createTaskSource } from "./task-source";
import { wikiLinks } from "./wiki-links";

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

const formatting = $remark("notesFormatting", () => () => tree => {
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
  let lastMarkdown = markdown;
  let tasks: ReturnType<typeof setupTaskCheckboxes> | undefined;
  let lastTaskLabel: string | undefined;
  const attributes = { role: "textbox", "aria-label": options.label, "aria-multiline": "true", spellcheck: "false" };
  const taskSource = createTaskSource();
  const editor = Editor.make().config(ctx => {
    ctx.set(rootCtx, root);
    ctx.set(defaultValueCtx, markdown);
    ctx.set(preserveSourceCtx, true);
    ctx.set(editorViewOptionsCtx, {
      attributes,
      editable: () => !locked,
      decorations: state => taskSource.decorations(ctx, state),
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
        try {
          taskSource.preserve(ctx, this.state, tr);
          const next = this.state.apply(tr);
          const changed = !next.doc.eq(this.state.doc);
          if (changed) {
            const value = ctx.get(documentSerializerCtx)(next.doc, markdownSourceKey.getState(next));
            if (value !== lastMarkdown) {
              options.changed(value);
              lastMarkdown = value;
            }
          }
          this.updateState(next);
          if (changed) tasks?.refresh();
        } catch {
          options.failed();
        }
      },
    });
  }).use(wikiLinks).use(formatting).use(commonmark).use(gfm)
    .use(taskCheckboxPlugin).use(history);
  try { await editor.create(); }
  catch (error) { await editor.destroy(); throw error; }
  const view = editor.ctx.get(editorViewCtx);
  const commands = editor.ctx.get(commandsCtx);
  tasks = setupTaskCheckboxes(view, editor.ctx);
  return {
    update(disabled, label, untitledTask) {
      const renamed = view.dom.getAttribute("aria-label") !== label;
      if (locked !== disabled || renamed || untitledTask !== lastTaskLabel) {
        lastTaskLabel = untitledTask;
        locked = disabled;
        view.setProps({ editable: () => !locked, attributes: { ...attributes, "aria-label": label } });
        tasks?.refresh(untitledTask);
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
    async destroy() { locked = true; tasks?.destroy(); await editor.destroy(); },
  };
}
