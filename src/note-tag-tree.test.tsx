import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { t } from "@zicode/studio-sdk";
import { NotesNav } from "./NotesApp";
import { createNotesStore, type NotesGatewayLike } from "./notesStore";

afterEach(cleanup);

it("counts all tagged notes while searching, expands without opening, and opens the selected child", async () => {
  const first = { id: "same", notebookId: "one", title: "First note", content: "one", tags: ["A", "B"] };
  const second = { id: "same", notebookId: "two", title: "Second note", content: "two", tags: ["A"] };
  let taggedNotes = [first, second];
  const get = vi.fn(async () => ({ note: second }));
  const store = createNotesStore({
    getTarget: () => ({ sceneId: "programming", workspaceId: "tag-tree" }),
    gateway: {
      list: async () => ({ snapshot: { notebooks: [], notes: [], tags: [], taggedNotes } }),
      get, knowledge: async () => ({ snapshot: {} }), listTrash: async () => ({ trash: [] }),
    } as unknown as NotesGatewayLike,
  });
  try {
    store.setState({ query: "no results" });
    await store.getState().load();
    const view = render(<NotesNav store={store} />);
    fireEvent.click(view.getByText(t("Tags")));
    const [a, b] = [...view.container.querySelectorAll<HTMLDetailsElement>(".notes-tag-branch")];
    const summary = a.querySelector("summary")!;
    expect(summary.textContent).toContain("A2");
    expect(b.querySelector("small")?.textContent).toBe("1");
    expect(a.open).toBe(false);
    fireEvent.keyDown(summary, { key: "ArrowRight" });
    const child = await within(a).findByRole("button", { name: second.title });
    expect(get).not.toHaveBeenCalled();
    fireEvent.keyDown(summary, { key: "ArrowDown" });
    expect(document.activeElement?.textContent).toBe(first.title);
    fireEvent.click(child);
    await waitFor(() => expect(store.getState().selectedNote?.notebookId).toBe("two"));
    expect(get).toHaveBeenCalledWith("programming", "tag-tree", "two", "same");
    fireEvent.click(b.querySelector("summary")!);
    expect(await within(b).findByRole("button", { name: first.title })).toBeTruthy();
    taggedNotes = [first];
    await act(() => store.getState().load());
    expect(within(a).queryByRole("button", { name: second.title })).toBeNull();
    expect(a.querySelector("small")?.textContent).toBe("1");
    fireEvent.keyDown(summary, { key: "ArrowLeft" });
    expect(a.open).toBe(false);
    expect(b.open).toBe(true);
  } finally {
    store.getState().destroy();
  }
});
