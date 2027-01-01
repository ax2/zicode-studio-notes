import { useState, type RefObject } from "react";
import { t } from "@zicode/studio-sdk";
import type { VisualEditor } from "./visualTypes";

// Load the controls and their engine together only when writing.
export { mount } from "./visualEngine";

const tools = [
  ["heading", "H2", "Heading"], ["bold", "B", "Bold (Ctrl+B)"], ["italic", "I", "Italic (Ctrl+I)"],
  ["list", "•", "Bullet list"], ["code", "</>", "Code block"], ["table", "▦", "Insert table"],
] as const;

interface Props {
  editor: RefObject<VisualEditor | null>;
  locked: boolean;
}

export function WritingToolbar({ editor, locked }: Props) {
  const [link, setLink] = useState(false);
  return <>
    <div className="notes-format-bar" role="toolbar" aria-label={t("Markdown formatting")}>
      {tools.map(([action, glyph, name]) => <button type="button" key={action} className="notes-format-btn"
        aria-label={t(name)} title={t(name)} disabled={locked}
        onMouseDown={event => event.preventDefault()} onClick={() => editor.current?.format(action)}>{glyph}</button>)}
      <button className="notes-format-btn" type="button" disabled={locked}
        aria-expanded={link} onClick={() => setLink(!link)}>{t("Link")}</button>
    </div>
    {link && <form onSubmit={event => {
      event.preventDefault();
      if (locked) return;
      const url = String(new FormData(event.currentTarget).get("url")).trim();
      if (!/^(https?:\/\/|mailto:|zicode-note:\/\/)[^\s]+$/i.test(url)) return;
      const view = editor.current;
      view?.format("link", url, view.selected());
      setLink(false);
    }}>
      <input className="ui-input" name="url" required type="url" aria-label={t("Link")} placeholder="https://"
        pattern="(https?://|mailto:|zicode-note://).+" />
      <button className="ui-button" type="submit" disabled={locked}>{t("Insert link")}</button>
      <button className="ui-button" type="button" onClick={() => setLink(false)}>{t("Cancel")}</button>
    </form>}
  </>;
}
