import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { t } from "@zicode/studio-sdk";
import { findActiveOutlineId, type OutlineEntry } from "./note-outline";
import { fitOutlineList, moveOutlineFocus, revealOutlineItem } from "./outline-list";

export function NotePreviewOutline({
  entries,
  collapsed,
  onToggle,
}: {
  entries: OutlineEntry[];
  collapsed: boolean;
  onToggle: () => void;
}) {
  const outlineListRef = useRef<HTMLOListElement | null>(null);
  const toggleRef = useRef<HTMLButtonElement | null>(null);
  const destination = useRef<{ id: string; offset: number; distance: number } | null>(null);
  const [activeOutlineId, setActiveOutlineId] = useState<string | null>(null);

  function dismiss() {
    toggleRef.current?.focus({ preventScroll: true });
    onToggle();
  }

  function jump(id: string) {
    const heading = document.getElementById(id);
    const list = outlineListRef.current;
    if (!heading || !list) return;
    const host = list.closest<HTMLElement>(".plugin-main-view");
    if (host) {
      const margin = Number.parseFloat(getComputedStyle(heading).scrollMarginTop) || 0;
      const top = host.scrollTop + heading.getBoundingClientRect().top - host.getBoundingClientRect().top;
      const offset = Math.max(0, Math.min(top - margin, host.scrollHeight - host.clientHeight));
      destination.current = { id, offset, distance: Math.abs(host.scrollTop - offset) };
    }
    if (getComputedStyle(list).position === "absolute") dismiss();
    setActiveOutlineId(id);
    heading.scrollIntoView?.({ behavior: "smooth", block: "start" });
  }

  useEffect(() => {
    destination.current = null;
    const list = outlineListRef.current;
    if (!list) return;
    const scrollHost = list.closest(".plugin-main-view");
    let frame = 0;
    const updateActive = () => {
      frame = 0;
      fitOutlineList(list, scrollHost);
      // Several headings near the end can share the same scroll position.
      // Follow the chosen one there, until the reader scrolls away.
      const target = destination.current;
      if (target && scrollHost) {
        const distance = Math.abs(scrollHost.scrollTop - target.offset);
        if (distance > target.distance + 1) destination.current = null;
        else if (distance <= 1) {
          target.distance = 0;
          setActiveOutlineId(target.id);
          return;
        } else target.distance = distance;
      }
      const viewportTop = scrollHost?.getBoundingClientRect().top ?? 0;
      const items = entries.flatMap(({ id }) => {
        const heading = document.getElementById(id);
        return heading ? [{ id, top: heading.getBoundingClientRect().top }] : [];
      });
      setActiveOutlineId(findActiveOutlineId(items, viewportTop));
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(updateActive);
    };
    updateActive();
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(onScroll) : null;
    if (scrollHost) observer?.observe(scrollHost);
    // Scroll events do not bubble, but a capture-phase document listener
    // catches scrolls from any scrollable container (the app main view
    // scrolls internally, not the window).
    document.addEventListener("scroll", onScroll, { capture: true, passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      observer?.disconnect();
      document.removeEventListener("scroll", onScroll, { capture: true } as EventListenerOptions);
      window.removeEventListener("resize", onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [entries]);

  useLayoutEffect(() => {
    const list = outlineListRef.current;
    if (collapsed || !list) return;
    fitOutlineList(list, list.closest(".plugin-main-view"));
    if (activeOutlineId) revealOutlineItem(list, list.querySelector('[aria-current="location"]'));
  }, [activeOutlineId, collapsed]);

  return (
    <nav className="notes-outline" aria-label={t("Outline")}
      onKeyDown={(event) => {
        if (event.key === "Escape" && !collapsed) {
          event.preventDefault();
          event.stopPropagation();
          dismiss();
        }
      }}>
      <div className="notes-outline-header">
        <h2>{t("Outline")}</h2>
        <button
          type="button"
          ref={toggleRef}
          className="notes-outline-toggle"
          aria-expanded={!collapsed}
          aria-controls="notes-outline-list"
          title={collapsed ? t("Expand outline") : t("Collapse outline")}
          aria-label={
            collapsed
              ? `${t("Expand outline")} (${entries.length})`
              : `${t("Collapse outline")} (${entries.length})`
          }
          onClick={onToggle}
        >
          <span className="notes-outline-chevron" aria-hidden="true">
            <svg
              viewBox="0 0 12 12"
              width="12"
              height="12"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              {collapsed ? <path d="M4 2l4 4-4 4" /> : <path d="M2 4l4 4 4-4" />}
            </svg>
          </span>
        </button>
      </div>
      <ol
        id="notes-outline-list"
        ref={outlineListRef}
        hidden={collapsed}
        onKeyDown={moveOutlineFocus}
      >
        {entries.map((entry) => (
          <li
            key={entry.id}
            data-outline-id={entry.id}
            className={`notes-outline-level-${entry.level}${
              entry.id === activeOutlineId ? " active" : ""
            }`}
          >
            <button
              type="button"
              title={entry.text}
              translate="no"
              aria-current={entry.id === activeOutlineId ? "location" : undefined}
              onClick={() => jump(entry.id)}
            >
              {entry.text}
            </button>
          </li>
        ))}
      </ol>
    </nav>
  );
}
