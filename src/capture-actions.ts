import { t } from "@zicode/studio-sdk";
import { standaloneBuild } from "./standalone-build";
import { createWebCapture } from "./web-capture";

export type { CapturePreview } from "./web-capture";

async function requireDesktop(): Promise<never> {
  throw new Error(t("Requires Studio Desktop"));
}

export function createCaptureActions(options: Parameters<typeof createWebCapture>[0], isolated = false) {
  const { get, set, gateway, notify } = options;
  // Static builds can drop the complete desktop workflow. An isolated dev
  // session must also reject stale commands before leaving the current draft.
  if (standaloneBuild || isolated) return {
    async startCapture() { notify(t("Requires Studio Desktop")); },
    async loadSummaryModels() { return []; },
    capturePreviewUrl: requireDesktop,
    captureUrl: requireDesktop,
    summarizeText: requireDesktop,
    setSummaryModel() {},
    clearSummary() {},
    invalidateCaptureView() {},
  };
  return {
    ...createWebCapture(options),
    loadSummaryModels: async () => (await gateway.listModels?.(get().getSceneId()))?.models ?? [],
    async startCapture(destinationNotebookId?: string) {
      if (!(await get().canDeactivate())) return;
      const { selectedNotebookId, snapshot } = get();
      const notebookId = destinationNotebookId ?? selectedNotebookId ?? snapshot.notebooks[0]?.id;
      set({
        mode: notebookId ? "capture" : "new-notebook",
        selectedNotebookId: notebookId ?? null,
      });
    },
  };
}
