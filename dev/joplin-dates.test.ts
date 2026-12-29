import { webcrypto } from "node:crypto";
import { getLocale, setLocale } from "@zicode/studio-sdk";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createGateway } from "./gateway";
import { id, item, tar } from "./jex-fixture";
import { readJoplin } from "./library/joplin";

const locale = getLocale();
beforeEach(() => vi.stubGlobal("crypto", webcrypto));
afterEach(() => {
  vi.unstubAllGlobals();
  setLocale(locale);
});

function archive(...entries: string[]) {
  const data = new Uint8Array(tar(item(1, 2, "游记"), ...entries.map((fields, i) =>
    item(i + 2, 1, "旅途" + i + "\n\n散步" + i, "parent_id: " + id(1) + "\n" + fields))));
  return Object.assign(new File([data], "春季.jex"), { arrayBuffer: async () => data.slice().buffer });
}

it.each(["zh-CN", "en"] as const)("warns once per affected note and saves the valid fallback in %s", async lang => {
  setLocale(lang);
  const api = createGateway(false);
  const scope = ["programming", "jex-dates"] as const;
  const load = (file: File, digest?: string, mode?: "skip") => api.importExternal!(...scope, file, digest, undefined, mode);
  const list = async () => (await api.list(...scope, {})).snapshot!;
  const original = await list();
  const make = (day = "23") => archive(
    "user_created_time: 2025-02-29T10:00:00Z\ncreated_time: 2025-02-12T08:00:00Z\n" +
    "user_updated_time: 2026-02-30T08:05:00Z\nupdated_time: 2026-02-" + day + "T17:45:16.125+08:00\n",
    "created_time: 2025-04-10T06:00:00Z\nupdated_time: 2026-04-31T12:15:00Z\n",
    "user_updated_time: 2024-02-29T00:30:00.111+08:00\nupdated_time: 2026-01-01T00:00:00Z\n",
    "",
  );
  const preview = await load(make());
  expect(preview.warnings).toEqual([lang === "zh-CN" ? "已忽略 2 篇笔记中的无效日期。" : "Ignored invalid dates in 2 note(s)."]);
  await expect(load(make("24"), preview.digest)).rejects.toMatchObject({ code: "invalid_parameters" });
  expect(await list()).toEqual(original);
  await load(make(), preview.digest);
  const saved = await list();
  const get = async (title: string) => {
    const row = saved.notes.find(note => note.title === title)!;
    return (await api.get(...scope, row.notebookId, row.id)).note;
  };
  expect(await get("旅途0")).toMatchObject({ createdAt: "2025-02-12T08:00:00.000Z", updatedAt: "2026-02-23T09:45:16.125Z" });
  expect(await get("旅途1")).toMatchObject({ createdAt: "2025-04-10T06:00:00.000Z", updatedAt: "2025-04-10T06:00:00.000Z" });
  expect((await get("旅途2")).updatedAt).toBe("2024-02-28T16:30:00.111Z");
  const undated = await get("旅途3");
  expect(undated.createdAt).toBeDefined();
  expect(undated.updatedAt).toBe(undated.createdAt);
  const repeat = await load(make());
  expect(await load(make(), repeat.digest, "skip")).toMatchObject({ skippedNotes: 4 });
  expect(await list()).toEqual(saved);
});

it.each([
  ["2000-02-29T23:59:59.123-06:30", "2000-03-01T06:29:59.123Z"],
  ["2024-03-01T00:01+08:00", "2024-02-29T16:01:00.000Z"],
  ["1970-01-01T00:00:00Z", "1970-01-01T00:00:00.000Z"],
])("keeps %s using the source calendar before applying its offset", async (raw, iso) => {
  const result = await readJoplin(archive("user_created_time: " + raw + "\ncreated_time: 2026-04-30T09:00:00Z\n"));
  expect(result.books[0].notes[0].createdAt).toBe(iso);
  expect(result.warnings).toEqual([]);
});

it.each([
  "1900-02-29T00:00:00Z", "2026-02-29T00:15:00+08:00", "2026-06-31T23:45:00-09:00",
  "2026-03-01T24:00:00.000Z", "2026-03-01T10:00:00+08:60", "2026-03-01T10:00:00", "not a date",
])("leaves the time unset for invalid input %s", async raw => {
  const result = await readJoplin(archive("updated_time: " + raw + "\n"));
  expect(result.books[0].notes[0].updatedAt).toBeUndefined();
  expect(result.warnings).toHaveLength(1);
});
