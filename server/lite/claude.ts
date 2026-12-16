// Claude Code as a direct engine (engines.ts): `claude -p --resume <id>` with stream-json in and out, the first
// implementation, moved here from turn.ts (#143) with its behaviour unchanged.
//
// Sessions: ~/.claude/projects/<the folder's real path, every char outside A-Za-z0-9 as "-">/<id>.jsonl (or under
// CLAUDE_CONFIG_DIR). A subfolder's session may be filed under its repo root (session-home.ts).
//
// Who writes a session: a herdr pane whose agent session is that id. herdr's label can be stale: a `claude -p --resume X`
// run inside a pane relabels the pane X while the pane's own Claude Code goes on writing Y (seen 2026-12-15 on the lead
// pane: labelled bf6ffaae, its claude pid's registry said 72241697, the file being written). So a label is checked
// against the live process: the pane's processes (herdr pane process-info) and Claude Code's own registry,
// <config>/sessions/<pid>.json {pid, sessionId}. A pane whose live claude says another session does not hold this one.
// No registry entry for any of its processes (an older Claude Code, a herdr without process-info): the label stands.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { TurnEvent } from "../models/chat";
import type { HerdrAgent } from "../herdr/herdr";
import { herdrArgs } from "../herdr/herdr";
import { herdrEnv } from "../core/env";
import { blocks } from "../engines/turn-blocks";
import { claudeDir, claudeFile, gitRoot, realCwd } from "../sessions/session-home";
import type { DirectArgvPlan, DirectCommand, DirectEngine, DirectHolder, DirectParser, DirectSession } from "./engines";
import { availability } from "./engine-kit";
import { tokensOf } from "../sessions/timings";

/** the claude binary a direct turn runs: PURRBOT_CLAUDE, else `claude` on PATH */
export const claudeBin = () => process.env.PURRBOT_CLAUDE || Bun.which("claude") || null;

/** Claude Code's config folder: CLAUDE_CONFIG_DIR, else ~/.claude */
const configDir = () => process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude");

/** a folder's Claude sessions, newest first, from Claude Code's own files (no server, no SDK) */
export function claudeSessions(folder: string): DirectSession[] {
  const dir = claudeDir(folder);
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return [];
  }
  const cwd = realCwd(folder);
  const out: DirectSession[] = [];
  for (const n of names) {
    if (!n.endsWith(".jsonl")) continue;
    const file = join(dir, n);
    try {
      out.push({ sessionId: n.slice(0, -6), file, mtime: statSync(file).mtimeMs, cwd });
    } catch {}
  }
  return out.sort((a, b) => b.mtime - a.mtime);
}

/** where a session's transcript is: under the folder, or under its repo root (a subfolder's session, session-home.ts) */
export function claudeSessionHome(folder: string, session: string): string | null {
  const real = realCwd(folder);
  if (existsSync(claudeFile(real, session))) return real;
  const root = gitRoot(real);
  return root && existsSync(claudeFile(root, session)) ? root : null;
}

/** the process-info shape herdr answers (only the fields read here) */
type PaneProcesses = { result?: { process_info?: { foreground_process_group_id?: number; shell_pid?: number; foreground_processes?: { pid: number }[] } } };
/** Claude Code's registry entry of one live process (only the fields read here) */
type RegistryEntry = { pid?: number; sessionId?: string; cwd?: string };

/** the pids of a pane's processes (herdr pane process-info), or null when herdr does not say */
async function paneProcesses(pane: HerdrAgent): Promise<number[] | null> {
  if (!Bun.which("herdr")) return null;
  let info: PaneProcesses;
  try {
    const p = Bun.spawn(["herdr", ...herdrArgs(pane.hsession), "pane", "process-info", "--pane", pane.pane], { env: herdrEnv(), stdout: "pipe", stderr: "ignore" });
    const t = setTimeout(() => p.kill(), 4000);
    const out = await new Response(p.stdout).text();
    await p.exited;
    clearTimeout(t);
    info = JSON.parse(out) as PaneProcesses;
  } catch {
    return null;
  }
  const pi = info.result?.process_info;
  if (!pi) return null;
  return [...new Set<number>([...(pi.foreground_processes ?? []).map((x) => x.pid), pi.foreground_process_group_id ?? 0, pi.shell_pid ?? 0].filter((x) => x > 0))];
}

/** the sessions the live Claude Code processes of a pane write, from their registry entries; null: none to read */
export async function paneClaudeSessions(pane: HerdrAgent): Promise<string[] | null> {
  const pids = await paneProcesses(pane);
  if (!pids) return null;
  const found: string[] = [];
  for (const pid of pids) {
    try {
      const r = JSON.parse(readFileSync(join(configDir(), "sessions", `${pid}.json`), "utf8")) as RegistryEntry;
      if (r.pid === pid && r.sessionId) found.push(r.sessionId);
    } catch {}
  }
  return found.length ? found : null;
}

/** a live Claude Code process writing this session, from its registry entry (the label may name another one) */
export function registryHolder(session: string): { pid: number; cwd: string | null } | null {
  let names: string[];
  try {
    names = readdirSync(join(configDir(), "sessions")).filter((n) => /^\d+\.json$/.test(n));
  } catch {
    return null;
  }
  for (const n of names) {
    try {
      const r = JSON.parse(readFileSync(join(configDir(), "sessions", n), "utf8")) as RegistryEntry;
      if (r.sessionId !== session || !r.pid || `${r.pid}.json` !== n) continue;
      try {
        process.kill(r.pid, 0);
        return { pid: r.pid, cwd: r.cwd ?? null };
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === "EPERM") return { pid: r.pid, cwd: r.cwd ?? null }; // alive, another user's
      }
    } catch {}
  }
  return null;
}

/** the pane writing this Claude session, if one really is (the label checked against its live process) */
export async function claudeHolder(session: string, panes: HerdrAgent[]): Promise<HerdrAgent | undefined> {
  for (const p of panes.filter((a) => a.sessionId === session)) {
    const live = await paneClaudeSessions(p);
    if (!live || live.includes(session)) return p;
  }
  return undefined;
}

/** the herdr pane a process runs in, by asking each pane for its processes (only when a live claude was found) */
async function paneOfPid(pid: number, panes: HerdrAgent[]): Promise<HerdrAgent | undefined> {
  for (const p of panes) {
    const info = await paneProcesses(p);
    if (info?.includes(pid)) return p;
  }
  return undefined;
}

// Claude Code's own error line ("Not logged in · Please run /login", a 429 after its retries): an assistant message
// with isApiErrorMessage true. It is no answer (memory: claude-code-api-error-lines)
type StreamAssistant = { type: "assistant"; isApiErrorMessage?: boolean; error?: string; message?: unknown };

const isApiErrorLine = (m: Record<string, unknown>) => m.type === "assistant" && ((m as StreamAssistant).isApiErrorMessage === true || typeof (m as StreamAssistant).error === "string");

function parser(plan: DirectArgvPlan): DirectParser {
  let sawResult = false;
  let apiError = false;
  return {
    stdout(line) {
      let m: Record<string, any>;
      try {
        m = JSON.parse(line);
      } catch {
        return [];
      }
      if (m.type === "system" && m.subtype === "init") return [{ type: "init", sessionId: m.session_id, model: m.model ?? "", cwd: m.cwd ?? plan.cwd, claudeCode: m.claude_code_version ?? "" }];
      if (m.type === "stream_event") {
        const e = m.event as { type: string; delta?: { type: string; text?: string; thinking?: string }; content_block?: { type: string; name?: string } };
        if (e.type === "content_block_delta" && e.delta?.type === "text_delta") return [{ type: "delta", text: e.delta.text ?? "" }];
        if (e.type === "content_block_delta" && e.delta?.type === "thinking_delta") return [{ type: "thinking_delta", text: e.delta.thinking ?? "" }];
        if (e.type === "content_block_start" && e.content_block?.type === "thinking") return [{ type: "phase", phase: "thinking" }];
        if (e.type === "content_block_start" && e.content_block?.type === "text") return [{ type: "phase", phase: "writing" }];
        if (e.type === "content_block_start" && e.content_block?.type === "tool_use") return [{ type: "phase", phase: "tool", tool: e.content_block.name }];
        return [];
      }
      if (m.type === "assistant" || m.type === "user") {
        if (isApiErrorLine(m)) apiError = true;
        return [{ type: m.type, blocks: blocks(m.message) as never }];
      }
      if (m.type === "result") {
        sawResult = true;
        return [
          {
            type: "result",
            // a turn whose reply is Claude Code's error line gave up: error_api, as the CLI's transcript check says too
            subtype: apiError ? "error_api" : String(m.subtype ?? "success"),
            isError: apiError || Boolean(m.is_error),
            sessionId: m.session_id,
            ms: m.duration_ms ?? 0,
            turns: m.num_turns ?? 0,
            costUsd: m.total_cost_usd ?? 0,
            denied: (m.permission_denials ?? []).map((d: { tool_name: string }) => d.tool_name),
            ...(m.duration_api_ms ? { apiMs: m.duration_api_ms } : {}),
            ...(tokensOf(m.usage) ? { tokens: tokensOf(m.usage)! } : {}),
          },
        ];
      }
      return [];
    },
    stderr: () => [],
    end(code, tail): TurnEvent[] {
      if (sawResult) return [];
      const t = tail.slice(-3).join(" · ");
      return [{ type: "error", message: `claude -p exited with code ${code} before a result${t ? `: ${t}` : ""}` }];
    },
  };
}

export const claudeEngine: DirectEngine = {
  id: "claude",
  label: "Claude Code (claude -p)",
  aliases: ["cli", "pool", "oneshot", "claude-code"],
  bin: claudeBin,
  available: () => availability(claudeBin(), "claude"),
  sessions: claudeSessions,
  sessionHome: claudeSessionHome,
  sessionFile: (cwd, session) => claudeFile(cwd, session),
  async heldBy(session, panes): Promise<DirectHolder | null> {
    const p = await claudeHolder(session, panes);
    if (p) return { by: "herdr", pane: p.pane, hsession: p.hsession };
    // no pane labelled with it, yet a live claude writes it (a pane whose label went stale the other way, a terminal)
    const live = registryHolder(session);
    if (!live) return null;
    // which pane, when one runs it: only the panes in its folder are asked for their processes
    const inPane = await paneOfPid(live.pid, panes.filter((a) => !live.cwd || a.cwd === live.cwd));
    return inPane ? { by: "herdr", pane: inPane.pane, hsession: inPane.hsession, pid: live.pid } : { by: "process", pid: live.pid };
  },
  argv(plan): DirectCommand {
    const args = ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--include-partial-messages"];
    if (plan.session) args.push("--resume", plan.session);
    if (plan.model) args.push("--model", plan.model);
    if (plan.permissionMode === "bypassPermissions") args.push("--dangerously-skip-permissions");
    else if (plan.permissionMode === "acceptEdits") args.push("--permission-mode", "acceptEdits");
    return { argv: [plan.bin, ...args], stdin: JSON.stringify({ type: "user", message: { role: "user", content: plan.prompt }, parent_tool_use_id: null }) + "\n", output: "lines" };
  },
  parse: parser,
  apiError(line) {
    try {
      return isApiErrorLine(JSON.parse(line));
    } catch {
      return /Not logged in|Invalid API key|authentication_failed/i.test(line);
    }
  },
};
