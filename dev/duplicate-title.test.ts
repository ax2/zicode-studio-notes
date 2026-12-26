import { t } from "@zicode/studio-sdk";
import { fireEvent, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { setupNotesApp } from "../src";
import { createNotesStore } from "../src/notesStore";
import { createGateway } from "./gateway";

const suffix = " (" + t("Duplicate") + ")";
const room = 200 - [...suffix].length;

async function setup(title: string) {
  const gateway = createGateway(false);
  const target = { sceneId: "programming", workspaceId: "copy" };
  const notify = vi.fn();
  const store = createNotesStore({ gateway, getTarget: () => target, notify, isolated: true });
  const read = store.getState;
  await read().load();
  await read().newNote();
  read().setDraft({ title, content: "# 日程\n\n- 早晨散步。🌱\n", tags: ["one,two", "#出行"], icon: "🌅" });
  await read().saveEditor(true);
  const original = read().selectedNote!;
  expect(original.title).toBe(title);
  notify.mockClear();
  const get = async (id: string) => (await gateway.get(target.sceneId, target.workspaceId, original.notebookId, id)).note;
  return { gateway, read, notify, original, get };
}

const nearEdge = "沿".repeat(room - 2);
it.each([
  ["山里", "山里"],
  ["🌻".repeat(room), "🌻".repeat(room)],
  ["花".repeat(200), "花".repeat(room - 1) + "…"],
  ["🌻".repeat(200), "🌻".repeat(room - 1) + "…"],
  [nearEdge + "e\u0301山", nearEdge + "…"],
  [nearEdge + "🇨🇳一", nearEdge + "…"],
  [nearEdge + "👨‍👩‍👧‍👦", nearEdge + "…"],
  ["🌻".repeat(room - 5) + "👩🏽‍💻一二", "🌻".repeat(room - 5) + "👩🏽‍💻…"],
])("duplicates a full title at whole grapheme boundaries (case %#)", async (title, prefix) => {
  const { read, notify, original, get } = await setup(title);
  try {
    await read().duplicateNote();
    expect(read().error).toBeNull();
    const copy = read().selectedNote!;
    expect(copy.id).not.toBe(original.id);
    expect(await get(copy.id)).toMatchObject({
      title: prefix + suffix, notebookId: original.notebookId,
      content: original.content, tags: original.tags, icon: original.icon,
    });
    expect(notify).toHaveBeenCalledWith(t("Note duplicated"));
    await read().duplicateNote();
    expect(read().error).toBeNull();
    const next = read().selectedNote!;
    expect(new Set([original.id, copy.id, next.id]).size).toBe(3);
    expect([...next.title].length).toBeLessThanOrEqual(200);
    expect(next.title.endsWith(suffix)).toBe(true);
    expect(next.content).toBe(original.content);
    expect(await get(copy.id)).toEqual(copy);
    expect(await get(original.id)).toEqual(original);
  } finally { read().destroy(); }
});

it("does not report success or change the source on a failed duplicate", async () => {
  const { gateway, read, notify, original, get } = await setup("林".repeat(200));
  try {
    vi.spyOn(gateway, "create").mockRejectedValueOnce(new Error("Copy unavailable"));
    await read().duplicateNote();
    expect(read().error?.message).toBe("Copy unavailable");
    expect(notify).not.toHaveBeenCalledWith(t("Note duplicated"));
    expect(read().selectedNote).toEqual(original);
    expect(await get(original.id)).toEqual(original);
  } finally { read().destroy(); }
});

it("keeps the current editor and its explanation if the source changes during duplication", async () => {
  const { gateway, read, notify, original, get } = await setup("海边".repeat(100));
  const create = gateway.create.bind(gateway);
  try {
    vi.spyOn(gateway, "create").mockImplementationOnce(async (...args) => {
      read().setDraft({ content: "复制期间的修改" });
      return create(...args);
    });
    await read().duplicateNote();
    expect(read().selectedNote?.id).toBe(original.id);
    expect(read().draftContent).toBe("复制期间的修改");
    expect(read().dirty).toBe(true);
    expect(await get(original.id)).toEqual(original);
    expect(notify).toHaveBeenCalledExactlyOnceWith(t(
      "The new note was saved. Your current editor was kept; open the new note from the list.",
    ));
  } finally { read().destroy(); }
});

it("removes the preceding success when an immediate second shortcut fails", async () => {
  const gateway = createGateway(false);
  const target = { sceneId: "programming", workspaceId: "duplicate-notice" };
  let notice = "";
  const app = setupNotesApp({
    gateway, isolated: true, getTarget: () => target,
    draftRepository: {
      list: async () => ({ drafts: [], unreadable: 0 }),
      put: async () => {}, remove: async () => {},
    },
    notify: message => { notice = message; }, clearNotice: () => { notice = ""; },
  })!;
  const active = document.body.dataset.activePlugin;
  document.body.dataset.activePlugin = "com.zicode.notes";
  const mount = document.createElement("div");
  document.body.append(mount);
  try {
    app.renderContent(mount);
    await waitFor(() => expect(mount.querySelector(".notes-editor, .notes-empty-library, .notes-state-panel")).toBeTruthy());
    await app.newNote();
    await waitFor(() => expect(mount.querySelector(".notes-content-input")).toBeTruthy());
    const body = mount.querySelector<HTMLTextAreaElement>(".notes-content-input")!;
    fireEvent.change(body, { target: { value: "仅复制一份" } });
    fireEvent.keyDown(body, { key: "d", ctrlKey: true });
    await waitFor(() => expect(notice).toBe(t("Note duplicated")));
    vi.spyOn(gateway, "create").mockRejectedValueOnce(new Error("Copy unavailable"));
    fireEvent.keyDown(mount, { key: "d", ctrlKey: true });
    await waitFor(() => expect(mount.querySelector('.notes-error-banner[role="alert"]')?.textContent).toContain("Copy unavailable"));
    expect(notice).toBe("");
  } finally {
    app.destroy();
    mount.remove();
    if (active === undefined) delete document.body.dataset.activePlugin;
    else document.body.dataset.activePlugin = active;
  }
});
