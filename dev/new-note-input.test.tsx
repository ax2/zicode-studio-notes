import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { t } from "@zicode/studio-sdk";
import { NotesContent, NotesNav } from "../src/NotesApp";
import type { NoteDraft } from "../src/draft-repository";
import { createNotesStore } from "../src/notesStore";
import { createGateway } from "./gateway";

afterEach(cleanup);

function paused() {
  let resume!: () => void;
  const done = new Promise<void>(resolve => { resume = resolve; });
  return { done, resume };
}

async function setup(fail = false, workspaceId = "quick-new") {
  const gate = paused();
  const target = { sceneId: "programming", workspaceId };
  const gateway = createGateway(false);
  const create = vi.fn<typeof gateway.create>(async (...args) => {
    await gate.done;
    if (fail) throw new Error("Unavailable");
    return gateway.create(...args);
  });
  const records = new Map<string, NoteDraft>();
  const repository = {
    list: async () => ({ drafts: [...records.values()], unreadable: 0 }),
    put: async (draft: NoteDraft) => { records.set(draft.id, structuredClone(draft)); },
    remove: async (id: string) => { records.delete(id); },
  };
  const save = vi.spyOn(gateway, "save");
  const store = createNotesStore({
    isolated: true, getTarget: () => target, draftRepository: repository,
    gateway: { ...gateway, create },
  });
  await store.getState().load();
  await store.getState().selectNote(store.getState().snapshot.notes[0]);
  store.getState().setPreview(false);
  const original = store.getState().selectedNote!;
  const { container } = render(<><NotesNav store={store} /><NotesContent store={store} /></>);
  const field = () => container.querySelector<HTMLInputElement>(".notes-title-input")!;
  const body = () => container.querySelector<HTMLTextAreaElement>(".notes-content-input")!;
  const read = () => gateway.get(target.sceneId, "quick-new", original.notebookId, original.id);
  let operation: Promise<void>;
  const begin = () => {
    act(() => { operation = store.getState().newNote(); });
    expect(field()).toBe(document.activeElement);
    expect(body().value).toBe("");
  };
  const finish = () => act(async () => { gate.resume(); await operation; });
  return { target, store, create, save, original, read, records, field, body, container, begin, finish, gate, repository };
}

it("edits and saves a long quick note retained after an offline failure", async () => {
  const f = await setup();
  const original = "文".repeat(45000);
  f.create.mockRejectedValueOnce(new Error("offline"));
  try {
    f.begin();
    fireEvent.change(f.body(), { target: { value: original } });
    await f.finish();
    await act(() => f.store.getState().pendingNote!.goBack());
    const editor = f.container.querySelector(".notes-incoming-draft")!;
    const title = editor.querySelector("input")!;
    const body = editor.querySelector("textarea")!;
    const book = editor.querySelector("select")!;
    fireEvent.change(book, { target: { value: f.original.notebookId } });
    fireEvent.change(title, { target: { value: "离线长文" } });
    expect(title.value).toBe("离线长文");
    fireEvent.change(body, { target: { value: original + "补记" } });
    await act(() => f.store.getState().refreshDrafts());
    const [draft] = [...f.records.values()];
    expect(draft.content === original + "补记").toBe(true);
    expect(book.value).toBe(f.original.notebookId);
    await act(() => f.store.getState().saveIncomingDraft(draft.id, book.value));
    expect(f.create).toHaveBeenCalledTimes(2);
    expect(f.store.getState().selectedNote?.content === original + "补记").toBe(true);
    expect(f.records.size).toBe(0);
    expect((await f.read()).note).toEqual(f.original);
  } finally { f.gate.resume(); f.store.getState().destroy(); }
});

it("routes early title and body edits to one new ID and restores the selection", async () => {
  const f = await setup();
  try {
    f.body().focus();
    f.begin();
    fireEvent.change(f.field(), { target: { value: "新标题" } });
    expect(fireEvent.keyDown(f.field(), { key: "Enter" })).toBe(false);
    expect(document.activeElement).toBe(f.body());
    fireEvent.change(f.body(), { target: { value: "在途输入" } });
    f.body().setSelectionRange(1, 3);
    fireEvent.select(f.body());
    await act(() => f.store.getState().newNote());
    await act(() => f.store.getState().duplicateNote());
    expect(f.container.querySelector(".notes-nav")!.hasAttribute("inert")).toBe(true);
    expect(f.create).toHaveBeenCalledOnce();
    expect(f.save).not.toHaveBeenCalled();
    await f.finish();
    expect(f.store.getState().selectedNote?.id).not.toBe(f.original.id);
    expect(f.field().value).toBe("新标题");
    expect(f.body().value).toBe("在途输入");
    expect(document.activeElement).toBe(f.body());
    expect([f.body().selectionStart, f.body().selectionEnd]).toEqual([1, 3]);
    await act(() => f.store.getState().saveEditor());
    expect(f.store.getState().selectedNote).toMatchObject({ title: "新标题", content: "在途输入" });
    expect((await f.read()).note).toEqual(f.original);
  } finally { f.gate.resume(); f.store.getState().destroy(); }
});

it("finishes the previous save first and keeps composition in the pending field", async () => {
  const f = await setup();
  try {
    const saveGate = paused();
    const { original } = f;
    f.save.mockImplementationOnce(async (_scene, _workspace, note) => {
      await saveGate.done;
      return { note: { ...note, version: "saved-before-create" } };
    });
    fireEvent.change(f.body(), { target: { value: "保留以前的修改" } });
    f.begin();
    const input = f.field();
    fireEvent.compositionStart(input);
    fireEvent.change(input, { target: { value: "xia" } });
    expect(f.create).not.toHaveBeenCalled();
    await act(async () => { saveGate.resume(); });
    await f.finish();
    expect(f.field()).toBe(input);
    expect(f.save).toHaveBeenCalledWith("programming", "quick-new",
      expect.objectContaining({ id: original.id, content: "保留以前的修改" }));
    fireEvent.change(input, { target: { value: "夏天" } });
    fireEvent.compositionEnd(input);
    await waitFor(() => expect(f.store.getState().selectedNote?.id).not.toBe(original.id));
    expect(f.field().value).toBe("夏天");
    expect(document.activeElement).toBe(f.field());
    expect(f.field().selectionStart).toBe(2);
    expect(fireEvent.keyDown(f.field(), { key: "Enter" })).toBe(false);
    expect(document.activeElement).toBe(f.body());
    expect(f.body().value).toBe("");
    expect(f.save).toHaveBeenCalledOnce();
  } finally { f.gate.resume(); f.store.getState().destroy(); }
});

it("retains typed input separately when creation fails", async () => {
  const f = await setup(true);
  try {
    f.begin();
    fireEvent.change(f.field(), { target: { value: "新标题" } });
    fireEvent.change(f.body(), { target: { value: "不能丢失" } });
    await f.finish();
    expect(f.body().value).toBe("不能丢失");
    expect(f.container.querySelector('.notes-editor [role="alert"]')?.textContent).toContain("Unavailable");
    const back = [...f.container.querySelectorAll("button")].find(b => b.textContent === t("Keep draft and go back"));
    expect(back).toBeTruthy();
    fireEvent.click(back!);
    await waitFor(() => expect(f.store.getState().recoveryDrafts).toContainEqual(expect.objectContaining({
      title: "新标题", content: "不能丢失", incoming: true,
    })));
    expect(f.body().value).toBe(f.original.content);
    expect(f.save).not.toHaveBeenCalled();
    expect((await f.read()).note).toEqual(f.original);
  } finally { f.gate.resume(); f.store.getState().destroy(); }
});

it("keeps both drafts separate when saving the old editor fails before creation", async () => {
  const f = await setup();
  try {
    f.save.mockRejectedValueOnce(new Error("Previous save failed"));
    fireEvent.change(f.body(), { target: { value: "上一条的草稿" } });
    f.begin();
    fireEvent.change(f.field(), { target: { value: "另一篇草稿" } });
    await f.finish();
    expect(f.create).not.toHaveBeenCalled();
    expect(f.store.getState()).toMatchObject({
      selectedNote: f.original, draftContent: "上一条的草稿", dirty: true,
      pendingNote: { title: "另一篇草稿" },
    });
    await act(async () => {
      await f.store.getState().pendingNote!.goBack();
      await f.store.getState().refreshDrafts();
    });
    expect(f.store.getState().recoveryDrafts).toContainEqual(expect.objectContaining({
      incoming: true, title: "另一篇草稿", content: "",
    }));
    expect(f.body().value).toBe("上一条的草稿");
    expect(f.store.getState().error?.message).toBe("Previous save failed");
    expect((await f.read()).note).toEqual(f.original);
  } finally { f.gate.resume(); f.store.getState().destroy(); }
});

it("saves only the created identity on an early save request and preserves a failed save", async () => {
  const f = await setup();
  try {
    f.save.mockRejectedValueOnce(new Error("Save did not finish"));
    f.begin();
    fireEvent.change(f.field(), { target: { value: "新内容" } });
    f.store.getState().pendingNote!.requestSave();
    await f.finish();
    const current = f.store.getState();
    expect(f.save).toHaveBeenCalledOnce();
    expect(f.save.mock.calls[0][2].id).toBe(current.selectedNote?.id);
    expect(f.save.mock.calls[0][2].id).not.toBe(f.original.id);
    expect(current.error?.message).toBe("Save did not finish");
    expect(current.dirty).toBe(true);
    expect(f.field().value).toBe("新内容");
    expect((await f.read()).note).toEqual(f.original);
  } finally { f.gate.resume(); f.store.getState().destroy(); }
});

it("refocuses a just-created, untouched blank instead of creating more blanks", async () => {
  const f = await setup();
  try {
    f.begin();
    await f.finish();
    const blank = f.store.getState().selectedNote;
    f.body().focus();
    await act(() => f.store.getState().newNote());
    expect(f.create).toHaveBeenCalledOnce();
    expect(f.store.getState().selectedNote).toBe(blank);
    expect(document.activeElement).toBe(f.field());
    fireEvent.change(f.field(), { target: { value: "第一篇" } });
    await act(() => f.store.getState().newNote());
    expect(f.create).toHaveBeenCalledTimes(2);
    expect(f.store.getState().selectedNote?.id).not.toBe(blank?.id);
  } finally { f.gate.resume(); f.store.getState().destroy(); }
});

it("does not discard failed input when a host provides no draft workspace", async () => {
  const f = await setup(true, "");
  try {
    f.begin();
    fireEvent.change(f.field(), { target: { value: "仍需取回" } });
    await f.finish();
    await act(() => f.store.getState().pendingNote!.goBack());
    expect(f.field().value).toBe("仍需取回");
    expect(f.records.size).toBe(0);
    expect(f.container.textContent).toContain(t("No workspace for local drafts. Copy your text before clearing both fields to go back."));
    fireEvent.change(f.field(), { target: { value: "" } });
    await act(() => f.store.getState().pendingNote!.goBack());
    expect(f.store.getState().pendingNote).toBeNull();
    expect(f.store.getState().selectedNote?.id).toBe(f.original.id);
  } finally { f.gate.resume(); f.store.getState().destroy(); }
});

it("keeps pending text scoped to the original workspace after switching", async () => {
  const f = await setup();
  try {
    f.begin();
    fireEvent.change(f.field(), { target: { value: "只属于原工作区" } });
    await waitFor(() => expect(f.create).toHaveBeenCalledOnce());
    f.target.workspaceId = "another";
    await act(() => f.store.getState().setTarget());
    await f.finish();
    expect(f.container.textContent).not.toContain("只属于原工作区");
    expect(f.store.getState().selectedNote).toBeNull();
    expect(f.store.getState().recoveryDrafts).toEqual([]);
    expect(f.save).not.toHaveBeenCalled();
    await waitFor(() => expect([...f.records.values()]).toContainEqual(expect.objectContaining({
      title: "只属于原工作区", incoming: true, scope: JSON.stringify(["programming", "quick-new"]),
    })));
  } finally { f.gate.resume(); f.store.getState().destroy(); }
});

it.each(["same note", "hidden note", "wrong book", "blank id", "unexpected body"] as const)(
  "does not send early typing to an unverified creation result: %s", async reason => {
    const f = await setup();
    try {
      const blank = { ...f.original, id: "new-id", title: t("Untitled note"), content: "", tags: [] };
      if (reason === "same note") blank.id = f.original.id;
      if (reason === "hidden note") {
        const snapshot = f.store.getState().snapshot;
        act(() => f.store.setState({ snapshot: { ...snapshot, linkTargets: [...snapshot.notes, blank] } }));
      }
      if (reason === "wrong book") blank.notebookId = "other";
      if (reason === "blank id") blank.id = " ";
      if (reason === "unexpected body") blank.content = "Unrelated private body";
      f.create.mockImplementationOnce(async () => {
        await f.gate.done;
        return { note: blank };
      });
      f.begin();
      fireEvent.change(f.field(), { target: { value: "离线标题" } });
      fireEvent.change(f.body(), { target: { value: "未保存正文" } });
      f.store.getState().pendingNote!.requestSave();
      await f.finish();
      expect(f.save).not.toHaveBeenCalled();
      expect(f.store.getState().selectedNote).toEqual(f.original);
      expect(f.store.getState().pendingNote?.failure).toBeTruthy();
      expect(f.container.textContent).not.toContain("Unrelated private body");
      await act(async () => { await f.store.getState().pendingNote!.goBack(); });
      expect([...f.records.values()]).toMatchObject([{ title: "离线标题", content: "未保存正文", incoming: true }]);
      expect((await f.read()).note).toEqual(f.original);
    } finally { f.gate.resume(); f.store.getState().destroy(); }
  },
);

it("keeps a failed creation open until the draft is stored and allows a corrected retry", async () => {
  const f = await setup(true);
  const writing = paused();
  const put = vi.spyOn(f.repository, "put").mockImplementationOnce(async () => {
    await writing.done;
    throw new Error("Storage unavailable");
  });
  try {
    f.begin();
    fireEvent.change(f.body(), { target: { value: "不能丢失" } });
    await f.finish();
    const back = f.store.getState().pendingNote!.goBack;
    act(() => { void back(); void back(); });
    await waitFor(() => expect(put).toHaveBeenCalledOnce());
    expect(f.body().value).toBe("不能丢失");
    expect(f.body().readOnly).toBe(true);
    await act(async () => { writing.resume(); });
    await waitFor(() => expect(f.body().readOnly).toBe(false));
    expect(f.body().value).toBe("不能丢失");
    expect(f.records.size).toBe(0);
    fireEvent.change(f.body(), { target: { value: "继续修改" } });
    await act(async () => { await back(); });
    expect(f.store.getState().pendingNote).toBeNull();
    expect([...f.records.values()]).toMatchObject([{ content: "继续修改", incoming: true }]);
    expect(f.body().value).toBe(f.original.content);
    expect(f.save).not.toHaveBeenCalled();
  } finally { writing.resume(); f.store.getState().destroy(); }
});

it.each([false, true])("reconciles a lost draft receipt before retrying (peer edited=%s)", async peerEdited => {
  const f = await setup(true);
  const put = vi.spyOn(f.repository, "put").mockImplementationOnce(async draft => {
    f.records.set(draft.id, structuredClone(draft));
    throw new Error("Reply lost");
  });
  try {
    f.begin();
    fireEvent.change(f.body(), { target: { value: "first" } });
    await f.finish();
    await act(() => f.store.getState().pendingNote!.goBack());
    const [saved] = [...f.records.values()];
    expect(saved.content).toBe("first");
    expect(f.body().value).toBe("first");
    if (peerEdited) {
      f.records.set(saved.id, { ...saved, content: "peer", revision: "peer-revision" });
      put.mockRejectedValueOnce(new Error("Retry offline"));
      await act(() => f.store.getState().pendingNote!.goBack());
      expect(f.body().value).toBe("first");
    }
    fireEvent.change(f.body(), { target: { value: "corrected" } });
    await act(() => f.store.getState().pendingNote!.goBack());
    expect(f.store.getState().pendingNote).toBeNull();
    expect([...f.records.values()].map(item => item.content).sort()).toEqual(peerEdited ? ["corrected", "peer"] : ["corrected"]);
    expect(f.save).not.toHaveBeenCalled();
  } finally { f.gate.resume(); f.store.getState().destroy(); }
});

it("does not duplicate a draft or leak it to another workspace when local storage replies late", async () => {
  const f = await setup(true);
  const writing = paused();
  const put = vi.spyOn(f.repository, "put").mockImplementation(async draft => {
    await writing.done;
    f.records.set(draft.id, structuredClone(draft));
  });
  try {
    f.begin();
    fireEvent.change(f.body(), { target: { value: "original scope" } });
    await f.finish();
    let saving!: Promise<void>;
    act(() => { saving = f.store.getState().pendingNote!.goBack(); });
    await waitFor(() => expect(put).toHaveBeenCalledOnce());
    f.target.workspaceId = "another";
    let switching!: Promise<void>;
    act(() => { switching = f.store.getState().setTarget(); });
    expect(f.store.getState().pendingNote).toBeNull();
    await act(async () => { writing.resume(); await Promise.all([saving, switching]); });
    expect(put).toHaveBeenCalledOnce();
    expect([...f.records.values()]).toMatchObject([{
      content: "original scope", scope: JSON.stringify(["programming", "quick-new"]),
    }]);
    expect(f.store.getState().recoveryDrafts).toEqual([]);
    expect(f.container.textContent).not.toContain("original scope");
  } finally { writing.resume(); f.gate.resume(); f.store.getState().destroy(); }
});

it("does not mistake a new note arriving in a list refresh for a pre-existing note", async () => {
  const f = await setup();
  try {
    const blank = { ...f.original, id: "just-created", content: "", tags: [] };
    f.create.mockImplementationOnce(async () => {
      await f.gate.done;
      const snapshot = f.store.getState().snapshot;
      f.store.setState({ snapshot: { ...snapshot, notes: [blank, ...snapshot.notes] } });
      return { note: blank };
    });
    f.begin();
    fireEvent.change(f.body(), { target: { value: "early draft" } });
    await f.finish();
    expect(f.store.getState().selectedNote?.id).toBe(blank.id);
    expect(f.body().value).toBe("early draft");
    expect(f.store.getState().pendingNote).toBeNull();
  } finally { f.gate.resume(); f.store.getState().destroy(); }
});
