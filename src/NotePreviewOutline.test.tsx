import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { t } from "@zicode/studio-sdk";
import { NotePreviewOutline } from "./NotePreviewOutline";

const entries = [
  { id: "plan", text: "Plan", level: 1 },
  { id: "next", text: "Next heading", level: 2 },
];

function OutlineFixture() {
  const [collapsed, setCollapsed] = useState(false);
  return (
    <>
      <article>
        <h1 id="plan">Plan</h1>
        <h2 id="next">Next heading</h2>
      </article>
      <NotePreviewOutline
        entries={entries}
        collapsed={collapsed}
        onToggle={() => setCollapsed((value) => !value)}
      />
    </>
  );
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("note preview outline", () => {
  it("marks the active heading and scrolls the clicked heading into view", () => {
    render(<OutlineFixture />);
    const outline = within(screen.getByRole("navigation", { name: t("Outline") }));
    expect(outline.getByRole("button", { current: "location" })).toBeTruthy();
    const scroll = vi.fn();
    screen.getByRole("heading", { name: "Next heading" }).scrollIntoView = scroll;

    fireEvent.click(outline.getByRole("button", { name: "Next heading" }));
    expect(scroll).toHaveBeenCalledWith({ behavior: "smooth", block: "start" });
  });

  it("collapses and expands the heading outline", () => {
    render(<OutlineFixture />);
    const outline = within(screen.getByRole("navigation", { name: t("Outline") }));
    const toggle = outline.getByRole("button", { name: `${t("Collapse outline")} (2)` });
    const list = outline.getByRole("list");

    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(toggle.getAttribute("title")).toBe(t("Collapse outline"));
    expect(toggle.getAttribute("aria-controls")).toBe(list.id);
    expect(list.hidden).toBe(false);

    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(toggle.getAttribute("title")).toBe(t("Expand outline"));
    expect(list.hidden).toBe(true);

    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(list.hidden).toBe(false);
  });

  it("uses arrows and Home/End to navigate heading buttons", () => {
    render(<OutlineFixture />);
    const outline = within(screen.getByRole("navigation", { name: t("Outline") }));
    const first = outline.getByRole("button", { name: "Plan" });
    const last = outline.getByRole("button", { name: "Next heading" });
    first.focus();
    fireEvent.keyDown(first, { key: "ArrowDown" });
    expect(document.activeElement).toBe(last);
    fireEvent.keyDown(last, { key: "Home" });
    expect(document.activeElement).toBe(first);
    fireEvent.keyDown(first, { key: "End" });
    expect(document.activeElement).toBe(last);
    fireEvent.keyDown(last, { key: "ArrowUp" });
    expect(document.activeElement).toBe(first);
  });

  it("updates on nested scrolling without moving a static outline", async () => {
    render(<OutlineFixture />);
    const outline = within(screen.getByRole("navigation", { name: t("Outline") }));
    const first = screen.getByRole("heading", { name: "Plan" });
    const second = screen.getByRole("heading", { name: "Next heading" });
    const firstPosition = vi.spyOn(first, "getBoundingClientRect");
    const secondPosition = vi.spyOn(second, "getBoundingClientRect");
    firstPosition.mockReturnValue(new DOMRect(0, 30, 30, 30));
    secondPosition.mockReturnValue(new DOMRect(0, 200, 30, 30));
    fireEvent.scroll(screen.getByRole("article"));
    await waitFor(() =>
      expect(outline.getByRole("button", { current: "location" }).textContent).toBe("Plan"),
    );

    firstPosition.mockReturnValue(new DOMRect(0, -100, 30, 30));
    secondPosition.mockReturnValue(new DOMRect(0, 20, 30, 30));
    const activeRow = outline.getByRole("button", { name: "Next heading" }).closest("li");
    if (!activeRow) throw new Error("Missing outline row");
    const scroll = vi.fn();
    activeRow.scrollIntoView = scroll;

    fireEvent.scroll(screen.getByRole("article"));

    await waitFor(() =>
      expect(activeRow.querySelector("button")?.getAttribute("aria-current")).toBe("location"),
    );
    expect(scroll).not.toHaveBeenCalled();
  });
});
