// Where a turn runs, so its transcript lands with the repo's own (Nat 2026-12-09: "when purrbot talk to who the jsonl
// of claude code should same claude code projects of that repo dir"). Claude Code files a session under
// ~/.claude/projects/<the folder it started in>, so a turn asked for a subfolder (`purrbot ask repo/ψ/writing/books/x`)
// made its own projects folder: 195 of 718 turns on m5 had, none of them next to the repo's sessions. A new session now
// starts at the repo's root (a worktree's own root for a worktree, as `cd` + `claude` there would) and is told the
// folder it was asked for. A resumed session runs where its transcript already is, or Claude Code cannot find it.
import { appendFileSync, existsSync, mkdirSync, readlinkSync, realpathSync, symlinkSync, unlinkSync } from "node:fs";
import { homedir } from "node:os";
import { join, relative, resolve } from "node:path";

/** Claude Code's folder name for a cwd: every char outside [A-Za-z0-9] becomes "-" */
export function projectDirName(cwd: string): string {
  return cwd.replace(/[^A-Za-z0-9]/g, "-");
}

/**
 * The path Claude Code knows a folder by: its links resolved. On macOS /tmp is a link to /private/tmp, and a session
 * started in /tmp/x is filed under -private-tmp-x, never under -tmp-x. A folder that cannot be read comes back as given.
 */
export function realCwd(cwd: string): string {
  try {
    return realpathSync(cwd);
  } catch {
    return cwd;
  }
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
  const real = realCwd(asked);
  if (!root || root === asked || root === real) return { cwd: asked, sub: "" };
  // a transcript is filed under the real path of the folder it ran in (realCwd), so that is the name to look for
  const has = (dir: string) => existsSync(join(projects, projectDirName(dir), `${sessionId}.jsonl`));
  if (sessionId && (has(real) || !has(root))) return { cwd: asked, sub: "" };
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

/** a folder's place in ~/.purrbot/projects (the folder name ~/.claude/projects uses for it) */
export function purrbotProjectDir(cwd: string): string {
  return join(purrbotHome(), "projects", projectDirName(realCwd(cwd)));
}

/**
 * link a non-Claude transcript into ~/.purrbot/projects/<cwd>/ and add the turn to that folder's index.jsonl. An engine
 * plugin's transcript is written there by purrbot itself (engine-sessions.ts): it is the file, so it is not linked.
 */
export function recordSession(r: SessionRecord): string {
  const dir = purrbotProjectDir(r.cwd);
  mkdirSync(dir, { recursive: true });
  const claude = r.file?.startsWith(projectsDir()) ?? false;
  const link = join(dir, `${r.session}.jsonl`);
  if (r.file && !claude && resolve(r.file) !== resolve(link)) {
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

/** the folder Claude Code keeps the sessions of a cwd in: projects/<its real path, every char outside A-Za-z0-9 a dash> */
export function claudeDir(cwd: string): string {
  return join(projectsDir(), projectDirName(realCwd(cwd)));
}

/** where a Claude Code session's transcript is */
export function claudeFile(cwd: string, session: string): string {
  return join(claudeDir(cwd), `${session}.jsonl`);
}

/**
 * Where the transcript of a turn that just ran is. Claude Code names the folder after the real path of the folder it ran
 * in, which its init message reports (initCwd). Without one, the folder the server ran in stands in (cwd), and it is
 * resolved here only when the turn ran on this machine (here): a peer's folder is on the peer, and this disk says
 * nothing about it.
 */
export function turnFile(o: { initCwd?: string | null; cwd: string; here: boolean }, session: string): string {
  const dir = o.initCwd ?? o.cwd;
  return o.here ? claudeFile(dir, session) : join(projectsDir(), projectDirName(dir), `${session}.jsonl`);
}
