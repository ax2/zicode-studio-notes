import { serializerCtx } from "@milkdown/kit/core";
import type { Ctx } from "@milkdown/kit/ctx";
import type { Transaction } from "@milkdown/kit/prose/state";
import { AddMarkStep, RemoveMarkStep, ReplaceStep } from "@milkdown/kit/prose/transform";
import type { Root, RootContent } from "mdast";

export const hasSteps = /\d[.)][ \t]+/;

interface StepLabel {
  from: number;
  digits: string;
  display: string;
}

// Walk a parent before its children, in the same order as ProseMirror.
// Authors commonly use 1. on every line to request automatic numbering.
export function stepLabels(tree: Root, text: string) {
  const labels: StepLabel[] = [];
  const pattern = /(\d{1,9})[.)]/y;
  function visit(node: Root | RootContent) {
    if (node.type === "list" && node.ordered) {
      const steps = node.children.map(item => {
        const from = item.position?.start.offset;
        if (from === undefined) return undefined;
        pattern.lastIndex = from;
        const match = pattern.exec(text);
        return match ? { from, digits: match[1] } : undefined;
      });
      const auto = steps.every(item => item?.digits === "1");
      node.children.forEach((item, i) => {
        const step = steps[i];
        if (step) labels.push({ ...step, display: auto ? String(i + 1) : step.digits });
        visit(item);
      });
    } else if ("children" in node) node.children.forEach(visit);
  }
  visit(tree);
  return labels;
}

// Only positions inside the same text block can be trusted. Splitting,
// moving, inserting or deleting rows belongs to the editor's list handling.
export function inlineEdit(tr: Transaction) {
  return tr.steps.length > 0 && tr.steps.every((step, i) => {
    if (step instanceof AddMarkStep || step instanceof RemoveMarkStep) return true;
    if (!(step instanceof ReplaceStep) || step.slice.openStart || step.slice.openEnd) return false;
    const doc = tr.docs[i], start = doc.resolve(step.from);
    return start.parent.inlineContent && start.sameParent(doc.resolve(step.to)) &&
      step.slice.content.content.every(node => node.isInline);
  });
}

// A list is one source block to Milkdown. Limit an edit to one paragraph
// when possible so siblings keep their indentation, references and tasks.
// The caller reparses the entire candidate before it can replace the source.
export function editParagraph(ctx: Ctx, tr: Transaction, tree: Root, text: string) {
  const at = tr.before.content.findDiffStart(tr.doc.content);
  if (at == null) return;
  const paragraph = tr.doc.resolve(at).parent;
  if (paragraph.type.name !== "paragraph") return;
  let index = 0;
  tr.doc.nodesBetween(0, at, node => {
    if (node.type.name === "paragraph") index++;
  });
  function locate(node: Root | RootContent): boolean {
    if (node.type === "paragraph" && --index === 0) {
      position = node.position;
      return true;
    }
    return "children" in node && node.children.some(locate);
  }
  let position: Root["position"];
  locate(tree);
  const from = position?.start.offset, to = position?.end.offset;
  if (from === undefined || to === undefined) return;
  const serialize = ctx.get(serializerCtx);
  const old = tr.before.resolve(at).parent;
  const previous = serialize(tr.doc.type.create(null, old)).replace(/\n$/, "");
  const updated = serialize(tr.doc.type.create(null, paragraph)).replace(/\n$/, "");
  // Appending a word should not turn references into inline links or
  // discard the indentation of continuation lines.
  let body = updated;
  if (previous && updated.startsWith(previous)) body = text.slice(from, to) + updated.slice(previous.length);
  else if (updated.includes("\n")) return;
  return text.slice(0, from) + body + text.slice(to);
}

export function restoreNumbers(text: string, before: StepLabel[], after: StepLabel[]) {
  if (before.length !== after.length) return;
  const parts: string[] = [];
  let offset = 0;
  for (const [i, step] of after.entries()) {
    const { digits } = before[i];
    if (step.digits === digits) continue;
    parts.push(text.slice(offset, step.from), digits);
    offset = step.from + step.digits.length;
  }
  if (!offset) return;
  parts.push(text.slice(offset));
  return parts.join("");
}
