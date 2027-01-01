import { afterEach, expect, it, vi } from "vitest";
import { createNotesStore } from "../src/notesStore";
import { createGateway } from "./gateway";

const build = vi.hoisted(() => ({ standaloneBuild: false }));
vi.mock("../src/standalone-build", () => build);
afterEach(() => { build.standaloneBuild = false; });

it.each([true, false])("keeps Astro work in the desktop host (standalone build %s)", async standalone => {
  build.standaloneBuild = standalone;
  const invoke = vi.fn(async () => ({ noteCount: 1 }));
  const confirmPublish = vi.fn(() => true);
  const target = { sceneId: "programming", workspaceId: "synthetic-workflows" };
  const store = createNotesStore({
    gateway: createGateway(false), getTarget: () => target, isolated: standalone, invoke, confirmPublish,
  });
  try {
    await store.getState().load();
    const notebookId = store.getState().snapshot.notebooks[0].id;
    store.setState({ selectedNotebookId: notebookId });
    await store.getState().publishAstro();
    if (standalone) {
      expect(confirmPublish).not.toHaveBeenCalled();
      expect(invoke).not.toHaveBeenCalled();
      expect(store.getState().error?.message).toContain("Astro");
    } else {
      expect(confirmPublish).toHaveBeenCalledOnce();
      expect(invoke).toHaveBeenCalledWith("publish_notes_notebook", { workspaceId: target.workspaceId, notebookId });
    }
    expect(store.getState().workflowBusy).toBeNull();
  } finally {
    store.getState().destroy();
  }
});
