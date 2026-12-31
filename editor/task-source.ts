import { documentSerializerCtx, markdownSourceKey, remarkCtx, sourceParserCtx } from "@milkdown/kit/core";
import type { Ctx } from "@milkdown/kit/ctx";
import type { EditorState, Transaction } from "@milkdown/kit/prose/state";
import { Decoration, DecorationSet } from "@milkdown/kit/prose/view";
import { AttrStep } from "@milkdown/kit/prose/transform";
import type { Root, RootContent } from "mdast";

// Count parsed tasks in document order, including quotes and nested lists
// but not code examples. Keep a slot even for an unrecognized marker.
function taskMarkers(tree: Root, text: string) {
  const pattern = /(?:[-*+]|(\d{1,9})[.)])[ \t]+\[[ xX]\]/y;
  const markers: Array<{ pos: number; checked: string; order?: string } | undefined> = [];
  function visit(node: Root | RootContent) {
    if (node.type === "listItem" && node.checked != null) {
      const offset = node.position?.start.offset;
      pattern.lastIndex = offset ?? 0;
      const match = offset === undefined ? null : pattern.exec(text);
      if (match) {
        const pos = pattern.lastIndex - 2;
        markers.push({ pos, order: match[1], checked: text[pos] === "X" ? "X" : "x" });
      } else markers.push(undefined);
    }
    if ("children" in node) node.children.forEach(visit);
  }
  visit(tree);
  return markers;
}

// Keep offsets only while this editor changes checkbox characters alone.
// The original X/x spelling then survives repeated undo and redo.
export function createTaskSource() {
  let last: string | undefined;
  let markers: ReturnType<typeof taskMarkers>;
  function locate(ctx: Ctx, text: string) {
    if (last !== text) {
      markers = taskMarkers(ctx.get(remarkCtx).parse(text), text);
      last = text;
    }
    return markers;
  }

  // Rewriting a whole list can renumber steps or replace link references.
  // Reparse before accepting a precise, single-character edit.
  function preserve(ctx: Ctx, state: EditorState, tr: Transaction) {
    const [step] = tr.steps;
    if (tr.steps.length !== 1 || !(step instanceof AttrStep) || step.attr !== "checked" ||
        typeof step.value !== "boolean") return;
    const sources = markdownSourceKey.getState(state);
    if (!sources) return;
    const text = ctx.get(documentSerializerCtx)(state.doc, sources);
    let index = 0;
    state.doc.nodesBetween(0, step.pos, node => {
      if (node.type.name === "list_item" && node.attrs.checked != null) index++;
    });
    const marker = locate(ctx, text)[index];
    if (!marker) return;
    const { pos, checked } = marker;
    const updated = text.slice(0, pos) + (step.value ? checked : " ") + text.slice(pos + 1);
    const { doc, source } = ctx.get(sourceParserCtx)(updated);
    if (!source || !doc.eq(tr.doc)) return;
    last = updated;
    tr.setMeta(markdownSourceKey, { source });
  }

  // An ol only carries the start number. Supply explicit li values in the
  // editing view, without changing the document or its selection history.
  let displayed: EditorState["doc"] | undefined;
  let numbers: DecorationSet | null = null;
  function decorations(ctx: Ctx, state: EditorState) {
    if (displayed === state.doc) return numbers;
    const text = ctx.get(documentSerializerCtx)(state.doc, markdownSourceKey.getState(state));
    displayed = state.doc;
    numbers = null;
    if (!/\d[.)][ \t]+\[[ xX]\]/.test(text)) return null;
    const found = locate(ctx, text);
    const labels: Decoration[] = [];
    let index = 0;
    state.doc.descendants((node, pos) => {
      if (node.type.name !== "list_item" || node.attrs.checked == null) return;
      const value = found[index++]?.order;
      if (value !== undefined && node.attrs.listType === "ordered")
        labels.push(Decoration.node(pos, pos + node.nodeSize, { value }));
    });
    if (index === found.length) numbers = DecorationSet.create(state.doc, labels);
    return numbers;
  }
  return { preserve, decorations };
}
