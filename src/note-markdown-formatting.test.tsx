import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { setLocale } from "@zicode/studio-sdk";
import { noteHtmlToMarkdown } from "./note-html-paste";
import { applyNoteEdit } from "./note-editor-edit";
import { NotesContent } from "./NotesApp";
import type { Note } from "./notesLogic";
import { createNotesStore, type NotesGatewayLike } from "./notesStore";
import { emptyShortcuts } from "./shortcut-repository";
import { defaultChooseFile } from "./transfer-files";

const attachmentId = "00000000-0000-0000-0000-000000000000.png";
const oldContent = "# 笔记 / Note\n\nLegacy **bold** and \x60inline code\x60.";
const clipboardHtml = [
  "<p><strong>正文</strong> <span style='color:rgb(51, 102, 153)'><em>Blue</em></span> <del>past</del></p>",
  "<ul><li><input type='checkbox' checked>Ready</li><li><input type='checkbox'>还有</li></ul>",
  "<table><tr><th>第一列</th><th>Value</th></tr><tr><td>A | B</td><td>两行<br>保留</td></tr></table>",
  "<pre><code>const marker = 1;\n" + "\x60".repeat(3) + "\nconsole.log(marker);</code></pre>",
  "<p><a href='https://example.invalid/details_a?x=1&amp;y=2'>Details</a>" +
    "<img src='https://example.invalid/example.png' alt='图 A' onerror='unexpected()'></p>",
  "<script>script should disappear</script><iframe>frame should disappear</iframe>",
  "<p><a href='java&#x09;script:alert(1)'>blocked link</a><img src='file:///C:/private.png' alt='本地图像'></p>",
].join("");

const stores: ReturnType<typeof createNotesStore>[] = [];
afterEach(() => {
  cleanup();
  for (const store of stores.splice(0)) store.getState().destroy();
  setLocale("zh-CN");
});

function fixture(pickFile?: typeof defaultChooseFile) {
  let saved: Note = { id: "note-1", notebookId: "book-1", title: "笔记", content: oldContent, tags: [], version: 1 };
  const uploadAttachment = vi.fn(async () => ({
    attachment: { markdown: "![local.png](/attachments/note-1/" + attachmentId + ")" },
  }));
  const chooseFile = vi.fn(async () => new File(["local"], "local.png", { type: "image/png" }));
  const save = vi.fn(async (_scene: string, _workspace: string, update: Note) => {
    saved = { ...update, version: Number(saved.version ?? 0) + 1 };
    return { note: structuredClone(saved) };
  });
  const gateway = {
    list: async () => ({ snapshot: { notebooks: [{ id: "book-1", title: "Local" }], notes: [saved], tags: [] } }),
    get: async () => ({ note: structuredClone(saved) }),
    knowledge: async () => ({ snapshot: { links: [] } }),
    attachmentUrl: () => "http://127.0.0.1/synthetic-note-attachment/" + attachmentId,
    uploadAttachment, save,
  } as unknown as NotesGatewayLike;
  return {
    async open(isolated = false) {
      const store = createNotesStore({
        isolated, gateway, chooseFile: pickFile ?? chooseFile, fileToBase64: async () => "bG9jYWw=",
        getTarget: () => ({ sceneId: "programming", workspaceId: "format-fixture" }),
        draftRepository: { list: async () => ({ drafts: [], unreadable: 0 }), put: async () => {}, remove: async () => {} },
        shortcutRepository: { read: async () => emptyShortcuts(), change: async () => emptyShortcuts() },
      });
      stores.push(store);
      await store.getState().load();
      await store.getState().selectNote(saved);
      store.getState().setPreview(false);
      const view = render(<NotesContent store={store} />);
      const editor = () => view.container.querySelector<HTMLTextAreaElement>("textarea.notes-content-input")!;
      return { store, view, editor };
    },
    chooseFile,
    uploadAttachment,
    save,
  };
}

function paste(editor: HTMLTextAreaElement, html: string, files: File[] = []) {
  return fireEvent.paste(editor, {
    clipboardData: { files, getData: (mimetype: string) => mimetype === "text/html" ? html : "" },
  });
}

it("renders literal backticks and example links as one inline code span, including inside lists and quotes", async () => {
  const { store, view } = await fixture().open();
  const example = 'a\x60[label](https://example.invalid/demo) ![demo](image.png) [[ref]] \x60b';
  const color = '<span style="color:#336699">Blue</span>';
  const content = [
    "Use \x60\x60echo \x60date\x60 now\x60\x60 then [real](https://example.invalid/real).",
    "- Example \x60\x60" + example + "\x60\x60",
    "> Field \x60\x60 \x60value\x60 \x60\x60",
    "And \x60\x60\x60one\x60\x60two\x60\x60\x60 before **bold**.",
    "Literal \x60\x60x\x60" + color + "\x60y\x60\x60 and " + color + ".",
    "Normal \x60&lt; & x\x60, \uE022\uE023.",
    "\x60\x60\x60text\n\x60\x60example \x60inside\x60\x60\x60\n\x60\x60\x60",
  ].join("\n");
  act(() => {
    store.getState().setDraft({ content });
    store.getState().setPreview(true);
  });
  const article = view.container.querySelector("article")!;
  expect(Array.from(article.querySelectorAll("code"), node => node.textContent)).toEqual([
    "echo \x60date\x60 now", example, "\x60value\x60", "one\x60\x60two",
    "x\x60" + color + "\x60y", "&lt; & x", "\x60\x60example \x60inside\x60\x60\x60",
  ]);
  expect(Array.from(article.querySelectorAll("a"), link => link.textContent)).toEqual(["real"]);
  expect(article.querySelector("img, code a, code span")).toBeNull();
  expect(article.querySelectorAll("span[style]")).toHaveLength(1);
  expect(article.querySelector("strong")?.textContent).toBe("bold");
  expect(article.textContent).toContain("\uE022\uE023");
  expect(store.getState().draftContent).toBe(content);
});

it("converts clipboard HTML safely, preserving text, formats, images and code on save and reopen", async () => {
  setLocale("en");
  const f = fixture();
  const first = await f.open();
  expect(first.editor().value).toBe(oldContent);
  first.editor().setSelectionRange(0, first.editor().value.length);
  expect(paste(first.editor(), clipboardHtml)).toBe(false);
  const markdown = first.editor().value;
  expect(markdown).toContain("**正文**");
  expect(markdown).toContain('<span style="color:#336699">*Blue*</span>');
  expect(markdown).toContain("- [x] Ready");
  expect(markdown).toContain("![图 A](https://example.invalid/example.png)");
  expect(markdown).not.toMatch(/onerror|script should disappear|frame should disappear|alert\(1\)|file:/);
  expect(first.view.getByText("Some rich formatting or links could not be kept in Markdown.")).toBeTruthy();
  await act(async () => { await first.store.getState().saveEditor(); });
  expect(f.save).toHaveBeenCalledTimes(1);
  first.view.unmount();
  const reopened = await f.open();
  expect(reopened.editor().value).toBe(markdown);
  act(() => reopened.store.getState().setPreview(true));
  const article = reopened.view.container.querySelector<HTMLElement>(".notes-preview")!;
  expect(article.querySelector("strong")?.textContent).toBe("正文");
  expect(article.querySelector<HTMLSpanElement>("em span")?.style.color).toBe("rgb(51, 102, 153)");
  expect(article.querySelector("del")?.textContent).toBe("past");
  expect(article.querySelectorAll("input:checked")).toHaveLength(1);
  expect(article.querySelectorAll("input:not(:checked)")).toHaveLength(1);
  expect(article.querySelector("tbody td")?.textContent).toBe("A | B");
  expect(article.querySelector("tbody td br")).toBeTruthy();
  expect(article.querySelector("pre code")?.textContent).toBe("const marker = 1;\n" + "\x60".repeat(3) + "\nconsole.log(marker);");
  expect(article.querySelector("a")?.getAttribute("href")).toBe("https://example.invalid/details_a?x=1&y=2");
  expect(article.querySelector("img")?.alt).toBe("图 A");
  expect(article.querySelector("img")?.getAttribute("onerror")).toBeNull();
  expect(article.querySelectorAll("a")).toHaveLength(1);
  expect(article.textContent).toContain("blocked link本地图像");
});

it("keeps desktop image handling out of isolated source editing", async () => {
  setLocale("en");
  const f = fixture();
  const { view, editor } = await f.open(true);
  const button = view.getByRole("button", { name: "Insert image" });
  expect(button.matches(":disabled")).toBe(true);
  expect(button.title).toContain("Requires Studio Desktop");
  const files = vi.fn(() => [new File(["sample"], "demo.png", { type: "image/png" })]);
  const clipboardData = { getData: () => "", get files() { return files(); } };
  fireEvent.click(button);
  expect(fireEvent.paste(editor(), { clipboardData })).toBe(true);
  expect(files).not.toHaveBeenCalled();
  expect(f.chooseFile).not.toHaveBeenCalled();
  expect(f.uploadAttachment).not.toHaveBeenCalled();
  expect(editor().value).toBe(oldContent);
});

it.each([
  ["~~~txt\n- ", "\n~~~"],
  ["\x60\x60\x60\n4. 模板", "\n\x60\x60\x60"],
  ["    - 示例", ""],
  ["123456789012345. 单号", ""],
])("leaves native Enter unconsumed at a literal prefix %j", async (prefix, suffix) => {
  const { editor } = await fixture().open();
  const textarea = editor();
  textarea.focus();
  fireEvent.change(textarea, { target: { value: prefix + suffix } });
  textarea.setSelectionRange(prefix.length, prefix.length);
  expect(fireEvent.keyDown(textarea, { key: "Enter" })).toBe(true);
  expect(textarea.value).toBe(prefix + suffix);
  expect(textarea.selectionStart).toBe(prefix.length);
});

it("inserts a selected color and a local image while preserving notes and existing attachment storage", async () => {
  setLocale("en");
  const f = fixture();
  const { store, view, editor } = await f.open();
  const textarea = editor();
  textarea.setSelectionRange(2, 4);
  textarea.scrollTop = 50;
  fireEvent.change(view.getByRole("combobox", { name: "Text color" }), { target: { value: "#328458" } });
  await waitFor(() => expect(textarea.value.slice(textarea.selectionStart, textarea.selectionEnd)).toBe("笔记"));
  expect(textarea.scrollTop).toBe(50);
  fireEvent.click(view.getByRole("button", { name: "Strikethrough" }));
  expect(textarea.value).toContain("~~笔记~~");
  const insert = view.getByRole("button", { name: "Insert image" });
  insert.focus();
  fireEvent.click(insert);
  await waitFor(() => expect(store.getState().attachmentTarget).toBeNull());
  expect(document.activeElement).toBe(textarea);
  expect(f.chooseFile).toHaveBeenCalledWith(".png,.jpg,.jpeg,.gif,.webp");
  expect(f.uploadAttachment).toHaveBeenCalledWith(
    "programming", "format-fixture", expect.objectContaining({ id: "note-1" }),
    { fileName: "local.png", mimeType: "image/png", dataBase64: "bG9jYWw=" },
  );
  const image = new File(["clipboard"], "clipboard.png", { type: "image/png" });
  expect(paste(textarea, "", [image])).toBe(false);
  await waitFor(() => expect(store.getState().attachmentTarget).toBeNull());
  expect(f.chooseFile).toHaveBeenCalledTimes(1);
  expect(f.uploadAttachment).toHaveBeenCalledTimes(2);
  expect(store.getState().draftContent).toContain("/attachments/note-1/" + attachmentId);
  act(() => store.getState().setPreview(true));
  expect(view.container.querySelector("img")?.getAttribute("src")).toBe("http://127.0.0.1/synthetic-note-attachment/" + attachmentId);
});

it("inserts the image when Windows restores focus before delivering the file selection", async () => {
  setLocale("en");
  const f = fixture(defaultChooseFile);
  const { store, view, editor } = await f.open();
  const insertImage = view.getByRole("button", { name: "Insert image" });
  const picker = () => document.querySelector<HTMLInputElement>('input[type="file"][accept=".png,.jpg,.jpeg,.gif,.webp"]')!;
  expect(picker()).toBeNull();
  insertImage.focus();
  fireEvent.click(insertImage);
  const cancelledPicker = picker();
  const focusDuringPick = document.activeElement;
  fireEvent(cancelledPicker, new Event("cancel", { bubbles: true }));
  await waitFor(() => expect(store.getState().attachmentTarget).toBeNull());
  expect(document.activeElement).toBe(editor());
  expect(cancelledPicker.isConnected).toBe(false);
  expect(focusDuringPick).toBe(editor());
  expect(f.uploadAttachment).not.toHaveBeenCalled();

  fireEvent.click(insertImage);
  const selectedPicker = picker();
  await act(async () => {
    window.dispatchEvent(new Event("focus"));
    await new Promise(resolve => setTimeout(resolve, 0));
  });
  const heading = view.getByRole("button", { name: "Heading" });
  heading.focus();
  fireEvent.change(selectedPicker, { target: { files: [new File(["local"], "local.png", { type: "image/png" })] } });
  await waitFor(() => expect(editor().value).toContain("![local.png]"));
  expect(document.activeElement).toBe(heading);
  expect(selectedPicker.isConnected).toBe(false);
  expect(f.uploadAttachment).toHaveBeenCalledTimes(1);
});

it("does not replace or submit composing text from the format controls or clipboard", async () => {
  setLocale("en");
  const f = fixture();
  const { view, editor } = await f.open();
  const textarea = editor();
  textarea.setSelectionRange(2, 4);
  fireEvent.compositionStart(textarea);
  fireEvent.change(textarea, { target: { value: "输入中的文字" } });
  fireEvent.click(view.getByRole("button", { name: "Strikethrough" }));
  expect(paste(textarea, "<p><strong>clipboard</strong></p>")).toBe(true);
  expect(textarea.value).toBe("输入中的文字");
  expect(f.save).not.toHaveBeenCalled();
  fireEvent.compositionEnd(textarea);
});

it("inserts table and code blocks from the middle of existing text", async () => {
  setLocale("en");
  const { store, view, editor } = await fixture().open();
  const textarea = editor();
  fireEvent.change(textarea, { target: { value: "Before chosen source After" } });
  textarea.setSelectionRange(7, 20);
  const overflow = view.container.querySelector<HTMLDetailsElement>(".notes-format-overflow")!;
  fireEvent.click(overflow.querySelector("summary")!);
  expect(overflow.open).toBe(true);
  fireEvent.click(view.getByRole("button", { name: "Code block (Ctrl+Shift+K)" }));
  expect(overflow.open).toBe(false);
  expect(textarea.value).toContain("Before \n\n" + "\x60".repeat(3) + "\nchosen source");
  textarea.setSelectionRange(textarea.value.length, textarea.value.length);
  fireEvent.click(view.getByRole("button", { name: "Table" }));
  act(() => store.getState().setPreview(true));
  expect(view.container.querySelector(".notes-preview pre code")?.textContent).toBe("chosen source");
  expect(view.container.querySelector(".notes-preview table th")?.textContent).toBe("Column 1");
  expect(view.container.querySelector(".notes-preview")?.textContent).toContain("After");
});

it.each([
  ["b", "新站台", 1, 1, "新****站台", 3, 3],
  ["i", "新站台", 1, 3, "新*站台*", 2, 4],
  ["Enter", "1. 站台\n末项", 5, 5, "1. 站台\n2. \n末项", 9, 9],
  ["Enter", "- \n末项", 2, 2, "\n末项", 0, 0],
  ["Tab", "站台\n末项", 1, 1, "站  台\n末项", 3, 3],
  ["Shift+Tab", "  站台\n末项", 3, 3, "站台\n末项", 1, 1],
  ["Tab", "站台\n南门\n末项", 1, 4, "  站台\n  南门\n末项", 3, 3],
  ["Shift+Tab", " 南门\n  出站", 2, 6, "南门\n出站", 1, 1],
] as const)("applies %s to %s before the next character", async (action, value, start, end, next, from, to) => {
  const { editor } = await fixture().open();
  const textarea = editor();
  textarea.focus();
  fireEvent.change(textarea, { target: { value } });
  textarea.setSelectionRange(start, end);
  fireEvent.keyDown(textarea, {
    key: action === "Shift+Tab" ? "Tab" : action,
    ctrlKey: action.length === 1,
    shiftKey: action === "Shift+Tab",
  });
  expect(textarea.value).toBe(next);
  expect([textarea.selectionStart, textarea.selectionEnd]).toEqual([from, to]);
});

it.each([
  ["before 源 after", 7, "before **目标** after", 7, "源", "**目标**"],
  ["见[[车站|会合时间]]，带好水。", 5, "见[[车站会合|会合时间]]，带好水。", 5, "|会合时间]]", "会合|会合时间]]"],
  ["- \n末项", 2, "\n末项", 0, "- ", ""],
  ["- 一\n- 二", 3, "- 一\n- \n- 二", 3, "", "\n- "],
  ["图🚊", 3, "图🚂", 1, "🚊", "🚂"],
  ["图🌏", 3, "图🐏", 1, "🌏", "🐏"],
] as const)("uses one native command at the edited range in %s", (value, caret, next, start, removed, added) => {
  const textarea = document.createElement("textarea");
  document.body.append(textarea);
  textarea.value = value;
  textarea.setSelectionRange(caret, caret);
  const commands = vi.fn(() => {
    expect(document.activeElement).toBe(textarea);
    expect(textarea.selectionStart).toBe(start);
    expect(textarea.value.slice(textarea.selectionStart, textarea.selectionEnd)).toBe(removed);
    return false;
  });
  const original = Object.getOwnPropertyDescriptor(document, "execCommand");
  Object.defineProperty(document, "execCommand", { configurable: true, value: commands });
  try {
    const update = vi.fn();
    const cursor = start + added.length;
    applyNoteEdit(textarea, { next, cursor }, update);
    if (added) expect(commands).toHaveBeenCalledExactlyOnceWith("insertText", false, added);
    else expect(commands).toHaveBeenCalledExactlyOnceWith("delete", false);
    expect(update).toHaveBeenCalledExactlyOnceWith(next);
    expect(textarea.value).toBe(next);
    expect([textarea.selectionStart, textarea.selectionEnd]).toEqual([cursor, cursor]);
  } finally {
    textarea.remove();
    if (original) Object.defineProperty(document, "execCommand", original);
    else Reflect.deleteProperty(document, "execCommand");
  }
});

it("drops active HTML and unsafe image sources without retaining native resource links", () => {
  expect(noteHtmlToMarkdown('<svg><text>hidden</text></svg><img src="data:image/svg+xml,malicious" alt="Image">')).toEqual({
    markdown: "Image", simplified: true,
  });
  expect(noteHtmlToMarkdown('<img src="/attachments/k/fake.png" alt="Relative">')).toEqual({
    markdown: "Relative", simplified: true,
  });
});

it("only asks the desktop to resume input for the same unfocused editor after the picker", async () => {
  const invoke = vi.fn().mockResolvedValue({});
  vi.stubGlobal("__TAURI__", { core: { invoke } });
  const focused = vi.spyOn(document, "hasFocus").mockReturnValue(false);
  const editor = document.createElement("textarea");
  const other = document.createElement("button");
  document.body.append(editor, other);
  try {
    const pick = async (move: boolean) => {
      editor.focus();
      const result = defaultChooseFile(".png");
      const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
      if (move) other.focus();
      fireEvent(input, new Event("cancel"));
      expect(await result).toBeNull();
    };
    await pick(true);
    expect(document.activeElement).toBe(other);
    focused.mockReturnValue(true);
    await pick(false);
    expect(invoke).not.toHaveBeenCalled();
    focused.mockReturnValue(false);
    await pick(false);
    expect(invoke).toHaveBeenCalledExactlyOnceWith("desktop_window_control", { action: "resumeAfterPicker" });
  } finally {
    focused.mockRestore();
    vi.unstubAllGlobals();
    editor.remove();
    other.remove();
  }
});
