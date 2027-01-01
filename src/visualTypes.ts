export type Action = "heading" | "bold" | "italic" | "list" | "code" | "table" | "link";

export interface VisualOptions {
  label: string;
  unavailable: string;
  paste(html: string): string;
  changed(markdown: string): void;
  failed(): void;
}

export interface VisualEditor {
  update(disabled: boolean, label: string, untitledTask?: string): void;
  focus(): void;
  selected(): string;
  format(action: Action, url?: string, text?: string): void;
  destroy(): Promise<void>;
}
