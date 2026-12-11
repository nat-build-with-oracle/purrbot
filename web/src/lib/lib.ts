import { type HerdrAgent, type SessionInfo } from "./api";
import { ago, baseName } from "./util";
import { t } from "./i18n";
import { type Group, botKeyOf, groupByBot, prettyOracle } from "./bots";

export type Route = { page: "home" } | { page: "bots" } | { page: "session"; id: string } | { page: "new"; cwd: string; auth?: string; bot?: string } | { page: "bot"; key: string } | { page: "wbot"; bot: string } | { page: "workspaces" } | { page: "team" } | { page: "herdr" } | { page: "rooms"; room?: string } | { page: "tasks" } | { page: "chats" } | { page: "pair" } | { page: "data" } | { page: "settings" } | { page: "proof" } | { page: "plugins" } | { page: "newbot" } | { page: "office"; demo?: number } | { page: "awaken"; name: string; folder?: string; all?: boolean; at?: number };

export type View = "chat" | "terminal";

export type Info = { gateway: string | null; terminals: { key: string; running: boolean }[]; machine?: string };

export const go = (hash: string) => {
  location.hash = hash;
};

export const titleOf = (s?: SessionInfo) => s?.customTitle || s?.summary || s?.firstPrompt || t("Untitled session");

// Folders mode: the plain list, one group per folder exactly as Claude Code recorded it.
export function plainFolders(list: SessionInfo[]): Group[] {
  const map = new Map<string, Group>();
  for (const s of list) {
    const f = s.cwd ?? "";
    const g = map.get(f) ?? { key: f, name: baseName(f), kind: "folder" as const, folder: f, sessions: [], last: 0, worktrees: 0 };
    g.sessions.push(s);
    g.last = Math.max(g.last, s.lastModified);
    map.set(f, g);
  }
  return [...map.values()].sort((a, b) => b.last - a.last);
}

export const botName = (key: string) => (key.startsWith("oracle:") ? prettyOracle(key.slice(7)) : baseName(key));

export type Bot = Group & { live: HerdrAgent[] };

export function botsFrom(sessions: SessionInfo[], herdr: HerdrAgent[]): Map<string, Bot> {
  const map = new Map<string, Bot>();
  for (const g of groupByBot(sessions)) map.set(g.key, { ...g, live: [] });
  for (const a of herdr) {
    const s = sessions.find((x) => x.sessionId === a.sessionId);
    const k = s?.cwd ? botKeyOf(s.cwd).key : null;
    if (k && map.has(k)) map.get(k)!.live.push(a);
  }
  return map;
}

export const needsYou = (a: HerdrAgent) => a.status === "blocked";

export function botState(b: Bot): { label: string; tone: "need" | "work" | "idle" | "rest" } {
  if (b.live.some(needsYou)) return { label: t("needs you"), tone: "need" };
  if (b.live.some((a) => a.status === "working")) return { label: t("working"), tone: "work" };
  if (b.live.length) return { label: t("live, idle"), tone: "idle" };
  return { label: b.last ? t("last @ago", { "@ago": ago(b.last) }) : t("no sessions yet"), tone: "rest" };
}

// One colour per state on every page, the Office's (office/model.ts, mobile/tone.ts): amber needs you, the look's
// accent is working, green is live and idle, grey is not live. The Bots page had green for working and the sidebar
// yellow, so one bot read "working" in green here and "live, idle" in green in the Office (2026-12-07).
export const TONE = {
  need: "text-[#8a5a12] dark:text-[#f0c36d]",
  work: "text-ginger",
  idle: "text-[#198154] dark:text-[#6fd39b]",
  rest: "text-faint",
};

export const DOT = { need: "bg-[#b7791f] dark:bg-[#e0a43a]", work: "bg-ginger", idle: "bg-[#198154] dark:bg-[#4cc184]", rest: "bg-line" };

// Bots mode, drawn like the herdr sidebar: a status ring and the repo, its branch underneath,
// worktrees hanging off it on tree lines. A row opens its sessions; the name of a repo opens the bot page.
export function statusOf(sessions: SessionInfo[], herdr: HerdrAgent[]) {
  const live = herdr.filter((a) => sessions.some((s) => s.sessionId === a.sessionId));
  if (live.some((a) => a.status === "blocked")) return { glyph: "●", cls: "text-[#b7791f] dark:text-[#e0a43a]", label: t("needs you") };
  if (live.some((a) => a.status === "working")) return { glyph: "◐", cls: "text-ginger", label: t("working") };
  if (live.length) return { glyph: "○", cls: "text-[#198154] dark:text-[#4cc184]", label: t("live, idle") };
  return { glyph: "○", cls: "text-faint", label: t("not running") };
}

// set one hash query key (null removes it); a new history entry, so Back returns
export function setHashParam(key: string, value: string | null) {
  const [base, qs] = location.hash.split("?");
  const q = new URLSearchParams(qs ?? "");
  if (value === null) q.delete(key);
  else q.set(key, value);
  const next = `${base}${q.toString() ? `?${q}` : ""}`;
  if (next !== location.hash) location.hash = next;
}
