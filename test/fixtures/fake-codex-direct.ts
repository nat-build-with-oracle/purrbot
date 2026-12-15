#!/usr/bin/env bun
// A stand-in for `codex exec [opts] [resume <id>] --json -` as a direct turn runs it (server/lite/codex.ts), for tests
// with no model. It answers
//   "heard: <prompt> · session <id> · resumed <yes|no> · earlier <the first prompt of the session, or -> · envrc <FAKE_ENVRC or ->"
// as codex 0.177's JSONL events (a warning "error" item first, a command_execution, then the agent_message), and files
// the session as $CODEX_HOME/sessions/2026/12/15/rollout-<time>-<id>.jsonl with a session_meta line holding the cwd,
// so a later resume "remembers" it. Its argv goes to $FAKE_CODEX_LOG. FAKE_CODEX_NOT_LOGGED_IN=1: what codex says with no
// login (stderr, exit 1, no JSON at all).
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";

const argv = process.argv.slice(2);
if (argv.includes("--version")) {
  console.log("codex-cli 0.0.0-fake");
  process.exit(0);
}
if (process.env.FAKE_CODEX_LOG) appendFileSync(process.env.FAKE_CODEX_LOG, JSON.stringify({ argv, cwd: process.cwd() }) + "\n");
const prompt = (await new Response(Bun.stdin.stream()).text()).trim();
if (process.env.FAKE_CODEX_NOT_LOGGED_IN) {
  process.stderr.write("Reading additional input from stdin...\nError: Not logged in. Run `codex login` or set CODEX_API_KEY.\n");
  process.exit(1);
}
const dir = join(process.env.CODEX_HOME!, "sessions", "2026", "12", "15");
const r = argv.indexOf("resume");
const resume = r >= 0 ? argv[r + 1] : undefined;
const id = resume ?? crypto.randomUUID();
const cwd = realpathSync(process.cwd());
const found = existsSync(dir) ? readdirSync(dir).find((n) => n.endsWith(`-${id}.jsonl`)) : undefined;
if (resume && !found) {
  console.log(JSON.stringify({ type: "error", message: `thread/resume failed: no rollout found for thread id ${resume}` }));
  process.exit(1);
}
const file = join(dir, found ?? `rollout-2026-12-15T12-00-00-${id}.jsonl`);
mkdirSync(dir, { recursive: true });
let earlier = "-";
if (found) earlier = readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).find((o) => o.type === "user")?.text ?? "-";
else appendFileSync(file, JSON.stringify({ type: "session_meta", payload: { id, cwd, originator: "codex_exec" } }) + "\n");
appendFileSync(file, JSON.stringify({ type: "user", text: prompt }) + "\n");
const out = (o: unknown) => console.log(JSON.stringify(o));
out({ type: "thread.started", thread_id: id });
out({ type: "item.completed", item: { id: "item_0", type: "error", message: "Codex is ignoring 1 unrecognized configuration setting." } });
out({ type: "turn.started" });
out({ type: "item.started", item: { id: "item_1", type: "command_execution", command: "/bin/zsh -lc ls", aggregated_output: "", exit_code: null, status: "in_progress" } });
out({ type: "item.completed", item: { id: "item_1", type: "command_execution", command: "/bin/zsh -lc ls", aggregated_output: "a.txt\n", exit_code: 0, status: "completed" } });
const reply = `heard: ${prompt} · session ${id} · resumed ${resume ? "yes" : "no"} · earlier ${earlier} · envrc ${process.env.FAKE_ENVRC ?? "-"}`;
out({ type: "item.completed", item: { id: "item_2", type: "agent_message", text: reply } });
out({ type: "turn.completed", usage: { input_tokens: 10, cached_input_tokens: 0, output_tokens: 5 } });
