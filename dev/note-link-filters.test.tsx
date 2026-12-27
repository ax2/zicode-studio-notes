import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { NotesContent } from "../src/NotesApp";
import { createNotesStore } from "../src/notesStore";
import { createGateway } from "./gateway";

afterEach(cleanup);

const target = { sceneId: "programming", workspaceId: "link-filters" };
const scope = [target.sceneId, target.workspaceId] as const;

async function fixture() {
  const gateway = createGateway(false);
  const book = (await gateway.list(...scope, {})).snapshot!.notebooks[0].id;
  const other = (await gateway.createNotebook(...scope, { title: "Travel" })).notebook.id;
  const create = async (notebook: string, title: string, content: string, tags: string[] = []) =>
    (await gateway.create(...scope, notebook, { title, content, tags })).note;
  const first = await create(book, "Meeting", "East");
  const second = await create(book, "Meeting", "West", ["weekend"]);
  const hidden = await create(book, "Station", "The local one");
  await create(other, "Station", "West", ["weekend"]);
  const single = await create(other, "Tickets", "Buy early");
  const source = await create(book, "Plan",
    "[[Meeting|Where]] [[Station]] [[Tickets]] [[Missing]] [Exact](zicode-note://" + book + "/" + first.id + ")");
  const list = vi.spyOn(gateway, "list");
  const store = createNotesStore({
    gateway, getTarget: () => target, isolated: true,
    draftRepository: { list: async () => ({ drafts: [], unreadable: 0 }), put: async () => {}, remove: async () => {} },
  });
  await store.getState().load();
  await store.getState().selectNote(source);
  const view = render(<NotesContent store={store} />);
  const link = (name: string) => view.getByRole("link", { name });
  return { store, view, gateway, list, link, first, second, hidden, single, source };
}

it.each([{ query: "West" }, { selectedTag: "weekend" }, { sourceOnly: true }])(
  "keeps title and ID links independent of the sidebar %o", async (filter) => {
    const { store, list, link, first, hidden, single, source } = await fixture();
    try {
      const where = link("Where");
      const message = where.getAttribute("title");
      expect(message).toBeTruthy();
      list.mockClear();
      await act(async () => {
        store.setState(filter);
        await store.getState().load();
      });
      expect(list).toHaveBeenCalledTimes(1);
      expect(store.getState().snapshot.notes).toHaveLength("sourceOnly" in filter ? 0 : 2);
      expect(link("Where")).toBe(where);
      expect(where.getAttribute("title")).toBe(message);
      expect(link("Missing").getAttribute("title")).toBeTruthy();
      expect(link("Missing").getAttribute("title")).not.toBe(message);
      fireEvent.click(where);
      expect(store.getState().error?.message).toBe(message);
      expect(store.getState().selectedNote?.id).toBe(source.id);
      for (const [label, target] of [["Station", hidden], ["Tickets", single], ["Exact", first]] as const) {
        expect(link(label).hasAttribute("title")).toBe(false);
        fireEvent.click(link(label));
        await waitFor(() => expect(store.getState().selectedNote?.id).toBe(target.id));
        await act(async () => { await store.getState().selectNote(source); });
      }
      await act(async () => {
        store.setState({ query: "", selectedTag: null, sourceOnly: false });
        await store.getState().load();
      });
      expect(link("Where").getAttribute("title")).toBe(message);
      expect(store.getState().dirty).toBe(false);
    } finally {
      store.getState().destroy();
    }
  },
);

it("suggests hidden titles and refreshes after a rename without replacing a draft", async () => {
  const { store, view, gateway, single } = await fixture();
  try {
    await act(async () => {
      store.setState({ query: "West" });
      await store.getState().load();
      store.getState().setPreview(false);
    });
    const editor = view.container.querySelector<HTMLTextAreaElement>(".notes-content-input")!;
    fireEvent.change(editor, { target: { value: "Buy [[Tic" } });
    expect(view.queryByRole("option", { name: "Tickets" })).toBeTruthy();
    await gateway.save(...scope, { ...single, title: "Ticket office" });
    await act(() => store.getState().load());
    expect(view.queryByRole("option", { name: "Tickets" })).toBeNull();
    fireEvent.click(view.getByRole("option", { name: "Ticket office" }));
    expect(editor.value).toBe("Buy [[Ticket office]]");
    expect(store.getState().query).toBe("West");
  } finally {
    store.getState().destroy();
  }
});
