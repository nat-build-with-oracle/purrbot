// Codex as a direct engine (engines.ts). Read from codex-cli 0.177.4 on m5, run for real on 2026-12-15:
//
// - `codex exec [opts] --json -` runs one prompt from stdin; `codex exec [opts] resume <id> --json -` continues a
//   session. Options given before `resume` (-s, --skip-git-repo-check) apply to it too.
// - `--json` prints JSONL events: thread.started {thread_id} (= the session id), turn.started, item.started /
//   item.completed {item: agent_message | reasoning | command_execution | file_change | mcp_tool_call | web_search |
//   todo_list | error}, turn.completed {usage}, turn.failed {error.message}, and a top-level error {message}.
//   (Some versions name them thread.resumed and item.created: read as the same.)
//   An item of type "error" is a warning ("ignoring 1 unrecognized configuration setting"), not the end of the turn.
// - Not logged in: no JSON at all, stderr "Error: Not logged in. Run `codex login` or set CODEX_API_KEY." and exit 1.
// - Sessions: $CODEX_HOME/sessions/YYYY/MM/DD/rollout-<time>-<id>.jsonl (CODEX_HOME defaults to ~/.codex); the first
//   line is session_meta with payload.cwd, the real path the session ran in (/private/tmp/... on macOS). Codex also
//   indexes them in $CODEX_HOME/state_<n>.sqlite (threads: id, rollout_path, cwd): read first, because reading the head of
//   every rollout file takes about 2 s on a machine with 12k of them; the files are the fallback.
// - Permissions: `codex exec` never stops to ask (its approvals are off), so purrbot's modes pick the sandbox:
//     --ask   (default)            -s read-only          reads files, runs read-only commands
//     --edits (acceptEdits)        -s workspace-write    may write inside the folder
//     --skip  (bypassPermissions)  --dangerously-bypass-approvals-and-sandbox   only when the caller passed --skip
//     none                         nothing: the sandbox the user's own ~/.codex/config.toml sets (exec's default is read-only)
//   --skip-git-repo-check is always passed: the folder was named by the caller, as with claude -p.
// - Who writes a session: a herdr pane whose agent is codex with that session id. A codex TUI outside herdr, or a
//   `codex exec` running in another shell, is not seen (Codex has no live-process registry like Claude Code's).
import { Database } from "bun:sqlite";
import { closeSync, existsSync, openSync, readdirSync, readSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { TurnBlock, TurnEvent } from "../models/chat";
import { gitRoot, realCwd } from "../sessions/session-home";
import type { DirectArgvPlan, DirectCommand, DirectEngine, DirectHolder, DirectParser, DirectSession } from "./engines";
import { availability, herdrPanesOf } from "./engine-kit";
import { tokensOf } from "../sessions/timings";

/** the codex binary: PURRBOT_CODEX, else `codex` on PATH */
export const codexBin = () => process.env.PURRBOT_CODEX || Bun.which("codex") || null;
/** Codex's home: CODEX_HOME, else ~/.codex */
export const codexHome = () => process.env.CODEX_HOME || join(homedir(), ".codex");

const ID = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.jsonl$/;
const CWD = /"cwd":"((?:[^"\\]|\\.)*)"/;

/** one rollout file found on disk */
type Rollout = { id: string; file: string; mtime: number };
/** a row of Codex's own thread index (state_<n>.sqlite) */
type ThreadRow = { id: string; rollout_path: string; cwd: string };

/** every rollout file under $CODEX_HOME/sessions */
function rollouts(): Rollout[] {
  const out: Rollout[] = [];
  const walk = (d: string) => {
    let entries;
    try {
      entries = readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.startsWith("rollout-")) {
        const m = ID.exec(e.name);
        if (m)
          try {
            out.push({ id: m[1], file: p, mtime: statSync(p).mtimeMs });
          } catch {}
      }
    }
  };
  walk(join(codexHome(), "sessions"));
  return out;
}

/** the cwd a rollout file records (its session_meta line), or null */
export function rolloutCwd(file: string): string | null {
  try {
    const fd = openSync(file, "r");
    const buf = Buffer.alloc(8192);
    const n = readSync(fd, buf, 0, buf.length, 0);
    closeSync(fd);
    const m = CWD.exec(buf.toString("utf8", 0, n));
    return m ? (JSON.parse(`"${m[1]}"`) as string) : null;
  } catch {
    return null;
  }
}

/** Codex's newest thread index, opened read-only, or null */
function stateDb(): Database | null {
  let names: string[];
  try {
    names = readdirSync(codexHome()).filter((n) => /^state_\d+\.sqlite$/.test(n));
  } catch {
    return null;
  }
  const newest = names.sort((a, b) => Number(b.match(/\d+/)![0]) - Number(a.match(/\d+/)![0]))[0];
  if (!newest) return null;
  try {
    return new Database(join(codexHome(), newest), { readonly: true });
  } catch {
    return null;
  }
}

/** what the index knows: the threads of these folders, and how far it is (its newest update, ms) */
type Indexed = { rows: ThreadRow[]; upTo: number };

/** the threads the index has for these folders; null when there is no usable index */
function indexed(cwds: string[]): Indexed | null {
  const db = stateDb();
  if (!db) return null;
  try {
    const rows = db.query(`SELECT id, rollout_path, cwd FROM threads WHERE archived = 0 AND cwd IN (${cwds.map(() => "?").join(",")})`).all(...cwds) as ThreadRow[];
    const max = db.query("SELECT MAX(COALESCE(updated_at_ms, updated_at * 1000)) AS m FROM threads").get() as { m: number | null } | null;
    return { rows, upTo: max?.m ?? 0 };
  } catch {
    return null;
  } finally {
    db.close();
  }
}

/** a folder's Codex sessions, newest first */
export function codexSessions(folder: string): DirectSession[] {
  const real = realCwd(folder);
  const want = [...new Set([real, folder])];
  const index = indexed(want);
  const found: DirectSession[] = [];
  for (const r of index?.rows ?? [])
    try {
      if (existsSync(r.rollout_path)) found.push({ sessionId: r.id, file: r.rollout_path, mtime: statSync(r.rollout_path).mtimeMs, cwd: r.cwd });
    } catch {}
  // the files: all of them when there is no index; with one, only those written after its newest update (a minute of
  // slack), which it may not have caught up with yet
  const seen = new Set(found.map((s) => s.sessionId));
  const since = index ? index.upTo - 60_000 : 0;
  for (const r of rollouts()) {
    if (seen.has(r.id) || r.mtime < since) continue;
    const cwd = rolloutCwd(r.file);
    if (cwd && want.includes(cwd)) found.push({ sessionId: r.id, file: r.file, mtime: r.mtime, cwd });
  }
  return found.sort((a, b) => b.mtime - a.mtime);
}

/** the rollout file of a session id, or null */
export function codexFile(session: string): string | null {
  const db = stateDb();
  if (db)
    try {
      const r = db.query("SELECT rollout_path FROM threads WHERE id = ?").get(session) as { rollout_path?: string } | null;
      if (r?.rollout_path && existsSync(r.rollout_path)) return r.rollout_path;
    } catch {
    } finally {
      db.close();
    }
  return rollouts().find((r) => r.id === session)?.file ?? null;
}

/** where a session runs: the cwd it recorded, when that is this folder (or the repo root it is in) */
export function codexSessionHome(folder: string, session: string): string | null {
  const file = codexFile(session);
  const cwd = file ? rolloutCwd(file) : null;
  if (!cwd) return null;
  const real = realCwd(folder);
  if (cwd === real || cwd === folder) return cwd;
  return cwd === gitRoot(real) ? cwd : null;
}

/** what an item of `codex exec --json` carries (only the fields read here) */
type CodexItem = {
  id?: string;
  type?: string;
  text?: string;
  command?: string;
  aggregated_output?: string;
  exit_code?: number | null;
  status?: string;
  server?: string;
  tool?: string;
  arguments?: unknown;
  query?: string;
  changes?: { path: string; kind: string }[];
  items?: { text: string; completed: boolean }[];
  message?: string;
};
/** one line of `codex exec --json` (only the fields read here) */
type CodexEvent = { type?: string; thread_id?: string; item?: CodexItem; error?: { message?: string }; message?: string; usage?: Record<string, number> };

/** the tool a Codex item stands for, as a tool_use block, or null when it is no tool */
function toolUse(i: CodexItem): TurnBlock | null {
  const id = i.id ?? "";
  if (i.type === "command_execution") return { type: "tool_use", id, name: "Bash", input: { command: i.command ?? "" } };
  if (i.type === "file_change") return { type: "tool_use", id, name: "Edit", input: { changes: i.changes ?? [] } };
  if (i.type === "mcp_tool_call") return { type: "tool_use", id, name: `mcp__${i.server ?? "?"}__${i.tool ?? "?"}`, input: i.arguments ?? {} };
  if (i.type === "web_search") return { type: "tool_use", id, name: "WebSearch", input: { query: i.query ?? "" } };
  if (i.type === "todo_list") return { type: "tool_use", id, name: "TodoWrite", input: { todos: i.items ?? [] } };
  return null;
}

const API_ERROR = /not logged in|codex login|CODEX_API_KEY|401 Unauthorized|unauthorized|usage limit|rate limit|quota|exceeded your|insufficient_quota|429/i;

function parser(plan: DirectArgvPlan): DirectParser {
  const started = Date.now();
  let session = plan.session ?? "";
  let said = false; // an agent_message went out (the next one starts on a new paragraph)
  let done = false;
  let turns = 0;
  const gaveUp = (message: string): TurnEvent[] => {
    done = true;
    return [
      { type: "assistant", blocks: [{ type: "text", text: message }] },
      { type: "result", subtype: "error_api", isError: true, sessionId: session, ms: Date.now() - started, turns, costUsd: 0 },
    ];
  };
  return {
    stdout(line) {
      let e: CodexEvent;
      try {
        e = JSON.parse(line);
      } catch {
        return [];
      }
      if (e.type === "thread.started" || e.type === "thread.resumed") {
        session = e.thread_id ?? session;
        return [{ type: "init", sessionId: session, model: plan.model ?? "codex default", cwd: plan.cwd, claudeCode: "" }];
      }
      if (e.type === "turn.started") {
        turns++;
        return [];
      }
      if ((e.type === "item.started" || e.type === "item.created") && e.item) {
        const t = toolUse(e.item);
        return t ? [{ type: "phase", phase: "tool", tool: (t as { name: string }).name }, { type: "assistant", blocks: [t] }] : e.item.type === "reasoning" ? [{ type: "phase", phase: "thinking" }] : [];
      }
      if (e.type === "item.completed" && e.item) {
        const i = e.item;
        if (i.type === "agent_message" && i.text) {
          const text = (said ? "\n\n" : "") + i.text;
          said = true;
          return [{ type: "phase", phase: "writing" }, { type: "delta", text }, { type: "assistant", blocks: [{ type: "text", text: i.text }] }];
        }
        if (i.type === "reasoning" && i.text) return [{ type: "assistant", blocks: [{ type: "thinking", text: i.text }] }];
        if (i.type === "command_execution")
          return [{ type: "user", blocks: [{ type: "tool_result", toolUseId: i.id ?? "", isError: (i.exit_code ?? 0) !== 0 || i.status === "failed", text: (i.aggregated_output ?? "").slice(0, 4000), images: [] }] }];
        if (toolUse(i)) return [{ type: "user", blocks: [{ type: "tool_result", toolUseId: i.id ?? "", isError: i.status === "failed", text: i.status ?? "", images: [] }] }];
        return []; // an "error" item is a warning; the turn goes on
      }
      if (e.type === "turn.completed") {
        done = true;
        const tokens = tokensOf(e.usage);
        return [{ type: "result", subtype: "success", isError: false, sessionId: session, ms: Date.now() - started, turns: Math.max(turns, 1), costUsd: 0, ...(tokens ? { tokens } : {}) }];
      }
      if (e.type === "turn.failed" || e.type === "error") {
        const message = e.error?.message ?? e.message ?? "codex: the turn failed";
        if (API_ERROR.test(message)) return gaveUp(message);
        done = true;
        return [{ type: "error", message: `codex: ${message}` }];
      }
      return [];
    },
    stderr: () => [],
    end(code, tail) {
      if (done) return [];
      const errLine = tail.filter((l) => !/^\S+Z\s+(WARN|INFO|DEBUG|TRACE)\b/.test(l) && !/^Reading (additional )?(input|prompt) from stdin/.test(l));
      const api = errLine.find((l) => API_ERROR.test(l));
      if (api) return gaveUp(api.replace(/^Error:\s*/, ""));
      const t = errLine.slice(-3).join(" · ");
      return [{ type: "error", message: `codex exec exited with code ${code} before the turn ended${t ? `: ${t}` : ""}` }];
    },
  };
}

export const codexEngine: DirectEngine = {
  id: "codex",
  label: "Codex (codex exec)",
  aliases: ["openai"],
  bin: codexBin,
  available: () => availability(codexBin(), "codex"),
  sessions: codexSessions,
  sessionHome: codexSessionHome,
  sessionFile: (_cwd, session) => codexFile(session),
  async heldBy(session): Promise<DirectHolder | null> {
    const p = (await herdrPanesOf("codex")).find((a) => a.sessionId === session);
    return p ? { by: "herdr", pane: p.pane, hsession: p.hsession } : null;
  },
  argv(plan): DirectCommand {
    const perm =
      plan.permissionMode === "bypassPermissions" ? ["--dangerously-bypass-approvals-and-sandbox"] : plan.permissionMode === "acceptEdits" ? ["-s", "workspace-write"] : plan.permissionMode === "default" ? ["-s", "read-only"] : [];
    const tail = [...(plan.model ? ["-m", plan.model] : []), "--json", "-"];
    return { argv: [plan.bin, "exec", ...perm, "--skip-git-repo-check", ...(plan.session ? ["resume", plan.session, ...tail] : tail)], stdin: plan.prompt, output: "lines" };
  },
  parse: parser,
  apiError: (line) => API_ERROR.test(line),
};
