// What New chat's folder picker lists (chat/NewChatPick.tsx), kept free of the DOM so it can be tested: the bots you
// used last, the oracles, and every repo in the ghq tree (server /api/repos), one row per folder.
//
// Before (2026-12-07), Classic's New chat had one way to choose where a session runs: type the whole path into a small
// box at the bottom of the composer. Nat: "the new chat is shitty". Now a search box finds a repo by any part of its
// name or path, and a typed path still works ("Use this folder").
import { type SessionInfo } from "../lib/api";
import { t } from "../lib/i18n";
import { type Group, botKeyOf, groupByBot, isScratchFolder } from "../lib/bots";

export type FolderRow = {
  folder: string; // where the session starts
  name: string; // the bot's name ("Neo Oracle", "purrbot")
  kind: "recent" | "oracle" | "repo" | "path";
  last?: number; // newest session in it (ms)
  sessions?: number;
};

const norm = (s: string) => s.toLowerCase();

// The picker with an empty search: the bots used last, then the oracles not already listed. Demo and temp folders
// stay out (the Bots page folds them away too).
export function startRows(sessions: SessionInfo[], recent = 6, oracles = 8): { recent: FolderRow[]; oracles: FolderRow[] } {
  const groups = groupByBot(sessions).filter((g) => g.folder && !isScratchFolder(g.folder));
  const row = (g: Group, kind: FolderRow["kind"]): FolderRow => ({ folder: g.folder, name: g.name, kind, last: g.last, sessions: g.sessions.length });
  const top = groups.slice(0, recent).map((g) => row(g, "recent"));
  const seen = new Set(top.map((r) => r.folder));
  const orc = groups
    .filter((g) => g.kind === "oracle" && !seen.has(g.folder))
    .slice(0, oracles)
    .map((g) => row(g, "oracle"));
  return { recent: top, oracles: orc };
}

// A typed path rather than a search: "/opt/x", "~/x", "~"
export const looksLikePath = (q: string) => /^(?:\/|~(?:\/|$))/.test(q.trim());

// How well a row answers the words typed; 0 = not at all. Every word must appear in the name or the path; a name that
// starts with the first word ranks first, then a name that has it, then the path's last part, then anywhere in the
// path. Bots you used rank above a repo you never opened.
export function score(row: FolderRow, q: string): number {
  const words = norm(q).split(/\s+/).filter(Boolean);
  if (!words.length) return 0;
  const name = norm(row.name);
  const path = norm(row.folder);
  const tail = path.split("/").filter(Boolean).pop() ?? "";
  if (!words.every((w) => name.includes(w) || path.includes(w))) return 0;
  const w0 = words[0];
  const base = name.startsWith(w0) || tail.startsWith(w0) ? 400 : name.includes(w0) ? 300 : tail.includes(w0) ? 200 : 100;
  const used = row.kind === "recent" || row.kind === "oracle" ? 50 : 0;
  // a demo or temp folder still answers, below every real one (/opt/tmp/neo came before Neo Oracle for "neo")
  const scratch = isScratchFolder(row.folder) ? 350 : 0;
  // the shorter name wins a tie: "purrbot" before "purrbot-ios-tests" for "purr"
  return base + used - scratch - Math.min(40, tail.length) / 100;
}

// The rows for a search: the bots you used (every one, not only the recent few) and the ghq repos, one row per folder,
// best first. A repo that is also a bot shows once, as the bot. A typed path comes first as "Use this folder".
export function searchRows(q: string, sessions: SessionInfo[], repos: string[], limit = 40): FolderRow[] {
  const query = q.trim();
  if (!query) return [];
  const bots: FolderRow[] = groupByBot(sessions)
    .filter((g) => g.folder)
    .map((g) => ({ folder: g.folder, name: g.name, kind: g.kind === "oracle" ? "oracle" : "recent", last: g.last, sessions: g.sessions.length }));
  const have = new Set(bots.map((b) => b.folder));
  const all = [...bots, ...repos.filter((r) => !have.has(r)).map((r): FolderRow => ({ folder: r, name: botKeyOf(r).name, kind: "repo" }))];
  const hits = all
    .map((r) => ({ r, s: score(r, query) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || (b.r.last ?? 0) - (a.r.last ?? 0) || a.r.folder.localeCompare(b.r.folder))
    .slice(0, limit)
    .map((x) => x.r);
  if (!looksLikePath(query)) return hits;
  return [{ folder: query, name: t("Use this folder"), kind: "path" }, ...hits.filter((h) => h.folder !== query)];
}
