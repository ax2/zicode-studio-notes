import { t } from "@zicode/studio-sdk";
import { expect, it } from "vitest";
import { conversationNoteTitle } from "../src/notesLogic";
import { createNotesStore } from "../src/notesStore";
import { createGateway } from "./gateway";

it.each(["🌻", "e\u0301", "🇨🇳", "👩🏽‍💻", "1️⃣", "👨‍👩‍👧‍👦"])("does not split %s in a generated title", cluster => {
  const prefix = "晴".repeat(60 - cluster.length);
  expect(conversationNoteTitle("\n## " + prefix + "天" + cluster + "游记\n正文")).toBe(prefix + "天…");
  expect(conversationNoteTitle(prefix + cluster)).toBe(prefix + cluster);
  expect(conversationNoteTitle(prefix + cluster + "！")).toBe(prefix + cluster + "…");
});

it("keeps empty and short headings readable", () => {
  expect(conversationNoteTitle("\r\n \t\n")).toBe(t("Conversation"));
  expect(conversationNoteTitle(" \n# 春日 🌷\r\n正文")).toBe("春日 🌷");
  expect(conversationNoteTitle("普通短句")).toBe("普通短句");
});

it("saves the unabridged body and respects later explicit titles", async () => {
  const gateway = createGateway(false);
  const target = { sceneId: "programming", workspaceId: "autotitle" };
  const store = createNotesStore({ gateway, getTarget: () => target, isolated: true });
  try {
    await store.getState().load();
    await store.getState().newNote();
    const prefix = "文".repeat(59);
    const content = prefix + "🌻开花\n第二行。\n";
    store.getState().setDraft({ title: "", content });
    await store.getState().saveEditor();
    const first = store.getState().selectedNote!;
    expect(first).toMatchObject({ title: prefix + "…", content });
    store.getState().setDraft({ title: "手填 " + prefix + "🌻" });
    await store.getState().saveEditor(true);
    const { note } = await gateway.get(target.sceneId, target.workspaceId, first.notebookId, first.id);
    expect(note).toMatchObject({ title: "手填 " + prefix + "🌻", content });
    const captured = await store.getState().captureChatExchange({ question: content, answer: "合成答复" });
    expect(captured.title).toBe(prefix + "…");
    expect(captured.content).toContain("🌻开花\n第二行。");
  } finally { store.getState().destroy(); }
});
