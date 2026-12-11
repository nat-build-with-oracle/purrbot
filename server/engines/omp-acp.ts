// Engine "omp" over ACP (`omp acp`, Agent Client Protocol, JSON-RPC lines on stdio) instead of `omp -p`:
// - approvals: omp sends session/request_permission; purrbot answers with the turn's own handler, so the page shows
//   the same Allow / Deny card as the Claude engines (Skip all / always work the same way);
// - warm: the process stays up WARM_MS after a turn (like pool.ts); the next turn on that folder reuses it;
// - resume: session/resume <id> (no replay), new sessions with session/new; model / thinking as config options.
// Its updates are turned into the Agent SDK's message shapes, so the turn loop in server.ts reads them unchanged.
import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { dlog } from "../core/debug";
import { ompBin } from "./omp";

const WARM_MS = Number(process.env.PURRBOT_WARM_MS) || 5 * 60_000;

type Rpc = { id?: number; method?: string; params?: any; result?: any; error?: { message?: string; data?: { details?: string } } };
type Proc = {
  key: string; // cwd + env identity
  p: { stdin: { write: (s: string) => void }; kill: () => void };
  pending: Map<number, (m: Rpc) => void>;
  onNote: ((m: Rpc) => void) | null; // the running turn's handler for notifications and agent requests
  next: number;
  busy: boolean;
  timer: ReturnType<typeof setTimeout> | null;
  ready: Promise<void>;
  sessions: Set<string>; // sessions opened in this process
  dead: boolean;
};
const procs = new Map<string, Proc>(); // by key (one warm omp per folder)

function rpc(pr: Proc, method: string, params: unknown) {
  return new Promise<Rpc>((res) => {
    const id = ++pr.next;
    pr.pending.set(id, res);
    pr.p.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
  });
}
const reply = (pr: Proc, id: number, result: unknown) => pr.p.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, result }) + "\n");
const notify = (pr: Proc, method: string, params: unknown) => pr.p.stdin.write(JSON.stringify({ jsonrpc: "2.0", method, params }) + "\n");

function open(key: string, cwd: string, env: Record<string, string>, onStderr: (s: string) => void): Proc {
  const p = Bun.spawn([ompBin(), "acp"], { cwd, env, stdin: "pipe", stdout: "pipe", stderr: "pipe" });
  const pr: Proc = { key, p: { stdin: { write: (s: string) => void p.stdin.write(s) }, kill: () => p.kill() }, pending: new Map(), onNote: null, next: 0, busy: false, timer: null, ready: Promise.resolve(), sessions: new Set(), dead: false };
  (async () => {
    const dec = new TextDecoder();
    let rest = "";
    for await (const c of p.stdout as ReadableStream<Uint8Array>) {
      const lines = (rest + dec.decode(c, { stream: true })).split("\n");
      rest = lines.pop() ?? "";
      for (const l of lines) {
        if (!l.trim()) continue;
        let m: Rpc;
        try {
          m = JSON.parse(l);
        } catch {
          continue;
        }
        if (m.id !== undefined && !m.method && pr.pending.has(m.id)) {
          pr.pending.get(m.id)!(m);
          pr.pending.delete(m.id);
        } else pr.onNote?.(m);
      }
    }
    pr.dead = true;
    for (const r of pr.pending.values()) r({ error: { message: "omp acp exited" } });
    if (procs.get(key) === pr) procs.delete(key);
    dlog("omp.acp.exit", null, { key });
  })();
  (async () => {
    const dec = new TextDecoder();
    for await (const c of p.stderr as ReadableStream<Uint8Array>) onStderr(dec.decode(c));
  })();
  pr.ready = rpc(pr, "initialize", { protocolVersion: 1, clientCapabilities: {} }).then((m) => {
    if (m.error) throw new Error(`omp acp initialize: ${m.error.message}`);
  });
  return pr;
}

function close(pr: Proc, why: string) {
  if (pr.timer) clearTimeout(pr.timer);
  if (procs.get(pr.key) === pr) procs.delete(pr.key);
  try {
    pr.p.kill();
  } catch {}
  dlog("omp.acp.close", null, { key: pr.key, why });
}
export const ompWarm = () => [...procs.values()].map((x) => ({ key: x.key, busy: x.busy, sessions: [...x.sessions] }));

type Allow = (tool: string, input: Record<string, unknown>, opts: { signal: AbortSignal; toolUseID?: string }) => Promise<{ behavior: string; message?: string; updatedPermissions?: unknown }>;
export type OmpAcpTurn = {
  cwd: string;
  env: Record<string, string>;
  prompt: string;
  resume?: string | null;
  model?: string; // provider/id[:thinking]
  permissionMode: string;
  signal: AbortSignal;
  canUse: Allow;
  onStderr: (s: string) => void;
  log: string | null;
};

export async function* ompAcpTurn(t: OmpAcpTurn): AsyncGenerator<SDKMessage> {
  const key = JSON.stringify({ cwd: t.cwd, auth: t.env.ANTHROPIC_BASE_URL ?? "", zai: Boolean(t.env.ZAI_API_KEY) });
  let pr = procs.get(key);
  const reused = Boolean(pr && !pr.busy && !pr.dead);
  if (!reused) pr = open(key, t.cwd, t.env, t.onStderr);
  else if (pr!.timer) clearTimeout(pr!.timer);
  procs.set(key, pr!);
  const P = pr!;
  P.busy = true;
  dlog("omp.acp.turn", t.log, { reused, resume: t.resume ?? null });

  const started = Date.now();
  const queue: SDKMessage[] = [];
  const W: { wake: (() => void) | null } = { wake: null };
  const push = (m: unknown) => {
    queue.push(m as SDKMessage);
    W.wake?.();
  };
  let session = t.resume ?? "";
  let block = 0, text = "", thought = "", turns = 0;
  const ev = (event: unknown) => push({ type: "stream_event", event, session_id: session, parent_tool_use_id: null, uuid: crypto.randomUUID() });
  const flush = () => {
    const content = [...(thought ? [{ type: "thinking", thinking: thought }] : []), ...(text ? [{ type: "text", text }] : [])];
    if (content.length) push({ type: "assistant", message: { role: "assistant", content }, session_id: session, parent_tool_use_id: null, uuid: crypto.randomUUID() }), turns++;
    text = thought = "";
  };
  const tools = new Map<string, { name: string; input: unknown; done: boolean }>();
  let mode: "" | "text" | "thought" = "";

  P.onNote = (m) => {
    if (m.method === "session/update") {
      const u = m.params?.update ?? {};
      const kind = u.sessionUpdate as string;
      if (kind === "agent_message_chunk" || kind === "agent_thought_chunk") {
        const isText = kind === "agent_message_chunk";
        const s = u.content?.text ?? "";
        if (mode !== (isText ? "text" : "thought")) {
          mode = isText ? "text" : "thought";
          ev({ type: "content_block_start", index: block++, content_block: isText ? { type: "text", text: "" } : { type: "thinking", thinking: "" } });
        }
        ev({ type: "content_block_delta", index: block, delta: isText ? { type: "text_delta", text: s } : { type: "thinking_delta", thinking: s } });
        if (isText) text += s;
        else thought += s;
      } else if (kind === "tool_call") {
        flush();
        mode = "";
        const name = u.name ?? u.kind ?? "tool";
        tools.set(u.toolCallId, { name, input: u.rawInput ?? {}, done: false });
        ev({ type: "content_block_start", index: block++, content_block: { type: "tool_use", name, id: u.toolCallId } });
        push({ type: "assistant", message: { role: "assistant", content: [{ type: "tool_use", id: u.toolCallId, name, input: u.rawInput ?? {} }] }, session_id: session, parent_tool_use_id: null, uuid: crypto.randomUUID() });
      } else if (kind === "tool_call_update" && (u.status === "completed" || u.status === "failed")) {
        const tool = tools.get(u.toolCallId);
        if (!tool || tool.done) return;
        tool.done = true;
        const out = (u.content ?? []).map((c: { content?: { text?: string }; text?: string }) => c.content?.text ?? c.text ?? "").join("\n") || (typeof u.rawOutput === "string" ? u.rawOutput : JSON.stringify(u.rawOutput ?? ""));
        push({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: u.toolCallId, is_error: u.status === "failed", content: [{ type: "text", text: out }] }] }, session_id: session, parent_tool_use_id: null, uuid: crypto.randomUUID() });
      }
    } else if (m.method === "session/request_permission" && m.id !== undefined) {
      // the card: the same approval handler as the Claude engines
      const tc = m.params?.toolCall ?? {};
      const opts = (m.params?.options ?? []) as { optionId: string; kind?: string }[];
      const pick = (k: string) => opts.find((o) => o.kind === k)?.optionId ?? opts.find((o) => o.kind?.startsWith(k.split("_")[0]))?.optionId ?? opts[0]?.optionId;
      // the request can come before the tool_call update: name it by ACP's kind (execute = bash, edit, read ...)
      const name = tools.get(tc.toolCallId)?.name ?? ({ execute: "bash", edit: "edit", read: "read", delete: "delete", move: "move", search: "search", fetch: "fetch" } as Record<string, string>)[tc.kind] ?? tc.kind ?? "tool";
      const auto = t.permissionMode === "acceptEdits" && tc.kind === "edit";
      (auto ? Promise.resolve({ behavior: "allow" } as { behavior: string; updatedPermissions?: unknown }) : t.canUse(name, (tc.rawInput ?? {}) as Record<string, unknown>, { signal: t.signal, toolUseID: tc.toolCallId }))
        .then((a) => reply(P, m.id!, { outcome: { outcome: "selected", optionId: a.behavior === "allow" ? pick(a.updatedPermissions ? "allow_always" : "allow_once") : pick("reject_once") } }))
        .catch(() => reply(P, m.id!, { outcome: { outcome: "cancelled" } }));
    }
  };

  const stop = () => {
    if (session) notify(P, "session/cancel", { sessionId: session });
  };
  t.signal.addEventListener("abort", stop);
  let finished = false, failure: string | null = null;
  (async () => {
    try {
      await P.ready;
      let res: Rpc;
      if (t.resume) {
        res = P.sessions.has(t.resume) ? { result: {} } : await rpc(P, "session/resume", { sessionId: t.resume, cwd: t.cwd, mcpServers: [] });
        if (res.error) throw new Error(`omp could not resume ${t.resume}: ${res.error.data?.details ?? res.error.message}`);
      } else {
        res = await rpc(P, "session/new", { cwd: t.cwd, mcpServers: [] });
        if (res.error) throw new Error(`omp session/new: ${res.error.message}`);
        session = res.result.sessionId;
      }
      P.sessions.add(session);
      push({ type: "system", subtype: "init", session_id: session, cwd: t.cwd, model: "omp", claude_code_version: "omp acp", tools: [], mcp_servers: [], permissionMode: t.permissionMode, apiKeySource: "none", slash_commands: [], output_style: "default", uuid: crypto.randomUUID() });
      if (t.model?.includes("/")) {
        const [model, thinking] = t.model.split(":");
        const a = await rpc(P, "session/set_config_option", { sessionId: session, configId: "model", value: model });
        if (a.error) t.onStderr(`model ${model}: ${a.error.data?.details ?? a.error.message}`);
        if (thinking) await rpc(P, "session/set_config_option", { sessionId: session, configId: "thinking", value: thinking });
      }
      const r = await rpc(P, "session/prompt", { sessionId: session, prompt: [{ type: "text", text: t.prompt }] });
      flush();
      if (r.error) failure = r.error.data?.details ?? r.error.message ?? "prompt failed";
      const cancelled = r.result?.stopReason === "cancelled" || t.signal.aborted;
      push({ type: "result", subtype: cancelled ? "error_during_execution" : failure ? "error_during_execution" : "success", session_id: session, duration_ms: Date.now() - started, num_turns: turns, total_cost_usd: 0, is_error: Boolean(cancelled || failure), result: failure ?? "", usage: r.result?.usage ?? {}, permission_denials: [], uuid: crypto.randomUUID() });
    } catch (e) {
      failure = (e as Error).message;
      if (session) push({ type: "result", subtype: "error_during_execution", session_id: session, duration_ms: Date.now() - started, num_turns: turns, total_cost_usd: 0, is_error: true, result: failure, permission_denials: [], uuid: crypto.randomUUID() });
    } finally {
      finished = true;
      W.wake?.();
    }
  })();

  try {
    while (true) {
      if (queue.length) {
        yield queue.shift()!;
        continue;
      }
      if (finished) break;
      await new Promise<void>((r) => (W.wake = r));
      W.wake = null;
    }
    if (failure && !queue.length && !session) throw new Error(failure);
    if (failure) t.onStderr(failure);
  } finally {
    t.signal.removeEventListener("abort", stop);
    P.onNote = null;
    P.busy = false;
    if (P.dead) procs.delete(key);
    else P.timer = setTimeout(() => close(P, `idle ${Math.round(WARM_MS / 1000)} s`), WARM_MS);
  }
}
