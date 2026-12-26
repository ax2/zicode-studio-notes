import { afterEach, expect, it, vi } from "vitest";
import { positionNoteMenu } from "../src/position-note-menu";

afterEach(() => vi.unstubAllGlobals());

it("measures the wrapped header, tracks viewport changes and removes its listeners", () => {
  const header = document.createElement("header");
  const slot = document.createElement("div");
  slot.id = "page-header-actions";
  const button = document.createElement("button");
  const menu = document.createElement("div");
  header.append(slot);
  slot.append(button);
  let y = 45;
  vi.spyOn(button, "getBoundingClientRect").mockImplementation(() => new DOMRect(154, y, 40, 40));
  Object.defineProperty(menu, "scrollHeight", { value: 198 });
  const observe = vi.fn(), disconnect = vi.fn();
  let measure!: () => void;
  vi.stubGlobal("ResizeObserver", class {
    constructor(update: () => void) { measure = update; }
    observe = observe;
    disconnect = disconnect;
  });
  const edge = () => menu.style.getPropertyValue("--notes-menu-edge");
  const stop = positionNoteMenu(button, menu);
  try {
    expect(observe).toHaveBeenCalledWith(header);
    expect(edge()).toBe("85px");
    expect(menu.style.getPropertyValue("--notes-menu-right")).toBe(`${window.innerWidth - 194}px`);
    y = 5;
    measure();
    expect(edge()).toBe("45px");
    y = window.innerHeight - 60;
    window.dispatchEvent(new Event("resize"));
    expect(menu.hasAttribute("data-above")).toBe(true);
    expect(edge()).toBe("60px");
    y = 20;
    window.dispatchEvent(new Event("scroll"));
    expect(menu.hasAttribute("data-above")).toBe(false);
    expect(edge()).toBe("60px");
  } finally { stop(); }
  y = 90;
  window.dispatchEvent(new Event("resize"));
  window.dispatchEvent(new Event("scroll"));
  expect(edge()).toBe("60px");
  expect(disconnect).toHaveBeenCalledTimes(1);
});
