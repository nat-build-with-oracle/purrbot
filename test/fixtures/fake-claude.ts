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
const out = (o: unknown) => process.stdout.write(JSON.stringify(o) + "\n");
// the session exists before anything is asked (purrbot files the approval card under it)
out({ type: "system", subtype: "init", session_id: id, model: "fake", cwd, claude_code_version: "9.9.9", tools: [] });
const mode = argv.includes("--dangerously-skip-permissions") ? "bypass" : opt("--permission-mode") ?? "?";
// --settings: the sandbox purrbot asked for (user turns), reported as SANDBOX on|off and the denied folders' count
let sandbox = "off";
try {
  const st = JSON.parse(opt("--settings") ?? "{}");
  if (st.sandbox?.enabled) sandbox = `on net=${(st.sandbox.network?.allowedDomains ?? []).length} strict=${st.sandbox.network?.strictAllowlist} escape=${st.sandbox.allowUnsandboxedCommands} fail=${st.sandbox.failIfUnavailable}`;
} catch {}
// "ASK:<tool>" asks purrbot about that tool the way mcp/approve.ts does, and waits for the answer
let asked = "";
const ask = prompt.match(/^ASK:(\w+)/)?.[1];
if (ask) {
  const mcp = JSON.parse(opt("--mcp-config") ?? "{}")?.mcpServers?.purrbot?.env ?? {};
  const r = await fetch(`${mcp.PURRBOT_URL}/api/approvals/ask`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ turn: mcp.PURRBOT_TURN, tool: ask, input: { command: "true" } }), timeout: false } as RequestInit);
  asked = ` || ASKED ${ask} ${((await r.json()) as { behavior?: string }).behavior}`;
}
// what the turn's environment carries: a secret of the server's own env (PURRBOT_TEST_SECRET), the scrub flag, HOME
const envLine = `HUBENV ${process.env.PURRBOT_URL || process.env.PURRBOT_TURN ? "yes" : "no"} SECRET ${process.env.PURRBOT_TEST_SECRET ? "yes" : "no"} SCRUB ${process.env.CLAUDE_CODE_SUBPROCESS_ENV_SCRUB ?? "-"} HOME ${process.env.HOME}`;
// a fenced turn's limits (user-limits.ts): its ulimits, and whether it leads its own process group
const lim = Bun.spawnSync(["/bin/sh", "-c", `echo $(ulimit -u) $(ulimit -f) $(ulimit -t) $(ps -o pgid= -p ${process.pid})`], { stdout: "pipe" }).stdout.toString().trim().split(/\s+/);
const limits = `u=${lim[0]} f=${lim[1]} t=${lim[2]} group=${Number(lim[3]) === process.pid ? "own" : "shared"}`;
const reply = `heard: ${prompt}${asked} || MODE ${mode} || SANDBOX ${sandbox} || CWD ${cwd} || ENV ${envLine} || LIMITS ${limits} || SETTINGS ${opt("--setting-sources") ?? "-"} || SYSTEM || ${append}`;
const dir = join(process.env.CLAUDE_CONFIG_DIR!, "projects", cwd.replace(/[^A-Za-z0-9]/g, "-"));
mkdirSync(dir, { recursive: true });
const now = new Date().toISOString();
const tx = (o: Record<string, unknown>) => appendFileSync(join(dir, `${id}.jsonl`), JSON.stringify({ sessionId: id, cwd, timestamp: now, uuid: crypto.randomUUID(), ...o }) + "\n");
tx({ type: "user", message: { role: "user", content: prompt } });
tx({ type: "assistant", message: { role: "assistant", model: "fake", content: [{ type: "text", text: reply }] } });
// FAKE_CLAUDE_WAKE_MS: a slow first answer, so a timings test sees a wake (#146)
if (process.env.FAKE_CLAUDE_WAKE_MS) await Bun.sleep(Number(process.env.FAKE_CLAUDE_WAKE_MS));
out({ type: "assistant", message: { role: "assistant", model: "fake", content: [{ type: "text", text: reply }] }, session_id: id, parent_tool_use_id: null });
// what a real result carries for timings (#146): api time, cost, tokens
out({ type: "result", subtype: "success", is_error: false, session_id: id, duration_ms: 1, duration_api_ms: 1, result: reply, num_turns: 1, total_cost_usd: 0.0012, usage: { input_tokens: 7, output_tokens: 3, cache_read_input_tokens: 100, cache_creation_input_tokens: 20 } });
