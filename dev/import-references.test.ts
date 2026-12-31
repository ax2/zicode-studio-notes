// @vitest-environment node
import { expect, it, vi } from "vitest";
import { t } from "@zicode/studio-sdk";
import { importMessage } from "./library/messages";
import { createGateway } from "./gateway";
import { id, item, tar } from "./jex-fixture";
import { mapLinks } from "./library/links";

const local = "zicode-note://book/stop";
const path = "West Gate.md";
const target = (url: string) => url === path ? local : undefined;

it.each([
  ["[Train][west gate]", "[Train]"],
  ["[west gate][]", "[west gate]"],
  ["[West Gate]", "[West Gate]"],
  ["[**Check** [ticket]][WEST   gate]", "[**Check** \\[ticket\\]]"],
  ["[Bus `[5]`][West\tGate]", "[Bus `[5]`]"],
])("maps %s using the original label and definition title", (ref, label) => {
  const body = ref + '\n\n[West Gate]: <West Gate.md> "North \\"Gate\\" (1)"';
  expect(mapLinks(body, target).trimEnd()).toBe(label + '(' + local + ' "North \\"Gate\\" (1)")');
});

it("handles definitions before their uses, CRLF, repeated uses, escapes and inline links", () => {
  const body = "[A]:\r\n  <West Gate.md>\r\n  'Walk south'\r\n\r\n" +
    "[Train][A] / [A][] / [A] [Car](<West Gate.md>) [A](https://example.invalid/)\r\n";
  const result = mapLinks(body, target);
  expect(result.trimStart()).toBe("[Train](" + local + ' "Walk south") / [A](' + local + ' "Walk south") / [A](' +
    local + ' "Walk south") [Car](' + local + ") [A](https://example.invalid/)\r\n");
  expect(result).not.toMatch(/(?<!\r)\n/);
});

it("uses the first definition and does not expose a shadowed one to later readers", () => {
  const source = "[Station][r]\n\n[r]: <West Gate.md>\n[R]: South.md";
  const resolve = vi.fn((url: string) => url === path ? local : "wrong");
  const out = mapLinks(source, resolve);
  expect(out).toContain("[Station](" + local + ")");
  expect(out).not.toContain("wrong");
  expect(out).toContain(source.slice(source.indexOf("[r]:")));
  expect(resolve.mock.calls).toEqual([[path, false]]);
});

it("keeps definitions needed by images and never treats an image as a note", () => {
  const source = "![map][a] [Train][a] ![a][] ![a]\n\n[a]: <West Gate.md>";
  const resolve = vi.fn(target);
  expect(mapLinks(source, resolve)).toBe(source.replace("[Train][a]", "[Train](" + local + ")"));
  expect(resolve).toHaveBeenCalledTimes(1);
});

it("leaves definitions, images, task markers, wiki links, code and escaped examples alone", () => {
  const source = [
    "\\[R] and `[R]`", "", "    [R]", "", "~~~", "[R]", "[hidden]: <West Gate.md>", "~~~",
    "", "- [x] Board", "> `[R]`", "", "[[R]] ![[R]] ![R] [missing] [Book](Other.md)", "",
    "[R]: <West Gate.md>", "[x]: <West Gate.md>", "[unused]: <West Gate.md>", "",
  ].join("\n");
  const resolve = vi.fn((url: string, wiki: boolean) => !wiki ? target(url) : undefined);
  expect(mapLinks(source, resolve)).toBe(source);
  expect(resolve.mock.calls).toEqual([["R", true], ["Other.md", false]]);
});

it("keeps unresolved, ordinary remote and unused definitions verbatim", () => {
  const input = "[remote] [gone][] [other][r]\n\n[remote]: https://example.invalid/\n" +
    "[gone]: Missing.md\n[r]: ../unknown.md\n[not-used]: <West Gate.md>\n";
  expect(mapLinks(input, target)).toBe(input);
});

it("rejects oversized expansion without allocating a repeated long title", () => {
  const text = "[a] ".repeat(80) + "\n\n[a]: <West Gate.md> \"" + "p".repeat(16000) + '"';
  expect(() => mapLinks(text, target)).toThrow(
    importMessage("This library exceeds the standalone import limits. Try a smaller selection or use Studio Desktop."),
  );
});

it("honors the earliest definition when a quote defines the same label first", () => {
  const text = "[Trip][route]\n\n> [route]: <West Gate.md>\n\n[Route]: South.md\n";
  const resolve = vi.fn((url: string) => url === path ? local : "wrong");
  expect(mapLinks(text, resolve)).toBe(text.replace("[Trip][route]", "[Trip](" + local + ")"));
  expect(resolve.mock.calls).toEqual([[path, false]]);
});

it("does not activate escaped references, GFM footnotes or their definitions", () => {
  const sample = "\\[Train][bus] and \\[bus][] [^1]\n\n[bus]: <West Gate.md>\n[^1]: <West Gate.md>";
  const resolve = vi.fn(target);
  expect(mapLinks(sample, resolve)).toBe(sample);
  expect(resolve).not.toHaveBeenCalled();
});

it("preserves a shared image definition inside another reference", () => {
  const text = "[Map][map] [![logo][map]][route]\n\n[map]: <West Gate.md>\n[route]: <West Gate.md>";
  expect(mapLinks(text, target)).toBe(text.replace("[Map][map]", "[Map](" + local + ")"));
});

it("counts a rendered reference once next to direct, wiki and code syntax", () => {
  const text = "[Trip][bus] [Train](<West Gate.md>) [[North]] `[test][bus]`\n\n[bus]: <West Gate.md>";
  const resolve = vi.fn((url: string, wiki: boolean) => wiki ? "wiki" : target(url));
  expect(mapLinks(text, resolve).trimEnd()).toBe("[Trip](" + local + ") [Train](" + local + ") [North](wiki) `[test][bus]`");
  expect(resolve.mock.calls).toEqual([[path, false], [path, false], ["North", true]]);
});

const scope = ["programming", "reference-links"] as const;
const parent = "parent_id: " + id(1) + "\n";

function md(name: string, body: string) {
  return Object.assign(new File([body], name), { webkitRelativePath: "Journey/" + name });
}

function library(kind: string) {
  const api = createGateway(false);
  const load = (body?: string, digest?: string, strategy?: "skip" | "merge" | "overwrite", text = "Board at West.") => {
    if (kind === "folder") {
      const files = [md("Stop.md", text)];
      if (body) files.push(md("Guide.md", body));
      if (!api.importFolder) throw Error("missing directory importer");
      return api.importFolder(...scope, files, digest, strategy);
    }
    const rows = [item(1, 2, "Journey"), item(2, 1, "Stop\n\n" + text, parent)];
    if (body) rows.push(item(3, 1, "Guide\n\n" + body, parent));
    const file = new File([new Uint8Array(tar(...rows))], "Journey.jex");
    if (!api.importExternal) throw Error("missing JEX importer");
    return api.importExternal(...scope, file, digest, undefined, strategy);
  };
  const list = async () => (await api.list(...scope, {})).snapshot?.notes ?? [];
  const address = kind === "folder" ? "Stop.md" : ":/" + id(2);
  const get = async (title: string) => {
    const note = (await list()).find(n => n.title === title);
    if (!note) throw Error("missing note");
    return (await api.get(...scope, note.notebookId, note.id)).note;
  };
  return { list, get, load, address };
}

for (const kind of ["folder", "JEX"]) {
  it.each(["skip", "merge", "overwrite"] as const)("reuses the correct target with " + kind + " %s", async strategy => {
    const { load, get, address, list } = library(kind);
    await load(undefined, (await load()).digest);
    const before = await list();
    const stop = await get("Stop");
    const content = "[Go][bus] [BUS][] [Bus]\n\n[bus]: " + address;
    const preview = await load(content);
    expect(await list()).toEqual(before);
    await load(content, preview.digest, strategy);
    expect(await list()).toHaveLength(before.length + 1);
    const url = "zicode-note://" + stop.notebookId + "/" + stop.id;
    expect((await get("Guide")).content.trimEnd()).toBe("[Go](" + url + ") [BUS](" + url + ") [Bus](" + url + ")");
    expect((await get("Stop")).id).toBe(stop.id);
  });

  it("prevents skipping a reference to an ambiguous " + kind + " destination", async () => {
    const { load, address, list } = library(kind);
    await load(undefined, (await load()).digest);
    await load(undefined, (await load()).digest);
    const before = await list();
    const body = "[go]\n\n[go]: " + address;
    const preview = await load(body);
    expect(preview.ambiguousLinks).toBe(true);
    await expect(load(body, preview.digest, "skip")).rejects.toThrow(
      t("Some links have multiple possible destinations. Import copies to keep links within this batch."),
    );
    expect(await list()).toEqual(before);
  });
}

it("counts only active JEX references in the missing link warning", async () => {
  const { load, get } = library("JEX");
  const missing = ":/" + id(9);
  const source = "[Read][lost] and [LOST][]\n\n`[lost]` ![map][lost]\n\n[lost]: " + missing + "\n[unused]: " + missing;
  const preview = await load(source);
  expect(preview.warnings).toHaveLength(1);
  expect(preview.warnings[0]).toContain("2");
  await load(source, preview.digest);
  expect((await get("Guide")).content).toBe(source);
});
