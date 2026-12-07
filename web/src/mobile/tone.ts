// A session's state on the phone screens, and its colours: amber = it asks you, the look's accent = working,
// green = idle. Amber and green are fixed (they mean the same in every look); working follows the look.
import type { SessionInfo } from "../api";
import { isLive, panesBySession, RANK, stateOf, STATE_WORD, type AgentLike, type DeskState } from "../office/model";

export type Tone = "waiting" | "working" | "idle";

export const TONE: Record<Tone, { row: string; text: string; dot: string; pill: string }> = {
  waiting: {
    row: "bg-[#fbf3e3] dark:bg-[#33270f]",
    text: "text-[#8a5a12] dark:text-[#f0c36d]",
    dot: "bg-[#b7791f] dark:bg-[#e0a43a]",
    pill: "bg-[#b7791f] text-white dark:bg-[#e0a43a] dark:text-[#241a05]",
  },
  working: { row: "", text: "text-ginger", dot: "bg-ginger", pill: "bg-ginger-wash text-ginger" },
  idle: {
    row: "",
    text: "text-[#198154] dark:text-[#6fd39b]",
    dot: "bg-[#198154] dark:bg-[#4cc184]",
    pill: "bg-[#e6f4ec] text-[#198154] dark:bg-[#12301f] dark:text-[#6fd39b]",
  },
};

export const toneOf = (id: string, working: string[], waiting: string[]): Tone =>
  waiting.includes(id) ? "waiting" : working.includes(id) ? "working" : "idle";

// needs you first, then working, then the rest by last activity
export function byUrgency(list: SessionInfo[], working: string[], waiting: string[]) {
  const rank = (s: SessionInfo) => ({ waiting: 0, working: 1, idle: 2 })[toneOf(s.sessionId, working, waiting)];
  return [...list].sort((a, b) => rank(a) - rank(b) || b.lastModified - a.lastModified);
}

// the Office's state as a phone colour: amber asks you, the accent works, green for the rest
export const toneOfState = (s: DeskState): Tone => (s === "need" ? "waiting" : s === "work" ? "working" : "idle");

// The Live sheet's rows, in the Office's words and from the same inputs (office/model.ts stateOf): purrbot's own lists
// and each session's herdr pane, so a session working in a pane is "working" here too, and one with no pane is
// "not live", never "idle". What is live comes first (needs you, working, open but idle), then the newest sessions
// that are not live, six rows in all.
export type LiveRow = { s: SessionInfo; state: DeskState; word: string };
export function liveRows(sessions: SessionInfo[], working: string[], waiting: string[], herdr: AgentLike[], rows = 6): { live: LiveRow[]; recent: LiveRow[] } {
  const panes = panesBySession(herdr);
  const wk = new Set(working);
  const wt = new Set(waiting);
  const all = sessions
    .map((s) => {
      const state = stateOf(s.sessionId, { agent: panes.get(s.sessionId), working: wk, waiting: wt });
      return { s, state, word: STATE_WORD[state] };
    })
    .sort((a, b) => RANK[a.state] - RANK[b.state] || b.s.lastModified - a.s.lastModified);
  const live = all.filter((r) => isLive(r.state));
  return { live, recent: all.filter((r) => !isLive(r.state)).slice(0, Math.max(0, rows - live.length)) };
}
