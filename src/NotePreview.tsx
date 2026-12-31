import { type RefObject, useContext, useId, useLayoutEffect, useRef, useState } from "react";
import { standaloneBuild } from "./standalone-build";
import { NotesPane } from "./notes-pane";
import { attachmentViewer } from "@zicode/studio-sdk";
import { initImageLightbox } from "@zicode/studio-sdk";
import { initCodeCopyDelegation } from "@zicode/studio-sdk";
import { getLocale, t } from "@zicode/studio-sdk";
import { markUnresolvedWikilinks, openNoteLink, wikilinkMarkdown } from "./note-links";
import { NotePreviewOutline } from "./NotePreviewOutline";
import { openNoteSection } from "./note-section-navigation";
import { renderNoteMarkdown } from "./note-markdown";
import { noteTextColors } from "./note-markdown-color";
import { buildHeadingOutline, NOTE_PREVIEW_READING_LINE, type OutlineEntry } from "./note-outline";
import type { NoteSummary } from "./notesLogic";
import type { NotesStore } from "./notesStore";

function keepReadingPosition(article: HTMLElement, pane: HTMLElement | null) {
  const scrollHost = (pane ?? article).closest<HTMLElement>(".plugin-main-view");
  if (!scrollHost || typeof ResizeObserver === "undefined") return;
  let width = article.clientWidth;
  let anchor: { block: Element; progress: number } | null = null;
  const readingLine = () => scrollHost.getBoundingClientRect().top + NOTE_PREVIEW_READING_LINE;
  const remember = () => {
    if (article.clientWidth !== width) return;
    const line = readingLine();
    const articleBounds = article.getBoundingClientRect();
    anchor = null;
    if (line < articleBounds.top || line > articleBounds.bottom) return;
    for (const block of article.children) {
      const bounds = block.getBoundingClientRect();
      if (bounds.bottom <= line || !bounds.height) continue;
      anchor = { block, progress: (line - bounds.top) / bounds.height };
      break;
    }
  };
  const observer = new ResizeObserver(() => {
    if (article.clientWidth === width) return;
    width = article.clientWidth;
    if (anchor && article.contains(anchor.block)) {
      const bounds = anchor.block.getBoundingClientRect();
      // Keep the visible point in the same paragraph as the line wrapping changes.
      scrollHost.scrollTop += bounds.top + anchor.progress * bounds.height - readingLine();
    }
    remember();
  });
  remember();
  observer.observe(article);
  scrollHost.addEventListener("scroll", remember, { passive: true });
  return () => {
    observer.disconnect();
    scrollHost.removeEventListener("scroll", remember);
  };
}

export function NotePreview({
  articleRef,
  content,
  notes,
  notebookId,
  outlineCollapsed,
  store,
  onSelection,
  onToggleOutline,
}: {
  articleRef: RefObject<HTMLElement | null>;
  content: string;
  notes: NoteSummary[] | null;
  notebookId: string;
  outlineCollapsed: boolean;
  store: NotesStore;
  onSelection(): void;
  onToggleOutline(): void;
}) {
  const locale = getLocale();
  const previewId = useId();
  const pane = useContext(NotesPane);
  const renderedContent = useRef<string | null>(null);
  const [outline, setOutline] = useState<OutlineEntry[]>([]);

  useLayoutEffect(() => {
    const article = articleRef.current;
    if (!article) return;
    // Refreshing the list can resolve links without replacing the reader's DOM.
    if (content !== renderedContent.current) {
      const source = wikilinkMarkdown(content);
      const colors = noteTextColors(source);
      const html = renderNoteMarkdown(source, colors.protect);
      if (store.getState().isolated) renderIsolated(article, html);
      else article.innerHTML = html;
      colors.restore(article);
      if (!standaloneBuild && !store.getState().isolated) {
        rewriteAttachmentUrls(article, store);
        attachmentViewer.initAttachmentViewer(article);
      }
      initImageLightbox(article);
      initCodeCopyDelegation(article);
      setOutline(buildHeadingOutline(article, `note-h-${previewId}-`));
      renderedContent.current = content;
    }
    markUnresolvedWikilinks(article, notes, notebookId, locale);
  }, [articleRef, content, locale, notebookId, notes, previewId, store]);

  useLayoutEffect(() => {
    const article = articleRef.current;
    if (!article || !content) return;
    return keepReadingPosition(article, pane);
  }, [articleRef, content, pane]);

  return (
    <div className="notes-preview-wrap">
      {outline.length > 0 && (
        <NotePreviewOutline
          articleRef={articleRef}
          entries={outline}
          collapsed={outlineCollapsed}
          onToggle={onToggleOutline}
        />
      )}
      {!content.trim() && <p className="notes-preview-empty">{t("Nothing to preview yet")}</p>}
      <article
        ref={articleRef}
        className="notes-preview markdown-body"
        translate="no"
        onClick={(event) => {
          const anchor = (event.target as Element).closest<HTMLAnchorElement>(
            'a[href^="zicode-note://"]',
          );
          if (!anchor) return;
          event.preventDefault();
          openNoteLink(
            anchor.getAttribute("href") ?? "",
            notes,
            notebookId,
            (book, id, section) => section
              ? openNoteSection(store, articleRef, book, id, section)
              : store.getState().openNote(book, id),
            (error) => store.setState({ error }),
          );
        }}
        onMouseUp={onSelection}
        onKeyUp={onSelection}
        onTouchEnd={onSelection}
      />
    </div>
  );
}

function renderIsolated(article: HTMLElement, html: string) {
  // An inert fragment prevents Joplin resource IDs and relative file paths
  // from turning into requests against the development server.
  const template = document.createElement("template");
  template.innerHTML = html;
  for (const image of template.content.querySelectorAll("img")) {
    if (image.getAttribute("src")?.startsWith("data:image/")) continue;
    const label = image.alt ? image.alt + " · " : "";
    image.replaceWith("[" + label + t("Image not imported") + "]");
  }
  for (const link of template.content.querySelectorAll('a[href^=":/"], a[href^="/attachments/"]'))
    link.replaceWith(link.textContent + " · " + t("Link unavailable"));
  article.replaceChildren(template.content);
}

function rewriteAttachmentUrls(container: HTMLElement, store: NotesStore) {
  const note = store.getState().selectedNote;
  if (!note) return;
  const prefix = `/attachments/${note.id}/`;
  for (const target of Array.from(container.querySelectorAll("[src], [href]"))) {
    const attribute = target.hasAttribute("src") ? "src" : "href";
    const value = target.getAttribute(attribute);
    if (!value?.startsWith(prefix)) continue;
    const attachmentId = value.slice(prefix.length);
    if (!/^[0-9a-f-]{36}\.(png|jpg|gif|webp|pdf|txt|md|csv|json)$/i.test(attachmentId)) continue;
    const url = store.getState().attachmentUrl(note, attachmentId);
    if (attribute === "href") {
      const kind = (attachmentId.split(".").pop() || "").toLowerCase();
      const name = (target.textContent || "").trim() || `attachment.${kind}`;
      target.setAttribute("href", url);
      target.setAttribute("data-attachment-view", "1");
      target.setAttribute("data-attachment-name", name);
      target.setAttribute("data-attachment-kind", kind);
      target.removeAttribute("target");
      target.removeAttribute("rel");
      target.classList.add("notes-attachment-link");
      target.textContent = "";
      const icon = document.createElement("span");
      icon.className = "notes-attachment-icon";
      icon.setAttribute("aria-hidden", "true");
      icon.textContent = attachmentViewer.attachmentIconFor(kind);
      const label = document.createElement("span");
      label.className = "notes-attachment-label";
      label.textContent = name;
      target.append(icon, label);
    } else {
      target.setAttribute("src", url);
      target.addEventListener("error", () => {
        const link = document.createElement("a");
        link.href = url;
        link.target = "_blank";
        link.rel = "noreferrer";
        link.className = "notes-attachment-fallback";
        link.textContent = target.getAttribute("alt") || t("Open attachment");
        target.replaceWith(link);
      });
    }
  }
}
