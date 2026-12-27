// @vitest-environment node
import { expect, it } from "vitest";
import { createGateway } from "./gateway";
import { id, item, tar } from "./jex-fixture";
import { readFolder } from "./library/folder";
import { mapLinks } from "./library/links";

const ref = "[车票](票务.md) [[票务]]";
const changed = "[车票](link) [票务](link)";
const rewrite = (text: string) => mapLinks(text, () => "link");

it.each([
  ["", "", "~~~", "\r\n"],
  ["", "", "\x60\x60\x60", "\r\n"],
  ["> ", "> ", "~~~", "\n"],
  ["> > ", "> > ", "\x60\x60\x60", "\r\n"],
  ["- ", "  ", "~~~", "\n"],
  ["10. ", "    ", "\x60\x60\x60", "\r\n"],
  ["> 1. ", ">    ", "~~~", "\r\n"],
  ["* > ", "  > ", "~~~", "\n"],
])("keeps examples in %j with continuation %j, marker %j and EOL %j", (start, prefix, fence, eol) => {
  const block = [
    start + fence + "markdown", prefix + ref, prefix + fence.slice(1), prefix + ref,
    prefix + fence + "not-a-closer", prefix + ref, prefix + fence + fence[0] + "  ",
  ].join(eol);
  const text = [ref, block, ref].join(eol);
  expect(rewrite(text)).toBe([changed, block, changed].join(eol));
});

it("does not close a plain example on a quoted marker, a list or a different fence", () => {
  const code = ["~~~", "> ~~~", ref, "- ~~~", ref, "\x60\x60\x60", ref, "~~~"].join("\n");
  expect(rewrite(code + "\n" + ref)).toBe(code + "\n" + changed);
});

it.each([["> ~~~", "> "], ["- ~~~", "  "], ["> 1. ~~~", ">    "]])(
  "stops an unclosed %s example at the container boundary", (start, prefix) => {
    const block = start + "\n" + prefix + ref;
    expect(rewrite(block + "\n" + ref)).toBe(block + "\n" + changed);
  },
);

it("keeps blank Windows lines inside list examples without normalizing stored bytes", () => {
  const block = ["- ~~~md", "  " + ref, "", " ", "  " + ref, "  ~~~"].join("\r\n");
  expect(rewrite(block + "\r\n" + ref)).toBe(block + "\r\n" + changed);
});

it("does not let a backtick in a fence info string hide later prose", () => {
  const prose = "\x60\x60\x60demo\x60\x60\x60 " + ref;
  expect(rewrite(prose)).toBe(prose.replace(ref, changed));
});

function file(name: string, content: string) {
  return Object.assign(new File([content], name), { webkitRelativePath: "站务/" + name });
}

it("does not count CRLF code samples as ambiguous folder links", async () => {
  const code = ["~~~", "[[站台]]", "~~~", "> ~~~", "> [[站台]]", "> ~~~"].join("\r\n");
  const library = await readFolder([file("站台.md", "A"), file("站台.markdown", "B"),
    file("示例.md", code + "\r\n[[站台.md]]")]);
  expect(library.warnings).toEqual([]);
  const source = library.books[0].notes.find(row => row.title === "示例")!;
  expect(library.relink(source, () => "link")).toBe(code + "\r\n[站台.md](link)");
});

const scope = ["programming", "code-links"] as const;

function jex(text?: string) {
  const parent = "parent_id: " + id(1) + "\n";
  const members = [item(1, 2, "站务"), item(2, 1, "站台\n\n南侧出站", parent)];
  if (text) members.push(item(3, 1, "示例\n\n" + text, parent));
  return new File([new Uint8Array(tar(...members))], "站务.jex");
}

it("counts and rewrites real Joplin links only after the examples", async () => {
  const api = createGateway(false);
  const sample = "[示例](:/" + id(2) + ") [缺失](:/" + id(8) + ")";
  const code = ["> ~~~", "> " + sample, "> ~~~", "", "- ~~~", "  " + sample, "  ~~~"].join("\n");
  const input = jex(code + "\n" + sample);
  const review = await api.importExternal!(...scope, input);
  expect(review.warnings).toHaveLength(1);
  expect(review.warnings[0]).toContain("1");
  await api.importExternal!(...scope, input, review.digest);
  const rows = (await api.list(...scope, {})).snapshot!.notes;
  const source = rows.find(n => n.title === "示例")!;
  const dest = rows.find(n => n.title === "站台")!;
  const address = "zicode-note://" + dest.notebookId + "/" + dest.id;
  expect((await api.get(...scope, source.notebookId, source.id)).note.content)
    .toBe(code + "\n" + sample.replace(":/" + id(2), address));
});

it("allows skipping duplicate notes when only an example mentions an ambiguous target", async () => {
  const api = createGateway(false);
  const load = (file: File, digest?: string, strategy?: "skip") =>
    api.importExternal!(...scope, file, digest, undefined, strategy);
  const base = jex();
  for (let i = 0; i < 2; i++) await load(base, (await load(base)).digest);
  const link = "[站台](:/" + id(2) + ")";
  const code = "> ~~~\n> " + link + "\n> ~~~";
  expect((await load(jex(code + "\n" + link))).ambiguousLinks).toBe(true);
  const sample = jex(code);
  const review = await load(sample);
  expect(review.ambiguousLinks).toBeFalsy();
  expect((await load(sample, review.digest, "skip")).skippedNotes).toBe(1);
});
