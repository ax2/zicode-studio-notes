import { File as NodeFile } from "node:buffer";
import { describe, expect, it } from "vitest";
import { createGateway } from "./gateway";
import { importLibrary } from "./library/import";
import type { Library } from "./library/model";

const scope = ["programming", "isolated"] as const;
const incoming = { key: "note", title: "Map", content: "new", tags: ["day"] };
const before = { id: "old", notebookId: "book", title: "Map", content: "old", tags: ["night"], version: "v1" };
const batch: Library = {
  books: [{ key: "folder", title: "Trips", notes: [incoming, { ...incoming, key: "other", title: "Desk" }] }],
  warnings: [], relink: (note, link) => note.key === "other" ? String(link("note")) : note.content,
};
function fixture() {
  return { books: [{ id: "book", title: "Trips" }, { id: "east", title: "Other" }],
    notes: [{ ...before }, { ...before, id: "outside", notebookId: "east", content: "new" }] };
}

describe("import by notebook and title", () => {
  it.each(["merge", "overwrite"] as const)("updates only the exact destination and relinks new notes for %s", async mode => {
    const state = fixture();
    state.notes[1].id = "old";
    const report = await importLibrary(state, batch);
    expect(report.updates).toEqual({ matched: 1, ambiguous: false });
    await importLibrary(state, batch, report.digest, mode);
    expect(state.books).toHaveLength(2);
    expect(state.notes).toHaveLength(3);
    const old = state.notes.find(n => n.id === "old" && n.notebookId === "book")!;
    expect(old.content).toBe(mode === "merge" ? "old\n\nnew" : "new");
    expect(old.version).not.toBe("v1");
    expect(old.tags).toEqual(mode === "merge" ? ["night", "day"] : ["day"]);
    expect(state.notes.find(n => n.title === "Desk")).toMatchObject({ notebookId: "book", content: "zicode-note://book/old" });
    expect(state.notes.find(n => n.notebookId === "east")).toEqual({ ...fixture().notes[1], id: "old" });
  });

  it("rejects changed destinations and ambiguous titles even with an exact body match", async () => {
    const state = fixture();
    const report = await importLibrary(state, batch);
    state.notes[0].version = "v2";
    await expect(importLibrary(state, batch, report.digest, "overwrite")).rejects.toThrow();
    state.notes.push({ ...before, id: "dup", content: "new" });
    const next = await importLibrary(state, batch);
    expect(next.updates?.ambiguous).toBe(true);
    await expect(importLibrary(state, batch, next.digest, "merge")).rejects.toThrow();
    expect(state.notes[0].content).toBe("old");
  });

  it("preserves original IDs on default append and does not combine unrelated notebooks by body", async () => {
    const state = fixture();
    const report = await importLibrary(state, batch);
    await importLibrary(state, batch, report.digest);
    expect(state.notes).toHaveLength(4);
    expect(state.notes.find(n => n.id === "old")).toEqual(before);
  });

  it.each(["merge", "overwrite"] as const)("commits %s through the single Markdown review path", async mode => {
    const gateway = createGateway(false);
    const book = (await gateway.list(...scope, {})).snapshot!.notebooks[0].id;
    const { note } = await gateway.create(...scope, book, { title: "Map", content: "old", tags: [] });
    const file = new NodeFile(["new"], "Map.md") as unknown as File;
    const report = await gateway.importExternal!(...scope, file);
    await gateway.importExternal!(...scope, file, report.digest, book, mode);
    expect((await gateway.get(...scope, book, note.id)).note.content).toBe(mode === "merge" ? "old\n\nnew" : "new");
    await expect(gateway.importExternal!(...scope, file, report.digest, book, mode)).rejects.toThrow();
  });
});
