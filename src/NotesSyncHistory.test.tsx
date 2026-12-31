import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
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
