// The Sessions page (web/src/sessions/SessionsPage.tsx, Nat 2026-12-16: "one page that lists the session data, otherwise we
// cannot know whose session is in which project / folder"). One row per session of GET /api/sessions, plus:
//   who      the purrbot user who owns it (origin.ts owner), else the person who started it (by), else "you" for a
//            human turn on this computer, "agent" for an agent's (with its via: cli, talk, sdk, direct ...), "-" unknown
//   project  the repo root: the folder cut before /wt/ (herdr worktrees), /.claude/worktrees/ (Claude Code's own) or
//            /.purrbot-users/ (a person's scratch folder); its name is the last path part
//   folder   what is left after the root: "wt/<x>", ".claude/worktrees/<x>", ".purrbot-users/<login>", or "(root)"
//   engine   claude when the row names none
// Transcripts are never read again here: the list rows and origins.json are all it uses.
import type { Session, SessionTableRow, SessionWho } from "../models/sessions";
import { readOrigins, type OriginEntry } from "./origin";

// the folders that hold copies of a repo inside it: the part after one of these is the folder, the part before the project
const NESTS = ["/wt/", "/.claude/worktrees/", "/.purrbot-users/"];

export type ProjectOf = { project: string; projectName: string; folder: string };

/** where a session ran, as project (repo root) + folder inside it */
export function projectOf(cwd: string | null | undefined): ProjectOf {
  if (!cwd) return { project: "", projectName: "-", folder: "(root)" };
  const clean = cwd.replace(/\/+$/, "") || "/";
  for (const nest of NESTS) {
    const at = clean.indexOf(nest);
    if (at <= 0) continue;
    const root = clean.slice(0, at);
    const first = clean.slice(at + nest.length).split("/")[0];
    return { project: root, projectName: lastPart(root), folder: `${nest.slice(1)}${first}` };
  }
  return { project: clean, projectName: lastPart(clean), folder: "(root)" };
}
const lastPart = (p: string) => p.split("/").filter(Boolean).at(-1) ?? p;

/** whose a session is, from its origins.json entry (none: unknown) */
export function sessionWho(e: OriginEntry | undefined): SessionWho {
  if (!e) return { who: "-", whoKind: "unknown" };
  if (e.owner) return { who: e.owner, whoKind: "owner", ...(e.via ? { via: e.via } : {}) };
  if (e.origin === "human") return { who: e.by && e.by !== "local" && e.by !== "pair" ? e.by : "you", whoKind: "human", ...(e.via ? { via: e.via } : {}) };
  return { who: e.via ? `agent · ${e.via}` : "agent", whoKind: "agent", ...(e.via ? { via: e.via } : {}) };
}

/** the Sessions page's rows, in the order given (newest first) */
export function sessionTable(rows: Session[], origins: Record<string, OriginEntry> = readOrigins()): SessionTableRow[] {
  return rows.map((r) => {
    const where = projectOf(r.cwd);
    return {
      sessionId: r.sessionId,
      title: r.customTitle || r.summary || r.firstPrompt || "",
      ...sessionWho(origins[r.sessionId]),
      ...where,
      cwd: r.cwd ?? null,
      engine: r.engine || "claude",
      ...(r.gitBranch ? { branch: r.gitBranch } : {}),
      ...(r.createdAt ? { createdAt: r.createdAt } : {}),
      lastModified: r.lastModified,
    };
  });
}
