// The thClaws engine's ACP agent (Agent Client Protocol: JSON-RPC 2.0, one message per line on stdin and stdout).
// purrbot starts it per folder and credentials (server/engines/acp.ts) and runs turns on it the way it runs omp. Each
// prompt is one `thclaws -p` (thclaws.ts): the answer streams back as agent_message_chunk, each `[tool]` line becomes a
// tool_call, and `[session] saved <id>` is kept so the next prompt continues with --resume.
// ACP session ids are this agent's own (uuids). Each maps to thclaws's session id in $PURRBOT_PLUGIN_DATA/sessions/,
// so a later process (after purrbot's 5 min warm time) continues it too. Only protocol goes to stdout; anything else
// thclaws says goes to stderr, which purrbot keeps in the turn's log.
import type { Subprocess } from "bun";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { childEnv, defaultModel, kindOf, MODES, plain, promptArgs, readStderr, thclawsBin } from "./thclaws";

type Session = { id: string; cwd: string; thclaws: string | null; model?: string; mode: string; at: number };
type Params = Record<string, unknown>;

const settings: Record<string, string> = (() => {
  try {
    return JSON.parse(process.env.PURRBOT_PLUGIN_SETTINGS ?? "{}");
  } catch {
    return {};
  }
})();
const dataDir = process.env.PURRBOT_PLUGIN_DATA || join(process.env.HOME ?? ".", ".config", "purrbot", "plugin-data", "thclaws");
const sessions = new Map<string, Session>();
const running = new Map<string, { proc: Subprocess<"pipe", "pipe", "pipe">; cancelled: boolean }>();

class RpcError extends Error {
  constructor(
    readonly code: number,
    message: string,
  ) {
    super(message);
  }
}

const send = (o: Record<string, unknown>) => process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...o })}\n`);
const update = (sessionId: string, u: Record<string, unknown>) => send({ method: "session/update", params: { sessionId, update: u } });

const SID = /^[0-9a-f-]{36}$/;
const fileOf = (id: string) => join(dataDir, "sessions", `${id}.json`);
function load(id: string): Session | null {
  if (!SID.test(id)) return null;
  const had = sessions.get(id);
  if (had) return had;
  try {
    const s = JSON.parse(readFileSync(fileOf(id), "utf8")) as Session;
    sessions.set(id, s);
    return s;
  } catch {
    return null;
  }
}
function save(s: Session) {
  mkdirSync(join(dataDir, "sessions"), { recursive: true });
  const f = fileOf(s.id);
  writeFileSync(`${f}.tmp`, JSON.stringify(s), { mode: 0o600 });
  renameSync(`${f}.tmp`, f);
}
function need(p: Params): Session {
  const s = load(String(p.sessionId ?? ""));
  if (!s) throw new RpcError(-32002, `no thClaws session ${String(p.sessionId ?? "")}`);
  return s;
}
const model = (s: Session) => s.model ?? defaultModel(process.env, settings.model);
const opened = (s: Session) => ({ modes: { currentModeId: s.mode, availableModes: MODES }, models: { currentModelId: model(s) ?? "thclaws", availableModels: [] } });

const methods: Record<string, (p: Params) => unknown> = {
  initialize: () => ({
    protocolVersion: 1,
    agentCapabilities: { loadSession: false, promptCapabilities: { image: false, audio: false, embeddedContext: false } },
    authMethods: [],
    agentInfo: { name: "thclaws", title: "thClaws", version: "1.0.0" },
  }),
  "session/new": (p) => {
    const s: Session = { id: crypto.randomUUID(), cwd: typeof p.cwd === "string" && p.cwd ? p.cwd : process.cwd(), thclaws: null, mode: "default", at: Date.now() };
    sessions.set(s.id, s);
    save(s);
    return { sessionId: s.id, ...opened(s) };
  },
  "session/resume": (p) => opened(need(p)),
  "session/set_mode": (p) => {
    const s = need(p);
    if (!MODES.some((m) => m.id === p.modeId)) throw new RpcError(-32602, `no mode ${String(p.modeId)}`);
    s.mode = String(p.modeId);
    save(s);
    return {};
  },
  // purrbot sends the turn's model as configId "model" (provider/id); "thinking" has no thclaws flag and is ignored
  "session/set_config_option": (p) => {
    const s = need(p);
    if (p.configId === "model" && typeof p.value === "string" && p.value) (s.model = p.value), save(s);
    return {};
  },
  "session/set_model": (p) => {
    const s = need(p);
    if (typeof p.modelId === "string" && p.modelId) (s.model = p.modelId), save(s);
    return {};
  },
  "session/prompt": (p) => prompt(need(p), p.prompt),
};

async function prompt(s: Session, blocks: unknown) {
  const text = (Array.isArray(blocks) ? blocks : [])
    .map((b) => (b?.type === "text" ? String(b.text ?? "") : b?.type === "resource" ? String(b.resource?.text ?? "") : ""))
    .join("\n")
    .trim();
  if (!text) throw new RpcError(-32602, "an empty prompt");
  if (running.has(s.id)) throw new RpcError(-32000, "a prompt is already running in this session");
  const bin = thclawsBin(settings.bin);
  if (!bin) throw new RpcError(-32000, "no thclaws on the PATH: install thClaws, or set its path in Settings → Plugins → thClaws engine");
  const env = childEnv(process.env);
  for (const k of Object.keys(env)) if (k.startsWith("PURRBOT_PLUGIN_") || k.startsWith("PURRBOT_SECRET_")) delete env[k]; // purrbot's own stay here
  const proc = Bun.spawn([bin, ...promptArgs({ model: model(s), resume: s.thclaws, mode: s.mode })], { cwd: s.cwd, env, stdin: "pipe", stdout: "pipe", stderr: "pipe" });
  const run = { proc, cancelled: false };
  running.set(s.id, run);
  proc.stdin.write(text);
  proc.stdin.end();

  let n = 0;
  let open: string | null = null; // the tool call that is running: thclaws prints none of its results
  const usage = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0 };
  const said: string[] = [];
  const close = (status: "completed" | "failed") => {
    if (open) update(s.id, { sessionUpdate: "tool_call_update", toolCallId: open, status });
    open = null;
  };
  const onErr = (line: string) => {
    const r = readStderr(line);
    if (!r) return;
    if ("tool" in r) {
      close("completed");
      open = `tc-${++n}`;
      update(s.id, { sessionUpdate: "tool_call", toolCallId: open, title: r.tool.name, kind: kindOf(r.tool.name), status: "in_progress", rawInput: r.tool.input });
    } else if ("session" in r) {
      if (s.thclaws !== r.session) (s.thclaws = r.session), save(s);
    } else if ("tokens" in r) {
      usage.input_tokens += r.tokens.input;
      usage.cache_read_input_tokens += r.tokens.cached;
      usage.output_tokens += r.tokens.output;
    } else {
      said.push(r.other);
      if (said.length > 20) said.shift();
      process.stderr.write(`${r.other}\n`);
    }
  };
  const out = (async () => {
    const dec = new TextDecoder();
    for await (const c of proc.stdout) {
      const t = plain(dec.decode(c, { stream: true }));
      if (!t) continue;
      close("completed");
      update(s.id, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: t } });
    }
  })();
  const err = (async () => {
    const dec = new TextDecoder();
    let rest = "";
    for await (const c of proc.stderr) {
      const lines = (rest + dec.decode(c, { stream: true })).split("\n");
      rest = lines.pop() ?? "";
      lines.forEach(onErr);
    }
    if (rest) onErr(rest);
  })();
  const code = await proc.exited;
  await Promise.all([out, err]);
  running.delete(s.id);
  close(code === 0 ? "completed" : "failed");
  if (run.cancelled) return { stopReason: "cancelled", usage };
  if (code === 0) return { stopReason: "end_turn", usage };
  if (code === 3) return { stopReason: "max_turn_requests", usage }; // --max-iterations reached
  throw new RpcError(-32000, said.filter((l) => /error/i.test(l)).at(-1) ?? said.at(-1) ?? `thclaws exited ${code}`);
}

async function handle(line: string) {
  let m: { id?: number | string; method?: string; params?: Params };
  try {
    m = JSON.parse(line);
  } catch {
    return;
  }
  if (!m || typeof m !== "object") return;
  if (m.method === "session/cancel") {
    const r = running.get(String(m.params?.sessionId ?? ""));
    if (r) (r.cancelled = true), r.proc.kill("SIGTERM");
    return;
  }
  if (m.id === undefined || typeof m.method !== "string") return; // an answer to us: this agent asks nothing
  const fn = methods[m.method];
  if (!fn) return send({ id: m.id, error: { code: -32601, message: `no method ${m.method}` } });
  try {
    send({ id: m.id, result: await fn(m.params ?? {}) });
  } catch (e) {
    send({ id: m.id, error: { code: e instanceof RpcError ? e.code : -32000, message: (e as Error).message } });
  }
}

const dec = new TextDecoder();
let buf = "";
for await (const c of Bun.stdin.stream()) {
  buf += dec.decode(c, { stream: true });
  for (let i = buf.indexOf("\n"); i >= 0; i = buf.indexOf("\n")) {
    const line = buf.slice(0, i);
    buf = buf.slice(i + 1);
    if (line.trim()) void handle(line);
  }
}
// stdin closed: purrbot let go of this agent
for (const r of running.values()) r.proc.kill("SIGTERM");
process.exit(0);
