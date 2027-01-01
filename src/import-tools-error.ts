import { t } from "@zicode/studio-sdk";

// Reloading automatically would discard the standalone in-memory library.
export const importToolsUnavailable =
  "Could not load the import tools. Select the file or folder again. Before reloading, save your changes and export any in-memory notes.";

export function importFailure(): never {
  throw new Error(t(importToolsUnavailable));
}
