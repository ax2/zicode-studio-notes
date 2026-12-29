import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useRef, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { t } from "@zicode/studio-sdk";
import { NotePreviewOutline } from "./NotePreviewOutline";

const entries = [
  { id: "plan", text: "Plan", level: 1 },
  { id: "next", text: "Next heading", level: 2 },
];

function OutlineFixture() {
  const [collapsed, setCollapsed] = useState(false);
  const articleRef = useRef<HTMLElement>(null);
  return (
    <>
      <article ref={articleRef}>
        <h1 id="plan">Plan</h1>
        <h2 id="next">Next heading</h2>
      </article>
      <NotePreviewOutline
        articleRef={articleRef}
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
    expect(outline.getByRole("button", { name: `${t("Expand outline")} (2)` })).toBe(toggle);
    expect(outline.getAllByRole("button")).toHaveLength(1);
    expect(toggle.querySelector('svg[aria-hidden="true"]')).toBeTruthy();
    expect(list.hidden).toBe(true);

    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(list.hidden).toBe(false);
  });

  it("keeps compact navigation and focus scoped to its own reader", () => {
    render(<><OutlineFixture /><OutlineFixture /></>);
    const [wide, compact] = screen.getAllByRole("navigation").map(node => within(node));
    const [left, right] = screen.getAllByRole("heading", { name: "Next heading" });
    left.scrollIntoView = vi.fn();
    right.scrollIntoView = vi.fn();
    const toggle = compact.getByRole("button", { expanded: true });
    const list = compact.getByRole("list");
    list.style.position = "absolute";
    expect(toggle.getAttribute("aria-controls")).toBe(list.id);
    expect(list.id).not.toBe(wide.getByRole("list").id);
    fireEvent.click(compact.getByRole("button", { name: "Next heading" }));
    expect(left.scrollIntoView).not.toHaveBeenCalled();
    expect(right.scrollIntoView).toHaveBeenCalledTimes(1);
    expect(list.hidden).toBe(true);
    expect(document.activeElement).toBe(toggle);
    expect(wide.getByRole("list").hidden).toBe(false);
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

  it("returns focus and dismisses the compact list on selection or Escape", () => {
    render(<OutlineFixture />);
    const outline = within(screen.getByRole("navigation", { name: t("Outline") }));
    const toggle = outline.getByRole("button", { expanded: true });
    const list = outline.getByRole("list");
    list.style.position = "absolute";
    const heading = screen.getByRole("heading", { name: "Next heading" });
    const scroll = vi.fn();
    heading.scrollIntoView = scroll;
    const last = outline.getByRole("button", { name: "Next heading" });
    last.focus();
    fireEvent.keyDown(last, { key: "Escape" });
    expect(list.hidden).toBe(true);
    expect(document.activeElement).toBe(toggle);
    expect(scroll).not.toHaveBeenCalled();
    fireEvent.click(toggle);
    last.focus();
    fireEvent.click(last);
    expect(scroll).toHaveBeenCalledTimes(1);
    expect(list.hidden).toBe(true);
    expect(document.activeElement).toBe(toggle);
  });

  it("marks the chosen visible heading at the bottom and follows manual scrolling again", async () => {
    render(<div className="plugin-main-view"><OutlineFixture /></div>);
    const host = screen.getByRole("article").parentElement!;
    Object.defineProperties(host, { clientHeight: { value: 500 }, scrollHeight: { value: 900 } });
    host.scrollTop = 400;
    const outline = within(screen.getByRole("navigation", { name: t("Outline") }));
    const list = outline.getByRole("list");
    const first = screen.getByRole("heading", { name: "Plan" });
    const second = screen.getByRole("heading", { name: "Next heading" });
    vi.spyOn(first, "getBoundingClientRect").mockImplementation(() => new DOMRect(0, 450 - host.scrollTop, 30, 30));
    vi.spyOn(second, "getBoundingClientRect").mockImplementation(() => new DOMRect(0, 700 - host.scrollTop, 30, 30));
    const button = (name: string) => outline.getByRole("button", { name });
    const current = () => outline.getByRole("button", { current: "location" }).textContent;
    fireEvent.click(button("Next heading"));
    expect(list.hidden).toBe(false);
    expect(current()).toBe("Next heading");
    fireEvent.click(button("Plan"));
    expect(current()).toBe("Plan");
    fireEvent.click(button("Next heading"));
    expect(current()).toBe("Next heading");
    host.scrollTop = 370;
    fireEvent.scroll(host);
    await waitFor(() => expect(current()).toBe("Plan"));
    host.scrollTop = 400;
    fireEvent.scroll(host);
    await new Promise(resolve => requestAnimationFrame(resolve));
    expect(current()).toBe("Plan");
  });

  it("scrolls only the outline for a keyboard jump in a long list", () => {
    render(<div className="plugin-main-view"><OutlineFixture /></div>);
    const nav = within(screen.getByRole("navigation", { name: t("Outline") }));
    const list = nav.getByRole("list");
    const first = nav.getByRole("button", { name: "Plan" });
    const last = nav.getByRole("button", { name: "Next heading" });
    Object.defineProperties(list, { clientHeight: { value: 100 }, scrollHeight: { value: 600 } });
    vi.spyOn(list, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 100, 180, 100));
    vi.spyOn(last, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 400, 180, 25));
    const focus = vi.spyOn(last, "focus");
    first.focus();
    fireEvent.keyDown(first, { key: "End" });
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    expect(list.scrollTop).toBe(225);
    expect(document.activeElement).toBe(last);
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
