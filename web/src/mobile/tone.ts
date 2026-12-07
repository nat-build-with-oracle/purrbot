// A session's state on the phone screens, and its colours: amber = it asks you, the look's accent = working,
// green = idle. Amber and green are fixed (they mean the same in every look); working follows the look.
import type { SessionInfo } from "../api";

export type Tone = "waiting" | "working" | "idle";

export const TONE: Record<Tone, { row: string; text: string; dot: string; pill: string; label: string }> = {
  waiting: {
    row: "bg-[#fbf3e3] dark:bg-[#33270f]",
    text: "text-[#8a5a12] dark:text-[#f0c36d]",
    dot: "bg-[#b7791f] dark:bg-[#e0a43a]",
    pill: "bg-[#b7791f] text-white dark:bg-[#e0a43a] dark:text-[#241a05]",
    label: "needs you",
  },
  working: { row: "", text: "text-ginger", dot: "bg-ginger", pill: "bg-ginger-wash text-ginger", label: "working" },
  idle: {
    row: "",
    text: "text-[#198154] dark:text-[#6fd39b]",
    dot: "bg-[#198154] dark:bg-[#4cc184]",
    pill: "bg-[#e6f4ec] text-[#198154] dark:bg-[#12301f] dark:text-[#6fd39b]",
    label: "idle",
  },
};

export const toneOf = (id: string, working: string[], waiting: string[]): Tone =>
  waiting.includes(id) ? "waiting" : working.includes(id) ? "working" : "idle";

// needs you first, then working, then the rest by last activity
export function byUrgency(list: SessionInfo[], working: string[], waiting: string[]) {
  const rank = (s: SessionInfo) => ({ waiting: 0, working: 1, idle: 2 })[toneOf(s.sessionId, working, waiting)];
  return [...list].sort((a, b) => rank(a) - rank(b) || b.lastModified - a.lastModified);
}
