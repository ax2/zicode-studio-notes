import { type RefObject, useCallback, useId, useLayoutEffect, useRef, useState } from "react";
import { t } from "@zicode/studio-sdk";
import { findActiveOutlineId, type OutlineEntry } from "./note-outline";
import { fitOutlineList, moveOutlineFocus, revealOutlineItem } from "./outline-list";

export function NotePreviewOutline({
  articleRef,
  entries,
  collapsed,
  onToggle,
}: {
  articleRef: RefObject<HTMLElement | null>;
  entries: OutlineEntry[];
  collapsed: boolean;
  onToggle: () => void;
}) {
  const listId = useId();
  const headings = useRef(new Map<string, HTMLElement>());
  const outlineListRef = useRef<HTMLOListElement | null>(null);
  const toggleRef = useRef<HTMLButtonElement | null>(null);
  const destination = useRef<{ id: string; offset: number; distance: number } | null>(null);
  const [activeOutlineId, setActiveOutlineId] = useState<string | null>(null);

  function dismiss() {
    toggleRef.current?.focus({ preventScroll: true });
    onToggle();
  }

  const rememberHeading = useCallback((heading: HTMLElement) => {
    const id = heading.id;
    const host = heading.closest<HTMLElement>(".plugin-main-view");
    if (host) {
      const margin = Number.parseFloat(getComputedStyle(heading).scrollMarginTop) || 0;
      const top = host.scrollTop + heading.getBoundingClientRect().top - host.getBoundingClientRect().top;
      const offset = Math.max(0, Math.min(top - margin, host.scrollHeight - host.clientHeight));
      destination.current = { id, offset, distance: Math.abs(host.scrollTop - offset) };
    }
    setActiveOutlineId(id);
  }, []);

  function jump(id: string) {
    const heading = headings.current.get(id);
    const list = outlineListRef.current;
    if (!heading || !list) return;
    rememberHeading(heading);
    if (getComputedStyle(list).position === "absolute") dismiss();
    heading.scrollIntoView?.({ behavior: "smooth", block: "start" });
  }

  useLayoutEffect(() => {
    destination.current = null;
    const list = outlineListRef.current;
    const article = articleRef.current;
    if (!list || !article) return;
    const targets = new Map(Array.from(article.querySelectorAll<HTMLElement>("h1, h2, h3"), node => [node.id, node]));
    headings.current = targets;
    // Links focus the heading in the article. Keep its outline entry active
    // even if the last few sections cannot reach the reading line.
    const onFocus = ({ target }: FocusEvent) => {
      if (target instanceof HTMLElement && targets.get(target.id) === target) rememberHeading(target);
    };
    article.addEventListener("focusin", onFocus);
    let frame = 0;
    const updateActive = () => {
      frame = 0;
      const scrollHost = list.closest(".plugin-main-view");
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
        const heading = targets.get(id);
        return heading ? [{ id, top: heading.getBoundingClientRect().top }] : [];
      });
      setActiveOutlineId(findActiveOutlineId(items, viewportTop));
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(updateActive);
    };
    updateActive();
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(onScroll) : null;
    // The shell may move this live editor between scroll containers.
    observer?.observe(article);
    const onPaneScroll = (event: Event) => {
      const target = event.target;
      if (target instanceof Node && (target.contains(article) || article.contains(target))) onScroll();
    };
    document.addEventListener("scroll", onPaneScroll, { capture: true, passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      observer?.disconnect();
      document.removeEventListener("scroll", onPaneScroll, true);
      article.removeEventListener("focusin", onFocus);
      targets.clear();
      window.removeEventListener("resize", onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [articleRef, entries, rememberHeading]);

  useLayoutEffect(() => {
    const list = outlineListRef.current;
    if (collapsed || !list) return;
    fitOutlineList(list, list.closest(".plugin-main-view"));
    if (activeOutlineId) revealOutlineItem(list, list.querySelector('[aria-current="location"]'));
  }, [activeOutlineId, collapsed]);

  const action = collapsed ? t("Expand outline") : t("Collapse outline");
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
          aria-controls={listId}
          title={action}
          aria-label={`${action} (${entries.length})`}
          onClick={onToggle}
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 12 12"
            width="12"
            height="12"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d={collapsed ? "M4 2l4 4-4 4" : "M2 4l4 4 4-4"} />
            <path className="notes-outline-icon" d="M1 2h.1M4 2h7M1 6h.1M4 6h7M1 10h.1M4 10h7" />
          </svg>
        </button>
      </div>
      <ol
        id={listId}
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
