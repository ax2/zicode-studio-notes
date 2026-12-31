import { File as NodeFile } from "node:buffer";
import { afterEach, expect, it, vi } from "vitest";
import { t } from "@zicode/studio-sdk";
import { createNotesStore } from "../src/notesStore";
import { noteFrontmatter } from "../src/notesLogic";
import { createGateway } from "./gateway";

const target = { sceneId: "programming", workspaceId: "markdown-test" };
const scope = [target.sceneId, target.workspaceId] as const;
const file = (name: string, content: string | number[] | Uint8Array) =>
  new NodeFile([typeof content === "string" ? content : Uint8Array.from(content)], name) as unknown as File;
const tags = ["中文", "2026", "true", "status: draft", "a # b", 'a"b', "a\\b"];
const title = '冬季 "计划"';
const body = "\n# 合成正文\n\n---\n\n";

async function setup() {
  const gateway = createGateway(false);
  const chooseFile = vi.fn<() => Promise<File | null>>();
  const downloadFile = vi.fn();
  const store = createNotesStore({ gateway, isolated: true, getTarget: () => target, chooseFile, downloadFile });
  await store.getState().load();
  const original = store.getState().snapshot.notes[0];
  await store.getState().selectNote(original);
  return { gateway, chooseFile, downloadFile, store, original };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("downloads and copies quoted string tags without changing the title, source or body", async () => {
  const { store, downloadFile } = await setup();
  const writeText = vi.fn();
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  try {
    store.getState().setDraft({ title, tags, content: body });
    await store.getState().downloadNote();
    await store.getState().copyNote();
    const content = downloadFile.mock.calls[0][1];
    expect(writeText).toHaveBeenCalledWith(content);
    expect(content).toBe(["---", "title: " + JSON.stringify(title), "tags: " + JSON.stringify(tags), "---", body].join("\n"));
    expect(noteFrontmatter(title, [], "https://example.invalid/")).toContain('\nsource: "https://example.invalid/"\n---\n');
  } finally { store.getState().destroy(); }
});

it("keeps the current note if the on-demand Markdown reader cannot load", async () => {
  const { store, chooseFile, gateway, original } = await setup();
  const write = vi.spyOn(gateway, "importMarkdown");
  vi.doMock("../src/read-markdown-file", () => { throw Error("missing chunk"); });
  try {
    chooseFile.mockResolvedValue(file("sample.md", body));
    await store.getState().importMarkdown();
    expect(store.getState().error?.message).toMatch(/导出|export/i);
    expect(store.getState().selectedNote?.id).toBe(original.id);
    expect(write).not.toHaveBeenCalled();
    expect(store.getState().transferBusy).toBe(false);
  } finally {
    vi.doUnmock("../src/read-markdown-file");
    store.getState().destroy();
  }
});

it("round-trips a renamed Markdown download into a separate note without stacking headers", async () => {
  const { store, downloadFile, chooseFile, gateway, original } = await setup();
  try {
    store.getState().setDraft({ title, tags, content: body });
    await store.getState().downloadNote();
    const exported = downloadFile.mock.calls[0][1];
    chooseFile.mockResolvedValue(file("新名字.MARKDOWN", exported));
    await store.getState().importMarkdown();
    const copy = store.getState().selectedNote!;
    expect(copy.id).not.toBe(original.id);
    expect(copy).toMatchObject({ title, tags, content: body });
    expect((await gateway.get(...scope, original.notebookId, original.id)).note).toMatchObject({ title, tags, content: body });
    await store.getState().downloadNote();
    expect(downloadFile.mock.calls[1][1]).toBe(exported);
  } finally { store.getState().destroy(); }
});

it("reads legacy Studio lists with CRLF and preserves leading and trailing blank lines", async () => {
  const gateway = createGateway(false);
  const { notebook } = await gateway.createNotebook(...scope, { title: "Legacy" });
  const text = '---\r\ntitle: "计划"\r\ntags:\r\n  - 中文\r\n  - true\r\n---\r\n\r\nBody\r\n';
  const { note } = await gateway.importMarkdown(...scope, notebook.id, "old.md", text);
  expect(note).toMatchObject({ title: "计划", tags: ["中文", "true"], content: "\r\nBody\r\n" });
});

it.each([
  "Plain text", "---\ntitle: \"Broken\"\n", "---\ntitle: \"Keep\"\nunknown: important\n---\nContent",
  '---\ntitle: "Title"\ntags: [null]\n---\nBody', '---\ntitle: "Title"\ntags:\n---\nBody',
  '---\ntitle: "Title"\ntags: ["a","a"]\n---\nBody',
  '---\ntitle: "Title"\nsource: "https://example.invalid/"\n---\nBody',
  '---\ntitle: "Title"\ntags: ["malformed"\n---\nBody',
  '---\ntitle: "Title"\ntitle: "Duplicate"\n---\nBody', '---\ntitle: "\\uD800"\n---\nBody',
  '---\ntitle: "Title"\ntags: ["' + "x".repeat(65) + '"]\n---\nBody',
])("keeps unsupported metadata verbatim and strips the filename extension (#%#)", async text => {
  const gateway = createGateway(false);
  const { notebook } = await gateway.createNotebook(...scope, { title: "Fallback" });
  const { note } = await gateway.importMarkdown(...scope, notebook.id, "文稿.v2.MarkDown", text);
  expect(note).toMatchObject({ title: "文稿.v2", content: text, tags: [] });
});

it.each([
  [file("wrong.txt", "text"), "Choose a .md or .markdown file."],
  [file("empty.md", ""), "The Markdown file is empty."],
  [file("empty.md", [239, 187, 191]), "The Markdown file is empty."],
  [file("large.md", new Uint8Array(1024 * 1024 + 1)), "Markdown import exceeds the 1 MiB limit"],
  [file("invalid.md", [128]), "Use UTF-8 or UTF-16 with a byte order mark for Markdown files."],
  [file("odd.md", [255, 254, 1]), "Use UTF-8 or UTF-16 with a byte order mark for Markdown files."],
  [file("nul.md", "a\0b"), "The Markdown file contains binary data."],
  [file("wide.md", Buffer.from("\uFEFF" + "中".repeat(350000), "utf16le")), "Markdown import exceeds the 1 MiB limit"],
] as const)("rejects invalid input before saving the editor; cancel and retry remain safe (#%#)", async (bad, message) => {
  const { store, gateway, chooseFile, original } = await setup();
  try {
    const save = vi.spyOn(gateway, "save");
    const create = vi.spyOn(gateway, "importMarkdown");
    store.getState().setDraft({ content: "Pending" });
    chooseFile.mockResolvedValueOnce(bad).mockResolvedValueOnce(null).mockResolvedValueOnce(file("retry.md", "OK"));
    await store.getState().importMarkdown();
    expect(store.getState().error?.message).toBe(t(message));
    await store.getState().importMarkdown();
    expect(save).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
    expect(store.getState()).toMatchObject({ draftContent: "Pending", dirty: true, transferBusy: false });
    await store.getState().importMarkdown();
    expect(create).toHaveBeenCalledOnce();
    expect(store.getState().selectedNote).toMatchObject({ title: "retry", content: "OK" });
    expect((await gateway.get(...scope, original.notebookId, original.id)).note.content).toBe("Pending");
  } finally { store.getState().destroy(); }
});

it.each([
  ["\uFEFF有效�", "有效�"],
  [[255, 254, 45, 78], "中"],
  [[254, 255, 78, 45], "中"],
] as const)("reads valid Unicode without guessing from replacement characters (#%#)", async (bytes, content) => {
  const { store, chooseFile } = await setup();
  try {
    chooseFile.mockResolvedValue(file("文稿.md", typeof bytes === "string" ? bytes : [...bytes]));
    await store.getState().importMarkdown();
    expect(store.getState().selectedNote).toMatchObject({ title: "文稿", content });
  } finally { store.getState().destroy(); }
});
