import { getLocale, setLocale } from "@zicode/studio-sdk";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { NotePreview } from "./NotePreview";
import type { NotesStore } from "./notesStore";

const original = getLocale();
const book = "237c738c-f881-472d-bd78-d4dd3f112cfe";
const note = "0e16f28a-7c60-462e-b8fa-653671a28f0d";
const internal = "zicode-note://" + book + "/" + note;

afterEach(() => {
  cleanup();
  setLocale(original);
});

function read(content: string, isolated = true) {
  const openNote = vi.fn(async () => {});
  const store = { getState: () => ({ isolated, openNote }) } as unknown as NotesStore;
  const props = { store, articleRef: { current: null }, notebookId: book, notes: null,
    onSelection: vi.fn(), onToggleOutline: vi.fn(), outlineCollapsed: false };
  const view = render(<NotePreview {...props} content={content} />);
  const article = view.container.querySelector("article")!;
  const links = () => Array.from(article.querySelectorAll("a"), a => a.getAttribute("href"));
  return { article, links, openNote, update: (text: string) => view.rerender(<NotePreview {...props} content={text} />) };
}

it.each([
  "补票.md", "./未同步/寄存.markdown", "../时刻.md#车次", "%E5%85%A5%E5%8F%A3.md", "附录.pdf",
  "/照片/封面.png", "/attachments/example/guide.pdf", ":/0123456789abcdef0123456789abcdef",
  "file:///example/guide.md", "D:/example/guide.md",
])("keeps the label but never links %s to a local path in isolated preview", path => {
  setLocale("zh-CN");
  const sample = "[车次](" + path + ")";
  const { article, links } = read(sample + "\n\n\x60" + sample + "\x60");
  expect(links()).toEqual([]);
  expect(article.textContent).toContain("车次 · 链接不可用");
  expect(article.querySelector("code")?.textContent).toBe(sample);
});

it("keeps formatted labels, explicit web, mail, and note destinations, including after a second render", () => {
  setLocale("en");
  const web = "https://example.invalid/map";
  const mail = "mailto:notes@example.invalid";
  const { article, links, update, openNote } = read("[**Ticket**](missing.md) [Map](" + web +
    ") [Ask](" + mail + ") [Station](" + internal + ")");
  expect(links()).toEqual([web, mail, internal]);
  expect(article.querySelector("strong")?.textContent).toBe("Ticket");
  expect(article.textContent).toContain("Ticket · Link unavailable");
  fireEvent.click(article.querySelector("strong")!);
  expect(openNote).not.toHaveBeenCalled();
  fireEvent.click(article.querySelector('a[href^="zicode-note://"]')!);
  expect(openNote).toHaveBeenCalledWith(book, note);
  update("[Index](/map.html) [Station](" + internal + ")");
  expect(links()).toEqual([internal]);
  expect(article.textContent).toContain("Index · Link unavailable");
});

it("distinguishes web addresses from paths resolved against the development origin", () => {
  const paths = ["//example.invalid/map", "https://example.invalid/train", "zicode-note://Train times"];
  const { links, article } = read(paths.map(href => "[Open](" + href + ")").join(" ") + " [Absent](http:local.md)");
  expect(links()).toEqual(paths);
  expect(article.textContent).toContain("Absent · ");
});

it("updates only generated notices on language changes and keeps the outline, selection and literal text", () => {
  setLocale("zh-CN");
  const text = "# [Ticket](absent.md)\n\n[**Desk**](./map.pdf) ![Gate](image.png)\n\n\x60链接不可用\x60";
  const { article, update } = read(text);
  const desk = article.querySelector("strong")!;
  const outline = () => article.closest(".notes-preview-wrap")!.querySelector(".notes-outline li button")?.textContent;
  expect(outline()).toBe("Ticket · 链接不可用");
  const selection = window.getSelection()!;
  selection.selectAllChildren(desk);
  setLocale("en");
  update(text);
  expect(article.querySelector("strong")).toBe(desk);
  expect(selection.toString()).toBe("Desk");
  expect(article.textContent).toContain("Desk · Link unavailable [Gate · Image not imported]");
  expect(article.querySelector("code")?.textContent).toBe("链接不可用");
  expect(outline()).toBe("Ticket · Link unavailable");
  setLocale("zh-CN");
  update(text);
  expect(article.textContent).toContain("Desk · 链接不可用 [Gate · 图片未导入]");
  expect(outline()).toBe("Ticket · 链接不可用");
  selection.removeAllRanges();
});

it("leaves a host-provided path in the desktop preview", () => {
  const { links } = read("[Ticket](./ticket.md)", false);
  expect(links()).toEqual(["./ticket.md"]);
});
