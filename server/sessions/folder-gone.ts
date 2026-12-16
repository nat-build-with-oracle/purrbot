// Is a session's folder still on disk? A worktree removed after its PR merged keeps its sessions (real history), but the
// bot page should say "removed" instead of counting it as a live worktree (Nat, 2026-12-16 screenshot: 9 worktrees, most
// already torn down). One stat per distinct folder, cached for a few seconds: the list holds ~200 folders for 3000 rows.
import { existsSync } from "node:fs";

const TTL_MS = 5_000;
const seen = new Map<string, { gone: boolean; at: number }>();

export function folderGone(cwd: string | null | undefined, now = Date.now()): boolean {
  if (!cwd) return false;
  const hit = seen.get(cwd);
  if (hit && now - hit.at < TTL_MS) return hit.gone;
  const gone = !existsSync(cwd);
  seen.set(cwd, { gone, at: now });
  return gone;
}

/** the row with `gone: true` when its folder is no longer on disk (left out otherwise, so old clients see no change) */
export const withGone = <T extends { cwd?: string | null }>(r: T): T & { gone?: true } => (folderGone(r.cwd) ? { ...r, gone: true as const } : r);
