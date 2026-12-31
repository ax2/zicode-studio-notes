import { documentSerializerCtx, markdownSourceKey, remarkCtx, sourceParserCtx } from "@milkdown/kit/core";
import type { Ctx } from "@milkdown/kit/ctx";
import type { Node } from "@milkdown/kit/prose/model";
import type { EditorState, Transaction } from "@milkdown/kit/prose/state";
import { Decoration, DecorationSet } from "@milkdown/kit/prose/view";
import { AttrStep } from "@milkdown/kit/prose/transform";
import type { Root, RootContent } from "mdast";
import { editParagraph, hasSteps, inlineEdit, restoreNumbers, stepLabels } from "./ordered-steps";

// Count parsed tasks in document order, including quotes and nested lists
// but not code examples. Keep a slot even for an unrecognized marker.
function taskMarkers(tree: Root, text: string) {
  const pattern = /(?:[-*+]|\d{1,9}[.)])[ \t]+\[[ xX]\]/y;
  const markers: Array<{ pos: number; checked: string } | undefined> = [];
  function visit(node: Root | RootContent) {
    if (node.type === "listItem" && node.checked != null) {
      const offset = node.position?.start.offset;
      pattern.lastIndex = offset ?? 0;
      const match = offset === undefined ? null : pattern.exec(text);
      if (match) {
        const pos = pattern.lastIndex - 2;
        markers.push({ pos, checked: text[pos] === "X" ? "X" : "x" });
      } else markers.push(undefined);
    }
    if ("children" in node) node.children.forEach(visit);
  }
  visit(tree);
  return markers;
}

// Milkdown assigns heading IDs on mount. Markdown only stores their
// levels and content. Ignore just that generated attribute when checking
// that a candidate reproduces the edited document, including all marks.
function sameContent(parsed: Node, edited: Node): boolean {
  if (parsed.isLeaf || parsed === edited) return parsed.eq(edited);
  if (parsed.type !== edited.type || parsed.childCount !== edited.childCount) return false;
  const attrs = parsed.type.name === "heading" && !parsed.attrs.id
    ? { ...parsed.attrs, id: edited.attrs.id } : parsed.attrs;
  return edited.hasMarkup(parsed.type, attrs, parsed.marks) &&
    parsed.content.content.every((child, index) => sameContent(child, edited.child(index)));
}

function keepSource(ctx: Ctx, tr: Transaction, text: string, serialize?: () => string) {
  const parse = ctx.get(sourceParserCtx);
  const { doc, source } = parse(text);
  if (!source) return false;
  if (!sameContent(doc, tr.doc)) {
    // While typing, Markdown trims trailing spaces and moves them outside
    // emphasis. Only accept a difference that the editor's own Markdown
    // reproduces on a fresh parse. Checkbox toggles require an exact match.
    if (!serialize || !doc.eq(parse(serialize()).doc)) return false;
  }
  tr.setMeta(markdownSourceKey, { source: { ...source, doc: tr.doc } });
  return true;
}

// Keep offsets only while this editor changes checkbox characters alone.
// The original X/x spelling then survives repeated undo and redo.
export function createTaskSource() {
  let last: string | undefined;
  let tree: Root;
  let markers: ReturnType<typeof taskMarkers>;
  let steps: ReturnType<typeof stepLabels>;
  function locate(ctx: Ctx, text: string) {
    if (last !== text) {
      tree = ctx.get(remarkCtx).parse(text);
      markers = taskMarkers(tree, text);
      steps = stepLabels(tree, text);
      last = text;
    }
    return { markers, steps, tree };
  }

  // Rewriting a whole list can renumber steps or replace link references.
  // Reparse a candidate before adopting it as the new source.
  function preserve(ctx: Ctx, state: EditorState, tr: Transaction) {
    const [step] = tr.steps;
    const toggle = tr.steps.length === 1 && step instanceof AttrStep &&
      step.attr === "checked" && typeof step.value === "boolean";
    if (!toggle && !inlineEdit(tr)) return;
    const sources = markdownSourceKey.getState(state);
    if (!sources) return;
    const text = ctx.get(documentSerializerCtx)(state.doc, sources);
    if (!toggle) {
      if (!hasSteps.test(text)) return;
      const { steps: before, tree } = locate(ctx, text);
      if (!before.length) return;
      const serialize = () => ctx.get(documentSerializerCtx)(tr.doc, sources);
      const updated = editParagraph(ctx, tr, tree, text);
      if (updated !== undefined && keepSource(ctx, tr, updated, serialize)) return;
      const written = serialize();
      const after = stepLabels(ctx.get(remarkCtx).parse(written), written);
      const restored = restoreNumbers(written, before, after);
      if (restored !== undefined) keepSource(ctx, tr, restored, serialize);
      return;
    }
    let index = 0;
    state.doc.nodesBetween(0, step.pos, node => {
      if (node.type.name === "list_item" && node.attrs.checked != null) index++;
    });
    const marker = locate(ctx, text).markers[index];
    if (!marker) return;
    const { pos, checked } = marker;
    const updated = text.slice(0, pos) + (step.value ? checked : " ") + text.slice(pos + 1);
    if (keepSource(ctx, tr, updated)) last = updated;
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
    if (!hasSteps.test(text)) return null;
    const found = locate(ctx, text).steps;
    const labels: Decoration[] = [];
    let index = 0;
    state.doc.descendants((node, pos, parent) => {
      if (node.type.name !== "list_item" || parent?.type.name !== "ordered_list") return;
      const value = found[index++]?.display;
      if (value !== undefined)
        labels.push(Decoration.node(pos, pos + node.nodeSize, value.length > 3
          ? { value, class: "notes-wide-step" } : { value }));
    });
    if (index === found.length) numbers = DecorationSet.create(state.doc, labels);
    return numbers;
  }
  return { preserve, decorations };
}
