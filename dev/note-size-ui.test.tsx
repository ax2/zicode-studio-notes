import { act, fireEvent, render } from "@testing-library/react";
import { expect, it } from "vitest";
import { NotesContent } from "../src/NotesApp";
import { createNotesStore } from "../src/notesStore";
import { createGateway } from "./gateway";

it.each([1_048_577, 1_048_512])("explains the rejected %i-byte draft in the editor", async bytes => {
  const store = createNotesStore({
    isolated: true,
    gateway: createGateway(false),
    getTarget: () => ({ sceneId: "programming", workspaceId: "note-size" }),
    draftRepository: { list: async () => ({ drafts: [], unreadable: 0 }), put: async () => {}, remove: async () => {} },
  });
  const read = store.getState;
  await read().load();
  await read().selectNote(read().snapshot.notes[0]);
  read().setPreview(false);
  const view = render(<NotesContent store={store} />);
  try {
    const body = view.container.querySelector("textarea.notes-content-input")!;
    fireEvent.change(body, { target: { value: "a".repeat(bytes) } });
    await act(() => read().saveEditor());
    const alerts = view.container.querySelectorAll('[role="alert"]');
    expect(alerts.length).toBe(1);
    expect(alerts[0].textContent).toContain("1 MiB");
    expect(body.getAttribute("aria-invalid")).toBe("true");
    expect(body.getAttribute("aria-describedby")).toBe(alerts[0].id);
    fireEvent.change(body, { target: { value: "缩短正文后继续编辑" } });
    expect(body.hasAttribute("aria-invalid")).toBe(false);
    expect(view.container.querySelector('[role="alert"]')).toBeNull();
    await act(() => read().saveEditor());
    expect(read().selectedNote?.content).toBe("缩短正文后继续编辑");
  } finally {
    view.unmount();
    read().destroy();
  }
});
