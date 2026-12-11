// purrbot as an MCP server (streamable HTTP, POST /mcp), for Claude Code and any MCP client:
//
//   claude mcp add --transport http purrbot https://<machine>.<tailnet>.ts.net/mcp --header "Authorization: Bearer pbt_..."
//
// The token is a personal API token (Settings > Account > API tokens, or POST /api/me/tokens): the tools act AS that
// person. Each tool calls this server's own HTTP API with the caller's Authorization header, so the role table
// (server/http/roles.ts) holds here exactly as on the web: a user lists their own chats, reads them, talks to the
// team's bots and answers their own permission asks; an admin also gets api_get / api_call (any route).
// Stateless: one McpServer per request, no MCP session id. The mcp/ folder holds the stdio servers purrbot itself
// starts for Claude Code (approve.ts, channel.ts); this one is served by purrbot.
import { Elysia } from "elysia";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";
import { whoOf } from "../http/http";
import type { Purr } from "../app";

type Text = { content: { type: "text"; text: string }[]; isError?: boolean };
const text = (t: string, isError = false): Text => ({ content: [{ type: "text", text: t }], ...(isError ? { isError } : {}) });
const json = (v: unknown) => text(JSON.stringify(v, null, 2));

export function mcpServer(base: string, authorization: string, role: "admin" | "user", version: string | null) {
  const api = async (method: string, path: string, body?: unknown, signal?: AbortSignal) => {
    const r = await fetch(base + path, {
      method,
      headers: { authorization, ...(body !== undefined ? { "content-type": "application/json" } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal,
    });
    return r;
  };
  const call = async (method: string, path: string, body?: unknown): Promise<Text> => {
    const r = await api(method, path, body);
    const t = await r.text();
    if (!r.ok) return text(`HTTP ${r.status}: ${t.slice(0, 2000)}`, true);
    try {
      return json(JSON.parse(t));
    } catch {
      return text(t.slice(0, 20000));
    }
  };
  const s = new McpServer({ name: "purrbot", version: version ?? "0" }, { capabilities: { tools: {} } });

  s.registerTool("whoami", { description: "Who this token is in purrbot: name, login, role (admin or user)." }, () => call("GET", "/api/me"));
  s.registerTool("list_bots", { description: "The team bots you can talk to, by workspace: { workspace, bot, name, title }." }, async () => {
    const r = await api("GET", "/api/workspaces");
    if (!r.ok) return text(`HTTP ${r.status}`, true);
    const out: unknown[] = [];
    for (const w of (await r.json()) as { id: string; kind?: string }[]) {
      if (w.id === "local") continue;
      const d = await api("GET", `/api/workspaces/${encodeURIComponent(w.id)}`);
      if (!d.ok) continue;
      for (const b of ((await d.json()) as { bots: { id: string; name: string; title?: string }[] }).bots) out.push({ workspace: w.id, bot: b.id, name: b.name, title: b.title });
    }
    return json(out);
  });
  s.registerTool(
    "list_chats",
    { description: "Your chats (sessions), newest first: id, title, folder, last change.", inputSchema: { limit: z.number().int().min(1).max(200).optional() } },
    async ({ limit }) => {
      const r = await api("GET", `/api/sessions?limit=${limit ?? 30}`);
      if (!r.ok) return text(`HTTP ${r.status}: ${await r.text()}`, true);
      const rows = (await r.json()) as { sessionId: string; summary: string; cwd?: string | null; lastModified: number; owner?: string }[];
      return json(rows.map((x) => ({ id: x.sessionId, title: x.summary, folder: x.cwd, changed: new Date(x.lastModified).toISOString(), ...(x.owner ? { owner: x.owner } : {}) })));
    },
  );
  s.registerTool(
    "read_chat",
    { description: "The last messages of one of your chats, as text.", inputSchema: { session_id: z.string(), last: z.number().int().min(1).max(200).optional() } },
    async ({ session_id, last }) => {
      const r = await api("GET", `/api/sessions/${encodeURIComponent(session_id)}`);
      if (!r.ok) return text(`HTTP ${r.status}: ${await r.text()}`, true);
      const msgs = (await r.json()) as { role?: string; type?: string; blocks?: { type?: string; text?: string; name?: string }[] }[];
      const lines = msgs.slice(-(last ?? 20)).map((m) => {
        const t = (m.blocks ?? []).map((b) => (b.type === "text" ? b.text : b.type === "tool_use" ? `[tool ${b.name}]` : "")).filter(Boolean).join("\n");
        return t ? `${m.role ?? m.type}: ${t}` : "";
      });
      return text(lines.filter(Boolean).join("\n\n") || "(no text yet)");
    },
  );
  s.registerTool(
    "send_message",
    {
      description:
        "Talk to a team bot: continue one of your chats (session_id), or start a new chat (workspace + bot, from list_bots). Waits up to wait_seconds (default 120) for the answer; a turn that waits for your permission says so (list_permission_asks, answer_permission), and a slow one keeps running: read_chat later.",
      inputSchema: { text: z.string().min(1), session_id: z.string().optional(), workspace: z.string().optional(), bot: z.string().optional(), wait_seconds: z.number().int().min(5).max(600).optional() },
    },
    async ({ text: prompt, session_id, workspace, bot, wait_seconds }) => {
      const stop = new AbortController();
      const timer = setTimeout(() => stop.abort(), (wait_seconds ?? 120) * 1000);
      let sid = session_id ?? "";
      let words = "";
      let whole = "";
      const asks: unknown[] = [];
      try {
        const r = await api("POST", "/api/turn", { prompt, sessionId: session_id ?? null, workspace: workspace ?? null, bot: bot ?? null, origin: "human", via: "mcp" }, stop.signal);
        if (!r.ok || !r.body) return text(`HTTP ${r.status}: ${await r.text()}`, true);
        const dec = new TextDecoder();
        let buf = "";
        for await (const c of r.body) {
          buf += dec.decode(c, { stream: true });
          let i;
          while ((i = buf.indexOf("\n")) >= 0) {
            const line = buf.slice(0, i);
            buf = buf.slice(i + 1);
            if (!line) continue;
            const e = JSON.parse(line) as { type: string; sessionId?: string; text?: string; blocks?: { type: string; text?: string }[]; id?: string; tool?: string; input?: unknown; isError?: boolean; message?: string };
            if (e.type === "init") sid = e.sessionId ?? sid;
            else if (e.type === "delta") words += e.text ?? "";
            else if (e.type === "assistant") {
              for (const b of e.blocks ?? []) if (b.type === "text" && b.text) whole = b.text;
            } else if (e.type === "user") words = "";
            else if (e.type === "approval") asks.push({ id: e.id, tool: e.tool, input: e.input });
            else if (e.type === "error") return text(`the turn failed: ${e.message}`, true);
          }
        }
      } catch (e) {
        if (!stop.signal.aborted) return text(`the turn failed: ${(e as Error).message}`, true);
        return json({ session_id: sid, still_running: true, so_far: (words || whole).trim(), waiting_for_permission: asks });
      } finally {
        clearTimeout(timer);
      }
      return json({ session_id: sid, answer: (words || whole).trim() });
    },
  );
  s.registerTool("list_permission_asks", { description: "Tool calls in your chats waiting for Allow / Deny." }, () => call("GET", "/api/approvals"));
  s.registerTool(
    "answer_permission",
    { description: "Allow or deny one waiting tool call in your chat (id from list_permission_asks).", inputSchema: { id: z.string(), allow: z.boolean(), reason: z.string().optional() } },
    ({ id, allow, reason }) => call("POST", `/api/approvals/${encodeURIComponent(id)}`, { allow, reason }),
  );
  s.registerTool(
    "stop_turn",
    { description: "Stop the turn running in one of your chats.", inputSchema: { session_id: z.string() } },
    ({ session_id }) => call("POST", "/api/turn/stop", { sessionId: session_id }),
  );
  if (role === "admin") {
    s.registerTool(
      "api_get",
      { description: "Admin: GET any purrbot API route (e.g. /api/users, /api/config, /api/roles).", inputSchema: { path: z.string().regex(/^\/(api|openapi)\//) } },
      ({ path }) => call("GET", path),
    );
    s.registerTool(
      "api_call",
      { description: "Admin: call any purrbot API route with a JSON body (POST, PUT, DELETE).", inputSchema: { method: z.enum(["POST", "PUT", "DELETE"]), path: z.string().regex(/^\/api\//), body: z.record(z.string(), z.unknown()).optional() } },
      ({ method, path, body }) => call(method, path, body ?? {}),
    );
  }
  return s;
}

export const mcpRoutes = (purr: Purr) =>
  new Elysia({ name: "purr/mcp", tags: ["MCP"] }).all(
    "/mcp",
    { parse: "none", detail: { summary: "MCP (streamable HTTP)", description: "purrbot's tools for an MCP client, as the person whose API token is sent (Authorization: Bearer pbt_...)." } },
    async ({ request, status }) => {
      const who = whoOf(request);
      const auth = request.headers.get("authorization") ?? "";
      // MCP is for a token's holder: a personal API token, or the pair token (admin)
      // the identity is the one identify() resolved FROM this header (a token, or the pair token), never a cookie
      // beside it: the header goes on to 127.0.0.1 and must mean the same person there (review 2 #1)
      if (!who || (who.how !== "token" && who.how !== "pair") || !/^Bearer\s+\S/i.test(auth)) return status(401, { error: "MCP needs Authorization: Bearer <your purrbot API token>" });
      const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
      const server = mcpServer(`http://127.0.0.1:${purr.port}`, auth, who.role, purr.version);
      await server.connect(transport);
      const res = await transport.handleRequest(request);
      void server.close();
      return res;
    },
  );
