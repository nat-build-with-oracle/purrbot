#!/usr/bin/env bun
// The approval card for `claude -p` (engine "cli"): claude runs with --permission-prompt-tool mcp__purrbot__approve,
// so every tool call that needs permission comes here. This tiny MCP server (stdio, JSON-RPC lines) asks purrbot
// (POST /api/approvals/ask with the turn id), purrbot shows the same Allow / Deny card as the SDK engines, and the
// answer goes back to claude as {"behavior":"allow","updatedInput":...} or {"behavior":"deny","message":...}.
// Env from purrbot: PURRBOT_URL, PURRBOT_TURN.
const URL_ = process.env.PURRBOT_URL ?? "http://127.0.0.1:4747";
const TURN = process.env.PURRBOT_TURN ?? "";

const out = (o: unknown) => process.stdout.write(JSON.stringify(o) + "\n");
const tool = {
  name: "approve",
  description: "Ask the person in purrbot whether a tool call may run",
  inputSchema: { type: "object", properties: { tool_name: { type: "string" }, input: { type: "object" }, tool_use_id: { type: "string" } }, required: ["tool_name", "input"] },
};

async function ask(args: { tool_name: string; input: Record<string, unknown>; tool_use_id?: string }) {
  try {
    const r = await fetch(`${URL_}/api/approvals/ask`, {
      // a person answers this: no 360 s idle cut (Bun's default), or claude gets "deny: The operation timed out" (issue #78)
      timeout: false,
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ turn: TURN, tool: args.tool_name, input: args.input, toolUseId: args.tool_use_id }),
    });
    const a = (await r.json()) as { behavior?: string; message?: string; updatedInput?: unknown };
    return a.behavior === "allow" ? { behavior: "allow", updatedInput: a.updatedInput ?? args.input } : { behavior: "deny", message: a.message ?? "The human said no." };
  } catch (e) {
    return { behavior: "deny", message: `purrbot could not ask: ${(e as Error).message}` };
  }
}

let buf = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", async (chunk: string) => {
  buf += chunk;
  let i: number;
  while ((i = buf.indexOf("\n")) >= 0) {
    const line = buf.slice(0, i).trim();
    buf = buf.slice(i + 1);
    if (!line) continue;
    let m: { id?: number | string; method?: string; params?: { name?: string; arguments?: unknown; protocolVersion?: string } };
    try {
      m = JSON.parse(line);
    } catch {
      continue;
    }
    if (m.method === "initialize")
      out({ jsonrpc: "2.0", id: m.id, result: { protocolVersion: m.params?.protocolVersion ?? "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "purrbot", version: "1" } } });
    else if (m.method === "tools/list") out({ jsonrpc: "2.0", id: m.id, result: { tools: [tool] } });
    else if (m.method === "tools/call") {
      const res = await ask(m.params?.arguments as never);
      out({ jsonrpc: "2.0", id: m.id, result: { content: [{ type: "text", text: JSON.stringify(res) }] } });
    } else if (m.id !== undefined && m.method) out({ jsonrpc: "2.0", id: m.id, error: { code: -32601, message: `no method ${m.method}` } });
  }
});
