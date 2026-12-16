#!/usr/bin/env bun
// A stand-in for `claude -p --input-format stream-json --output-format stream-json [--resume <id>]` as a direct turn
// runs it (server/lite/turn.ts), for tests with no model. It answers
//   "heard: <prompt> · session <id> · resumed <yes|no> · earlier <the first prompt already in the transcript, or ->"
//     · envrc <FAKE_ENVRC or ->"
// streamed as text deltas, then whole, and appends the turn to CLAUDE_CONFIG_DIR/projects/<cwd as dashes>/<id>.jsonl
// the way Claude Code does, so a later --resume "remembers" it. FAKE_NOT_LOGGED_IN=1: the answer is Claude Code's own
// error line (isApiErrorMessage, error authentication_failed) with result success, as the real one does.
import { appendFileSync, existsSync, mkdirSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";

const argv = process.argv.slice(2);
if (argv.includes("--version")) {
  console.log("9.9.9 (fake claude direct)");
  process.exit(0);
}
const opt = (k: string) => {
  const i = argv.indexOf(k);
  return i >= 0 ? argv[i + 1] : undefined;
};
const resume = opt("--resume");
const id = resume ?? crypto.randomUUID();
const cwd = realpathSync(process.cwd());
const file = join(process.env.CLAUDE_CONFIG_DIR!, "projects", cwd.replace(/[^A-Za-z0-9]/g, "-"), `${id}.jsonl`);
if (resume && !existsSync(file)) {
  console.error(`No conversation found with session ID: ${resume}`);
  process.exit(1);
}
const line = (await new Response(Bun.stdin.stream()).text()).split("\n").find(Boolean) ?? "{}";
const prompt = String(JSON.parse(line)?.message?.content ?? "");
const earlier = resume
  ? (readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).find((o) => o.type === "user")?.message?.content ?? "-")
  : "-";
const out = (o: unknown) => process.stdout.write(JSON.stringify(o) + "\n");
out({ type: "system", subtype: "init", session_id: id, model: "fake-direct", cwd, claude_code_version: "9.9.9", tools: [] });
mkdirSync(join(file, ".."), { recursive: true });
const tx = (o: Record<string, unknown>) => appendFileSync(file, JSON.stringify({ sessionId: id, cwd, timestamp: new Date().toISOString(), uuid: crypto.randomUUID(), ...o }) + "\n");
tx({ type: "user", message: { role: "user", content: prompt } });
if (process.env.FAKE_NOT_LOGGED_IN) {
  const msg = { type: "assistant", isApiErrorMessage: true, error: "authentication_failed", message: { role: "assistant", model: "<synthetic>", content: [{ type: "text", text: "Not logged in · Please run /login" }] } };
  tx(msg);
  out({ ...msg, session_id: id, parent_tool_use_id: null });
  out({ type: "result", subtype: "success", is_error: false, session_id: id, duration_ms: 1, result: "Not logged in · Please run /login", num_turns: 1, total_cost_usd: 0, usage: {} });
  process.exit(0);
}
const reply = `heard: ${prompt} · session ${id} · resumed ${resume ? "yes" : "no"} · earlier ${earlier} · envrc ${process.env.FAKE_ENVRC ?? "-"}`;
out({ type: "stream_event", event: { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } }, session_id: id });
for (const part of [reply.slice(0, 10), reply.slice(10)]) out({ type: "stream_event", event: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: part } }, session_id: id });
const msg = { type: "assistant", message: { role: "assistant", model: "fake-direct", content: [{ type: "text", text: reply }] } };
tx(msg);
out({ ...msg, session_id: id, parent_tool_use_id: null });
// what a real result carries for timings (#146): api time, cost, tokens
out({ type: "result", subtype: "success", is_error: false, session_id: id, duration_ms: 1, duration_api_ms: 1, result: reply, num_turns: 1, total_cost_usd: 0.0012, usage: { input_tokens: 7, output_tokens: 3, cache_read_input_tokens: 100, cache_creation_input_tokens: 20 } });
