import { importMessage } from "./messages";
import { tooLarge } from "./model";

export function tableWarning() {
  return importMessage("Merged cells keep their text in the top left. Nested tables become text within a cell.");
}

function span(cell: Element, name: "rowspan" | "colspan") {
  const value = cell.getAttribute(name)?.trim();
  if (!value || !/^\d+$/.test(value)) return 1;
  if (name === "rowspan" && Number(value) === 0) return Infinity;
  return Number(value) || 1;
}

// HTML and ENML use different DOM implementations. Capture positions during
// the existing bounded walk, without reading textContent from hidden subtrees.
export class MarkupTable {
  private rows: string[][] = [];
  private occupiedUntil: number[] = [];
  private column = 0;
  private width = 0;
  private header = true;
  private inHead = false;

  constructor(private budget: { remaining: number; simplified: boolean }) {}

  startRow(row: Element) {
    this.column = 0;
    this.inHead = row.parentElement?.localName.toLowerCase() === "thead";
    this.reserve(this.width, this.rows.length + 1);
    this.rows.push([]);
  }

  endGroup() {
    this.occupiedUntil = [];
  }

  // Charge the whole rectangle before expanding spans or padding short rows.
  private reserve(width: number, height: number) {
    this.budget.remaining -= width * height - this.width * this.rows.length;
    if (this.budget.remaining < 0) tooLarge();
    this.width = width;
  }

  cell(element: Element, text: string) {
    const index = this.rows.length - 1;
    if (index < 0) return false;
    if (index === 0 && !this.inHead && element.localName.toLowerCase() !== "th") this.header = false;
    while (this.occupiedUntil[this.column] > index) this.column++;
    const across = span(element, "colspan");
    const down = span(element, "rowspan");
    if (across > 1 || down > 1) this.budget.simplified = true;
    const end = this.column + across;
    this.reserve(Math.max(this.width, end), this.rows.length);
    this.rows[index][this.column] = text;
    for (; this.column < end; this.column++) {
      this.occupiedUntil[this.column] = Math.max(this.occupiedUntil[this.column] ?? 0, index + down);
    }
    return true;
  }

  finish(nested: boolean) {
    if (!this.width) return "";
    if (nested) {
      this.budget.simplified = true;
      const lines = this.rows.map(row => Array.from({ length: this.width }, (_, i) => row[i] ?? "").join(" · "));
      return "\n" + lines.join("\n") + "\n";
    }
    if (!this.header) this.rows.unshift([]);
    const lines = this.rows.map(row => {
      const cells = Array.from({ length: this.width }, (_, i) =>
        (row[i] ?? "").replaceAll("|", "\\|").replace(/\r?\n+/g, "<br>"));
      return "| " + cells.join(" | ") + " |";
    });
    lines.splice(1, 0, "|" + "---|".repeat(this.width));
    return "\n\n" + lines.join("\n") + "\n\n";
  }
}
