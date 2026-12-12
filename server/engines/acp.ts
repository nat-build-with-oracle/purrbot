// purrbot's ACP client: a turn on any agent that speaks ACP (Agent Client Protocol, JSON-RPC lines on stdio).
// omp (`omp acp`) was the first; an engine plugin (plugin.json "provides": ["engine"], registry.ts) brings its own agent
// the same way (Nat 2026-12-12: "design engine like a plugin"), thClaws first (plugins/engine-thclaws).
// - approvals: the agent sends session/request_permission; purrbot answers with the turn's own handler, so the page
//   shows the same Allow / Deny card as the Claude engines (Skip all / always work the same way);
// - modes: an agent that lists modes (ACP "modes" in session/new) is told the turn's permission mode with
//   session/set_mode when it offers one by that id (thClaws cannot ask per tool, so the mode picks its tools);
// - warm: the process stays up WARM_MS after a turn (like pool.ts); the next turn on that folder reuses it;
// - resume: session/resume <id> (no replay); an agent without it but with loadSession gets session/load, and its replay
//   of the history is dropped; new sessions with session/new; model / thinking as config options.
// Its updates are turned into the Agent SDK's message shapes, so the turn loop in app.ts reads them unchanged.
import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { dlog } from "../core/debug";
import { ompBin } from "./omp";

const WARM_MS = Number(process.env.PURRBOT_WARM_MS) || 5 * 60_000;

type Rpc = { id?: number; method?: string; params?: any; result?: any; error?: { code?: number; message?: string; data?: { details?: string } } };
type Modes = { current: string | null; ids: Set<string> };
type Proc = {
  key: string; // engine + cwd + credentials identity
  engine: string;
  label: string;
  p: { stdin: { write: (s: string) => void }; kill: () => void };
  pending: Map<number, (m: Rpc) => void>;
  onNote: ((m: Rpc) => void) | null; // the running turn's handler for notifications and agent requests
  next: number;
  busy: boolean;
  timer: ReturnType<typeof setTimeout> | null;
  ready: Promise<void>;
  sessions: Set<string>; // sessions opened in this process
  modes: Map<string, Modes>; // per session: the permission modes the agent offers, and the one it is in
  models: Map<string, string>; // per session: the model the agent named when it opened, or the one a turn set since
  loadSession: boolean; // initialize said it can session/load
  muted: boolean; // a session/load is replaying the history: not this turn's words
  dead: boolean;
};
const procs = new Map<string, Proc>(); // by key (one warm agent per engine, folder and credentials)

function rpc(pr: Proc, method: string, params: unknown) {
  return new Promise<Rpc>((res) => {
    const id = ++pr.next;
    pr.pending.set(id, res);
    pr.p.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
  });
}
const reply = (pr: Proc, id: number, result: unknown) => pr.p.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, result }) + "\n");
const notify = (pr: Proc, method: string, params: unknown) => pr.p.stdin.write(JSON.stringify({ jsonrpc: "2.0", method, params }) + "\n");

function open(key: string, t: AcpTurn): Proc {
  let p: ReturnType<typeof Bun.spawn<"pipe", "pipe", "pipe">>;
  try {
    p = Bun.spawn(t.cmd, { cwd: t.cwd, env: { ...t.env, ...(t.extraEnv ?? {}) }, stdin: "pipe", stdout: "pipe", stderr: "pipe" });
  } catch (e) {
    throw new Error(`${t.label}: could not start ${t.cmd[0]}: ${(e as Error).message}`);
  }
  const onStderr = t.onStderr;
  const pr: Proc = { key, engine: t.engine, label: t.label, p: { stdin: { write: (s: string) => void p.stdin.write(s) }, kill: () => p.kill() }, pending: new Map(), onNote: null, next: 0, busy: false, timer: null, ready: Promise.resolve(), sessions: new Set(), modes: new Map(), models: new Map(), loadSession: false, muted: false, dead: false };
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
        } else if (pr.muted && m.method === "session/update") continue; // a session/load replay
        else pr.onNote?.(m);
      }
    }
    pr.dead = true;
    for (const r of pr.pending.values()) r({ error: { message: `${pr.label} acp exited` } });
    if (procs.get(key) === pr) procs.delete(key);
    dlog(`${pr.engine}.acp.exit`, null, { key });
  })();
  (async () => {
    const dec = new TextDecoder();
    for await (const c of p.stderr as ReadableStream<Uint8Array>) onStderr(dec.decode(c));
  })();
  pr.ready = rpc(pr, "initialize", { protocolVersion: 1, clientCapabilities: {} }).then((m) => {
    if (m.error) throw new Error(`${pr.label} acp initialize: ${m.error.message}`);
    pr.loadSession = m.result?.agentCapabilities?.loadSession === true;
  });
  return pr;
}

function close(pr: Proc, why: string) {
  if (pr.timer) clearTimeout(pr.timer);
  if (procs.get(pr.key) === pr) procs.delete(pr.key);
  try {
    pr.p.kill();
  } catch {}
  dlog(`${pr.engine}.acp.close`, null, { key: pr.key, why });
}
// the warm agents of one engine (omp: GET /api/pool/omp), or of all
export const acpWarm = (engine?: string) => [...procs.values()].filter((x) => !engine || x.engine === engine).map((x) => ({ key: x.key, busy: x.busy, sessions: [...x.sessions] }));
export const ompWarm = () => acpWarm("omp");

type Allow = (tool: string, input: Record<string, unknown>, opts: { signal: AbortSignal; toolUseID?: string }) => Promise<{ behavior: string; message?: string; updatedPermissions?: unknown }>;
export type AcpTurn = {
  engine: string; // "omp", or an engine plugin's id
  label: string; // its name in errors and logs
  cmd: string[]; // the agent's command line
  extraEnv?: Record<string, string>; // an engine plugin's own (PURRBOT_PLUGIN_*), on top of the turn's env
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
export type OmpAcpTurn = Omit<AcpTurn, "engine" | "label" | "cmd" | "extraEnv">;
export const ompAcpTurn = (t: OmpAcpTurn) => acpTurn({ ...t, engine: "omp", label: "omp", cmd: [ompBin(), "acp"] });

// which warm process a turn may reuse: same engine, command, folder, plugin settings and credentials. The credentials
// count by a hash (never their value), so two keys for one provider (zai, zai2) never share a process.
function keyOf(t: AcpTurn): string {
  const h = new Bun.CryptoHasher("sha256");
  for (const k of ["ANTHROPIC_BASE_URL", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_API_KEY", "CLAUDE_CODE_OAUTH_TOKEN", "ZAI_API_KEY"]) h.update(`${k}=${t.env[k] ?? ""}\n`);
  return JSON.stringify({ engine: t.engine, cmd: t.cmd, cwd: t.cwd, extra: t.extraEnv ?? {}, auth: h.digest("hex").slice(0, 12) });
}

export async function* acpTurn(t: AcpTurn): AsyncGenerator<SDKMessage> {
  const key = keyOf(t);
  let pr = procs.get(key);
  const reused = Boolean(pr && !pr.busy && !pr.dead);
  if (!reused) pr = open(key, t);
  else if (pr!.timer) clearTimeout(pr!.timer);
  procs.set(key, pr!);
  const P = pr!;
  P.busy = true;
  dlog(`${t.engine}.acp.turn`, t.log, { reused, resume: t.resume ?? null });

  const started = Date.now();
  const queue: SDKMessage[] = [];
  const W: { wake: (() => void) | null } = { wake: null };
  const push = (m: unknown) => {
    queue.push(m as SDKMessage);
    W.wake?.();
  };
  let session = t.resume ?? "";
  let modelName: string | undefined; // the model answering, when the agent or the turn names it
  let block = 0, text = "", thought = "", turns = 0;
  const ev = (event: unknown) => push({ type: "stream_event", event, session_id: session, parent_tool_use_id: null, uuid: crypto.randomUUID() });
  const flush = () => {
    const content = [...(thought ? [{ type: "thinking", thinking: thought }] : []), ...(text ? [{ type: "text", text }] : [])];
    if (content.length) push({ type: "assistant", message: { role: "assistant", content, ...(modelName ? { model: modelName } : {}) }, session_id: session, parent_tool_use_id: null, uuid: crypto.randomUUID() }), turns++;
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
        const name = u.name ?? u.title ?? u.kind ?? "tool"; // omp names it; ACP itself has title and kind
        tools.set(u.toolCallId, { name, input: u.rawInput ?? {}, done: false });
        ev({ type: "content_block_start", index: block++, content_block: { type: "tool_use", name, id: u.toolCallId } });
        push({ type: "assistant", message: { role: "assistant", content: [{ type: "tool_use", id: u.toolCallId, name, input: u.rawInput ?? {} }] }, session_id: session, parent_tool_use_id: null, uuid: crypto.randomUUID() });
      } else if (kind === "tool_call_update" && (u.status === "completed" || u.status === "failed")) {
        const tool = tools.get(u.toolCallId);
        if (!tool || tool.done) return;
        tool.done = true;
        const out = (u.content ?? []).map((c: { content?: { text?: string }; text?: string }) => c.content?.text ?? c.text ?? "").join("\n") || (u.rawOutput === undefined ? "" : typeof u.rawOutput === "string" ? u.rawOutput : JSON.stringify(u.rawOutput));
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
        if (P.sessions.has(t.resume)) res = { result: {} };
        else {
          res = await rpc(P, "session/resume", { sessionId: t.resume, cwd: t.cwd, mcpServers: [] });
          // ACP's stable way back is session/load, which replays the whole history first: dropped (P.muted)
          if (res.error?.code === -32601 && P.loadSession) {
            P.muted = true;
            try {
              res = await rpc(P, "session/load", { sessionId: t.resume, cwd: t.cwd, mcpServers: [] });
            } finally {
              P.muted = false;
            }
          }
        }
        if (res.error) throw new Error(`${t.label} could not resume ${t.resume}: ${res.error.data?.details ?? res.error.message}`);
      } else {
        res = await rpc(P, "session/new", { cwd: t.cwd, mcpServers: [] });
        if (res.error) throw new Error(`${t.label} session/new: ${res.error.message}`);
        session = res.result.sessionId;
      }
      P.sessions.add(session);
      const offered = res.result?.modes as { currentModeId?: string; availableModes?: { id?: string }[] } | undefined;
      if (offered?.availableModes) P.modes.set(session, { current: offered.currentModeId ?? null, ids: new Set(offered.availableModes.map((m) => String(m.id))) });
      // a session this process already has open answers without session/resume, so nothing names the model: the one
      // remembered from when it opened, or from the last turn that set one, is still the model answering
      const named = res.result?.models?.currentModelId as string | undefined;
      if (named) P.models.set(session, named);
      modelName = t.model?.includes("/") ? t.model.split(":")[0] : P.models.get(session);
      push({ type: "system", subtype: "init", session_id: session, cwd: t.cwd, model: t.engine === "omp" ? "omp" : (modelName ?? t.label), claude_code_version: `${t.label} acp`, tools: [], mcp_servers: [], permissionMode: t.permissionMode, apiKeySource: "none", slash_commands: [], output_style: "default", uuid: crypto.randomUUID() });
      if (t.model?.includes("/")) {
        const [model, thinking] = t.model.split(":");
        const a = await rpc(P, "session/set_config_option", { sessionId: session, configId: "model", value: model });
        if (a.error) t.onStderr(`model ${model}: ${a.error.data?.details ?? a.error.message}`);
        else P.models.set(session, model);
        if (thinking) await rpc(P, "session/set_config_option", { sessionId: session, configId: "thinking", value: thinking });
      }
      // the turn's permission mode, when the agent offers a mode by that id
      const modes = P.modes.get(session);
      if (modes?.ids.has(t.permissionMode) && modes.current !== t.permissionMode) {
        const a = await rpc(P, "session/set_mode", { sessionId: session, modeId: t.permissionMode });
        if (a.error) t.onStderr(`mode ${t.permissionMode}: ${a.error.data?.details ?? a.error.message}`);
        else modes.current = t.permissionMode;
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
