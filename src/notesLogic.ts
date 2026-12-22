import { t } from "@zicode/studio-sdk";

export const NOTES_PLUGIN_ID = "com.zicode.notes";
export const DEFAULT_NOTEBOOK_ICON = "📓";
export const DEFAULT_NOTE_ICON = "📝";
export const AUTOSAVE_DELAY_MS = 2500;

export interface NoteSource {
  url?: string;
  author?: string;
  publishedAt?: string;
  capturedAt?: string;
  siteName?: string;
  contentHash?: string;
  image?: string;
}

export interface NoteSummary {
  id: string;
  notebookId: string;
  title: string;
  icon?: string;
  updatedAt?: string;
  source?: NoteSource;
  snippet?: string;
  version?: string | number;
  tags?: string[];
}

export interface Note extends NoteSummary {
  content: string;
  previousNotebookIds?: string[];
  tags: string[];
  createdAt?: string;
}

export interface Notebook {
  id: string;
  title: string;
  icon?: string;
  parentId?: string | null;
  noteCount?: number;
}

export interface NotesSnapshot {
  taggedNotes?: Pick<NoteSummary, "id" | "notebookId" | "title" | "tags">[];
  repairNotebookIds?: string[];
  notebookOrder?: string[] | null;
  notebooks: Notebook[];
  notes: NoteSummary[];
  tags: string[];
}

export type NotesMode = "library" | "new-notebook" | "capture" | "trash" | "sync-settings";

export interface TrashEntry {
  notebookId: string;
  notebookTitle?: string;
  note: NoteSummary;
  deletedAt: string;
  deletionTimeKnown?: boolean;
  trashToken?: string;
}

export const BUILTIN_TAGS: Array<[string, string]> = [
  ["inbox", "📥"],
  ["idea", "💡"],
  ["todo", "✅"],
  ["important", "⭐"],
  ["chat", "💬"],
  ["captured", "🌐"],
  ["web-clip", "🌐"],
  ["project", "🚀"],
  ["question", "❓"],
  ["reference", "📚"],
  ["meeting", "🗓️"],
  ["reading", "📖"],
];
export const TAG_ICON_FALLBACK = "🏷️";

const TAG_ICONS = new Map(BUILTIN_TAGS);

export function tagIcon(name: string): string {
  return TAG_ICONS.get(String(name).trim().toLowerCase()) ?? TAG_ICON_FALLBACK;
}

export function builtinTagNames(): string[] {
  return BUILTIN_TAGS.map(([name]) => name);
}

export function allTagSuggestions(existingTags: string[] | undefined): string[] {
  return [...new Set([...(existingTags || []), ...builtinTagNames()])];
}

export const EMOJI_GROUPS: Array<[string, string[]]> = [
  [
    "Smileys",
    [
      "😀",
      "😁",
      "😂",
      "🤣",
      "😊",
      "😇",
      "🙂",
      "😉",
      "😍",
      "🥰",
      "😘",
      "😜",
      "🤪",
      "😎",
      "🤓",
      "🥳",
      "😏",
      "😒",
      "😞",
      "😔",
      "😢",
      "😭",
      "😤",
      "😡",
      "🤯",
      "😳",
      "🥺",
      "😱",
      "🤔",
      "🤗",
      "🤫",
      "🤭",
      "😴",
      "🤤",
      "😷",
      "🤒",
      "🤕",
      "🤑",
      "🤠",
      "👻",
      "💀",
      "👽",
      "🤖",
      "🎃",
    ],
  ],
  [
    "Hand gestures",
    [
      "👍",
      "👎",
      "👌",
      "✌️",
      "🤞",
      "🤟",
      "🤘",
      "🤙",
      "👈",
      "👉",
      "👆",
      "👇",
      "☝️",
      "✋",
      "🤚",
      "🖐️",
      "🖖",
      "👋",
      "🤝",
      "💪",
      "👏",
      "🙌",
      "👐",
      "🤲",
      "🙏",
      "💅",
      "🤳",
    ],
  ],
  [
    "Animals",
    [
      "🐶",
      "🐱",
      "🐭",
      "🐹",
      "🐰",
      "🦊",
      "🐻",
      "🐼",
      "🐨",
      "🐯",
      "🦁",
      "🐮",
      "🐷",
      "🐸",
      "🐵",
      "🐔",
      "🐧",
      "🐦",
      "🐤",
      "🦆",
      "🦅",
      "🦉",
      "🦇",
      "🐺",
      "🐴",
      "🦄",
      "🐝",
      "🦋",
      "🐌",
      "🐞",
      "🐜",
      "🐢",
      "🐍",
      "🦎",
      "🐙",
      "🦑",
      "🦀",
      "🐳",
      "🐬",
      "🐟",
      "🐠",
      "🦈",
      "🐊",
    ],
  ],
  [
    "Food",
    [
      "🍎",
      "🍐",
      "🍊",
      "🍋",
      "🍌",
      "🍉",
      "🍇",
      "🍓",
      "🫐",
      "🍈",
      "🍒",
      "🍑",
      "🥭",
      "🍍",
      "🥥",
      "🥝",
      "🍅",
      "🥑",
      "🥦",
      "🥬",
      "🥒",
      "🌽",
      "🥕",
      "🥔",
      "🍠",
      "🥐",
      "🥯",
      "🍞",
      "🥖",
      "🧀",
      "🥚",
      "🍳",
      "🥓",
      "🥩",
      "🍗",
      "🍖",
      "🌭",
      "🍔",
      "🍟",
      "🍕",
      "🥪",
      "🌮",
      "🌯",
      "🍜",
      "🍝",
      "🍣",
      "🍤",
      "🍚",
      "🍙",
      "🍦",
      "🍨",
      "🍰",
      "🎂",
      "🍫",
      "🍬",
      "🍭",
      "🍿",
      "☕",
      "🍵",
      "🧃",
      "🥤",
      "🍺",
      "🍻",
      "🥂",
      "🍷",
    ],
  ],
  [
    "Activities",
    [
      "⚽",
      "🏀",
      "🏈",
      "⚾",
      "🎾",
      "🏐",
      "🏓",
      "🏸",
      "⛳",
      "🏹",
      "🎣",
      "🥊",
      "🥋",
      "🎽",
      "⛸️",
      "🥌",
      "🛷",
      "🎿",
      "🏂",
      "🏋️",
      "🤸",
      "🤺",
      "🏇",
      "🧘",
      "🏄",
      "🏊",
      "🚣",
      "🧗",
      "🚵",
      "🚴",
      "🏆",
      "🥇",
      "🥈",
      "🥉",
      "🏅",
      "🎫",
      "🎭",
      "🎨",
      "🎬",
      "🎤",
      "🎧",
      "🎼",
      "🎹",
      "🥁",
      "🎷",
      "🎺",
      "🎸",
      "🎻",
      "🎲",
      "🎯",
      "🎳",
      "🎮",
      "🎰",
      "🧩",
    ],
  ],
  [
    "Travel",
    [
      "🚗",
      "🚕",
      "🚙",
      "🚌",
      "🚎",
      "🏎️",
      "🚓",
      "🚑",
      "🚒",
      "🚐",
      "🚚",
      "🚛",
      "🚜",
      "🛵",
      "🏍️",
      "🚲",
      "🛴",
      "🚨",
      "🚡",
      "🚠",
      "🚟",
      "🚃",
      "🚋",
      "🚞",
      "🚝",
      "🚄",
      "🚅",
      "🚈",
      "🚂",
      "🚆",
      "🚇",
      "🚊",
      "🚉",
      "✈️",
      "🛫",
      "🛬",
      "🛩️",
      "💺",
      "🛰️",
      "🚀",
      "🛸",
      "🚁",
      "🛶",
      "⛵",
      "🚤",
      "🛥️",
      "🛳️",
      "⛴️",
      "🚢",
      "⚓",
      "🗺️",
      "🗿",
      "🗼",
      "🏰",
      "🏯",
      "🏟️",
      "🎡",
      "🎢",
      "🎠",
      "⛲",
      "⛱️",
      "🏖️",
      "🏝️",
      "🏜️",
      "🌋",
      "⛰️",
      "🏔️",
      "🗻",
      "🏕️",
      "🏠",
      "🏡",
      "🏘️",
      "🏭",
      "🏢",
      "🏬",
      "🏥",
      "🏦",
      "🏨",
      "🏪",
      "🏫",
      "🏩",
      "💒",
      "🏛️",
      "⛪",
      "🕌",
      "🕍",
      "🛕",
    ],
  ],
  [
    "Objects",
    [
      "⌚",
      "📱",
      "💻",
      "⌨️",
      "🖥️",
      "🖨️",
      "🖱️",
      "📷",
      "📸",
      "📹",
      "🎥",
      "📞",
      "☎️",
      "📟",
      "📠",
      "📺",
      "📻",
      "🎙️",
      "🎚️",
      "🎛️",
      "🧭",
      "⏱️",
      "⏲️",
      "⏰",
      "🕰️",
      "⌛",
      "⏳",
      "📡",
      "🔋",
      "🔌",
      "💡",
      "🔦",
      "🕯️",
      "💸",
      "💵",
      "💴",
      "💶",
      "💷",
      "💰",
      "💳",
      "💎",
      "⚖️",
      "🧰",
      "🔧",
      "🔨",
      "⚒️",
      "🛠️",
      "⛏️",
      "🔩",
      "⚙️",
      "🧱",
      "⛓️",
      "🧲",
      "🔪",
      "🗡️",
      "⚔️",
      "🛡️",
      "🔮",
      "🔭",
      "🔬",
      "💊",
      "💉",
      "🩹",
      "🩺",
      "🌡️",
      "🧻",
      "🧹",
      "🧺",
      "🧽",
      "🧼",
      "🛁",
      "🛏️",
      "🛋️",
      "🪑",
      "🚪",
      "🧳",
      "🛒",
      "🎁",
      "🎈",
      "🎏",
      "🎀",
      "🎊",
      "🎉",
      "🎎",
      "🏮",
      "🎐",
      "🧧",
      "✉️",
      "📩",
      "📨",
      "📧",
      "💌",
      "📥",
      "📤",
      "📦",
      "🏷️",
      "📜",
      "📃",
      "📄",
      "📑",
      "🧾",
      "📊",
      "📈",
      "📉",
      "🗒️",
      "🗓️",
      "📆",
      "📅",
      "🗑️",
      "📇",
      "🗃️",
      "🗳️",
      "📁",
      "📂",
      "🗂️",
      "📰",
      "📓",
      "📔",
      "📒",
      "📕",
      "📗",
      "📘",
      "📙",
      "📚",
      "📖",
      "🔖",
      "🔗",
      "📎",
      "📏",
      "📌",
      "📍",
      "✂️",
      "🖊️",
      "🖋️",
      "✒️",
      "🖌️",
      "🖍️",
      "📝",
      "✏️",
      "🔍",
      "🔎",
      "🔏",
      "🔐",
      "🔒",
      "🔓",
    ],
  ],
  [
    "Symbols",
    [
      "❤️",
      "🧡",
      "💛",
      "💚",
      "💙",
      "💜",
      "🖤",
      "🤍",
      "🤎",
      "💔",
      "💕",
      "💞",
      "💓",
      "💗",
      "💖",
      "💘",
      "💝",
      "🔴",
      "🟠",
      "🟡",
      "🟢",
      "🔵",
      "🟣",
      "🟤",
      "⚫",
      "⚪",
      "🟥",
      "🟧",
      "🟨",
      "🟩",
      "🟦",
      "🟪",
      "🟫",
      "⬛",
      "⬜",
      "🔺",
      "🔻",
      "🔸",
      "🔹",
      "🔶",
      "🔷",
      "♦️",
      "♠️",
      "♣️",
      "♥️",
      "☮️",
      "☯️",
      "✡️",
      "☸️",
      "🕉️",
      "☪️",
      "✝️",
      "☦️",
      "🛐",
      "♈",
      "♉",
      "♊",
      "♋",
      "♌",
      "♍",
      "♎",
      "♏",
      "♐",
      "♑",
      "♒",
      "♓",
      "⛎",
      "✅",
      "❎",
      "⭕",
      "❌",
      "❗",
      "❓",
      "💯",
      "💢",
      "💬",
      "💭",
      "💤",
      "⭐",
      "🌟",
      "✨",
      "⚡",
      "🔥",
      "💧",
      "☀️",
      "🌈",
      "☁️",
      "⛈️",
      "🌧️",
      "❄️",
      "⛄",
      "🌙",
      "🌍",
      "🌎",
      "🌏",
      "🌊",
      "🌌",
      "🪐",
      "💠",
      "🌐",
      "🎵",
      "🎶",
      "🔔",
      "🔕",
      "📢",
      "📣",
      "🛑",
      "🚫",
      "♻️",
      "🆗",
      "🆕",
      "🆙",
      "🆒",
      "🔝",
      "🔚",
      "🔙",
      "🔛",
      "🔜",
      "🕐",
      "🕑",
      "🕒",
      "🕓",
      "🕔",
      "🕕",
      "🕖",
      "🕗",
      "🕘",
      "🕙",
      "🕚",
      "🕛",
    ],
  ],
];

export const ICONS: Record<string, string> = {
  edit: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M11.5 2.5l2 2-7 7-2.8.8.8-2.8 7-7z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>',
  preview:
    '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M1.5 8s2.3-4 6.5-4 6.5 4 6.5 4-2.3 4-6.5 4S1.5 8 1.5 8z" fill="none" stroke="currentColor" stroke-width="1.4"/><circle cx="8" cy="8" r="2" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>',
  chat: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 2.5h10a1 1 0 0 1 1 1V10a1 1 0 0 1-1 1H8l-3.5 2.5V11H3a1 1 0 0 1-1-1V3.5a1 1 0 0 1 1-1z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>',
  image:
    '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8" cy="9" r="1.5"/><path d="m4 17 5-4 3 2 4-5 4 5"/></svg>',
  attach:
    '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M7.5 4.5v6a1.75 1.75 0 0 0 3.5 0v-6.5a3 3 0 0 0-6 0v7a4.2 4.2 0 0 0 8.4 0V5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>',
  save: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 2.5h8l2.5 2.5V13a.5.5 0 0 1-.5.5H3a.5.5 0 0 1-.5-.5V3a.5.5 0 0 1 .5-.5z" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M5.5 13V9h5v4" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>',
  download:
    '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2.5v7M5 6.5l3 3 3-3" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/><path d="M2.5 12.5h11" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>',
  copy: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5.5 2.5h6a1 1 0 0 1 1 1V12a1 1 0 0 1-1 1h-6a1 1 0 0 1-1-1V3.5a1 1 0 0 1 1-1z" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M4 4.5H3.5a1 1 0 0 0-1 1v7a1 1 0 0 0 1 1H10" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>',
  duplicate:
    '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="5.5" y="5.5" width="8" height="8" rx="1" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M10.5 5.5V4a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v5.5a1 1 0 0 0 1 1h1.5" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>',
  trash:
    '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 4.5h10M6.5 4.5V3a.5.5 0 0 1 .5-.5h2a.5.5 0 0 1 .5.5v1.5M4.5 4.5l.7 8.2a1 1 0 0 0 1 .8h3.6a1 1 0 0 0 1-.8l.7-8.2" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>',
  plus: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 3v10M3 8h10" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
  globe:
    '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="5.5" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M2.5 8h11M8 2.5c1.8 1.6 2.7 3.4 2.7 5.5S9.8 11.9 8 13.5C6.2 11.9 5.3 10.1 5.3 8S6.2 4.1 8 2.5z" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>',
  pencil:
    '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10.8 2.8l2.4 2.4-6.6 6.6-3 .6.6-3 6.6-6.6z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>',
  selectNotes: '<svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="m2 4 1.5 1.5L6 2.8M8 4.5h6M2 10l1.5 1.5L6 8.8M8 10.5h6"/></svg>',
  sortNotes: '<svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M4 2.5v11m-2.3-2.3L4 13.5l2.3-2.3M8 4h6M8 7.5h4.5M8 11h3"/></svg>',
  folderPlus:
    '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M1.5 3.5h4l1.5 1.5h6.5a1 1 0 0 1 1 1V12a.5.5 0 0 1-.5.5H2A.5.5 0 0 1 1.5 12V3.5z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M8 7v4M6 9h4" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>',
  close:
    '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
  more: '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="3" cy="8" r="1.2" fill="currentColor"/><circle cx="8" cy="8" r="1.2" fill="currentColor"/><circle cx="13" cy="8" r="1.2" fill="currentColor"/></svg>',
};

export function parseTags(value: string): string[] {
  return String(value || "")
    .split(",")
    .map((tag) => tag.trim().replace(/^#/, ""))
    .filter(Boolean);
}

export function formatDate(value: unknown): string {
  if (!value) return "";
  const date = new Date(String(value));
  if (!Number.isFinite(date.getTime())) return "";
  const sameYear = date.getFullYear() === new Date().getFullYear();
  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    ...(sameYear ? {} : { year: "numeric" }),
  });
}

/** Relative "time ago" for the editor footer; falls back to formatDate. */
export function formatRelativeTime(value: unknown): string {
  if (!value) return "";
  const date = new Date(String(value));
  if (!Number.isFinite(date.getTime())) return "";
  const deltaMs = Date.now() - date.getTime();
  if (deltaMs < 60 * 1000) return t("Just now");
  if (deltaMs < 60 * 60 * 1000) {
    return t("{count}m ago").replace("{count}", String(Math.floor(deltaMs / (60 * 1000))));
  }
  if (deltaMs < 24 * 60 * 60 * 1000) {
    return t("{count}h ago").replace("{count}", String(Math.floor(deltaMs / (60 * 60 * 1000))));
  }
  const now = new Date();
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (
    date.getFullYear() === yesterday.getFullYear() &&
    date.getMonth() === yesterday.getMonth() &&
    date.getDate() === yesterday.getDate()
  ) {
    return t("Yesterday");
  }
  return formatDate(value);
}

/** Rough reading-time estimate for the editor footer (content → minutes). */
export function estimateReadingMinutes(content: string): number {
  if (!content) return 0;
  const cjkCount = (content.match(/[\u3040-\u30ff\u3400-\u9fff]/g) ?? []).length;
  const wordCount = content.split(/\s+/).filter(Boolean).length;
  const minutes = cjkCount / 400 + wordCount / 200;
  if (minutes <= 0) return 0;
  return Math.max(1, Math.round(minutes));
}

export interface HighlightSegment {
  text: string;
  match: boolean;
}

export interface OutlineEntry {
  id: string;
  level: number;
  text: string;
}

/**
 * Assign stable ids to h1-h3 headings inside a rendered preview and return
 * the heading outline. Duplicate headings get unique ids via an occurrence
 * suffix.
 */
export function buildHeadingOutline(root: ParentNode): OutlineEntry[] {
  const headings = Array.from(root.querySelectorAll("h1, h2, h3")) as HTMLElement[];
  const seen = new Map<string, number>();
  return headings.map((heading) => {
    const raw = (heading.textContent ?? "").trim();
    const base =
      raw
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\s-]/gu, "")
        .replace(/\s+/g, "-")
        .slice(0, 60) || "heading";
    const occurrence = seen.get(base) ?? 0;
    seen.set(base, occurrence + 1);
    const id = `note-h-${occurrence === 0 ? base : `${base}-${occurrence + 1}`}`;
    heading.id = id;
    return { id, level: Number(heading.tagName.slice(1)), text: raw };
  });
}

export const NOTE_PREVIEW_READING_LINE = 80;

/**
 * Pick the outline entry whose heading is currently nearest the reading line
 * (default 80px from the viewport top). Falls back to the first entry when no
 * heading has crossed the line yet.
 */
export function findActiveOutlineId(
  items: Array<{ id: string; top: number }>,
  viewportTop: number,
  line = NOTE_PREVIEW_READING_LINE,
): string | null {
  if (items.length === 0) return null;
  let active: { id: string; top: number } | null = null;
  for (const item of items) {
    if (item.top <= viewportTop + line) {
      if (!active || item.top >= active.top) active = item;
    }
  }
  return active?.id ?? items[0].id;
}

/** Split `text` into highlighted/normal segments for a case-insensitive query. */
export function highlightSegments(text: string, query: string): HighlightSegment[] {
  const needle = String(query ?? "")
    .trim()
    .toLowerCase();
  if (!needle || !text) return [{ text, match: false }];
  const haystack = text.toLowerCase();
  const segments: HighlightSegment[] = [];
  let index = 0;
  while (index < text.length) {
    const hit = haystack.indexOf(needle, index);
    if (hit === -1) {
      segments.push({ text: text.slice(index), match: false });
      break;
    }
    if (hit > index) {
      segments.push({ text: text.slice(index, hit), match: false });
    }
    segments.push({ text: text.slice(hit, hit + needle.length), match: true });
    index = hit + needle.length;
  }
  return segments;
}

export function conversationNoteTitle(value: string): string {
  const line = String(value)
    .split(/\r?\n/)
    .map((part) => part.trim())
    .filter(Boolean)[0];
  if (!line) return t("Conversation");
  const title = line.replace(/^#{1,6}\s+/, "");
  return title.length > 60 ? `${title.slice(0, 60)}…` : title;
}

export function safeFileName(value: string): string {
  return String(value || "notes")
    .replace(/[\\/:*?"<>|]+/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
}

export function stripMarkdown(text: string): string {
  return String(text || "")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/(\*\*|__)(.*?)\1/g, "$2")
    .replace(/(\*|_)(.*?)\1/g, "$2")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^\s*[-*+]\s+/gm, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function sortNotesByRelevance<T extends { title: string }>(notes: T[], query: string): T[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return notes;
  return [...notes].sort((left, right) => {
    const leftTitle = left.title.toLowerCase().includes(needle) ? 0 : 1;
    const rightTitle = right.title.toLowerCase().includes(needle) ? 0 : 1;
    return leftTitle - rightTitle;
  });
}

/** Minimal YAML frontmatter for a portable single-note Markdown export. */
export function noteFrontmatter(title: string, tags: string[], source?: string): string {
  const lines = ["---", `title: ${JSON.stringify(title)}`];
  if (tags.length > 0) {
    lines.push("tags:");
    for (const tag of tags) lines.push(`  - ${tag}`);
  }
  if (source) {
    lines.push(`source: ${JSON.stringify(source)}`);
  }
  lines.push("---", "");
  return lines.join("\n");
}

export function buildChildrenByParent(notebooks: Notebook[]): Map<string | null, Notebook[]> {
  const childrenByParent = new Map<string | null, Notebook[]>();
  for (const notebook of notebooks) {
    const key = notebook.parentId ?? null;
    const siblings = childrenByParent.get(key) ?? [];
    siblings.push(notebook);
    childrenByParent.set(key, siblings);
  }
  return childrenByParent;
}
