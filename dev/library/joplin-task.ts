import { importMessage } from "./messages";

// JEX stores these dates as integer milliseconds. Missing or non-positive
// means unset. Keep a damaged value distinct from an unchecked task.
function taskTime(raw: string) {
  if (!raw) return;
  if (!/^-?\d+$/.test(raw)) return null;
  const ms = Number(raw);
  if (!Number.isSafeInteger(ms) || ms >= Date.UTC(10000, 0, 1)) return null;
  if (ms <= 0) return;
  return new Date(ms).toISOString().replace("T", " ").replace(/(?:\.000)?Z$/, " UTC");
}

export function joplinTask(title: string, get: (name: string) => string) {
  const due = taskTime(get("todo_due"));
  const completed = taskTime(get("todo_completed"));
  const state = completed === null ? importMessage("Completion unknown")
    : completed ? importMessage("Completed") : importMessage("Open task");
  // Never feed a title into the link resolver or renderer as active Markdown.
  const label = title.replace(/[\\[\]*_\x60~|&<>%:]/g, "\\$&");
  const heading = completed === null ? state + " · " + label : "- [" + (completed ? "x" : " ") + "] " + label;
  const times = [];
  if (due === null) times.push(importMessage("Due date unknown"));
  else if (due) times.push(importMessage("Due") + " " + due);
  if (completed) times.push(importMessage("Completed at") + " " + completed);
  return {
    markdown: [heading, ...times].join("\n\n"),
    summary: [state, ...times].join(" · "),
    invalid: due === null || completed === null,
  };
}
