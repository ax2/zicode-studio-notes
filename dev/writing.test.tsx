import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { NoteWriting } from "../src/NoteWriting";
import type { VisualEditor } from "../src/visualTypes";

afterEach(cleanup);

it("mounts the same engine without writing, handles external replacements and releases the editor", async () => {
  const editor = createRef<VisualEditor>();
  const change = vi.fn(), failed = vi.fn();
  const renderNote = (markdown: string, locked = false) =>
    <NoteWriting {...{ editor, change, failed, locked, markdown }}
      startComposition={vi.fn()} endComposition={vi.fn()} simplified={vi.fn()} />;
  const initial = "## Trip\n\n[[Map]]\n\n![test](example.png)\n\n<script type='text/plain'>text</script>";
  const ui = render(renderNote(initial));
  await waitFor(() => expect(editor.current).toBeTruthy(), { timeout: 10000 });
  expect(ui.container.querySelector("img[src],script")).toBeNull();
  expect(change).not.toHaveBeenCalled();
  const first = editor.current;
  ui.rerender(renderNote(initial, true));
  expect(ui.getByRole("textbox").getAttribute("contenteditable")).toBe("false");
  ui.rerender(renderNote("Replacement"));
  await waitFor(() => expect(ui.getByRole("textbox").textContent).toContain("Replacement"));
  expect(editor.current).not.toBe(first);
  expect(change).not.toHaveBeenCalled();
  expect(failed).not.toHaveBeenCalled();
  ui.unmount();
  expect(editor.current).toBeNull();
}, 15000);

it("keeps the engine for a local echo but restores the original source after a local edit", async () => {
  const editor = createRef<VisualEditor>();
  const change = vi.fn();
  const note = (markdown: string) => <NoteWriting {...{ editor, change, markdown }}
    locked={false} failed={vi.fn()} startComposition={vi.fn()} endComposition={vi.fn()} simplified={vi.fn()} />;
  const ui = render(note("Trip"));
  await waitFor(() => expect(editor.current).toBeTruthy(), { timeout: 10000 });
  const first = editor.current;
  editor.current!.format("heading");
  const edited = change.mock.lastCall?.[0];
  expect(edited).toContain("## Trip");
  ui.rerender(note(edited));
  expect(editor.current).toBe(first);
  ui.rerender(note("Trip"));
  await waitFor(() => expect(ui.getByRole("textbox").textContent).toBe("Trip"));
  expect(editor.current).not.toBe(first);
  expect(ui.container.querySelector(".ProseMirror h2")).toBeNull();
  expect(change).toHaveBeenCalledTimes(1);
}, 15000);

it("preserves wiki targets while reformatting their paragraph", async () => {
  const editor = createRef<VisualEditor>();
  const change = vi.fn(), failed = vi.fn();
  render(<NoteWriting {...{ editor, change, failed }} markdown={"Travel [[Map (A)_1|Gate]] by train"}
    locked={false} startComposition={vi.fn()} endComposition={vi.fn()} simplified={vi.fn()} />);
  await waitFor(() => expect(editor.current).toBeTruthy(), { timeout: 10000 });
  editor.current!.format("heading");
  expect(change.mock.lastCall?.[0]).toContain("## Travel [[Map (A)_1|Gate]] by train");
  expect(failed).not.toHaveBeenCalled();
}, 15000);

it("loads the controls with the editor and clears link input after replacing the note", async () => {
  const editor = createRef<VisualEditor>();
  const props = { editor, change: vi.fn(), failed: vi.fn(), startComposition: vi.fn(),
    endComposition: vi.fn(), simplified: vi.fn() };
  const ui = render(<NoteWriting {...props} markdown="7. Stop\n12. Next" locked={false} />);
  const toolbar = await ui.findByRole("toolbar", {}, { timeout: 10000 });
  const link = toolbar.querySelector<HTMLButtonElement>("button[aria-expanded]");
  if (!link) throw Error("missing link button");
  fireEvent.click(link);
  const field = ui.container.querySelector<HTMLInputElement>("input[type=url]");
  if (!field) throw Error("missing link input");
  fireEvent.change(field, { target: { value: "https://example.invalid/" } });
  ui.rerender(<NoteWriting {...props} markdown="7. Stop\n12. Next" locked />);
  expect(link.disabled).toBe(true);
  expect(ui.container.querySelector<HTMLButtonElement>("button[type=submit]")?.disabled).toBe(true);
  ui.rerender(<NoteWriting {...props} markdown="New" locked={false} />);
  await waitFor(() => expect(ui.getByRole("textbox").textContent).toBe("New"));
  expect(ui.container.querySelector("input[type=url]")).toBeNull();
  expect(ui.getByRole("toolbar").querySelector("button[disabled]")).toBeNull();
  expect(props.change).not.toHaveBeenCalled();
  expect(props.failed).not.toHaveBeenCalled();
});
