import { t } from "@zicode/studio-sdk";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createNotesStore } from "../src/notesStore";
import { createGateway } from "./gateway";

const sceneId = "programming", workspaceId = "notes-capture";
const url = "https://capture.example.invalid/guide";
const model = { sceneId, provider: "fixture", model: "example" };

beforeEach(() => { vi.stubGlobal("fetch", vi.fn()); });
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

async function open(isolated: boolean) {
  const memory = createGateway(false);
  const gateway = {
    ...memory,
    listModels: vi.fn(async () => ({ models: [] })),
    capturePreview: vi.fn(async () => ({ title: "Guide", markdown: "Local article", finalUrl: url, duplicate: false })),
    summarize: vi.fn(async () => ({ summary: "Local summary", model: model.model, charCount: 13 })),
    capture: vi.fn(async (_scene: string, _workspace: string, notebookId: string) =>
      memory.create(sceneId, workspaceId, notebookId, { title: "Guide", content: "Local article" })),
  };
  const notify = vi.fn();
  const store = createNotesStore({
    gateway, notify, isolated, getTarget: () => ({ sceneId, workspaceId }),
    draftRepository: { list: async () => ({ drafts: [], unreadable: 0 }), put: async () => {}, remove: async () => {} },
  });
  await store.getState().load();
  await store.getState().selectNote(store.getState().snapshot.notes[0]);
  const note = store.getState().selectedNote!;
  return { state: store.getState, notify, gateway, note };
}

it("rejects a stale capture request without leaving an isolated draft or forcing a save", async () => {
  const { state, note, notify, gateway } = await open(true);
  try {
    const save = vi.spyOn(gateway, "save");
    state().setDraft({ content: "Only in this draft" });
    const mode = state().mode;
    await state().startCapture();
    expect(state().mode).toBe(mode);
    expect(state().selectedNote?.id).toBe(note.id);
    expect(state().draftContent).toBe("Only in this draft");
    expect(state().dirty).toBe(true);
    expect(notify).toHaveBeenCalledWith(t("Requires Studio Desktop"));
    expect(save).not.toHaveBeenCalled();
  } finally { state().destroy(); }
});

it.each(["preview", "save", "summarize", "models"])("never calls even an available %s adapter in isolation", async kind => {
  const { state, note, gateway } = await open(true);
  try {
    const message = t("Requires Studio Desktop");
    if (kind === "models") expect(await state().loadSummaryModels()).toEqual([]);
    if (kind === "preview") await expect(state().capturePreviewUrl(url)).rejects.toThrow(message);
    if (kind === "save") await expect(state().captureUrl({ url, notebookId: note.notebookId, title: "Guide", tags: [] })).rejects.toThrow(message);
    if (kind === "summarize") {
      state().setSummaryModel(model);
      await expect(state().summarizeText("Local article")).rejects.toThrow(message);
    }
    state().clearSummary();
    state().invalidateCaptureView();
    expect(state().summaryModel).toBeNull();
    expect(state().selectedNote?.id).toBe(note.id);
    for (const call of [gateway.capturePreview, gateway.capture, gateway.summarize, gateway.listModels, fetch])
      expect(call).not.toHaveBeenCalled();
  } finally { state().destroy(); }
});

it("retains preview, summary and capture for the injected desktop adapter", async () => {
  const { state, note, gateway } = await open(false);
  try {
    await state().startCapture(note.notebookId);
    expect(state().mode).toBe("capture");
    await state().loadSummaryModels();
    expect(gateway.listModels).toHaveBeenCalledWith(sceneId);
    const preview = await state().capturePreviewUrl(url);
    expect(preview?.title).toBe("Guide");
    state().setSummaryModel(model);
    expect(await state().summarizeText(preview!.markdown)).toBe("Local summary");
    await state().captureUrl({ url, notebookId: note.notebookId, title: "Guide", tags: [] });
    expect(state().selectedNote?.title).toBe("Guide");
    for (const call of [gateway.capturePreview, gateway.summarize, gateway.capture]) expect(call).toHaveBeenCalledOnce();
    expect(fetch).not.toHaveBeenCalled();
  } finally { state().destroy(); }
});
