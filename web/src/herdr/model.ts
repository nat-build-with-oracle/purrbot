// The herdr map's types, and how the page reads it: state colours, tones, the command that reaches a session.
import { type WsBot } from "../lib/api";
import { LOOK } from "../lib/look";
import { t } from "../lib/i18n";

export type Agent = { pane: string; kind: string; status: string; title: string; cwd: string; sessionId: string | null };
export type Space = { id: string; label: string; status: string; focused: boolean; panes: number; branch: string | null; agents: Agent[] };
export type Sess = { name: string; machine: string; via: string | null; host: string | null; running: boolean; error: string | null; workspaces: Space[] };
export type MapData = { machine: string; sessions: Sess[]; cachedAt: number; stale: boolean };

export const dot = (s: string) => (s === "working" ? "bg-amber-500" : s === "blocked" ? "bg-red-500" : s === "idle" || s === "done" ? "bg-emerald-500" : "bg-zinc-400");
export const agentsOf = (s: Sess) => s.workspaces.reduce((n, w) => n + w.agents.length, 0);
export const cmdOf = (s: Sess) => (s.via ? `herdr --machine ${s.via}` : `herdr --session ${s.name}`);

// ── the Live board (the newer looks) ──
// herdr's states as the designs' tones: blocked waits for you, working works, idle and done rest in an open pane
export type Tone = "need" | "work" | "idle" | "rest";
export const toneOf = (s: string): Tone => (s === "blocked" ? "need" : s === "working" ? "work" : s === "idle" || s === "done" ? "idle" : "rest");
export const RANK: Record<Tone, number> = { need: 0, work: 1, idle: 2, rest: 3 };
export const stateWord = (s: string) => (s === "blocked" ? t("needs you") : s);
// "1 agent", "2 agents": a key for the singular and one for the plural, since not every language adds an "s"
export const count = (n: number, one: string, many: string) => t(n === 1 ? one : many, { "@n": n });
// the Claude look's state: a coloured dot and word (Paper: working #5fc48a, needs you #f0b35a, idle grey)
export const WORD: Record<Tone, string> = { need: "text-[#b7791f] dark:text-[#f0b35a]", work: "text-[#2f8a4c] dark:text-[#5fc48a]", idle: "text-soft", rest: "text-faint" };
export const WORD_DOT: Record<Tone, string> = { need: "bg-[#b7791f] dark:bg-[#f0b35a]", work: "bg-[#2f8a4c] dark:bg-[#5fc48a]", idle: "bg-faint", rest: "bg-hint" };
// the card's reading line is set in the Claude look's serif, like the designs' last message
export const SERIF = LOOK === "claude" ? { fontFamily: '"Source Serif 4 Variable", "Sukhumvit Set", Georgia, serif' } : undefined;
// a pane's terminal title starts with Claude Code's spinner glyph; what follows is the session's topic
export const topicOf = (title: string) => title.replace(/^[^\p{L}\p{N}]+/u, "").trim();

export type Live = { s: Sess; w: Space; a: Agent; bot?: WsBot };
