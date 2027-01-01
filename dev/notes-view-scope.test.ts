import { setLocale, t } from "@zicode/studio-sdk";
import { act, fireEvent, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setupNotesApp as setupEmbedded } from "../src";
import { setupNotesApp, type NotesViewHandle } from "../src/notes-view";
import { createGateway } from "./gateway";

const apps: NotesViewHandle[] = [];
const activePlugin = document.body.dataset.activePlugin;

beforeEach(() => { document.body.dataset.activePlugin = "com.zicode.notes"; });
afterEach(() => {
  vi.unstubAllGlobals();
  act(() => { for (const app of apps.splice(0)) app.destroy(); });
  document.body.replaceChildren();
  if (activePlugin === undefined) delete document.body.dataset.activePlugin;
  else document.body.dataset.activePlugin = activePlugin;
});

async function mount(isolated: boolean, invoke?: import("../src/notesStore").NotesStoreOptions["invoke"]) {
  const nav = document.createElement("aside"), content = document.createElement("main");
  document.body.append(nav, content);
  const workspaceId = "view-" + apps.length;
  const gateway = createGateway(false);
  const onUseInChat = vi.fn(), unlisten = vi.fn();
  const options = {
    gateway, isolated, invoke, getTarget: () => ({ sceneId: "programming", workspaceId }),
    draftRepository: { list: async () => ({ drafts: [], unreadable: 0 }), put: vi.fn(), remove: vi.fn() },
  };
  const app = isolated
    ? setupNotesApp(options).view
    : setupEmbedded({ ...options, onUseInChat, listenToSyncChanges: async () => unlisten })!;
  apps.push(app);
  await act(async () => {
    app.renderNavigation(nav);
    app.renderContent(content);
  });
  await waitFor(() => expect(content.querySelector(".notes-empty-library")).toBeTruthy());
  await act(() => app.newNote());
  const editor = content.querySelector<HTMLTextAreaElement>(".notes-content-input")!;
  fireEvent.change(editor, { target: { value: "Draft in " + workspaceId } });
  return { nav, content, editor, app, onUseInChat, unlisten, gateway };
}

it.each([true, false])("returns to the original note and retries an offline sync panel (isolated %s)", async isolated => {
  setLocale(isolated ? "zh-CN" : "en");
  const invoke = vi.fn(async () => ({
    revision: null, connection: { endpoint: "", username: "", vaultId: "" },
    credentialStorage: "system", state: "unconfigured", syncAvailable: false,
  }));
  const { app, content, editor } = await mount(isolated, invoke);
  invoke.mockClear();
  const original = editor.value;
  expect(original).toContain("Draft in");
  const view = within(content);
  vi.doMock("../src/NotesSyncTab", () => { throw Error("private-chunk-url"); });
  try {
    await act(() => app.openSyncSettings());
    const alert = await view.findByRole("alert");
    expect(alert.textContent).toContain(isolated ? "无法加载云同步设置" : "Could not load cloud sync settings");
    expect(invoke).not.toHaveBeenCalled();
    expect(content.textContent).not.toContain("private-chunk-url");
    fireEvent.click(view.getByRole("button", { name: isolated ? "返回" : "Back" }));
    expect(content.querySelector<HTMLTextAreaElement>(".notes-content-input")?.value).toBe(original);
  } finally {
    vi.doUnmock("../src/NotesSyncTab");
  }

  await act(() => app.openSyncSettings());
  expect(await view.findByRole("region", { name: t("Notes cloud sync") })).toBeTruthy();
  expect(view.queryByRole("alert")).toBeNull();
  expect((await view.findByLabelText(t("WebDAV address"))).matches(":disabled")).toBe(isolated);
  expect(invoke.mock.calls).toEqual(isolated ? [] : [
    ["notes_sync_settings", { request: { kind: "status", workspaceId: "view-0" } }],
  ]);
});

it("ignores a sync module that finishes loading after Back", async () => {
  const invoke = vi.fn();
  const { app, content, editor } = await mount(false, invoke);
  const original = editor.value;
  invoke.mockClear();
  let resume!: () => void;
  const hold = new Promise<void>(resolve => { resume = resolve; });
  const load = vi.fn(async () => {
    await hold;
    return vi.importActual("../src/NotesSyncTab");
  });
  vi.doMock("../src/NotesSyncTab", load);
  try {
    await act(() => app.openSyncSettings());
    const view = within(content);
    await waitFor(() => expect(load).toHaveBeenCalledOnce());
    fireEvent.click(view.getByRole("button", { name: t("Back") }));
    await act(async () => { resume(); await load.mock.results[0].value; });
    expect(content.querySelector<HTMLTextAreaElement>(".notes-content-input")?.value).toBe(original);
    expect(view.queryByRole("region", { name: t("Notes cloud sync") })).toBeNull();
    expect(invoke).not.toHaveBeenCalled();
  } finally {
    resume();
    vi.doUnmock("../src/NotesSyncTab");
  }
});

function press(target: EventTarget, key: string, init: KeyboardEventInit = {}) {
  const event = new KeyboardEvent("keydown", { key, ctrlKey: true, bubbles: true, cancelable: true, ...init });
  act(() => { target.dispatchEvent(event); });
  return event.defaultPrevented;
}

it("routes editor and navigation shortcuts to their own view, leaving the shell alone", async () => {
  const first = await mount(true), second = await mount(false);
  const search = document.createElement("input");
  document.body.append(search);
  search.focus();
  expect(press(search, "e")).toBe(false);
  expect(press(document, "s")).toBe(false);
  search.blur();
  expect(press(document, "e")).toBe(false);
  expect(press(second.editor, "e")).toBe(true);
  expect(second.content.querySelector(".notes-preview")).toBeTruthy();
  expect(first.content.querySelector(".notes-content-input")).toBe(first.editor);
  expect(press(second.nav.querySelector("input")!, "e")).toBe(true);
  expect(second.content.querySelector(".notes-content-input")).toBeTruthy();
  act(() => second.app.renderContent(first.content));
  expect(press(first.content, "e")).toBe(false);
  expect(press(first.editor, "e")).toBe(true);
  expect(first.content.querySelectorAll(".notes-preview")).toHaveLength(1);
  expect(first.content.querySelectorAll(".notes-content-input")).toHaveLength(1);
});

it("reads the selected text from the invoking editor, never its neighbour", async () => {
  const first = await mount(true), second = await mount(false);
  first.editor.setSelectionRange(0, 5);
  second.editor.focus();
  second.editor.setSelectionRange(9, 15);
  expect(press(second.editor, "Enter")).toBe(true);
  await waitFor(() => expect(second.onUseInChat).toHaveBeenCalledOnce());
  expect(second.onUseInChat.mock.calls[0][1]).toBe("view-1");
});

it("resolves a portalled toolbar to its editor and respects composition and host shortcuts", async () => {
  const header = document.createElement("header");
  header.id = "page-header-actions";
  document.body.append(header);
  const first = await mount(false), second = await mount(false);
  const controls = header.querySelectorAll<HTMLButtonElement>(".notes-save");
  expect(controls).toHaveLength(2);
  expect(press(controls[1], "e", { isComposing: true })).toBe(false);
  expect(press(controls[1], "s", { shiftKey: true })).toBe(false);
  expect(press(controls[1], "e", { altKey: true })).toBe(false);
  second.content.hidden = true;
  expect(press(controls[1], "e")).toBe(false);
  second.content.hidden = false;
  expect(press(controls[1], "e", { ctrlKey: false, metaKey: true })).toBe(true);
  expect(first.content.contains(first.editor)).toBe(true);
  expect(second.content.querySelector(".notes-preview")).toBeTruthy();
  act(() => second.app.destroy());
  expect(header.querySelectorAll(".notes-save")).toHaveLength(1);
  expect(press(controls[0], "e")).toBe(true);
});

it("does not hand off a selection crossing the preview boundary by button or shortcut", async () => {
  await mount(true);
  const { editor, content, onUseInChat } = await mount(false);
  expect(press(editor, "e")).toBe(true);
  const preview = content.querySelector<HTMLElement>(".notes-preview")!;
  const outside = document.createElement("p");
  outside.textContent = "Outside the active note";
  document.body.append(outside);
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  const range = document.createRange();
  range.setStart(preview.querySelector("p")!.firstChild!, 1);
  range.setEnd(outside.firstChild!, 6);
  const selection = window.getSelection()!;
  selection.removeAllRanges();
  selection.addRange(range);
  try {
    await act(async () => {
      press(preview, "Enter");
      fireEvent.click(content.querySelector(".notes-use-in-chat")!);
    });
    expect(onUseInChat).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(document.body);
    expect(press(document, "Enter")).toBe(false);
    range.setEnd(preview.querySelector("p")!.firstChild!, 5);
    selection.removeAllRanges();
    selection.addRange(range);
    expect(selection.toString()).toBe("raft");
    await act(async () => { expect(press(document, "Enter")).toBe(true); });
    await waitFor(() => expect(onUseInChat).toHaveBeenCalledOnce());
    expect(onUseInChat.mock.calls[0][1]).toBe("raft");
  } finally {
    selection.removeAllRanges();
  }
});

it("keeps outline navigation in the current preview even for identical headings", async () => {
  const first = await mount(false), second = await mount(true);
  for (const { editor, content } of [first, second]) {
    fireEvent.change(editor, { target: { value: "# Plan\n\n## Route" } });
    press(editor, "e");
    const toggle = content.querySelector<HTMLButtonElement>(".notes-outline-toggle")!;
    if (toggle.getAttribute("aria-expanded") === "false") fireEvent.click(toggle);
  }
  const left = first.content.querySelector<HTMLElement>(".notes-preview h2")!;
  const right = second.content.querySelector<HTMLElement>(".notes-preview h2")!;
  left.scrollIntoView = vi.fn();
  right.scrollIntoView = vi.fn();
  fireEvent.click(second.content.querySelector('.notes-outline button[title="Route"]')!);
  expect(left.scrollIntoView).not.toHaveBeenCalled();
  expect(right.scrollIntoView).toHaveBeenCalledOnce();
  expect(left.id).not.toBe(right.id);
  for (const { content } of [first, second]) {
    const list = content.querySelector(".notes-outline ol")!;
    expect(document.getElementById(content.querySelector(".notes-outline-toggle")!.getAttribute("aria-controls")!)).toBe(list);
  }
});

it.each([true, false])("lists recent summaries without reading bodies and resets scrolling only on note switches (isolated %s)", async isolated => {
  const gateway = createGateway(false);
  const snapshot = (await gateway.list("programming", "recent", {})).snapshot!;
  const book = snapshot.notebooks[0].id;
  const { note } = await gateway.create("programming", "recent", book, { title: "Route", content: "# Same heading" });
  const original = snapshot.notes[0];
  const notes = Array.from({ length: 10 }, (_, index) => ({
    ...original, id: String(index), title: "Entry " + index, updatedAt: "2025-01-0" + (index % 8 + 1),
  }));
  const get = vi.spyOn(gateway, "get");
  const list = async () => ({ snapshot: { ...snapshot, notes: [
    { ...original, updatedAt: "2025-10-01T09:00:00Z" }, ...notes, { ...note, updatedAt: "2025-10-02T08:00:00Z" },
  ] } });
  const options = { isolated, gateway: { ...gateway, list }, getTarget: () => ({ sceneId: "programming", workspaceId: "recent" }) };
  const app = isolated ? setupNotesApp(options).view : setupEmbedded(options)!;
  apps.push(app);
  const main = document.createElement("main");
  main.className = "plugin-main-view";
  document.body.append(main);
  await act(async () => { app.renderContent(main); });
  const recent = main.querySelectorAll<HTMLButtonElement>(".notes-recent-list button");
  expect(recent).toHaveLength(8);
  expect(recent[0].textContent).toContain("Route");
  expect(recent[1].textContent).toContain(original.title);
  expect(get).not.toHaveBeenCalled();
  main.scrollTop = 100;
  await act(async () => { fireEvent.click(recent[0]); });
  expect(main.querySelector<HTMLInputElement>(".notes-title-input")!.value).toBe("Route");
  expect(main.scrollTop).toBe(0);
  main.scrollTop = 317;
  act(() => { app.renderContent(main); });
  expect(main.scrollTop).toBe(317);
  await act(() => app.openNote(book, original.id));
  expect(main.scrollTop).toBe(0);
  expect(main.querySelector<HTMLInputElement>(".notes-title-input")!.value).toBe(original.title);
});

it("leaves Tab and Escape in an unrelated host dialog while the note menu is open", async () => {
  const { content } = await mount(false);
  fireEvent.click(content.querySelector(".notes-more-btn")!);
  const dialog = document.createElement("input");
  document.body.append(dialog);
  dialog.focus();
  for (const key of ["Tab", "Escape"]) {
    expect(fireEvent.keyDown(dialog, { key })).toBe(true);
    expect(document.activeElement).toBe(dialog);
  }
});

it.each([true, false])("moves both panes without replacing draft controls and releases only owned nodes (isolated %s)", async isolated => {
  const { app, nav, content, editor, unlisten } = await mount(isolated);
  const other = document.createElement("section"), next = document.createElement("main");
  const sibling = document.createElement("div");
  sibling.dataset.notesRoot = "content";
  next.append(sibling);
  document.body.append(other, next);
  editor.focus();
  editor.setSelectionRange(2, 7);
  act(() => { app.renderNavigation(other); app.renderContent(next); });
  expect(nav.childElementCount + content.childElementCount).toBe(0);
  expect(next.contains(sibling)).toBe(true);
  expect(next.querySelector(".notes-content-input")).toBe(editor);
  expect(document.activeElement).toBe(editor);
  expect(editor.value).toBe("Draft in view-0");
  expect([editor.selectionStart, editor.selectionEnd]).toEqual([2, 7]);
  act(() => { app.destroy(); app.destroy(); app.renderContent(content); app.renderNavigation(nav); });
  expect(next.childElementCount).toBe(1);
  expect(next.firstChild).toBe(sibling);
  expect(nav.childElementCount + content.childElementCount + other.childElementCount).toBe(0);
  if (!isolated) expect(unlisten).toHaveBeenCalledOnce();
  expect(press(document, "n")).toBe(false);
});

async function openSyncForm(generate?: () => Promise<{ recoveryCode: string }>) {
  setLocale("en");
  const content = document.createElement("main");
  document.body.append(content);
  const target = { sceneId: "programming", workspaceId: "workspace-a" };
  const invoke = vi.fn(async (_command, { request }) => {
    if (request.kind === "newRecoveryCode" && generate) return generate();
    if (request.kind !== "status") throw Error("Unexpected request");
    return {
      revision: null, credentialStorage: "system", state: "unconfigured", syncAvailable: false,
      connection: { endpoint: "", username: "", vaultId: "sample" },
    };
  });
  const app = setupEmbedded({ gateway: createGateway(false), invoke, getTarget: () => target,
    draftRepository: { list: async () => ({ drafts: [], unreadable: 0 }), put: vi.fn(), remove: vi.fn() } })!;
  apps.push(app);
  await act(async () => { app.renderContent(content); });
  await act(() => app.openSyncSettings());
  const view = within(content);
  await view.findByText("Cloud sync is not configured.");
  const back = () => act(async () => { fireEvent.click(view.getByRole("button", { name: "Back" })); });
  return { app, target, view, back, invoke };
}

it("keeps the cloud form and its discard guard when the host saves a conversation", async () => {
  const confirm = vi.fn(() => false);
  vi.stubGlobal("confirm", confirm);
  const { app, view, invoke } = await openSyncForm();
  const password = view.getByLabelText("Cloud password") as HTMLInputElement;
  fireEvent.change(password, { target: { value: "sample-password" } });
  await act(async () => {
    const note = await app.captureChatExchange({ question: "Sample", answer: "Local answer" });
    expect(note).toMatchObject({ content: expect.stringContaining("Local answer") });
  });
  expect(view.queryByLabelText("Cloud password")).toBe(password);
  expect(password.value).toBe("sample-password");
  expect(confirm).not.toHaveBeenCalled();
  expect(await app.canDeactivate()).toBe(false);
  expect(confirm).toHaveBeenCalledOnce();
  expect(invoke.mock.calls.map(([, args]) => args.request.kind)).toEqual(["status"]);
});

it("keeps recovery code generation attached when a conversation arrives", async () => {
  let finish!: (code: { recoveryCode: string }) => void;
  const { app, view } = await openSyncForm(() => new Promise(resolve => { finish = resolve; }));
  fireEvent.click(view.getByRole("button", { name: "Create recovery code" }));
  await act(async () => { await app.captureChatExchange({ answer: "Local answer" }); });
  expect(await app.canDeactivate()).toBe(false);
  await act(async () => { finish({ recoveryCode: "sample-code" }); });
  expect((view.getByLabelText("Recovery code") as HTMLInputElement).value).toBe("sample-code");
});

it("keeps a sync password on Back until discard is confirmed and reopens clean", async () => {
  const confirm = vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true);
  vi.stubGlobal("confirm", confirm);
  const { app, view, back, invoke } = await openSyncForm();
  const password = () => view.getByLabelText("Cloud password") as HTMLInputElement;
  fireEvent.change(password(), { target: { value: "sample-password" } });
  await back();
  expect(confirm).toHaveBeenCalledWith(expect.stringContaining("Leave cloud sync settings?"));
  expect(password().value).toBe("sample-password");
  await back();
  expect(view.queryByLabelText("Cloud password")).toBeNull();
  await act(() => app.openSyncSettings());
  await view.findByText("Cloud sync is not configured.");
  expect(password().value).toBe("");
  expect(await app.canDeactivate()).toBe(true);
  await back();
  expect(view.queryByLabelText("Cloud password")).toBeNull();
  expect(confirm).toHaveBeenCalledTimes(2);
  expect(invoke.mock.calls.map(([, args]) => args.request.kind)).toEqual(["status", "status"]);
});

it("blocks deactivation during generation and protects the new recovery code", async () => {
  const confirm = vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true);
  vi.stubGlobal("confirm", confirm);
  let finish!: (code: { recoveryCode: string }) => void;
  const { app, view, back } = await openSyncForm(() => new Promise(resolve => { finish = resolve; }));
  fireEvent.click(view.getByRole("button", { name: "Create recovery code" }));
  expect(await app.canDeactivate()).toBe(false);
  await back();
  expect(confirm).not.toHaveBeenCalled();
  await act(async () => { finish({ recoveryCode: "sample-code" }); });
  expect(await app.canDeactivate()).toBe(false);
  expect((view.getByLabelText("Recovery code") as HTMLInputElement).value).toBe("sample-code");
  expect(await app.canDeactivate()).toBe(true);
  expect(confirm).toHaveBeenCalledTimes(2);
});

it.each([true, false])("keeps sync settings across host scene changes but leaves them on workspace change (isolated %s)", async isolated => {
  setLocale("en");
  const content = document.createElement("main");
  document.body.append(content);
  const target = { sceneId: "programming", workspaceId: "workspace-a" };
  const gateway = createGateway(false);
  const list = vi.spyOn(gateway, "list");
  const invoke = vi.fn(async (command, { request }) => {
    if (command === "notes_sync_task" && request.kind === "status") {
      return { runId: null, running: false, state: "idle", conflictCount: 0, retryAfterSeconds: null };
    }
    if (command === "notes_sync_settings" && request.kind === "scheduleStatus") return null;
    if (command === "notes_sync_settings" && request.kind === "history") return [{
      revision: "previous", archivedAt: 1700000000000,
      connection: { endpoint: "https://previous.invalid/", username: "old-user", vaultId: "previous" },
    }];
    if (command === "notes_sync_settings" && request.kind === "status") return {
      revision: "rev-a", credentialStorage: "system", state: "configured", syncAvailable: true,
      connection: { endpoint: "https://fixture.invalid/", username: request.workspaceId, vaultId: "sample" },
    };
    throw Error("Unexpected request");
  });
  const options = { isolated, invoke, gateway, getTarget: () => target,
    draftRepository: { list: async () => ({ drafts: [], unreadable: 0 }), put: vi.fn(), remove: vi.fn() } };
  const app = isolated ? setupNotesApp(options).view : setupEmbedded(options)!;
  apps.push(app);
  await act(async () => { app.renderContent(content); });
  await act(() => app.openSyncSettings());
  const view = within(content);
  const username = await view.findByLabelText("WebDAV username") as HTMLInputElement;
  const recovery = view.getByLabelText("Recovery code") as HTMLInputElement;
  if (!isolated) {
    await view.findByText("Periodic sync is off.");
    fireEvent.click(view.getByText("Sync settings history"));
    const history = await view.findByRole("combobox", { name: "Archived settings" });
    fireEvent.change(history, { target: { value: "previous" } });
    fireEvent.change(username, { target: { value: "draft-user" } });
    fireEvent.change(recovery, { target: { value: "draft-code" } });
    fireEvent.click(view.getByLabelText("Show recovery code"));
  }
  invoke.mockClear();
  for (const sceneId of ["writing", "programming"]) {
    target.sceneId = sceneId;
    await act(() => app.setTarget());
    expect(view.queryByRole("region", { name: "Notes cloud sync" })).toBeTruthy();
    expect(view.getByLabelText("WebDAV username")).toBe(username);
    expect(list).toHaveBeenLastCalledWith(sceneId, target.workspaceId, expect.any(Object));
    if (isolated) {
      expect(username.matches(":disabled")).toBe(true);
      expect(invoke).not.toHaveBeenCalled();
    } else {
      expect(username.value).toBe("draft-user");
      expect(view.getByRole("cell", { name: "https://previous.invalid/" })).toBeTruthy();
      expect((view.getByText("Confirm local restore") as HTMLButtonElement).disabled).toBe(true);
      expect(recovery.value).toBe("draft-code");
      expect(recovery.type).toBe("password");
      expect(invoke).toHaveBeenCalledTimes(2);
      const scope = { workspaceId: target.workspaceId, sceneId };
      expect(invoke).toHaveBeenCalledWith("notes_sync_task", { request: { ...scope, kind: "status" } });
      expect(invoke).toHaveBeenCalledWith("notes_sync_settings", { request: { ...scope, kind: "scheduleStatus" } });
      invoke.mockClear();
    }
  }
  target.workspaceId = "workspace-b";
  await act(() => app.setTarget());
  expect(view.queryByRole("region", { name: "Notes cloud sync" })).toBeNull();
  await act(() => app.openSyncSettings());
  expect((await view.findByLabelText("Recovery code") as HTMLInputElement).value).toBe("");
  if (!isolated) await view.findByDisplayValue("workspace-b");
  expect(view.queryByText("Confirm local restore")).toBeNull();
});

it.each([true, false])("isolates sync settings across container changes and remounts (isolated %s)", async isolated => {
  setLocale("en");
  const first = document.createElement("main"), next = document.createElement("main");
  const outside = document.createElement("input");
  document.body.append(first, next, outside);
  let finish!: (value: unknown) => void;
  const invoke = vi.fn(async (_command, { request }) => {
    if (request.kind === "history") return new Promise(resolve => { finish = resolve; });
    if (request.kind !== "status") throw Error("unexpected request");
    return {
      revision: "same-revision", credentialStorage: "system", state: "configured", syncAvailable: false,
      passwordConfigured: true, keyConfigured: true,
      connection: { endpoint: "https://fixture.invalid/", username: request.workspaceId, vaultId: "sample" },
    };
  });
  async function open(container: HTMLElement, workspaceId: string) {
    const options = { isolated, invoke, gateway: createGateway(false), getTarget: () => ({ sceneId: "programming", workspaceId }) };
    const app = isolated ? setupNotesApp(options).view : setupEmbedded(options)!;
    apps.push(app);
    await act(async () => { app.renderContent(container); });
    await act(() => app.openSyncSettings());
    const view = within(container);
    if (isolated) await view.findByText("System credentials are disabled in this isolated profile.");
    else await view.findByDisplayValue(workspaceId);
    const title = view.getByRole("heading", { name: "Notes cloud sync" });
    expect(title.tagName).toBe("H1");
    expect(view.getByRole("region", { name: "Notes cloud sync" })).toBeTruthy();
    if (isolated) expect(view.queryByText(/not connected yet|Use Sync now/)).toBeNull();
    return app;
  }
  const app = await open(first, "workspace-a");
  const password = within(first).getByLabelText("Cloud password") as HTMLInputElement;
  expect(password.matches(":disabled")).toBe(isolated);
  if (!isolated) {
    fireEvent.change(password, { target: { value: "synthetic-input" } });
    fireEvent.click(within(first).getByText("Sync settings history"));
  }
  act(() => { app.renderContent(next); });
  expect(within(next).getByLabelText("Cloud password")).toBe(password);
  expect(password.value).toBe(isolated ? "" : "synthetic-input");
  outside.focus();
  expect(fireEvent.keyDown(outside, { key: "n", ctrlKey: true })).toBe(true);
  expect(document.activeElement).toBe(outside);
  act(() => app.destroy());
  expect(next.childElementCount).toBe(0);
  await open(next, "workspace-b");
  if (!isolated) await act(async () => { finish([]); });
  expect(within(next).queryByText("No earlier sync settings.")).toBeNull();
  expect((within(next).getByLabelText("Cloud password") as HTMLInputElement).value).toBe("");
  expect(invoke.mock.calls.map(([, args]) => args.request.kind)).toEqual(isolated ? [] : ["status", "history", "status"]);
});

it.each([true, false])("keeps the same editor on an unrelated save response (isolated=%s)", async isolated => {
  setLocale("en");
  const { editor, content, gateway } = await mount(isolated);
  const save = vi.spyOn(gateway, "save").mockImplementationOnce(async (_, __, note) => ({
    note: { ...note, id: "unrelated-note" },
  }));
  expect(press(editor, "s")).toBe(true);
  await within(content).findByRole("button", { name: "Reload saved version" });
  expect(within(content).getByText(/Autosave is paused/)).toBeTruthy();
  expect(content.querySelector(".notes-content-input")).toBe(editor);
  expect(editor.value).toBe("Draft in view-0");
  fireEvent.change(editor, { target: { value: "Continued offline" } });
  await act(async () => { fireEvent.blur(editor); });
  expect(save).toHaveBeenCalledOnce();
  expect(editor.value).toBe("Continued offline");
});
