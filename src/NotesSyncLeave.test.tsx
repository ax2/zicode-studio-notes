import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setLocale } from "@zicode/studio-sdk";
import { loadNotesSyncTab } from "./index";
import { fixture } from "./notes-sync-conflicts.fixture";

const { NotesSyncTab } = await loadNotesSyncTab();
const { revision, workspaceId, runId } = fixture.requests.list;
const connection = { endpoint: "https://sync.example.invalid/notes/", username: "visitor", vaultId: "walking-journal" };
const settings = { revision, state: "configured", connection, syncAvailable: true, credentialStorage: "system" };

beforeEach(() => { setLocale("en"); vi.stubGlobal("fetch", vi.fn()); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

async function openReview() {
  const prompt = vi.fn<(message: string) => boolean | Promise<boolean>>(() => false);
  vi.stubGlobal("confirm", prompt);
  const leaveGuard = { current: null as null | (() => Promise<boolean>) };
  const task = { runId, state: "conflicts", conflictCount: 2, conflictsAvailable: true, running: false, retryAfterSeconds: null };
  const apply = vi.fn<() => Promise<unknown>>().mockResolvedValue(fixture.responses.apply);
  const invoke = vi.fn(async (command: string, { request }: { request: Record<string, unknown> }) => {
    if (command === "notes_sync_settings") {
      if (request.kind === "status") return settings;
      if (request.kind === "scheduleStatus") return { scene: "programming", generation: "gen", mode: "off", intervalMinutes: 30, revision };
      if (request.kind === "history") return [{ connection, revision: "previous", archivedAt: 100 }];
    }
    if (command === "notes_sync_task" && request.kind === "status") return { ...task };
    if (command === "notes_sync_conflicts" && request.kind === "list") {
      const { list } = fixture.responses;
      const row = { ...list.rows[0], id: "note/walk/" + request.cursor };
      return { ...list, runId: task.runId, total: 2, nextCursor: request.cursor === 0 ? 1 : null, rows: [row] };
    }
    if (command === "notes_sync_conflicts" && request.kind === "apply") return apply();
    throw Error("Unexpected request");
  });
  const view = render(<NotesSyncTab getWorkspaceId={() => workspaceId} invoke={invoke} leaveGuard={leaveGuard} />);
  const click = async (name: string) => {
    const button = await view.findByRole("button", { name });
    await act(async () => { fireEvent.click(button); });
  };
  const select = (choice: string) => fireEvent.change(view.getByRole("combobox", { name: "Choose version" }), { target: { value: choice } });
  const chooseBothPages = async () => {
    select("both");
    await click("Next page");
    select("local");
    await click("Review choices");
    expect(view.getByText("Choices: 2 / 2")).toBeTruthy();
  };
  await click("Resolve sync conflicts");
  await view.findByText("Choices: 0 / 2");
  return { view, prompt, leaveGuard, task, apply, invoke, click, select, chooseBothPages };
}

it("protects choices across pages on close, refresh and host leave without writing", async () => {
  const { view, prompt, leaveGuard, click, chooseBothPages, invoke } = await openReview();
  expect(leaveGuard.current).toBeNull();
  await chooseBothPages();
  const calls = invoke.mock.calls.length;
  await click("Close conflict review");
  expect(prompt).toHaveBeenCalledWith(expect.stringContaining("conflict choices"));
  await click("Refresh");
  expect(await leaveGuard.current!()).toBe(false);
  expect(prompt).toHaveBeenCalledTimes(3);
  expect(view.getByText("Choices: 2 / 2")).toBeTruthy();
  expect(view.getByText("Confirm and save locally")).toBeTruthy();
  expect(invoke).toHaveBeenCalledTimes(calls);
  expect(fetch).not.toHaveBeenCalled();
  prompt.mockReturnValue(true);
  expect(await leaveGuard.current!()).toBe(true);
  await click("Close conflict review");
  expect(leaveGuard.current).toBeNull();
  expect(view.queryByText("Choices: 2 / 2")).toBeNull();
  expect(invoke).toHaveBeenCalledTimes(calls);
  await click("Resolve sync conflicts");
  expect(view.getByText("Choices: 0 / 2")).toBeTruthy();
  await click("Close conflict review");
  expect(prompt).toHaveBeenCalledTimes(5);
});

it("preserves a partial selection when discard fails and only reloads settings with consent", async () => {
  const { view, click, leaveGuard, select, prompt, invoke } = await openReview();
  select("remote");
  prompt.mockRejectedValueOnce(Error("private error"));
  await click("Refresh");
  expect(view.getByText("Could not confirm. Your conflict choices are kept.")).toBeTruthy();
  expect(view.queryByText("private error")).toBeNull();
  expect(view.getByText("Choices: 1 / 2")).toBeTruthy();
  prompt.mockReturnValue(true);
  await click("Refresh");
  expect(leaveGuard.current).toBeNull();
  expect(view.queryByText("Choices: 1 / 2")).toBeNull();
  expect(invoke.mock.calls.filter(([, { request }]) => request.kind === "status" && !request.sceneId)).toHaveLength(2);
});

it("ignores a duplicate prompt and a late answer after changing a choice without changing the count", async () => {
  const { view, click, select, prompt, leaveGuard } = await openReview();
  select("local");
  let finish!: (allow: boolean) => void;
  prompt.mockImplementationOnce(() => new Promise<boolean>(resolve => { finish = resolve; }));
  await click("Close conflict review");
  expect(prompt).toHaveBeenCalledOnce();
  expect(await leaveGuard.current!()).toBe(false);
  await click("Refresh");
  expect(prompt).toHaveBeenCalledOnce();
  select("remote");
  await act(async () => { finish(true); });
  expect(view.getByDisplayValue("Keep cloud")).toBeTruthy();
  expect(await leaveGuard.current!()).toBe(false);
  expect(prompt).toHaveBeenCalledTimes(2);
});

it("prevents replacing the reviewed destination through save, submit or history restore", async () => {
  const { view, click, select, invoke, prompt } = await openReview();
  await click("Sync settings history");
  fireEvent.change(view.getByLabelText("Archived settings"), { target: { value: "previous" } });
  select("local");
  const calls = invoke.mock.calls.length;
  const save = view.getByText("Save cloud sync settings");
  expect(save.matches(":disabled")).toBe(true);
  expect(view.getByText("Confirm local restore").matches(":disabled")).toBe(true);
  await act(async () => { fireEvent.submit(save.closest("form")!); });
  expect(invoke).toHaveBeenCalledTimes(calls);
  expect(view.getByText("Choices: 1 / 2")).toBeTruthy();
  prompt.mockReturnValue(true);
  await click("Close conflict review");
  expect(save.matches(":disabled")).toBe(false);
  expect(view.getByText("Confirm local restore").matches(":disabled")).toBe(false);
});

it("blocks departure during a local save and releases the guard only on success", async () => {
  const { view, click, chooseBothPages, prompt, leaveGuard, apply, invoke } = await openReview();
  await chooseBothPages();
  let finish!: (result: unknown) => void;
  apply.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  await click("Confirm and save locally");
  expect(view.getByText("Refresh").matches(":disabled")).toBe(true);
  expect(view.getByText("Close conflict review").matches(":disabled")).toBe(true);
  expect(await leaveGuard.current!()).toBe(false);
  expect(prompt).not.toHaveBeenCalled();
  await act(async () => { finish(fixture.responses.apply); });
  await waitFor(() => expect(leaveGuard.current).toBeNull());
  expect(view.getByText("Save cloud sync settings").matches(":disabled")).toBe(false);
  expect(apply).toHaveBeenCalledOnce();
  expect(invoke.mock.calls.some(([, { request }]) => request.kind === "start")).toBe(false);
});

it("keeps the guard after a lost receipt and same-task refresh, then invalidates it on a new task", async () => {
  const { view, click, chooseBothPages, prompt, leaveGuard, task, apply } = await openReview();
  await chooseBothPages();
  apply.mockRejectedValueOnce(Error("lost receipt"));
  await click("Confirm and save locally");
  await click("Refresh sync status");
  expect(view.getByText("Choices: 2 / 2")).toBeTruthy();
  expect(await leaveGuard.current!()).toBe(false);
  expect(prompt).toHaveBeenCalledOnce();
  task.runId = "another-run";
  await click("Refresh sync status");
  expect(view.queryByText("Choices: 2 / 2")).toBeNull();
  expect(leaveGuard.current).toBeNull();
  expect(apply).toHaveBeenCalledOnce();
});

it("does not let an earlier prompt close a different review", async () => {
  const { view, click, select, prompt, task, leaveGuard } = await openReview();
  select("local");
  let finish!: (allow: boolean) => void;
  prompt.mockImplementationOnce(() => new Promise<boolean>(resolve => { finish = resolve; }));
  await click("Close conflict review");
  expect(prompt).toHaveBeenCalledOnce();
  task.runId = "another-run";
  await click("Refresh sync status");
  await click("Resolve sync conflicts");
  select("both");
  await act(async () => { finish(true); });
  expect(view.getByDisplayValue("Keep both")).toBeTruthy();
  expect(await leaveGuard.current!()).toBe(false);
});
