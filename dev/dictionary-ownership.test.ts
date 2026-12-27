import { expect, it } from "vitest";
import { t } from "@zicode/studio-sdk";
import shared from "../sdk/shared.json";
import notes from "../zh-CN.js";

it("keeps shared labels out of the desktop Notes dictionary", () => {
  expect(Object.keys(notes).filter(key => Object.hasOwn(shared, key))).toEqual([]);
  for (const [label, translated] of [
    ["Previous page", "上一页"],
    ["Next page", "下一页"],
    ["Choose a notebook", "选择笔记本"],
  ]) {
    expect(shared).toHaveProperty(label, translated);
    expect(t(label, "zh-CN")).toBe(translated);
    expect(t(label, "en")).toBe(label);
  }
});
