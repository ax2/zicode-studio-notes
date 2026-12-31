// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";

const scope = ["programming", "standalone"] as const;

afterEach(() => {
  vi.doUnmock("./library/import");
  vi.doUnmock("./studio-markdown");
  vi.resetModules();
});

it("loads the standalone Markdown header reader only when importing, independently of the library tools", async () => {
  const load = vi.fn(async () => vi.importActual("./studio-markdown"));
  vi.doMock("./studio-markdown", load);
  const { createGateway } = await import("./gateway");
  const api = createGateway(false);
  const book = (await api.list(...scope, {})).snapshot!.notebooks[0];
  const { note } = await api.create(...scope, book.id, { title: "出行" });
  await api.save(...scope, { ...note, content: "明日。" });
  expect(load).not.toHaveBeenCalled();
  const text = '---\ntitle: "行程"\n---\n去西站。';
  const imported = await api.importMarkdown(...scope, book.id, "文件.md", text);
  expect(imported.note).toMatchObject({ title: "行程", content: "去西站。" });
  await api.importMarkdown(...scope, book.id, "车站.md", "西站");
  expect(load).toHaveBeenCalledOnce();
});

it("leaves the library unchanged and usable if the standalone Markdown header reader fails to load", async () => {
  vi.doMock("./studio-markdown", () => { throw new Error("unavailable chunk"); });
  const { createGateway } = await import("./gateway");
  const api = createGateway(false);
  const list = async () => (await api.list(...scope, {})).snapshot!;
  const before = await list();
  const { notebookId, id } = before.notes[0];
  await expect(api.importMarkdown(...scope, notebookId, "车次.md", "西站")).rejects.toThrow(/导出|export/i);
  expect(await list()).toEqual(before);
  const read = async () => (await api.get(...scope, notebookId, id)).note;
  await api.save(...scope, { ...await read(), content: "接着写。" });
  expect((await read()).content).toBe("接着写。");
});

it("loads the library importer once, only after the first library selection", async () => {
  const load = vi.fn(async () => vi.importActual("./library/import"));
  vi.doMock("./library/import", load);
  const { createGateway } = await import("./gateway");
  const api = createGateway(false);
  const snapshot = async () => (await api.list(...scope, {})).snapshot!;
  const book = (await snapshot()).notebooks[0];
  const { note } = await api.create(...scope, book.id, { title: "冬日" });
  await api.save(...scope, { ...note, content: "整理行李。" });
  await api.importMarkdown(...scope, book.id, "计划.md", "# 路线\n\n河畔");
  const before = await snapshot();
  expect(load).not.toHaveBeenCalled();

  const file = new File(["山间"], "游记.txt");
  const preview = await api.importExternal!(...scope, file);
  expect(load).toHaveBeenCalledOnce();
  expect(await snapshot()).toEqual(before);
  await api.importExternal!(...scope, file, preview.digest, book.id);
  expect((await snapshot()).notes).toHaveLength(before.notes.length + 1);
  const other = Object.assign(new File(["傍晚"], "夜色.md"), { webkitRelativePath: "记录/夜色.md" });
  await api.importFolder!(...scope, [other]);
  expect(load).toHaveBeenCalledOnce();
});

it("keeps normal editing available when loading the local import module fails", async () => {
  vi.doMock("./library/import", () => { throw new Error("unavailable chunk"); });
  const { createGateway } = await import("./gateway");
  const api = createGateway(false);
  const list = async () => (await api.list(...scope, {})).snapshot!;
  const before = await list();
  const file = new File(["正文"], "资料.txt");
  const folder = Object.assign(new File(["正文"], "资料.md"), { webkitRelativePath: "目录/资料.md" });
  await expect(api.importExternal!(...scope, file)).rejects.toThrow(/导出|export/i);
  await expect(api.importFolder!(...scope, [folder])).rejects.toThrow(/导出|export/i);
  expect(await list()).toEqual(before);
  const { notebookId, id } = before.notes[0];
  const read = async () => (await api.get(...scope, notebookId, id)).note;
  await api.save(...scope, { ...await read(), content: "继续编辑。" });
  expect((await read()).content).toBe("继续编辑。");
});

it("keeps importer messages out of the initial dictionary and follows the current locale", async () => {
  const { getLocale, setLocale, t } = await import("@zicode/studio-sdk");
  const original = getLocale();
  const binary = "This file contains binary data.";
  const file = new File(["a\0b"], "data.txt");
  const files = ["note.md", "a.png", "b.pdf"].map(name =>
    Object.assign(new File(["山间"], name), { webkitRelativePath: "夹/" + name }));
  try {
    setLocale("zh-CN");
    expect(t(binary)).toBe(binary);
    expect(t("Untitled note")).toBe("无标题笔记");
    const { readFolder, readExternal } = await import("./library/import-tools");
    await expect(readExternal(file)).rejects.toThrow("文件包含二进制数据，无法作为文本导入。");
    expect((await readFolder(files)).warnings).toEqual(["将跳过 2 个非 Markdown 文件。如需迁移附件，请使用 Studio 桌面端。"]);

    setLocale("en");
    await expect(readExternal(file)).rejects.toThrow(binary);
    expect((await readFolder(files)).warnings).toEqual(["2 non-Markdown file(s) will be skipped. Use Studio Desktop for attachments."]);
  } finally {
    setLocale(original);
  }
});
