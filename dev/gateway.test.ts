import { expect, it, vi } from "vitest";
import { createGateway } from "./gateway";

function emptyLibrary(error: string) {
  return vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ data: { revision: 0, state: null } }))
    .mockResolvedValueOnce(Response.json({ error }));
}

it("reads the other window's initial library after a concurrent first open", async () => {
  const state = { books: [{ id: "peer", title: "Peer" }], notes: [], trash: [], order: null };
  const send = emptyLibrary("version_conflict").mockResolvedValueOnce(Response.json({ data: { revision: 1, state } }));
  const api = createGateway(true, send);
  const { snapshot } = await api.list("programming", "demo", {});
  expect(snapshot?.notebooks).toEqual([{ ...state.books[0], noteCount: 0 }]);
  expect(snapshot?.notes).toEqual([]);
  expect(send.mock.calls.map(([, init]) => JSON.parse(String(init?.body)).kind)).toEqual(["read", "commit", "read"]);
});

it("does not replay a create when another client writes first", async () => {
  const write = emptyLibrary("version_conflict");
  await expect(createGateway(true, write).createNotebook("programming", "demo", { title: "New" }))
    .rejects.toMatchObject({ code: "version_conflict" });
  expect(write).toHaveBeenCalledTimes(2);
});

it("propagates storage errors during initialization and its one permitted reread", async () => {
  const unavailable = emptyLibrary("storage_unavailable");
  await expect(createGateway(true, unavailable).list("programming", "demo", {}))
    .rejects.toMatchObject({ code: "storage_unavailable" });
  expect(unavailable).toHaveBeenCalledTimes(2);
  const failedRead = emptyLibrary("version_conflict").mockResolvedValueOnce(Response.json({ error: "storage_unavailable" }));
  await expect(createGateway(true, failedRead).list("programming", "demo", {}))
    .rejects.toMatchObject({ code: "storage_unavailable" });
  expect(failedRead).toHaveBeenCalledTimes(3);
});

it("does not fabricate a library if the reread still returns an empty sandbox", async () => {
  const empty = emptyLibrary("version_conflict").mockResolvedValueOnce(Response.json({ data: { revision: 0, state: null } }));
  await expect(createGateway(true, empty).list("programming", "demo", {}))
    .rejects.toMatchObject({ code: "version_conflict" });
  expect(empty).toHaveBeenCalledTimes(3);
});

it("keeps note content and tags through move, trash and restore, rejecting stale saves", async () => {
  const api = createGateway(false);
  const scope = ["programming", "demo"] as const;
  const { notebook } = await api.createNotebook(...scope, { title: "计划" });
  const { note } = await api.create(...scope, notebook.id, { title: "周五", tags: ["计划"] });
  const { note: saved } = await api.save(...scope, { ...note, content: "中文 **示例**" });
  await expect(api.save(...scope, note)).rejects.toMatchObject({code:"version_conflict"});
  const list = await api.list(...scope,{query:"示例",tag:"计划"});
  expect(list.snapshot?.notes.map(n=>n.id)).toEqual([note.id]);
  const target = list.snapshot!.notebooks[0].id;
  await expect(api.moveNote(...scope, { notebookId: notebook.id, noteId: note.id, targetNotebookId: target }))
    .rejects.toMatchObject({ code: "version_conflict" });
  await expect(api.delete(...scope, { ...saved, version: undefined })).rejects.toMatchObject({ code: "version_conflict" });
  expect((await api.get(...scope, notebook.id, note.id)).note).toEqual(saved);
  await api.moveNote(...scope,{ notebookId:notebook.id, noteId:note.id, targetNotebookId:target, expectedVersion:saved.version });
  const moved = (await api.get(...scope,target,note.id)).note;
  await api.delete(...scope, moved);
  const [entry] = (await api.listTrash(...scope)).trash!;
  const { note: restored } = await api.restoreTrash(...scope,target,note.id,{
    version: moved.version!, deletedAt: entry.deletedAt, trashToken: entry.trashToken,
  });
  expect(restored).toMatchObject({content:saved.content, tags:saved.tags, previousNotebookIds:[notebook.id]});
  expect((await api.listTrash(...scope)).trash).toHaveLength(0);
  await expect(createGateway(false).get(...scope,target,note.id)).rejects.toMatchObject({code:"note_not_found"});
});
