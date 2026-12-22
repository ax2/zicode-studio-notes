import notes from "../zh-CN.js";
import shared from "./shared.json";
const dictionary: Record<string, string> = { ...shared, ...notes };
let language = "zh-CN";
export function setLocale(locale: string) { language = locale; }
export function getLocale() { return language; }
export function t(text: string, locale = language) {
  return locale === "zh-CN" ? dictionary[text.trim().replace(/\s+/g, " ")] ?? text : text;
}
