import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { t } from "@zicode/studio-sdk";
import { TrashView } from "./TrashView";
import type { TrashEntry } from "./notesLogic";
import { createNotesStore, type NotesGatewayLike } from "./notesStore";

const entry: TrashEntry = {
  notebookId: "book", deletedAt: "2026-10-02T08:00:00Z", trashToken: "first",
  note: { id: "note", notebookId: "book", title: "Report", version: "v1" },
};
const other = { ...entry, trashToken: "second", note: { ...entry.note, id: "other", title: "Other" } };
const stores: ReturnType<typeof createNotesStore>[] = [];
afterEach(() => {
  cleanup();
  for (const store of stores.splice(0)) store.getState().destroy();
});

function fixture(trash = [entry]) {
  const purgeTrash = vi.fn<NotesGatewayLike["purgeTrash"]>(async () => ({}));
  const restoreTrash = vi.fn<NotesGatewayLike["restoreTrash"]>();
  const listTrash = vi.fn(async () => ({ trash }));
  const store = createNotesStore({
    gateway: { listTrash, purgeTrash, restoreTrash } as unknown as NotesGatewayLike,
    getTarget: () => ({ sceneId: "programming", workspaceId: "trash-test" }),
  });
  stores.push(store);
  return { store, listTrash, purgeTrash, restoreTrash };
}

it.each(["addition", "replacement"])("refuses a stale empty-trash confirmation after a last-moment %s", async change => {
  const { store, purgeTrash } = fixture();
  const updated = change === "addition" ? [entry, other] : [{ ...entry, trashToken: "deleted-again" }];
  let update = false;
  // A refresh can finish after the button rendered but before its handler reads the store.
  const view = render(<div onClickCapture={() => {
    if (update) store.setState({ trash: updated });
  }}><TrashView store={store} /></div>);
  fireEvent.click(await view.findByRole("button", { name: t("Empty trash") }));
  update = true;
  fireEvent.click(view.getByRole("button", { name: t("Confirm empty trash") }));
  await waitFor(() => expect(store.getState().trashBusy).toBe(false));
  expect(purgeTrash).not.toHaveBeenCalled();
  expect(store.getState().trash).toEqual(updated);
  expect(view.getByRole("alert").textContent).toContain(t("The trash entry changed. Refresh the trash before trying again."));
});

it.each(["purge", "restore"])("keeps the new deletion when %s conflicts with another window", async action => {
  const { store, listTrash, purgeTrash, restoreTrash } = fixture();
  await store.getState().loadTrash();
  const newer = { ...entry, trashToken: "deleted-again" };
  listTrash.mockResolvedValueOnce({ trash: [newer] });
  const failure = Object.assign(new Error("version_conflict"), { code: "version_conflict" });
  if (action === "restore") {
    restoreTrash.mockRejectedValueOnce(failure);
    await store.getState().restoreFromTrash(entry);
  } else {
    purgeTrash.mockRejectedValueOnce(failure);
    await store.getState().purgeFromTrash(entry);
  }
  expect(store.getState().trash).toEqual([newer]);
  expect(store.getState().trashError).toBe(t("The trash entry changed. Refresh the trash before trying again."));
});

it("purges the confirmed revisions only, even if a new item arrives during the batch", async () => {
  const { store, purgeTrash, listTrash } = fixture([entry, other]);
  const later = { ...entry, trashToken: "deleted-again", deletedAt: "2026-10-02T09:30:00Z" };
  purgeTrash.mockImplementationOnce(async () => {
    store.setState({ trash: [later, entry, other] });
    listTrash.mockResolvedValueOnce({ trash: [later] });
  });
  const view = render(<TrashView store={store} />);
  fireEvent.click(await view.findByRole("button", { name: t("Empty trash") }));
  fireEvent.click(view.getByRole("button", { name: t("Confirm empty trash") }));
  await waitFor(() => expect(store.getState().trashBusy).toBe(false));
  expect(purgeTrash.mock.calls).toEqual([entry, other].map(item => [
    "programming", "trash-test", "book", item.note.id,
    { version: item.note.version, deletedAt: item.deletedAt, trashToken: item.trashToken },
  ]));
  expect(store.getState().trash).toEqual([later]);
});

it("captures each deletion before the first request, including a numeric version of zero", async () => {
  const second = { ...other, note: { ...other.note, version: 0 } };
  const { store, purgeTrash, listTrash } = fixture([entry, second]);
  await store.getState().loadTrash();
  purgeTrash.mockImplementationOnce(async () => {
    second.note.version = 1;
    second.trashToken = "deleted-again";
    listTrash.mockResolvedValueOnce({ trash: [second] });
  });
  await store.getState().emptyTrash();
  expect(purgeTrash).toHaveBeenNthCalledWith(2, "programming", "trash-test", "book", other.note.id, {
    version: 0, deletedAt: other.deletedAt, trashToken: other.trashToken,
  });
  expect(store.getState().trash).toEqual([second]);
});

it("rejects a batch with a repeated deletion before sending any requests", async () => {
  const { store, purgeTrash } = fixture([entry, other, { ...entry }]);
  await store.getState().loadTrash();
  await store.getState().emptyTrash();
  expect(purgeTrash).not.toHaveBeenCalled();
  expect(store.getState().trashError).toBe(t("The trash entry changed. Refresh the trash before trying again."));
});
