// purrbot server: plain HTTP on 127.0.0.1.
//   GET  /api/sessions          -> listSessions()            (load: pick a session)
//   GET  /api/sessions/:id      -> getSessionMessages()      (load: its history)
//   POST /api/turn              -> query() one turn, NDJSON  (start a new session, or resume one)
//   GET  /api/info              -> server facts for the footer
//   WS   /api/term?session=&cwd= -> Terminal view: `claude --resume <id>` in a PTY (terminals.ts)
// One query() per turn: start = no resume, continue = resume: sessionId. No background sessions.
import { existsSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { getSessionMessages, listSessions, query } from "@anthropic-ai/claude-agent-sdk";
import { parseArgs } from "./cli";
import { authOptions, envFor, herdrEnv, parseAuth } from "./env";
import { herdrAgents, PANE } from "./herdr";
import { readPrefs, writePrefs } from "./prefs";
import { endAll, type TermSocketData, termHandlers, termRunning, termStatus, termType } from "./terminals";

const HOST = "127.0.0.1";
const PORT = Number(process.env.PURRBOT_PORT ?? 4747);
const PUBLIC = join(import.meta.dir, "dist");
// One Claude Code for both views: PURRBOT_CLAUDE, else the `claude` installed on this computer
// (the one the user signed in to). The SDK's bundled binary is only the last resort.
const CLAUDE = process.env.PURRBOT_CLAUDE || Bun.which("claude") || undefined;
const CLAUDE_VERSION = CLAUDE
  ? Bun.spawnSync([CLAUDE, "--version"], { stdout: "pipe" }).stdout.toString().trim().split(" ")[0]
  : null;

type Block = { type: string; text?: string; name?: string; input?: unknown; content?: unknown; thinking?: string; id?: string; tool_use_id?: string; is_error?: boolean };

// Turn an Anthropic message body into small blocks the page can draw.
function blocks(message: unknown): Block[] {
  const content = (message as { content?: unknown })?.content;
  if (typeof content === "string") return [{ type: "text", text: content }];
  if (!Array.isArray(content)) return [];
  return content.map((b: Block) => {
    if (b.type === "text") return { type: "text", text: b.text };
    if (b.type === "thinking") return { type: "thinking", text: b.thinking };
    if (b.type === "tool_use") return { type: "tool_use", id: b.id, name: b.name, input: b.input };
    if (b.type === "tool_result") {
      const c = b.content;
      const text = typeof c === "string" ? c : Array.isArray(c) ? c.map((x: Block) => x.text ?? "").join("\n") : "";
      return { type: "tool_result", toolUseId: b.tool_use_id, isError: Boolean(b.is_error), text: text.slice(0, 4000) };
    }
    return { type: b.type };
  });
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

function expandDir(dir: string | undefined): string {
  const d = (dir ?? "").trim() || homedir();
  return d.startsWith("~") ? join(homedir(), d.slice(1)) : d;
}

async function sessions(url: URL) {
  const dir = url.searchParams.get("dir") || undefined;
  const limit = Number(url.searchParams.get("limit") ?? 50);
  const list = await listSessions({ dir: dir ? expandDir(dir) : undefined, limit });
  return json(list);
}

async function history(id: string) {
  const messages = await getSessionMessages(id);
  return json(messages.map((m) => ({ role: m.type, uuid: m.uuid, model: (m.message as { model?: string })?.model, blocks: blocks(m.message) })));
}

function turn(req: Request, body: { prompt?: string; cwd?: string; sessionId?: string; model?: string; auth?: string; args?: string }) {
  const prompt = (body.prompt ?? "").trim();
  if (!prompt) return json({ error: "empty prompt" }, 400);
  const cwd = expandDir(body.cwd);
  if (!existsSync(cwd) || !statSync(cwd).isDirectory()) return json({ error: `no such folder: ${cwd}` }, 400);

  let env: Record<string, string>;
  let args: ReturnType<typeof parseArgs>;
  try {
    env = envFor(cwd, parseAuth(body.auth));
    args = parseArgs(body.args);
  } catch (e) {
    return json({ error: (e as Error).message }, 400);
  }
  const model = body.model || args.model;
  if (body.sessionId) {
    const w = sessionWriter(body.sessionId);
    if (w) return json({ error: `this session is being written by ${w.by === "herdr" ? `herdr pane ${w.pane}` : w.by}`, writer: w }, 409);
  }
  const abort = new AbortController();
  req.signal.addEventListener("abort", () => abort.abort());
  const q = query({
    prompt,
    options: {
      cwd,
      env,
      abortController: abort,
      includePartialMessages: true,
      permissionMode: "default",
      ...(CLAUDE ? { pathToClaudeCodeExecutable: CLAUDE } : {}),
      ...(body.sessionId ? { resume: body.sessionId } : {}),
      ...(model ? { model } : {}),
      ...(Object.keys(args.extraArgs).length ? { extraArgs: args.extraArgs } : {}),
    },
  });

  let id = body.sessionId ?? null;
  if (id) chatBusy.add(id);
  const enc = new TextEncoder();
  const stream = new ReadableStream({
    async start(ctrl) {
      const send = (o: unknown) => ctrl.enqueue(enc.encode(JSON.stringify(o) + "\n"));
      try {
        for await (const m of q) {
          if (m.type === "system" && m.subtype === "init") {
            if (!id) chatBusy.add((id = m.session_id));
            send({ type: "init", sessionId: m.session_id, model: m.model, cwd: m.cwd, claudeCode: m.claude_code_version });
          } else if (m.type === "stream_event") {
            const e = m.event as { type: string; delta?: { type: string; text?: string; thinking?: string } };
            if (e.type === "content_block_delta" && e.delta?.type === "text_delta") send({ type: "delta", text: e.delta.text });
          } else if (m.type === "assistant" || m.type === "user") {
            send({ type: m.type, blocks: blocks(m.message) });
          } else if (m.type === "result") {
            send({
              type: "result",
              subtype: m.subtype,
              sessionId: m.session_id,
              ms: m.duration_ms,
              turns: m.num_turns,
              costUsd: m.total_cost_usd,
              denied: m.permission_denials?.map((d) => d.tool_name),
            });
          }
        }
      } catch (err) {
        send({ type: "error", message: String((err as Error)?.message ?? err) });
      } finally {
        if (id) chatBusy.delete(id);
        ctrl.close();
      }
    },
    cancel() {
      abort.abort();
    },
  });
  return new Response(stream, { headers: { "content-type": "application/x-ndjson", "cache-control": "no-store" } });
}

// The models this Claude Code offers for these credentials (OpenBot's probe: a throwaway query that
// sends nothing and saves nothing, asked supportedModels(), then closed). Cached per folder+auth.
const modelCache = new Map<string, { at: number; list: unknown[] }>();
async function models(cwd: string, auth: ReturnType<typeof parseAuth>) {
  const key = `${auth}|${auth === "folder" ? cwd : ""}`;
  const hit = modelCache.get(key);
  if (hit && Date.now() - hit.at < 10 * 60_000) return hit.list;
  const idle = (async function* () {
    await new Promise(() => {});
  })() as AsyncIterable<never>;
  const q = query({
    prompt: idle,
    options: {
      cwd: existsSync(cwd) ? cwd : homedir(),
      env: envFor(cwd, auth),
      persistSession: false,
      ...(CLAUDE ? { pathToClaudeCodeExecutable: CLAUDE } : {}),
    },
  });
  try {
    const list = await Promise.race([
      q.supportedModels(),
      new Promise<never>((_, no) => setTimeout(() => no(new Error("Claude Code did not answer the model list in 20 s")), 20_000)),
    ]);
    const slim = list.map((m) => ({ value: m.value, displayName: m.displayName, description: m.description }));
    modelCache.set(key, { at: Date.now(), list: slim });
    return slim;
  } finally {
    q.close();
  }
}

// One writer per session. A chat turn (query with resume) and a terminal (claude --resume) on the same
// session would both append to its JSONL from their own memory and fork the conversation.
const chatBusy = new Set<string>();
function sessionWriter(id: string): { by: "chat" | "terminal" | "herdr"; pane?: string } | null {
  if (chatBusy.has(id)) return { by: "chat" };
  if (termRunning(id)) return { by: "terminal" };
  const live = herdrAgents().find((a) => a.sessionId === id);
  return live ? { by: "herdr", pane: live.pane } : null;
}

// Text from the Chat view for a session that a terminal or a herdr pane already runs: type it there.
async function sendToLive(id: string, text: string) {
  const w = sessionWriter(id);
  if (!w || w.by === "chat") return json({ error: w ? "a chat turn is running" : "not live" }, 409);
  if (w.by === "terminal") return json({ sent: termType(id, text), to: "terminal" });
  const r = Bun.spawnSync(["herdr", "agent", "prompt", w.pane!, text], { env: herdrEnv(), stdout: "pipe", stderr: "pipe", timeout: 8000 });
  if (r.exitCode !== 0) return json({ error: `herdr agent prompt failed: ${r.stderr.toString().trim().slice(0, 200)}` }, 502);
  return json({ sent: true, to: `herdr ${w.pane}` });
}

// Only pages served from this machine may drive the API. A WebSocket has no CORS, so without this
// any website open in the browser could type into the Claude Code terminal.
function sameOrigin(req: Request) {
  const origin = req.headers.get("origin");
  if (!origin) return true; // curl and other non-browser clients
  const host = new URL(origin).hostname;
  return host === "127.0.0.1" || host === "localhost";
}

const server = Bun.serve<TermSocketData>({
  hostname: HOST,
  port: PORT,
  idleTimeout: 0,
  websocket: termHandlers,
  async fetch(req, srv) {
    const url = new URL(req.url);
    if (url.pathname.startsWith("/api/") && !sameOrigin(req)) return json({ error: "origin not allowed" }, 403);
    try {
      if (url.pathname === "/api/term") {
        const sessionId = url.searchParams.get("session");
        if (sessionId && !/^[0-9a-f-]{36}$/.test(sessionId)) return json({ error: "bad session id" }, 400);
        const cwd = expandDir(url.searchParams.get("cwd") ?? undefined);
        if (!existsSync(cwd) || !statSync(cwd).isDirectory()) return json({ error: `no such folder: ${cwd}` }, 400);
        const cols = Number(url.searchParams.get("cols") ?? 100);
        const rows = Number(url.searchParams.get("rows") ?? 30);
        const pane = url.searchParams.get("pane");
        if (sessionId && chatBusy.has(sessionId))
          return json({ error: "a chat turn is running on this session; open the terminal when it ends" }, 409);
        let data: TermSocketData;
        if (pane) {
          if (!PANE.test(pane)) return json({ error: "bad pane id" }, 400);
          const argv = ["herdr", "agent", "attach", pane, ...(url.searchParams.get("takeover") ? ["--takeover"] : [])];
          data = { key: `herdr:${pane}`, cwd, argv, env: herdrEnv(), label: argv.join(" "), cols, rows };
        } else {
          let env: Record<string, string>;
          try {
            env = envFor(cwd, parseAuth(url.searchParams.get("auth")));
          } catch (e) {
            return json({ error: (e as Error).message }, 400);
          }
          let extra: string[];
          try {
            const parsed = parseArgs(url.searchParams.get("args"));
            extra = parsed.argv;
            const m = url.searchParams.get("model");
            if (m && !parsed.model) extra = ["--model", m, ...extra];
          } catch (e) {
            return json({ error: (e as Error).message }, 400);
          }
          const bin = CLAUDE ?? "claude";
          const argv = [bin, ...(sessionId ? ["--resume", sessionId] : []), ...extra];
          data = { key: sessionId ?? `new:${cwd}`, cwd, argv, env, label: ["claude", ...argv.slice(1)].join(" "), cols, rows };
        }
        return srv.upgrade(req, { data }) ? undefined : json({ error: "upgrade failed" }, 400);
      }
      if (url.pathname === "/api/auth") {
        const dir = url.searchParams.get("cwd");
        return json(authOptions(dir ? expandDir(dir) : null));
      }
      if (url.pathname === "/api/herdr") return json(herdrAgents());
      const w = url.pathname.match(/^\/api\/sessions\/([0-9a-f-]{36})\/(writer|send)$/);
      if (w && w[2] === "writer") return json({ writer: sessionWriter(w[1]) });
      if (w && w[2] === "send" && req.method === "POST") {
        const text = String(((await req.json()) as { text?: string }).text ?? "").trim();
        return text ? await sendToLive(w[1], text) : json({ error: "empty" }, 400);
      }
      if (url.pathname === "/api/models") {
        const dir = expandDir(url.searchParams.get("cwd") ?? undefined);
        try {
          return json(await models(dir, parseAuth(url.searchParams.get("auth"))));
        } catch (e) {
          return json({ error: (e as Error).message }, 502);
        }
      }
      if (url.pathname === "/api/prefs") {
        if (req.method === "PUT") return json(writePrefs(await req.json()));
        return json(readPrefs());
      }
      if (url.pathname === "/api/info") {
        return json({ host: HOST, port: PORT, claude: CLAUDE ?? "bundled", claudeVersion: CLAUDE_VERSION, gateway: process.env.ANTHROPIC_BASE_URL ? new URL(process.env.ANTHROPIC_BASE_URL).host : null, terminals: termStatus() });
      }
      if (url.pathname === "/api/sessions" && req.method === "GET") return await sessions(url);
      const m = url.pathname.match(/^\/api\/sessions\/([0-9a-f-]{36})$/);
      if (m && req.method === "GET") return await history(m[1]);
      if (url.pathname === "/api/turn" && req.method === "POST") return turn(req, await req.json());
      if (url.pathname.startsWith("/api/")) return json({ error: "not found" }, 404);
      const file = url.pathname === "/" ? "index.html" : url.pathname.slice(1);
      if (!file.includes("..")) {
        const f = Bun.file(join(PUBLIC, file));
        if (await f.exists()) return new Response(f);
      }
      // single-page app: unknown paths get the app shell
      const shell = Bun.file(join(PUBLIC, "index.html"));
      if (await shell.exists()) return new Response(shell);
      return new Response("purrbot: run `bun run build` first", { status: 503 });
    } catch (err) {
      return json({ error: String((err as Error)?.message ?? err) }, 500);
    }
  },
});
console.log(`purrbot on http://${server.hostname}:${server.port}`);
for (const sig of ["SIGINT", "SIGTERM"] as const) process.on(sig, () => { endAll(); process.exit(0); });
