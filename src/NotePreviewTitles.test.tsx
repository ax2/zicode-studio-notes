import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { NotePreview } from "./NotePreview";
import type { NotesStore } from "./notesStore";

const book = "0b5b43cc-61cd-48f3-a136-f166ddc28f0c";
const target = "51db662d-4fda-4ab4-9401-f76ad1e99903";
const url = "zicode-note://" + book + "/" + target;
afterEach(cleanup);

function read(content: string) {
  const openNote = vi.fn(async () => {});
  const store = { getState: () => ({ openNote, isolated: true }) } as unknown as NotesStore;
  const props = { store, content, articleRef: { current: null }, notebookId: book,
    onSelection: vi.fn(), onToggleOutline: vi.fn(), outlineCollapsed: false };
  const view = render(<NotePreview {...props} notes={null} />);
  view.rerender(<NotePreview {...props} notes={[]} />);
  const article = view.container.querySelector("article")!;
  return { article, anchors: Array.from(article.querySelectorAll("a")), openNote };
}

it("keeps separate tooltips on repeated destinations without exposing punctuation or changing navigation", () => {
  const text = '[前站](' + url + ') [**车次**](' + url + ' "去程 (一楼)") [门](' + url + " '候车') [票](" + url + " (检票))";
  const { article, anchors, openNote } = read(text);
  expect(article.textContent?.trim()).toBe("前站 车次 门 票");
  expect(anchors.map(link => link.title)).toEqual(["", "去程 (一楼)", "候车", "检票"]);
  for (const anchor of anchors) {
    expect(anchor.getAttribute("href")).toBe(url);
    fireEvent.click(anchor);
  }
  expect(openNote.mock.calls).toEqual(Array(4).fill([book, target]));
});

it("does not mix a literal private-use target with the title of another link", () => {
  const other = "zicode-note://\uE0240";
  const { anchors } = read('[示例](' + other + ') [车次](<' + url + '> "时刻")');
  expect(anchors.map(a => a.getAttribute("href"))).toEqual([other, url]);
  expect(anchors[0].title).not.toBe("时刻");
  expect(anchors[1].title).toBe("时刻");
});

it("keeps title text out of the SDK markup parser and ignores examples", () => {
  const title = '单独 ) _北_ [[文字]] <b>门</b> "入口"';
  const label = '[核对 [票]](' + url + ' "' + title.replaceAll('"', '\\"') + '")';
  const { article, anchors } = read(label + "\n\n\x60" + label + "\x60");
  expect(anchors).toHaveLength(1);
  expect(anchors[0].title).toBe(title);
  expect(anchors[0].textContent).toBe("核对 [票]");
  expect(article.querySelector("code")?.textContent).toBe(label);
  expect(article.querySelector("b")).toBeNull();
});
