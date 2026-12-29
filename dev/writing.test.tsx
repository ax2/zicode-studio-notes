import { cleanup, render, waitFor } from "@testing-library/react";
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
