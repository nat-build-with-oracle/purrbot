// Where a turn runs, so its transcript lands with the repo's own (Nat 2026-12-09: "when purrbot talk to who the jsonl
// of claude code should same claude code projects of that repo dir"). Claude Code files a session under
// ~/.claude/projects/<the folder it started in>, so a turn asked for a subfolder (`purrbot ask repo/ψ/writing/books/x`)
// made its own projects folder: 195 of 718 turns on m5 had, none of them next to the repo's sessions. A new session now
// starts at the repo's root (a worktree's own root for a worktree, as `cd` + `claude` there would) and is told the
// folder it was asked for. A resumed session runs where its transcript already is, or Claude Code cannot find it.
import { appendFileSync, existsSync, mkdirSync, readlinkSync, realpathSync, symlinkSync, unlinkSync } from "node:fs";
import { homedir } from "node:os";
import { join, relative } from "node:path";

/** Claude Code's folder name for a cwd: every char outside [A-Za-z0-9] becomes "-" */
export function projectDirName(cwd: string): string {
  return cwd.replace(/[^A-Za-z0-9]/g, "-");
}

export function projectsDir(): string {
  return process.env.CLAUDE_CONFIG_DIR ? join(process.env.CLAUDE_CONFIG_DIR, "projects") : join(homedir(), ".claude", "projects");
}

/** the root of the git checkout holding dir (a linked worktree's own root), or null outside git */
export function gitRoot(dir: string): string | null {
  const p = Bun.spawnSync(["git", "-C", dir, "rev-parse", "--show-toplevel"], { stdout: "pipe", stderr: "ignore" });
  const out = p.exitCode === 0 ? p.stdout.toString().trim() : "";
  return out || null;
}

export interface TurnHome {
  /** where Claude Code runs (its transcript goes under this folder's projects entry) */
  cwd: string;
  /** the folder the caller asked for, relative to cwd; "" when they are the same */
  sub: string;
}

/**
 * New session: the repo root when the asked folder sits inside a repo. Resumed session: the folder whose projects entry
 * holds its transcript (the asked folder, else the root), so `--resume` finds it.
 */
export function turnHome(asked: string, sessionId?: string, root: string | null = gitRoot(asked), projects = projectsDir()): TurnHome {
  // git answers with the real path (/private/tmp on macOS); the caller may have come through a link (/tmp)
  const real = (() => {
    try {
      return realpathSync(asked);
    } catch {
      return asked;
    }
  })();
  if (!root || root === asked || root === real) return { cwd: asked, sub: "" };
  const has = (dir: string) => existsSync(join(projects, projectDirName(dir), `${sessionId}.jsonl`));
  if (sessionId && (has(asked) || !has(root))) return { cwd: asked, sub: "" };
  return { cwd: root, sub: relative(root, real) };
}

/** the line a moved turn gets, so the model works where it was asked */
export function subNote(home: TurnHome, asked: string): string {
  if (!home.sub) return "";
  return `You were asked to work in ${asked} (${home.sub} inside this repo). This session started at the repo root so its history stays with the repo's other sessions: cd into that folder for commands and keep new files there unless the task says otherwise.`;
}

// ~/.purrbot/projects (Nat 2026-12-09: "if not claude code ... go .purrbot"): one place per repo for the sessions that
// are NOT Claude Code's, under the same folder name ~/.claude/projects uses. omp keeps writing its own file
// (~/.omp/agent/sessions/...); purrbot links it here, so resume still works and nothing goes stale. index.jsonl holds
// one line per turn of every engine, Claude Code included, pointing at the real transcript.
export function purrbotHome(): string {
  return process.env.PURRBOT_HOME || join(homedir(), ".purrbot");
}

export interface SessionRecord {
  engine: string;
  session: string;
  cwd: string;
  file: string | null;
  model?: string;
  dest?: string;
  at?: number;
}

/** link a non-Claude transcript into ~/.purrbot/projects/<cwd>/ and add the turn to that folder's index.jsonl */
export function recordSession(r: SessionRecord): string {
  const dir = join(purrbotHome(), "projects", projectDirName(r.cwd));
  mkdirSync(dir, { recursive: true });
  const claude = r.file?.startsWith(projectsDir()) ?? false;
  if (r.file && !claude) {
    const link = join(dir, `${r.session}.jsonl`);
    let there = false;
    try {
      there = readlinkSync(link) === r.file;
    } catch {}
    if (!there) {
      try {
        unlinkSync(link);
      } catch {}
      symlinkSync(r.file, link);
    }
  }
  appendFileSync(join(dir, "index.jsonl"), JSON.stringify({ at: r.at ?? Date.now(), engine: r.engine, session: r.session, model: r.model, dest: r.dest, cwd: r.cwd, file: r.file }) + "\n");
  return dir;
}

/** where a Claude Code session's transcript is */
export function claudeFile(cwd: string, session: string): string {
  return join(projectsDir(), projectDirName(cwd), `${session}.jsonl`);
}
