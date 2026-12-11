// "Yours" (Nat 2026-12-11: the web was "too much, too messy"). The sessions list holds every session on the machine,
// most of them opened by agents through `purrbot ask` / `talk`. Home and the sidebar's History show the human's own by
// default:
//   - the server says a human started it, or a human spoke in it through purrbot (Session.origin / humanAt, recorded by
//     server/sessions/origin.ts), or
//   - it was opened in this browser (kept here, in localStorage "purrbot-mine").
// Everything else is still one click away ("All").
import type { SessionInfo } from "./api";

const KEY = "purrbot-mine";
const CAP = 300;

function read(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

// a session opened (or started) in this browser: newest first, at most CAP kept
export function markOpened(id: string | null | undefined) {
  if (!id || typeof localStorage === "undefined") return;
  const list = read();
  if (list[0] === id) return;
  try {
    localStorage.setItem(KEY, JSON.stringify([id, ...list.filter((x) => x !== id)].slice(0, CAP)));
  } catch {}
}

export const openedHere = (): Set<string> => new Set(typeof localStorage === "undefined" ? [] : read());

export const isMine = (s: Pick<SessionInfo, "sessionId" | "origin" | "humanAt">, opened: Set<string>): boolean =>
  s.origin === "human" || Boolean(s.humanAt) || opened.has(s.sessionId);

// DISPLAY ONLY, a guess: a session with no record (origin "unknown", from before purrbot recorded who started it) whose
// first words read like an agent's brief: a herdr / maw report line, a BRIEF file, a pane result. Never stored, never
// sent to the server, never used to hide a session: it only puts a small "agent?" mark on a row of the full list.
const AGENT_WORDS = /^(read [\w./-]*brief|[\w-]*brief\.md|pane [\w:]+ |\[?(maw|herdr|kanban|calmhome)\b|<(command|local-command|system)|you are (a|an|the) (helper|sub-?agent|agent)\b)/i;
export function looksAgent(s: Pick<SessionInfo, "origin" | "summary" | "firstPrompt">): boolean {
  if (s.origin === "agent") return true;
  if (s.origin !== "unknown" && s.origin !== undefined) return false;
  const first = (s.firstPrompt || s.summary || "").trim();
  return AGENT_WORDS.test(first) || /[A-Z][A-Z-]+-BRIEF\b/.test(first);
}

// the History filter, kept per browser: "mine" (default) or "all"
const FILTER = "purrbot-history-filter";
export type HistoryFilter = "mine" | "all";
export const readHistoryFilter = (): HistoryFilter => (typeof localStorage !== "undefined" && localStorage.getItem(FILTER) === "all" ? "all" : "mine");
export const saveHistoryFilter = (f: HistoryFilter) => {
  try {
    localStorage.setItem(FILTER, f);
  } catch {}
};
