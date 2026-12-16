// Engine "omp": one turn with oh-my-pi (`omp -p --mode json`), resumed by session id (`--resume <id>`).
// omp's events are translated into the Agent SDK's message shapes (system/init, stream_event, assistant, user
// tool results, result), so the turn loop in server.ts and the page read them unchanged.
// omp keeps its own sessions in ~/.omp/agent/sessions/<dir>/<time>_<id>.jsonl: listed here for the sidebar, and
// read back as history in the same shapes.
// Approvals: -p cannot ask a person. Ask = omp's always-ask (the tool is refused with a note), Accept edits =
// write, Skip all = yolo.
import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { existsSync, openSync, readFileSync, readSync, closeSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { dlog } from "../core/debug";

const ROOT = join(homedir(), ".omp", "agent", "sessions");
export const ompBin = () => Bun.which("omp-zai") ?? Bun.which("omp") ?? "omp"; // omp-zai: omp on Z.ai GLM, key from pass

type OmpBlock = { type: string; text?: string; thinking?: string; id?: string; name?: string; arguments?: unknown };
type OmpMessage = { role: string; content?: OmpBlock[] | string; toolCallId?: string; isError?: boolean; model?: string; usage?: OmpUsage };
// what omp reports a message used (only the fields read here)
type OmpUsage = { input?: number; output?: number; cacheRead?: number; cacheWrite?: number; cost?: { total?: number } };

// one omp message as the SDK's {type, message} (Claude content blocks)
export function ompToSdk(m: OmpMessage): { type: "assistant" | "user"; message: { role: string; content: unknown[]; model?: string } } | null {
  const content = typeof m.content === "string" ? [{ type: "text", text: m.content }] : (m.content ?? []);
  if (m.role === "assistant")
    return {
      type: "assistant",
      message: {
        role: "assistant",
        model: m.model,
        content: content.map((b) =>
          b.type === "toolCall" ? { type: "tool_use", id: b.id, name: b.name, input: b.arguments ?? {} } : b.type === "thinking" ? { type: "thinking", thinking: b.thinking ?? "" } : { type: "text", text: b.text ?? "" },
        ),
      },
    };
  if (m.role === "toolResult") return { type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: m.toolCallId, is_error: Boolean(m.isError), content }] } };
  if (m.role === "user") return { type: "user", message: { role: "user", content: content.map((b) => ({ type: "text", text: b.text ?? "" })) } };
  return null;
}

export type OmpTurn = {
  model?: string; // an omp selector (provider/id[:thinking]); anything else (a Claude alias) is left out
  cwd: string;
  env: Record<string, string>;
  prompt: string;
  resume?: string | null;
  permissionMode: string;
  append?: string;
  signal: AbortSignal;
  onStderr: (s: string) => void;
  log: string | null;
};

export function ompArgs(t: Pick<OmpTurn, "cwd" | "resume" | "permissionMode" | "append" | "prompt" | "model">) {
  const mode = t.permissionMode === "bypassPermissions" ? "yolo" : t.permissionMode === "acceptEdits" ? "write" : "always-ask";
  const a = ["-p", "--mode", "json", "--no-title", "--approval-mode", mode, "--cwd", t.cwd];
  if (t.resume) a.push("--resume", t.resume);
  if (t.model?.includes("/")) a.push("--model", t.model);
  if (t.append) a.push("--append-system-prompt", t.append);
  a.push(t.prompt);
  return a;
}

export async function* ompTurn(t: OmpTurn): AsyncGenerator<SDKMessage> {
  const bin = ompBin();
  const args = ompArgs(t);
  dlog("omp.spawn", t.log, { bin, args: args.map((x) => (x.length > 200 ? `${x.slice(0, 200)}…` : x)) });
  // stdin closed: omp -p waits forever on an open pipe
  const p = Bun.spawn([bin, ...args], { cwd: t.cwd, env: t.env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const stop = () => {
    try {
      p.kill("SIGINT");
    } catch {}
  };
  t.signal.addEventListener("abort", stop);
  (async () => {
    const dec = new TextDecoder();
    for await (const chunk of p.stderr) t.onStderr(dec.decode(chunk));
  })();
  const started = Date.now();
  let session = t.resume ?? "", model = "", turns = 0, cost = 0, ended = false, block = 0;
  const used = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }; // the turn's tokens, summed over its messages
  const ev = (event: unknown) => ({ type: "stream_event", event, session_id: session, parent_tool_use_id: null, uuid: crypto.randomUUID() }) as unknown as SDKMessage;
  const dec = new TextDecoder();
  let rest = "";
  for await (const chunk of p.stdout) {
    const lines = (rest + dec.decode(chunk, { stream: true })).split("\n");
    rest = lines.pop() ?? "";
    for (const line of lines) {
      if (!line.startsWith("{")) continue;
      let d: { type: string; id?: string; cwd?: string; message?: OmpMessage; assistantMessageEvent?: { type: string; delta?: string } };
      try {
        d = JSON.parse(line);
      } catch {
        continue;
      }
      if (d.type === "session" && d.id) {
        session = d.id;
        yield { type: "system", subtype: "init", session_id: d.id, cwd: d.cwd ?? t.cwd, model: "omp", claude_code_version: "omp", tools: [], mcp_servers: [], permissionMode: t.permissionMode, apiKeySource: "none", slash_commands: [], output_style: "default", uuid: crypto.randomUUID() } as unknown as SDKMessage;
      } else if (d.type === "message_update" && d.assistantMessageEvent) {
        const e = d.assistantMessageEvent;
        if (e.type === "text_start") yield ev({ type: "content_block_start", index: block++, content_block: { type: "text", text: "" } });
        else if (e.type === "thinking_start") yield ev({ type: "content_block_start", index: block++, content_block: { type: "thinking", thinking: "" } });
        else if (e.type === "toolcall_start") yield ev({ type: "content_block_start", index: block++, content_block: { type: "tool_use", name: "tool", id: "" } });
        else if (e.type === "text_delta") yield ev({ type: "content_block_delta", index: block, delta: { type: "text_delta", text: e.delta ?? "" } });
        else if (e.type === "thinking_delta") yield ev({ type: "content_block_delta", index: block, delta: { type: "thinking_delta", thinking: e.delta ?? "" } });
      } else if (d.type === "message_end" && d.message) {
        if (d.message.role === "assistant") {
          turns++;
          model = d.message.model ?? model;
          cost += d.message.usage?.cost?.total ?? 0;
          for (const k of ["input", "output", "cacheRead", "cacheWrite"] as const) used[k] += d.message.usage?.[k] ?? 0;
        }
        if (d.message.role === "user") continue; // the page already shows what was typed
        const m = ompToSdk(d.message);
        if (m) yield { ...m, session_id: session, parent_tool_use_id: null, uuid: crypto.randomUUID() } as unknown as SDKMessage;
      } else if (d.type === "agent_end") {
        ended = true;
        yield { type: "result", subtype: "success", session_id: session, duration_ms: Date.now() - started, duration_api_ms: 0, num_turns: turns, total_cost_usd: cost, is_error: false, result: "", usage: used, permission_denials: [], uuid: crypto.randomUUID() } as unknown as SDKMessage;
      }
    }
  }
  const code = await p.exited;
  t.signal.removeEventListener("abort", stop);
  if (!ended && t.signal.aborted)
    yield { type: "result", subtype: "error_during_execution", session_id: session, duration_ms: Date.now() - started, num_turns: turns, total_cost_usd: cost, is_error: true, permission_denials: [], uuid: crypto.randomUUID() } as unknown as SDKMessage;
  else if (!ended) throw new Error(`omp exited with code ${code} before the turn ended (see Debug: claude.stderr)`);
  dlog("omp.done", session || t.log, { model, turns, code });
}

// ── omp sessions for the sidebar and history ──────────────────────────────────────────────────────────────
export type OmpSessionInfo = { sessionId: string; summary: string; lastModified: number; createdAt?: number; cwd?: string; customTitle?: string; firstPrompt?: string; engine: "omp" };
const listCache = new Map<string, { mtime: number; info: OmpSessionInfo | null }>();

function head(file: string, bytes = 96 * 1024) {
  const fd = openSync(file, "r");
  try {
    const buf = Buffer.alloc(bytes);
    const n = readSync(fd, buf, 0, bytes, 0);
    return buf.subarray(0, n).toString("utf8");
  } finally {
    closeSync(fd);
  }
}

function infoOf(file: string, mtime: number): OmpSessionInfo | null {
  let id = "", cwd = "", created = 0, title = "", first = "";
  for (const line of head(file).split("\n")) {
    if (!line.startsWith("{")) continue;
    let d: { type: string; id?: string; cwd?: string; timestamp?: string; title?: string; message?: OmpMessage };
    try {
      d = JSON.parse(line);
    } catch {
      continue;
    }
    if (d.type === "title" && d.title?.trim()) title = d.title.trim();
    else if (d.type === "session") (id = d.id ?? ""), (cwd = d.cwd ?? ""), (created = Date.parse(d.timestamp ?? "") || 0);
    else if (d.type === "message" && d.message?.role === "user" && !first) {
      const c = d.message.content;
      first = (typeof c === "string" ? c : (c ?? []).map((b) => b.text ?? "").join(" ")).trim();
      break;
    }
  }
  if (!id) return null;
  return { sessionId: id, summary: title || first.slice(0, 120) || "omp session", lastModified: mtime, createdAt: created, cwd, customTitle: title || undefined, firstPrompt: first.slice(0, 200), engine: "omp" };
}

const dirKey = (cwd: string) => `--${cwd.replace(/^\//, "").replace(/\//g, "-")}--`;

export function listOmpSessions(dir?: string, limit = 50): OmpSessionInfo[] {
  if (!existsSync(ROOT)) return [];
  const out: OmpSessionInfo[] = [];
  const dirs = dir ? [dirKey(dir)] : [...new Bun.Glob("*").scanSync({ cwd: ROOT, onlyFiles: false })];
  for (const d of dirs) {
    const base = join(ROOT, d);
    if (!existsSync(base)) continue;
    for (const f of new Bun.Glob("*.jsonl").scanSync({ cwd: base })) {
      const file = join(base, f);
      let mtime = 0;
      try {
        mtime = statSync(file).mtimeMs;
      } catch {
        continue;
      }
      let c = listCache.get(file);
      if (!c || c.mtime !== mtime) listCache.set(file, (c = { mtime, info: infoOf(file, mtime) }));
      if (c.info && (!dir || c.info.cwd === dir)) out.push(c.info);
    }
  }
  return out.sort((a, b) => b.lastModified - a.lastModified).slice(0, limit);
}

export function ompSessionFile(id: string): string | null {
  if (!/^[0-9a-f-]{36}$/.test(id) || !existsSync(ROOT)) return null;
  for (const f of new Bun.Glob(`*/*_${id}.jsonl`).scanSync({ cwd: ROOT })) return join(ROOT, f);
  return null;
}

export function ompHistory(id: string) {
  const file = ompSessionFile(id);
  if (!file) return null;
  const out: { type: "assistant" | "user"; uuid: string; message: { role: string; content: unknown[]; model?: string } }[] = [];
  for (const line of readFileSync(file, "utf8").split("\n")) {
    if (!line.startsWith('{"type":"message"')) continue;
    try {
      const d = JSON.parse(line) as { id: string; message: OmpMessage };
      const m = ompToSdk(d.message);
      if (m) out.push({ ...m, uuid: d.id });
    } catch {}
  }
  return out;
}

// ── omp's models for the picker: its roles (config.yml modelRoles, e.g. default = zai/glm-5.4:high) first, then every
// model `omp models ls` knows (models.yml providers like zcredit, built-ins like zai). Cached 10 minutes.
let modelsCache: { at: number; list: { value: string; displayName: string; description: string }[] } | null = null;
export async function ompModels() {
  if (modelsCache && Date.now() - modelsCache.at < 600_000) return modelsCache.list;
  const run = async (args: string[]) => {
    const p = Bun.spawn([Bun.which("omp") ?? "omp", ...args], { stdout: "pipe", stderr: "ignore", stdin: "ignore" });
    const out = await new Response(p.stdout).text();
    await p.exited;
    return out;
  };
  const [rolesOut, modelsOut] = await Promise.all([run(["config", "get", "modelRoles", "--json"]), run(["models", "ls", "--json"])]);
  const list: { value: string; displayName: string; description: string }[] = [];
  try {
    const roles = (JSON.parse(rolesOut).value ?? {}) as Record<string, string>;
    for (const [role, sel] of Object.entries(roles)) list.push({ value: sel, displayName: sel, description: `omp role: ${role} (config.yml modelRoles)` });
  } catch {}
  try {
    const models = (JSON.parse(modelsOut).models ?? []) as { selector: string; name: string; provider: string; kind?: string; contextWindow?: number; reasoning?: boolean }[];
    const order = (p: string) => (p === "zai" ? 0 : p === "zcredit" ? 1 : p === "github-copilot" ? 3 : 2);
    for (const m of models.filter((x) => (x.kind ?? "chat") === "chat").sort((a, b) => order(a.provider) - order(b.provider)))
      if (!list.some((x) => x.value === m.selector))
        list.push({ value: m.selector, displayName: m.name, description: `${m.provider}${m.contextWindow ? ` · ${Math.round(m.contextWindow / 1000)}k context` : ""}${m.reasoning ? " · reasoning" : ""}` });
  } catch {}
  modelsCache = { at: Date.now(), list };
  return list;
}
