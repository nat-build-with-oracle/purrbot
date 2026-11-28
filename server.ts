// purrbot server: plain HTTP on 127.0.0.1.
//   GET  /api/sessions          -> listSessions()            (load: pick a session)
//   GET  /api/sessions/:id      -> getSessionMessages()      (load: its history)
//   POST /api/turn              -> query() one turn, NDJSON  (start a new session, or resume one)
// One query() per turn: start = no resume, continue = resume: sessionId. No background sessions.
import { existsSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { getSessionMessages, listSessions, query } from "@anthropic-ai/claude-agent-sdk";

const HOST = "127.0.0.1";
const PORT = Number(process.env.PURRBOT_PORT ?? 4747);
const PUBLIC = join(import.meta.dir, "public");
// Which claude binary runs the turns: PURRBOT_CLAUDE, else the SDK's bundled one.
const CLAUDE = process.env.PURRBOT_CLAUDE || undefined;

type Block = { type: string; text?: string; name?: string; input?: unknown; content?: unknown; thinking?: string };

// Turn an Anthropic message body into small blocks the page can draw.
function blocks(message: unknown): Block[] {
  const content = (message as { content?: unknown })?.content;
  if (typeof content === "string") return [{ type: "text", text: content }];
  if (!Array.isArray(content)) return [];
  return content.map((b: Block) => {
    if (b.type === "text") return { type: "text", text: b.text };
    if (b.type === "thinking") return { type: "thinking", text: b.thinking };
    if (b.type === "tool_use") return { type: "tool_use", name: b.name, input: b.input };
    if (b.type === "tool_result") {
      const c = b.content;
      const text = typeof c === "string" ? c : Array.isArray(c) ? c.map((x: Block) => x.text ?? "").join("\n") : "";
      return { type: "tool_result", text: text.slice(0, 4000) };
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
  return json(messages.map((m) => ({ role: m.type, uuid: m.uuid, blocks: blocks(m.message) })));
}

function turn(req: Request, body: { prompt?: string; cwd?: string; sessionId?: string; model?: string }) {
  const prompt = (body.prompt ?? "").trim();
  if (!prompt) return json({ error: "empty prompt" }, 400);
  const cwd = expandDir(body.cwd);
  if (!existsSync(cwd) || !statSync(cwd).isDirectory()) return json({ error: `no such folder: ${cwd}` }, 400);

  const abort = new AbortController();
  req.signal.addEventListener("abort", () => abort.abort());
  const q = query({
    prompt,
    options: {
      cwd,
      abortController: abort,
      includePartialMessages: true,
      permissionMode: "default",
      ...(CLAUDE ? { pathToClaudeCodeExecutable: CLAUDE } : {}),
      ...(body.sessionId ? { resume: body.sessionId } : {}),
      ...(body.model ? { model: body.model } : {}),
    },
  });

  const enc = new TextEncoder();
  const stream = new ReadableStream({
    async start(ctrl) {
      const send = (o: unknown) => ctrl.enqueue(enc.encode(JSON.stringify(o) + "\n"));
      try {
        for await (const m of q) {
          if (m.type === "system" && m.subtype === "init") {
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
        ctrl.close();
      }
    },
    cancel() {
      abort.abort();
    },
  });
  return new Response(stream, { headers: { "content-type": "application/x-ndjson", "cache-control": "no-store" } });
}

Bun.serve({
  hostname: HOST,
  port: PORT,
  idleTimeout: 0,
  async fetch(req) {
    const url = new URL(req.url);
    try {
      if (url.pathname === "/api/sessions" && req.method === "GET") return await sessions(url);
      const m = url.pathname.match(/^\/api\/sessions\/([0-9a-f-]{36})$/);
      if (m && req.method === "GET") return await history(m[1]);
      if (url.pathname === "/api/turn" && req.method === "POST") return turn(req, await req.json());
      const file = url.pathname === "/" ? "index.html" : url.pathname.slice(1);
      if (!file.includes("..")) {
        const f = Bun.file(join(PUBLIC, file));
        if (await f.exists()) return new Response(f);
      }
      return new Response("not found", { status: 404 });
    } catch (err) {
      return json({ error: String((err as Error)?.message ?? err) }, 500);
    }
  },
});
console.log(`purrbot on http://${HOST}:${PORT}`);
