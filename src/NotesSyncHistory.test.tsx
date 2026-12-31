import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { setLocale } from "@zicode/studio-sdk";
import { loadNotesSyncTab } from "./index";

const { NotesSyncTab } = await loadNotesSyncTab();

afterEach(cleanup);

const current = { endpoint: "https://current.invalid/", username: "current", vaultId: "current-vault" };
const target = { endpoint: "https://previous.invalid/", username: "previous", vaultId: "previous-vault" };
const status = { connection: current, revision: "current", state: "configured", credentialStorage: "system", syncAvailable: false };
const archived = { revision: "old", connection: target, archivedAt: 1700000000000 };

it("previews the exact destination, blocks dirty edits and only restores the selected local revision on confirmation", async () => {
  setLocale("en");
  const invoke = vi.fn().mockResolvedValueOnce(status).mockResolvedValueOnce([
    { ...archived, keyRef: "must-not-render" },
  ]).mockResolvedValueOnce({ ...status, revision: "restored", connection: target });
  const view = render(<NotesSyncTab getWorkspaceId={() => "one"} invoke={invoke} />);
  fireEvent.click(await view.findByRole("button", { name: "Sync settings history" }));
  const selector = await view.findByRole("combobox");
  fireEvent.change(selector, { target: { value: "old" } });
  expect(view.getByRole("cell", { name: target.endpoint })).toBeTruthy();
  expect(view.getByRole("cell", { name: current.endpoint })).toBeTruthy();
  expect(view.container.textContent).not.toContain("must-not-render");
  fireEvent.click(view.getByRole("button", { name: "Cancel" }));
  expect(view.queryByRole("button", { name: "Confirm local restore" })).toBeNull();
  fireEvent.change(selector, { target: { value: "old" } });
  const password = view.getByLabelText("Cloud password") as HTMLInputElement;
  fireEvent.change(password, { target: { value: "draft" } });
  const confirm = view.getByRole("button", { name: "Confirm local restore" }) as HTMLButtonElement;
  expect(confirm.disabled).toBe(true);
  fireEvent.click(confirm);
  expect(password.value).toBe("draft");
  expect(invoke).toHaveBeenCalledTimes(2);
  fireEvent.change(password, { target: { value: "" } });
  fireEvent.click(confirm);
  await waitFor(() => expect((view.getByLabelText("WebDAV address") as HTMLInputElement).value).toBe(target.endpoint));
  expect(invoke.mock.calls.map(([name, args]) => [name, args.request])).toEqual([
    ["notes_sync_settings", { kind: "status", workspaceId: "one" }],
    ["notes_sync_settings", { kind: "history", workspaceId: "one" }],
    ["notes_sync_settings", { kind: "restore", workspaceId: "one", expectedRevision: "current", revision: "old" }],
  ]);
});

const alternate = { ...archived, revision: "other", connection: { ...target, vaultId: "alternate-vault" } };
const restored = { ...status, connection: target, revision: "restored" };

async function pendingRestore() {
  setLocale("en");
  let resolve!: (value: unknown) => void, reject!: (reason: Error) => void;
  const response = new Promise<unknown>((done, fail) => { resolve = done; reject = fail; });
  const invoke = vi.fn().mockResolvedValueOnce(status).mockResolvedValueOnce([archived, alternate])
    .mockReturnValueOnce(response);
  const view = render(<NotesSyncTab getWorkspaceId={() => "one"} invoke={invoke} />);
  const toggle = await view.findByRole("button", { name: "Sync settings history" }) as HTMLButtonElement;
  fireEvent.click(toggle);
  const selector = await view.findByRole("combobox") as HTMLSelectElement;
  fireEvent.change(selector, { target: { value: "old" } });
  const confirm = view.getByText("Confirm local restore") as HTMLButtonElement;
  const cancel = view.getByText("Cancel") as HTMLButtonElement;
  fireEvent.click(confirm);
  return { invoke, view, toggle, selector, cancel, confirm, resolve, reject };
}

it("keeps the submitted version visible until its restore receipt arrives", async () => {
  const { invoke, view, toggle, selector, cancel, confirm, resolve } = await pendingRestore();
  expect([toggle, selector, cancel, confirm].every(control => control.disabled)).toBe(true);
  expect(view.getByText("Restoring these settings on this device…").getAttribute("role")).toBe("status");
  fireEvent.change(selector, { target: { value: "other" } });
  for (const button of [cancel, toggle, confirm]) fireEvent.click(button);
  expect(selector.value).toBe("old");
  expect(view.getByRole("cell", { name: target.vaultId })).toBeTruthy();
  expect(invoke).toHaveBeenCalledTimes(3);
  expect(invoke.mock.lastCall?.[1].request).toEqual({ kind: "restore", workspaceId: "one", expectedRevision: "current", revision: "old" });
  setLocale("zh-CN");
  view.rerender(<NotesSyncTab getWorkspaceId={() => "one"} invoke={invoke} />);
  expect(view.getByText("正在本机恢复所选配置…")).toBeTruthy();
  expect(selector.disabled).toBe(true);
  await act(async () => resolve(restored));
  expect(view.getByDisplayValue(target.vaultId)).toBeTruthy();
  expect(view.queryByText("正在本机恢复所选配置…")).toBeNull();
  expect(view.queryByRole("combobox")).toBeNull();
  expect(invoke).toHaveBeenCalledTimes(3);
});

it("unlocks the original preview on failure and permits cancelling, switching and retrying", async () => {
  const { invoke, view, toggle, selector, cancel, confirm, reject } = await pendingRestore();
  await act(async () => reject(Error("failed")));
  expect(view.getByRole("alert").textContent).toBe("Could not restore the selected settings on this device.");
  expect(view.queryByText(/credentials are saved/)).toBeNull();
  expect(document.activeElement).toBe(view.getByRole("alert"));
  expect([toggle, selector, cancel, confirm].every(control => !control.disabled)).toBe(true);
  expect(view.queryByText("Restoring these settings on this device…")).toBeNull();
  expect(selector.value).toBe("old");
  fireEvent.click(cancel);
  expect(selector.value).toBe("");
  fireEvent.change(selector, { target: { value: "other" } });
  invoke.mockResolvedValueOnce({ ...restored, connection: alternate.connection });
  fireEvent.click(view.getByText("Confirm local restore"));
  await view.findByDisplayValue(alternate.connection.vaultId);
  expect(view.getByText("Configuration and credentials are saved. Sync has not started.")).toBeTruthy();
  expect(invoke.mock.calls.map(([, args]) => args.request.revision)).toEqual([undefined, undefined, "old", "other"]);
  expect(view.queryByRole("alert")).toBeNull();
});

it("preserves the host's reason for rejecting a restore without showing an earlier success", async () => {
  const { view, reject, invoke } = await pendingRestore();
  await act(async () => reject(Error("notes_sync_settings_changed")));
  expect(view.getByRole("alert").textContent).toBe("Cloud sync settings changed elsewhere. Refresh before saving again.");
  expect(view.queryByText(/credentials are saved/)).toBeNull();
  expect(view.getByDisplayValue(current.vaultId)).toBeTruthy();
  setLocale("zh-CN");
  view.rerender(<NotesSyncTab getWorkspaceId={() => "one"} invoke={invoke} />);
  expect(view.getByRole("alert").textContent).toBe("同步配置已被其他窗口修改，请刷新后再保存。");
  expect(invoke).toHaveBeenCalledTimes(3);
});

it("does not lock or replace another workspace's selection when the original restore finishes", async () => {
  const { invoke, view, resolve } = await pendingRestore();
  invoke.mockResolvedValueOnce({ ...status, connection: { ...current, vaultId: "second" } })
    .mockResolvedValueOnce([alternate]);
  view.rerender(<NotesSyncTab getWorkspaceId={() => "two"} invoke={invoke} />);
  await view.findByDisplayValue("second");
  fireEvent.click(view.getByText("Sync settings history"));
  const selector = await view.findByRole("combobox") as HTMLSelectElement;
  fireEvent.change(selector, { target: { value: "other" } });
  await act(async () => resolve(restored));
  expect(view.getByDisplayValue("second")).toBeTruthy();
  expect(view.getByRole("cell", { name: alternate.connection.vaultId })).toBeTruthy();
  expect(selector.disabled).toBe(false);
  expect((view.getByText("Confirm local restore") as HTMLButtonElement).disabled).toBe(false);
  expect(invoke).toHaveBeenCalledTimes(5);
});

it.each([
  { reason: "missing result", entries: null },
  { reason: "unexpected result", entries: { rows: [] } },
  { reason: "missing connection", entries: [{ revision: "old", archivedAt: 1700000000000 }] },
  { reason: "empty revision", entries: [{ ...archived, revision: "" }] },
  { reason: "invalid date", entries: [{ ...archived, archivedAt: 1e30 }] },
  { reason: "ambiguous revision", entries: [archived, { ...archived, connection: current }] },
  { reason: "missing library", entries: [{ ...archived, connection: { ...target, vaultId: "" } }] },
  { reason: "malformed address", entries: [{ ...archived, connection: { ...target, endpoint: "https://" } }] },
  { reason: "query in address", entries: [{ ...archived, connection: { ...target, endpoint: "https://fixture.invalid/?secret" } }] },
  { reason: "embedded credentials", entries: [{ ...archived, connection: { ...target, endpoint: "https://user:secret@fixture.invalid/" } }] },
])("rejects $reason and lets the user reread history without losing input", async ({ entries }) => {
  setLocale("en");
  const invoke = vi.fn().mockResolvedValueOnce(status).mockResolvedValueOnce(entries).mockResolvedValueOnce([]);
  const view = render(<NotesSyncTab getWorkspaceId={() => "one"} invoke={invoke} />);
  const history = await view.findByRole("button", { name: "Sync settings history" });
  fireEvent.change(view.getByLabelText("Cloud password"), { target: { value: "draft" } });
  fireEvent.click(history);
  await view.findByText("Could not load sync settings history.");
  expect(view.queryByRole("combobox")).toBeNull();
  expect(view.container.textContent).not.toContain("secret");
  fireEvent.click(history);
  await view.findByText("No earlier sync settings.");
  expect(view.queryByRole("alert")).toBeNull();
  expect(view.getByDisplayValue("draft")).toBeTruthy();
  expect(invoke.mock.calls.map(([, args]) => args.request.kind)).toEqual(["status", "history", "history"]);
});

it("shows a Chinese prompt before a history version is selected", async () => {
  setLocale("zh-CN");
  const invoke = vi.fn().mockResolvedValueOnce(status).mockResolvedValueOnce([archived]);
  const view = render(<NotesSyncTab getWorkspaceId={() => "one"} invoke={invoke} />);
  expect(view.getByRole("status").textContent).toBe("加载中…");
  fireEvent.click(await view.findByText("同步配置历史"));
  const prompt = await view.findByRole("option", { name: "选择要预览的版本" }) as HTMLOptionElement;
  expect(prompt.selected).toBe(true);
  expect(view.queryByText("确认在本机恢复")).toBeNull();
});

it("does not expose an unsafe current address or offer to restore it", async () => {
  setLocale("zh-CN");
  const invoke = vi.fn().mockResolvedValue({ ...status, connection: { ...current, endpoint: "https://fixture.invalid/#secret" } });
  const view = render(<NotesSyncTab getWorkspaceId={() => "one"} invoke={invoke} />);
  await view.findByText("无法读取或保存笔记云同步设置。");
  expect(view.queryByDisplayValue(/secret/)).toBeNull();
  expect(view.queryByText("同步配置历史")).toBeNull();
  expect(invoke).toHaveBeenCalledOnce();
});

it("passes only editable connection fields back to the adapter", async () => {
  setLocale("en");
  const invoke = vi.fn().mockResolvedValueOnce({ ...status, connection: { ...current, keyRef: "private" } })
    .mockResolvedValueOnce(status);
  const view = render(<NotesSyncTab getWorkspaceId={() => "one"} invoke={invoke} />);
  await view.findByDisplayValue(current.endpoint);
  fireEvent.click(view.getByText("Save cloud sync settings"));
  await waitFor(() => expect(invoke).toHaveBeenCalledTimes(2));
  expect(invoke.mock.calls[1][1].request.settings.connection).toEqual(current);
});

it.each(["endpoint", "username", "vaultId"] as const)("rejects a restore receipt with a different %s and only rereads settings on refresh", async key => {
  setLocale("en");
  const unexpected = { ...target, [key]: key === "endpoint" ? "https://other.invalid/" : "other-library" };
  const invoke = vi.fn().mockResolvedValueOnce(status).mockResolvedValueOnce([archived])
    .mockResolvedValueOnce({ ...status, revision: "restored", connection: unexpected, syncAvailable: true })
    .mockResolvedValueOnce(status);
  const view = render(<NotesSyncTab getWorkspaceId={() => "one"} invoke={invoke} />);
  fireEvent.click(await view.findByText("Sync settings history"));
  fireEvent.change(await view.findByRole("combobox"), { target: { value: "old" } });
  fireEvent.click(view.getByText("Confirm local restore"));
  await view.findByText("Could not verify the saved sync destination. Refresh settings before continuing.");
  expect(view.getByDisplayValue(current.endpoint)).toBeTruthy();
  expect(view.queryByDisplayValue(unexpected[key])).toBeNull();
  expect(view.queryByText("Sync now")).toBeNull();
  expect(view.queryByText(/credentials are saved/)).toBeNull();
  fireEvent.click(view.getByText("Refresh"));
  await view.findByText("Configuration and credentials are saved. Sync has not started.");
  expect(invoke.mock.calls.map(([, args]) => args.request.kind)).toEqual(["status", "history", "restore", "status"]);
});
