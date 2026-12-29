import { getLocale } from "@zicode/studio-sdk";

// These messages belong to the standalone importer and load with import-tools.
const zhCN = {
  "Joplin tasks ({count}) will use Markdown checkboxes and UTC dates. No reminders will be set.": "将把 {count} 条 Joplin 待办转为 Markdown 任务，时间按 UTC 显示。不会设置提醒。",
  "Tasks with invalid dates ({count}). Check the times and any unknown completion status.": "有 {count} 条待办的时间无效，请核对日期和未知的完成状态。",
  "Open task": "未完成",
  "Completed": "已完成",
  "Completion unknown": "完成状态未知",
  "Due": "截止时间",
  "Due date unknown": "截止时间未知",
  "Completed at": "完成时间",
  "HTML is converted to Markdown. Layout, styles and interactive elements are omitted.": "网页将转为 Markdown，不保留布局、样式和交互控件。",
  "Joplin HTML notes to convert to Markdown ({count}). Layout and styles may change.": "将把 {count} 篇 Joplin HTML 笔记转为 Markdown，排版和样式可能变化。",
  "HTML notes with no readable text ({count}) will keep their titles and metadata only.": "有 {count} 篇 HTML 笔记没有可读正文，仅保留标题、标签和时间等信息。",
  "Skipped HTML media references ({count}).": "已跳过 HTML 中的 {count} 处媒体引用。",
  "Merged cells keep their text in the top left. Nested tables become text within a cell.": "合并单元格的内容保留在左上角，其余位置留空。嵌套表格转为单元格内的文字。",
  "Evernote text is converted to Markdown. Layout and styles may change.": "印象笔记正文将转为 Markdown，排版和样式可能变化。",
  "This Evernote export is invalid or contains unsupported XML. No notes were imported.": "印象笔记导出文件无效或包含不支持的 XML，未导入任何笔记。",
  "Skipped {count} encrypted section(s).": "已跳过 {count} 段加密内容。",
  "Ignored invalid dates in {count} note(s).": "已忽略 {count} 篇笔记中的无效日期。",
  "Skipped {count} media item(s).": "已跳过 {count} 个图片或附件。",
  "Kept the text of {count} unsupported link(s).": "{count} 个链接无法转换，仅保留文字。",
  "Encrypted section skipped": "已跳过加密内容",
  "Media skipped": "未导入媒体",
  "Could not read the selected file. Choose it again.": "文件读取失败，请重新选择。",
  "Choose a UTF-8 file or a UTF-16 file with a byte order mark.": "请选择 UTF-8 或带 BOM 的 UTF-16 文件。",
  "This file contains binary data.": "文件包含二进制数据，无法作为文本导入。",
  "TXT and HTML files must not exceed 1 MiB.": "TXT 和 HTML 文件不能超过 1 MiB。",
  "Evernote exports must not exceed 8 MiB in standalone mode.": "独立版目前支持 8 MiB 以内的印象笔记导出文件。",
  "Could not read the Joplin file. Choose it again and retry.": "无法读取 Joplin 文件，请重新选择后再试。",
  "Choose a TXT, HTML, JEX or ENEX file.": "请选择 TXT、HTML、JEX 或 ENEX 文件。",
  "Shorten the title “{name}” to {limit} characters or fewer and retry.": "请把“{name}”的标题缩短到 {limit} 个字符以内，再重新导入。",
  "Keep at most {limit} tags on “{name}” in the source and retry.": "请在原笔记“{name}”中保留至多 {limit} 个标签，再重新导入。",
  "Use 1 to {limit} characters per tag on “{name}” in the source and retry.": "请把原笔记“{name}”的每个标签改为 1 至 {limit} 个字符，再重新导入。",
  "This library exceeds the standalone import limits. Try a smaller selection or use Studio Desktop.": "笔记库超出独立版导入限制，请分批选择或使用 Studio 桌面端。",
  "No supported notes found. Choose a library with readable text notes.": "没有可导入的笔记，请选择包含可读文本笔记的笔记库。",
  "Attachments requiring Studio Desktop ({count}). Only text will be imported.": "有 {count} 个附件需要在 Studio 桌面端导入。此处仅导入文本。",
  "Skipped {count} locked or encrypted item(s).": "已跳过 {count} 个锁定或加密的项目。",
  "Skipped {count} unsupported or deleted item(s).": "已跳过 {count} 个已删除或不支持的项目。",
  "{count} item(s) have no matching parent and will be placed at the top level.": "{count} 个项目找不到上级目录，将放在顶层或默认笔记本。",
  "{count} unresolved link(s) will remain as written.": "有 {count} 个链接找不到目标，将保留原文。",
  "Wiki links with multiple matches ({count}) will stay as written. Include a path or extension to choose the target.": "有 {count} 个双链匹配到多个文件，将保留原文。可在源文中补全路径或扩展名来指定目标。",
  "{count} non-Markdown file(s) will be skipped. Use Studio Desktop for attachments.": "将跳过 {count} 个非 Markdown 文件。如需迁移附件，请使用 Studio 桌面端。",
};

export function importMessage(key: keyof typeof zhCN) {
  return getLocale() === "zh-CN" ? zhCN[key] : key;
}
