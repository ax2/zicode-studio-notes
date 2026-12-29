import { renderMarkdown } from "@zicode/studio-sdk";
import { expect, it } from "vitest";
import { completeNoteLink, resolveNoteLink, wikilinkMarkdown } from "./note-links";

const ticket = { id: "ticket", notebookId: "here", title: "车票(周末)" };
const short = { ...ticket, id: "old-ticket", title: "车票(周末" };

function preview(source: string) {
  const article = document.createElement("article");
  article.innerHTML = renderMarkdown(wikilinkMarkdown(source));
  const links = Array.from(article.querySelectorAll("a"));
  return { article, links, href: links[0]?.getAttribute("href") ?? "" };
}

it("does not open a shorter title when the closing parenthesis ends a link destination", () => {
  const { article, href } = preview("请到 [[车票(周末)|取票点]] 领票。");
  expect(resolveNoteLink(href, [short, ticket]).target).toEqual(ticket);
  expect(resolveNoteLink(href, [short]).target).toBeUndefined();
  expect(article.textContent).toBe("请到 取票点 领票。");
});

it("still requires an unambiguous match and prefers a unique local title", () => {
  const { href } = preview("[[车票(周末)]]");
  const other = { ...ticket, id: "other", notebookId: "there" };
  const notes = [other, short, ticket];
  expect(resolveNoteLink(href, notes).ambiguous).toBe(true);
  expect(resolveNoteLink(href, notes, "here").target).toEqual(ticket);
  expect(resolveNoteLink(href, notes, "there").target).toEqual(other);
  expect(resolveNoteLink(href, [...notes, { ...ticket, id: "copy" }], "here").ambiguous).toBe(true);
});

it.each([
  "Plan_A_B", "A*B*C", "East ~~closed~~", "Gate (platform (B))", "今天)明天",
  "C:\\Windows\\新建", "Q&A &amp; 5%", "%%ICODE0%%", "https://example.invalid/A_B",
  "车站_\x60车次\x60_站台", "周末%29", "🚊 路线 (#1)?",
])("preserves %s in both the visible text and the destination", title => {
  const { article, links, href } = preview("[[" + title + "]]");
  expect(links).toHaveLength(1);
  expect(resolveNoteLink(href, [{ ...ticket, title }]).target?.id).toBe(ticket.id);
  expect(article.textContent).toBe(title);
  expect(links[0].childElementCount).toBe(0);
});

it("separates adjacent titles, leaves code literal and retains Markdown outside the label", () => {
  const { article, links } = preview("**[[北站_东门]]** [[A*B*C|x_y_z]] \x60[[北站_东门]]\x60 [[车票(周末)|晚班_1]]");
  expect(links.map(a => a.textContent)).toEqual(["北站_东门", "x_y_z", "晚班_1"]);
  expect(article.querySelector("strong a")).toBe(links[0]);
  expect(article.querySelector("code")?.textContent).toBe("[[北站_东门]]");
  expect(article.querySelector("em")).toBeNull();
});

it("uses the same literal alias when completion produces a stable ID", () => {
  const note = { ...ticket, id: "60000000-0000-0000-0000-000000000002", notebookId: "50000000-0000-0000-0000-000000000001" };
  const value = "[[车|取_票_点]]，带水。";
  const { next, cursor } = completeNoteLink({ value, start: 0, cursor: 3 }, { note, duplicate: true });
  expect(next.slice(cursor)).toBe("，带水。");
  const { article, href } = preview(next);
  expect(resolveNoteLink(href, null).target).toEqual({ notebookId: note.notebookId, id: note.id });
  expect(article.textContent).toBe("取_票_点，带水。");
});
