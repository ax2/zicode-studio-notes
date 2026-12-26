import { File as NodeFile } from "node:buffer";
import { getLocale, setLocale } from "@zicode/studio-sdk";
import { expect, it, vi } from "vitest";
import { createNotesStore, localizeNotesHostError } from "../src/notesStore";
import { createGateway } from "./gateway";

const target = { sceneId: "programming", workspaceId: "size" };
const scope = [target.sceneId, target.workspaceId] as const;
const limit = 1_048_576;
const text = (bytes: number) => "🌻".repeat(Math.floor(bytes / 4)) + "a".repeat(bytes % 4);

async function setup() {
  const api = createGateway(false);
  const list = async () => (await api.list(...scope, {})).snapshot!;
  const { notebookId, id } = (await list()).notes[0];
  const get = async () => (await api.get(...scope, notebookId, id)).note;
  return { api, list, get, notebookId };
}

async function rejection(operation: Promise<unknown>, message = /1 MiB/) {
  const error = await operation.then(() => null, reason => reason);
  expect(error?.code).toBe("payload_too_large");
  expect(localizeNotesHostError(error).message).toMatch(message);
  return error as Error;
}

it("includes JSON escaping, tags, icon and the formatting newline in the exact file limit", async () => {
  const { api, get, notebookId } = await setup();
  const original = await get();
  const title = '花 "山" 🌙';
  const tags = ["海边", "a\\b"];
  const icon = "🌻";
  const header = [
    "---", "id: " + JSON.stringify(original.id), "title: " + JSON.stringify(title),
    "createdAt: " + JSON.stringify(original.createdAt), "updatedAt: " + JSON.stringify(original.updatedAt),
    "tags: " + JSON.stringify(tags), "icon: " + JSON.stringify(icon), "---", "", "",
  ].join("\n");
  const content = text(limit - Buffer.byteLength(header) - 2) + "\n";
  const { note } = await api.save(...scope, { ...original, title, tags, icon, content });
  expect((await get()).content === content).toBe(true);
  await rejection(api.save(...scope, { ...note, content: content + "a" }));
  await rejection(api.save(...scope, { ...note, title: title + "x" }));
  const { notebook } = await api.createNotebook(...scope, { title: "Destination" });
  await rejection(api.moveNote(...scope, {
    notebookId, noteId: note.id, expectedVersion: note.version, targetNotebookId: notebook.id,
  }));
  expect((await get()).version).toBe(note.version);
  expect((await get()).notebookId).toBe(notebookId);
});

it("keeps failed creates and single Markdown imports out of the notebook", async () => {
  const { api, list, notebookId } = await setup();
  const before = await list();
  await rejection(api.create(...scope, notebookId, { title: "旅行", content: text(limit + 1) }));
  await rejection(api.importMarkdown(...scope, notebookId, "旅行.md", text(limit - 64)));
  expect(await list()).toEqual(before);
});

it("does not import the first file if a later file no longer fits after adding metadata", async () => {
  const { api, list } = await setup();
  const before = await list();
  const files = ["small.md", "large.md"].map((name, index) =>
    Object.assign(new NodeFile([index ? text(limit - 64) : "One"], name), { webkitRelativePath: "Book/" + name }) as unknown as File);
  const { digest } = await api.importFolder!(...scope, files);
  const error = await rejection(api.importFolder!(...scope, files, digest));
  expect(error.message).toContain("Book / large");
  expect(await list()).toEqual(before);
});

it("keeps oversize drafts editable and permits a corrected autosave", async () => {
  const { api, get } = await setup();
  const save = vi.spyOn(api, "save");
  const original = await get();
  const store = createNotesStore({ gateway: api, isolated: true, getTarget: () => target });
  const read = store.getState;
  try {
    await read().load();
    await read().selectNote(original);
    const content = text(limit + 1);
    read().setDraft({ content });
    await read().saveEditor();
    expect(read().saveState).toBe("failed");
    expect(read().error?.message).toMatch(/1 MiB/);
    expect(read().dirty && read().draftContent === content).toBe(true);
    expect(save).not.toHaveBeenCalled();
    await read().newNote();
    expect(read().selectedNote?.id).toBe(original.id);
    expect((await get()).version).toBe(original.version);
    read().setDraft({ content: "可以保存" });
    expect(read().error).toBeNull();
    await read().saveEditor(true);
    expect((await get()).content).toBe("可以保存");
    expect(read().dirty).toBe(false);
  } finally { read().destroy(); }
});

it.each(["en", "zh-CN"])("distinguishes the native note limit from an HTTP snapshot limit in %s", async locale => {
  const app = (response: Response) => createGateway(true, async () => response).list(...scope, {});
  const initial = getLocale();
  try {
    setLocale(locale);
    await rejection(app(Response.json({ error: "payload_too_large" })));
    await rejection(app(new Response(null, { status: 413 })), /4 MiB/);
    const error = Object.assign(new Error("Note exceeds the 1 MiB limit"), { code: "payload_too_large" });
    expect(localizeNotesHostError(error).message).toMatch(locale === "en" ? /split/ : /拆成/);
    const other = Object.assign(new Error("Attachment too large"), { code: "payload_too_large" });
    expect(localizeNotesHostError(other).message).not.toMatch(/1 MiB/);
  } finally { setLocale(initial); }
});
