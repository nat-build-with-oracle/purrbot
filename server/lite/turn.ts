// One direct turn: talk to a sleeping Claude Code session with no purrbot server at all (Nat, 2026-12-15).
//
// m5 rebooted and the full server did not come back, so `purrbot ask` / `talk` / `maw purr` all died with "no purrbot
// server answers". A sleeping session needs no server: Claude Code files it under
// ~/.claude/projects/<the folder's real path, every char outside A-Za-z0-9 as "-">/<id>.jsonl, and
// `cd <folder> && claude -p --resume <id>` continues it. This module does only that, and streams the same TurnEvent
// lines the full server's POST /api/turn sends, so the CLI prints a direct turn with its usual code.
//
// Used in process by `purrbot ask|talk --direct` (and as the fallback when the server does not answer), and over HTTP
// by purrbot-lite (bin/purrbot-lite.ts). Nothing else is here: no pool, no queue, no approvals, no plugins.
//
// Two writers on one .jsonl split a session, so a session a herdr pane holds is refused (talk types into that pane
// when the server is up). The folder's own credentials come from its .envrc (direnv exec), else the caller's env.
import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import type { TurnEvent } from "../models/chat";
import type { HerdrAgent } from "../herdr/herdr";
import { herdrAgentsAsync } from "../herdr/herdr";
import { baseEnv } from "../core/env";
import { blocks } from "../engines/turn-blocks";
import { claudeDir, claudeFile, gitRoot, realCwd } from "../sessions/session-home";

/** what one direct turn is asked to do */
export type DirectRequest = {
  /** the folder, as asked (resolved to its real path here) */
  folder: string;
  /** resume this session; none: a new session (the CLI picks the newest one itself, see newestSession) */
  session?: string | null;
  prompt: string;
  model?: string | null;
  /** bypassPermissions | acceptEdits | default; none: the folder's own Claude Code settings */
  permissionMode?: string | null;
};

/** a direct turn, checked and ready to run */
export type DirectPlan = {
  /** where claude runs: the folder's real path, or the repo root a subfolder's session is filed under */
  cwd: string;
  session: string | null;
  prompt: string;
  model: string | null;
  permissionMode: string | null;
  /** the argv, direnv exec in front when the folder has an .envrc */
  argv: string[];
  /** the folder's .envrc is used (direnv exec) */
  direnv: boolean;
};

/** why a direct turn was not started */
export type DirectRefusalKind = "pane" | "no-folder" | "no-session" | "no-claude" | "empty";
export class DirectRefused extends Error {
  readonly kind: DirectRefusalKind;
  /** the pane holding the session, for kind "pane" */
  readonly pane?: HerdrAgent;
  constructor(kind: DirectRefusalKind, message: string, pane?: HerdrAgent) {
    super(message);
    this.name = "DirectRefused";
    this.kind = kind;
    this.pane = pane;
  }
}

/** the Claude Code sessions open in herdr panes on this machine (none when herdr is not installed) */
export async function herdrPanes(): Promise<HerdrAgent[]> {
  if (!Bun.which("herdr")) return [];
  return herdrAgentsAsync().catch(() => []);
}

/** the pane writing this session, if one is */
export async function paneHolding(session: string, panes?: HerdrAgent[]): Promise<HerdrAgent | undefined> {
  return (panes ?? (await herdrPanes())).find((a) => a.sessionId === session);
}

/** one session file of a folder */
export type FolderSession = { sessionId: string; file: string; mtime: number };

/** a folder's sessions, newest first, from Claude Code's own files (no server, no SDK) */
export function folderSessions(folder: string): FolderSession[] {
  const dir = claudeDir(folder);
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return [];
  }
  const out: FolderSession[] = [];
  for (const n of names) {
    if (!n.endsWith(".jsonl")) continue;
    const file = join(dir, n);
    try {
      out.push({ sessionId: n.slice(0, -6), file, mtime: statSync(file).mtimeMs });
    } catch {}
  }
  return out.sort((a, b) => b.mtime - a.mtime);
}

/** the newest session of a folder that no herdr pane holds, or undefined */
export function newestSession(folder: string, held: Set<string>): FolderSession | undefined {
  return folderSessions(folder).find((s) => !held.has(s.sessionId));
}

/** where a session's transcript is: under the folder, or under its repo root (a subfolder's session, session-home.ts) */
export function sessionHome(folder: string, session: string): string | null {
  const real = realCwd(folder);
  if (existsSync(claudeFile(real, session))) return real;
  const root = gitRoot(real);
  return root && existsSync(claudeFile(root, session)) ? root : null;
}

/** the claude binary a direct turn runs: PURRBOT_CLAUDE, else `claude` on PATH */
export const claudeBin = () => process.env.PURRBOT_CLAUDE || Bun.which("claude") || null;

/** check a request and decide how it runs; throws DirectRefused when it may not */
export async function planDirect(req: DirectRequest, panes?: HerdrAgent[]): Promise<DirectPlan> {
  const prompt = req.prompt.trim();
  if (!prompt) throw new DirectRefused("empty", "empty prompt");
  if (!existsSync(req.folder)) throw new DirectRefused("no-folder", `no such folder: ${req.folder}`);
  const bin = claudeBin();
  if (!bin) throw new DirectRefused("no-claude", "no claude on PATH (set PURRBOT_CLAUDE to its path)");
  let cwd = realCwd(req.folder);
  const session = req.session || null;
  if (session) {
    const pane = await paneHolding(session, panes);
    if (pane)
      throw new DirectRefused("pane", `session ${session} is open in herdr ${pane.hsession ?? "default"} ${pane.pane}: two writers would split it. Use talk (types into that pane while the server is up), or start a new session`, pane);
    const home = sessionHome(req.folder, session);
    if (!home) throw new DirectRefused("no-session", `no session ${session} in ${cwd} (looked in ${claudeDir(cwd)})`);
    cwd = home;
  }
  const args = ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--include-partial-messages"];
  if (session) args.push("--resume", session);
  if (req.model) args.push("--model", req.model);
  if (req.permissionMode === "bypassPermissions") args.push("--dangerously-skip-permissions");
  else if (req.permissionMode === "acceptEdits") args.push("--permission-mode", "acceptEdits");
  const direnv = existsSync(join(cwd, ".envrc")) && Boolean(Bun.which("direnv"));
  return { cwd, session, prompt, model: req.model ?? null, permissionMode: req.permissionMode ?? null, argv: [...(direnv ? ["direnv", "exec", cwd] : []), bin, ...args], direnv };
}

/** the env a direct turn runs with: the caller's, without what ties a process to a terminal or a Claude Code session */
export function directEnv(): Record<string, string> {
  return baseEnv();
}

// Claude Code's own error line ("Not logged in · Please run /login", a 429 after its retries): an assistant message
// with isApiErrorMessage true. It is no answer (memory: claude-code-api-error-lines)
type StreamAssistant = { type: "assistant"; isApiErrorMessage?: boolean; error?: string; message?: unknown };

/** run a planned turn: claude's stream-json as TurnEvents. A claude that exits before its result ends with an error event */
export async function* runDirect(plan: DirectPlan, signal?: AbortSignal): AsyncGenerator<TurnEvent> {
  const p = Bun.spawn(plan.argv, { cwd: plan.cwd, env: directEnv(), stdin: "pipe", stdout: "pipe", stderr: "pipe" });
  const stop = () => {
    try {
      p.kill("SIGINT");
    } catch {}
  };
  signal?.addEventListener("abort", stop);
  p.stdin.write(JSON.stringify({ type: "user", message: { role: "user", content: plan.prompt }, parent_tool_use_id: null }) + "\n");
  p.stdin.end();
  const errText = new Response(p.stderr).text();
  const dec = new TextDecoder();
  let rest = "";
  let sawResult = false;
  let apiError = false;
  const convert = (line: string): TurnEvent[] => {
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
      if (m.type === "assistant" && ((m as StreamAssistant).isApiErrorMessage === true || typeof (m as StreamAssistant).error === "string")) apiError = true;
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
        },
      ];
    }
    return [];
  };
  try {
    for await (const chunk of p.stdout) {
      const lines = (rest + dec.decode(chunk, { stream: true })).split("\n");
      rest = lines.pop() ?? "";
      for (const line of lines) if (line.trim()) yield* convert(line);
    }
    if (rest.trim()) yield* convert(rest);
  } finally {
    signal?.removeEventListener("abort", stop);
    if (p.exitCode === null && !sawResult) stop();
  }
  const code = await p.exited;
  if (!sawResult && !signal?.aborted) {
    const tail = (await errText).trim().split("\n").slice(-3).join(" · ");
    yield { type: "error", message: `claude -p exited with code ${code} before a result${tail ? `: ${tail}` : ""}` };
  }
}

/** plan and run in one call; a refusal comes back as one error event */
export async function* directTurn(req: DirectRequest, signal?: AbortSignal): AsyncGenerator<TurnEvent> {
  let plan: DirectPlan;
  try {
    plan = await planDirect(req);
  } catch (e) {
    if (e instanceof DirectRefused) {
      yield { type: "error", message: e.message };
      return;
    }
    throw e;
  }
  yield* runDirect(plan, signal);
}
