import { waitFor } from "@testing-library/react";
import { t } from "@zicode/studio-sdk";
import { afterEach, expect, it, vi } from "vitest";
import { setupNotesApp } from "../src";
import { createNotesStore, type ExternalNotesPreview } from "../src/notesStore";
import { createGateway } from "./gateway";

const fixture = new File(["On the trail"], "Hiking.txt");
const report: ExternalNotesPreview = {
  digest: "plan",
  preview: [{ id: "one", title: "Hiking", noteCount: 1, attachmentCount: 0, titleExists: false }],
  warnings: [],
};
const target = { sceneId: "programming", workspaceId: "notes-guard" };

function setup() {
  const gateway = createGateway(false);
  const read = vi.fn<NonNullable<typeof gateway.importExternal>>().mockResolvedValue(report);
  const writeText = vi.fn();
  vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
  const notify = vi.fn();
  const downloadFile = vi.fn();
  const chooseFile = vi.fn(async () => fixture);
  const workspace = { ...target };
  const options = { getTarget: () => workspace, gateway: { ...gateway, importExternal: read },
    isolated: true, notify, chooseFile, downloadFile };
  return { options, notify, chooseFile, read, downloadFile, writeText, workspace };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it.each([true, false])("protects a hidden editor while previewing a file (isolated %s)", async isolated => {
  const { options, downloadFile, writeText, read } = setup();
  const create = vi.spyOn(options.gateway, "create");
  const onUseInChat = vi.fn();
  const app = setupNotesApp({ ...options, isolated, onUseInChat })!;
  const nav = document.createElement("div"), content = document.createElement("div");
  const active = document.body.dataset.activePlugin;
  document.body.dataset.activePlugin = "com.zicode.notes";
  document.body.append(nav, content);
  const press = (key: string, shiftKey = false, isComposing = false) => {
    const event = new KeyboardEvent("keydown", { key, ctrlKey: true, shiftKey, isComposing, cancelable: true });
    document.dispatchEvent(event);
    return event.defaultPrevented;
  };
  try {
    app.renderNavigation(nav);
    app.renderContent(content);
    await waitFor(() => expect(nav.querySelector(".notes-tree-note")).toBeTruthy());
    (nav.querySelector(".notes-tree-note") as HTMLElement).click();
    await waitFor(() => expect(content.querySelector(".notes-editor")).toBeTruthy());
    await app.openAssociatedFile(fixture);
    await waitFor(() => expect(content.querySelector(".notes-review")).toBeTruthy());
    expect(press("c")).toBe(false);
    expect(press("c", true, true)).toBe(false);
    expect(press("s")).toBe(true);
    expect(press("e")).toBe(true);
    expect(press("n")).toBe(true);
    expect(press("d")).toBe(true);
    expect(press("c", true)).toBe(true);
    expect(press("d", true)).toBe(true);
    expect(press("t", true)).toBe(true);
    expect(press("Enter")).toBe(!isolated);
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(create).not.toHaveBeenCalled();
    expect(onUseInChat).not.toHaveBeenCalled();
    expect(writeText).not.toHaveBeenCalled();
    expect(downloadFile).not.toHaveBeenCalled();
    expect(read).toHaveBeenCalledTimes(1);
    expect(nav.querySelector(".notes-nav")?.hasAttribute("inert")).toBe(true);
    (content.querySelector(".notes-review-tools button:last-child") as HTMLButtonElement).click();
    await waitFor(() => expect(content.querySelector(".notes-preview")).toBeTruthy());
    expect(nav.querySelector(".notes-nav")?.hasAttribute("inert")).toBe(false);
    press("d", true);
    await waitFor(() => expect(downloadFile).toHaveBeenCalledTimes(1));
    press("c", true);
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(downloadFile.mock.calls[0][1]));
  } finally {
    app.destroy();
    if (active === undefined) delete document.body.dataset.activePlugin;
    else document.body.dataset.activePlugin = active;
    nav.remove();
    content.remove();
  }
});

async function selected() {
  const fixture = setup();
  const store = createNotesStore(fixture.options);
  await store.getState().load();
  await store.getState().selectNote(store.getState().snapshot.notes[0]);
  return { ...fixture, store };
}

it("rejects direct actions during review without clearing the error or saving the hidden note", async () => {
  const { store, writeText, downloadFile, chooseFile, read, options } = await selected();
  const save = vi.spyOn(options.gateway, "save");
  try {
    store.getState().setDraft({ content: "Local draft" });
    await store.getState().openAssociatedFile(fixture);
    const error = new Error("Review needs a refresh");
    store.setState({ error });
    const state = store.getState();
    await state.downloadNote();
    await state.copyNote();
    await state.importMarkdown();
    expect(store.getState().error).toBe(error);
    expect(save).not.toHaveBeenCalled();
    expect(writeText).not.toHaveBeenCalled();
    expect(downloadFile).not.toHaveBeenCalled();
    expect(chooseFile).not.toHaveBeenCalled();
    await state.refreshExternalImport();
    expect(read).toHaveBeenCalledTimes(2);
    expect(store.getState().error).toBeNull();
    state.cancelExternalImport();
    await state.downloadNote();
    expect(save).toHaveBeenCalledTimes(1);
    expect(downloadFile.mock.calls[0][1]).toContain("Local draft");
  } finally { store.getState().destroy(); }
});

it.each(["copyNote", "downloadNote"] as const)("abandons %s when the selection changes while saving", async operation => {
  const { store, writeText, downloadFile } = await selected();
  try {
    const original = store.getState().selectedNote!;
    let finish!: () => void;
    const pending = new Promise<void>(resolve => { finish = resolve; });
    store.setState({ saveEditor: () => pending });
    const action = store.getState()[operation]();
    expect(store.getState().transferBusy).toBe(true);
    store.setState({ selectedNote: { ...original, notebookId: "other" } });
    finish();
    await action;
    expect(writeText).not.toHaveBeenCalled();
    expect(downloadFile).not.toHaveBeenCalled();
    expect(store.getState().transferBusy).toBe(false);
  } finally { store.getState().destroy(); }
});

it("drops a pending download when the target changes even if both workspaces use the same IDs", async () => {
  const { store, workspace, downloadFile } = await selected();
  try {
    let finish!: () => void;
    const pending = new Promise<void>(resolve => { finish = resolve; });
    store.setState({ saveEditor: () => pending });
    const download = store.getState().downloadNote();
    workspace.workspaceId = "next-workspace";
    await store.getState().setTarget();
    finish();
    await download;
    expect(downloadFile).not.toHaveBeenCalled();
    expect(store.getState().transferBusy).toBe(false);
  } finally { store.getState().destroy(); }
});

it("reports a denied clipboard request once, keeps the editor, and permits a successful retry", async () => {
  const { store, writeText, notify, downloadFile } = await selected();
  const content = store.getState().draftContent;
  try {
    writeText.mockRejectedValueOnce(new DOMException("fixture details", "NotAllowedError"));
    await store.getState().copyNote();
    expect(notify).not.toHaveBeenCalled();
    expect(store.getState().error?.message).toBe(t("Could not copy Markdown. Check clipboard access and try again."));
    expect(store.getState().transferBusy).toBe(false);
    expect(store.getState().draftContent).toBe(content);
    await store.getState().copyNote();
    expect(writeText).toHaveBeenCalledTimes(2);
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining(content));
    expect(notify).toHaveBeenCalledExactlyOnceWith(t("Copied"));
    expect(store.getState().error).toBeNull();
    expect(downloadFile).not.toHaveBeenCalled();
  } finally { store.getState().destroy(); }
});

it.each(["success", "rejection"])("ignores late clipboard %s after selection changes", async result => {
  const { store, writeText, notify, downloadFile } = await selected();
  let finish!: () => void;
  const pending = new Promise<void>((resolve, reject) => {
    finish = () => result === "success" ? resolve() : reject(new Error("late rejection"));
  });
  writeText.mockReturnValue(pending);
  try {
    const action = store.getState().copyNote();
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(notify).not.toHaveBeenCalled();
    await store.getState().copyNote();
    await store.getState().downloadNote();
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(downloadFile).not.toHaveBeenCalled();
    const next = { ...store.getState().selectedNote!, id: "next" };
    const error = new Error("Other note");
    store.setState({ selectedNote: next, error });
    finish();
    await action;
    expect(store.getState().error).toBe(error);
    expect(store.getState().transferBusy).toBe(false);
    expect(notify).not.toHaveBeenCalled();
  } finally { store.getState().destroy(); }
});

it("does not silently save or transfer a whitespace-only draft", async () => {
  const { store, writeText, downloadFile, options, notify } = await selected();
  const save = vi.spyOn(options.gateway, "save");
  try {
    store.getState().setDraft({ content: " \n\t\u3000" });
    await store.getState().copyNote();
    await store.getState().downloadNote();
    expect(writeText).not.toHaveBeenCalled();
    expect(downloadFile).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
    expect(store.getState().dirty).toBe(true);
  } finally { store.getState().destroy(); }
});
