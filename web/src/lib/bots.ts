// A bot is where sessions belong: a repo with all of its worktrees.
//  - a path with a `<name>-oracle` segment belongs to that Oracle ("Nexus Oracle");
//  - worktrees join their repo: <repo>/wt/<slug> (herdr-wt), ~/.herdr/worktrees/<repo>/<slug> (herdr),
//    <repo>/.claude/worktrees/<slug> (Claude Code);
//  - any other folder is a bot of its own.
import type { SessionInfo } from "./api";
import { baseName } from "./paths";

const ORACLE = /^[A-Za-z0-9._-]+-oracle$/; // sai-samorn-oracle counts too
const HOST = /^[^.][^/]*\.[A-Za-z]{2,}$/; // github.com, gitlab.com: the folder ghq keeps owners in

// The oracle folder a path belongs to: the first `<name>-oracle` segment that is not an owner right under a forge
// folder. /opt/Code/github.com/nat-build-with-oracle/purrbot is a repo of the org nat-build-with-oracle, not an oracle:
// the old rule made purrbot and every repo of four such orgs one bot, "Nat Build With Oracle" (2026-12-07). The same
// rule is in server.ts (prefKeyOf) and the iOS app (API.swift, SessionInfo.bot).
export function oracleSegment(cwd = ""): string | undefined {
  const parts = cwd.split("/");
  return parts.find((seg, i) => ORACLE.test(seg) && !(i > 0 && HOST.test(parts[i - 1])));
}

export type BotKey = { key: string; name: string; kind: "oracle" | "folder" };
export type Place = { repo: string; worktree: string | null };

// Split a session folder into the repo it belongs to and the worktree inside it.
export function placeOf(where: string | null = ""): Place {
  const cwd = where ?? ""; // the API sends null for a session with no folder
  const herdr = cwd.match(/^(.*\/\.herdr\/worktrees\/[^/]+)\/([^/]+)/);
  if (herdr) return { repo: herdr[1], worktree: herdr[2] };
  const wt = cwd.match(/^(.*?)\/(?:wt|\.claude\/worktrees)\/([^/]+)/);
  if (wt) return { repo: wt[1], worktree: wt[2] };
  return { repo: cwd, worktree: null };
}

export function prettyOracle(seg: string) {
  return seg
    .replace(/-oracle$/, "")
    .split(/[-_.]/)
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .concat("Oracle")
    .join(" ");
}

export function botKeyOf(where: string | null = ""): BotKey {
  const cwd = where ?? "";
  const seg = oracleSegment(cwd);
  if (seg) return { key: `oracle:${seg}`, name: prettyOracle(seg), kind: "oracle" };
  const { repo } = placeOf(cwd);
  return { key: repo, name: baseName(repo), kind: "folder" };
}

export type Group = BotKey & { folder: string; sessions: SessionInfo[]; last: number; worktrees: number };

export function groupByBot(list: SessionInfo[]): Group[] {
  const map = new Map<string, Group>();
  for (const s of list) {
    const k = botKeyOf(s.cwd);
    const g = map.get(k.key) ?? { ...k, folder: "", sessions: [], last: 0, worktrees: 0 };
    g.sessions.push(s);
    g.last = Math.max(g.last, s.lastModified);
    map.set(k.key, g);
  }
  for (const g of map.values()) {
    g.sessions.sort((a, b) => b.lastModified - a.lastModified);
    // a new session starts in the repo itself when we have seen it, else where the newest session ran
    const root = g.sessions.find((s) => !placeOf(s.cwd).worktree);
    g.folder = root?.cwd ?? placeOf(g.sessions[0]?.cwd).repo;
    // only worktrees still on disk count; a removed one keeps its sessions in the list, marked removed (folder-gone.ts)
    g.worktrees = new Set(g.sessions.filter((s) => !s.gone).map((s) => placeOf(s.cwd).worktree).filter(Boolean)).size;
  }
  return [...map.values()].sort((a, b) => b.last - a.last);
}

// The worktree a session ran in, for labels: "quiet-valley-49ed-…", or null at the repo root.
export const worktreeOf = (cwd: string | null = "") => placeOf(cwd).worktree;

// A folder made for a test or a demo: a temp dir, or purrbot's own demo bots. The Bots page folds these away; they
// were a third of the Oracles grid on m5 (Demo Pane, Demo Quiet, hang probe ... beside the real oracles, 2026-12-07).
export const isScratchFolder = (p = "") => /^(?:\/private)?\/tmp\/|^\/opt\/tmp\/|^\/var\/folders\/|\/\.purrbot-bots\/demo\//.test(p);

// Sessions of one bot, grouped by worktree (repo root first), each group newest first.
export type WorktreeGroup = { worktree: string | null; sessions: SessionInfo[]; gone: boolean };
export function byWorktree(sessions: SessionInfo[]): WorktreeGroup[] {
  const map = new Map<string | null, SessionInfo[]>();
  for (const s of sessions) {
    const w = worktreeOf(s.cwd);
    map.set(w, [...(map.get(w) ?? []), s]);
  }
  return [...map.entries()]
    .map(([worktree, list]) => ({ worktree, sessions: list, gone: worktree !== null && list.every((s) => s.gone) }))
    // repo root first, then worktrees on disk, then removed ones; newest first inside each
    .sort((a, b) =>
      a.worktree === null ? -1 : b.worktree === null ? 1 : Number(a.gone) - Number(b.gone) || b.sessions[0].lastModified - a.sessions[0].lastModified,
    );
}

// Pins written before bots existed hold folder paths; read them as bot keys.
export const pinKey = (v: string) => (v.startsWith("oracle:") ? v : botKeyOf(v).key);

// A checkout's label, like herdr's tree: the branch of its newest session, shortened by dropping the
// "-<oracle>-<date>" tail every worktree of a repo shares (meta-video-recap-viral-26nov-thu2026 -> meta-video-recap);
// without a branch, the worktree folder's name, shortened the same way. owner = the oracle's short name.
export function checkoutLabel(worktree: string | null, sessions: SessionInfo[], owner = ""): string {
  const newest = [...sessions].sort((a, b) => b.lastModified - a.lastModified)[0];
  const raw = newest?.gitBranch || worktree || "main";
  const own = owner.replace(/[^a-z0-9-]/g, "");
  let cut = own ? raw.replace(new RegExp(`-${own}(-.*)?$`), "") : raw;
  cut = cut
    .replace(/^worktree-/, "")
    .replace(/-[a-z]+(-issue\d+)?-\d{1,2}[a-z]{3}(-[a-z]{3}\d{4})?$/, "")
    .replace(/-issue\d+$/, "")
    .replace(/-\d{4}-?\d{2}-?\d{2}$/, "");
  return cut || raw;
}
