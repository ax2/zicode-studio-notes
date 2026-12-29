import { t } from "@zicode/studio-sdk";
import { notebookDestinationLabels } from "./notebook-destinations";
import { DEFAULT_NOTEBOOK_ICON, type Notebook } from "./notesLogic";

export function NoteMoveDestinations({ notebooks, fromNotebookId, onMove }: {
  notebooks: readonly Notebook[];
  fromNotebookId?: string;
  onMove(id: string): void;
}) {
  if (fromNotebookId && notebooks.every(book => book.id === fromNotebookId)) {
    return <p className="notes-nav-message">{t("No other notebooks")}</p>;
  }
  // Number the complete list first so the same path identifies the same book in both menus.
  const labels = notebookDestinationLabels(notebooks);
  return notebooks.map((book, index) => book.id === fromNotebookId ? null : (
    <button
      key={book.id}
      type="button"
      className={fromNotebookId ? "notes-move-popover-item" : "notes-batch-move-item"}
      title={labels[index]}
      onClick={() => onMove(book.id)}
    >
      <span className="notes-nav-item-icon" aria-hidden="true">{book.icon || DEFAULT_NOTEBOOK_ICON}</span>
      <span className="notes-move-path" translate="no">{labels[index]}</span>
    </button>
  ));
}
