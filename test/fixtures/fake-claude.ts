#!/usr/bin/env bun
// A stand-in for `claude -p --output-format stream-json` (engine "cli"), for tests that run real turns through a test
// server with no model: it answers "heard: <prompt>", its permission mode after "|| MODE", and, after "|| SYSTEM ||", the --append-system-prompt it was
// given, so a test can read what purrbot told the bot. It writes a small transcript where Claude Code would
// (CLAUDE_CONFIG_DIR/projects/<cwd as dashes>/<id>.jsonl), so the sessions list and history see the session.
import { appendFileSync, mkdirSync, realpathSync } from "node:fs";
import { join } from "node:path";

const argv = process.argv.slice(2);
if (argv.includes("--version")) {
  console.log("9.9.9 (fake claude)");
  process.exit(0);
}
const opt = (k: string) => {
  const i = argv.indexOf(k);
  return i >= 0 ? argv[i + 1] : undefined;
};
const id = opt("--resume") ?? crypto.randomUUID();
const append = opt("--append-system-prompt") ?? "";
const line = (await new Response(Bun.stdin.stream()).text()).split("\n").find(Boolean) ?? "{}";
const content = JSON.parse(line)?.message?.content;
const prompt = typeof content === "string" ? content : Array.isArray(content) ? content.map((b: { text?: string }) => b.text ?? "").join("") : "";
const cwd = realpathSync(process.cwd());
const mode = argv.includes("--dangerously-skip-permissions") ? "bypass" : opt("--permission-mode") ?? "?";
const reply = `heard: ${prompt} || MODE ${mode} || SYSTEM || ${append}`;
const out = (o: unknown) => process.stdout.write(JSON.stringify(o) + "\n");
const dir = join(process.env.CLAUDE_CONFIG_DIR!, "projects", cwd.replace(/[^A-Za-z0-9]/g, "-"));
mkdirSync(dir, { recursive: true });
const now = new Date().toISOString();
const tx = (o: Record<string, unknown>) => appendFileSync(join(dir, `${id}.jsonl`), JSON.stringify({ sessionId: id, cwd, timestamp: now, uuid: crypto.randomUUID(), ...o }) + "\n");
tx({ type: "user", message: { role: "user", content: prompt } });
tx({ type: "assistant", message: { role: "assistant", model: "fake", content: [{ type: "text", text: reply }] } });
out({ type: "system", subtype: "init", session_id: id, model: "fake", cwd, claude_code_version: "9.9.9", tools: [] });
out({ type: "assistant", message: { role: "assistant", model: "fake", content: [{ type: "text", text: reply }] }, session_id: id, parent_tool_use_id: null });
out({ type: "result", subtype: "success", is_error: false, session_id: id, duration_ms: 1, result: reply, num_turns: 1, total_cost_usd: 0, usage: {} });
