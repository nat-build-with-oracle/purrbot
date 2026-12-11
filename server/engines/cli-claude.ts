// Engine "cli": one turn with the plain `claude -p` command instead of the Agent SDK's query().
// claude -p --input-format stream-json --output-format stream-json speaks the same JSON messages the SDK yields
// (system/init with the session id, stream_event deltas, assistant, user tool results, result), so the turn loop in
// server.ts reads them unchanged. Resume is `--resume <id>`: the same ~/.claude/projects/<dir>/<id>.jsonl.
// Approvals: with Ask / Accept edits, --permission-prompt-tool sends each permission question to mcp/approve.ts,
// which asks purrbot, so the page shows the same Allow / Deny card as the SDK engines.
import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { dlog } from "../core/debug";

export type CliTurn = {
  bin: string;
  cwd: string;
  env: Record<string, string>;
  content: unknown; // the user message content (text, or blocks with images)
  resume?: string | null;
  model?: string;
  permissionMode: string;
  append?: string;
  extraArgs: Record<string, string | null>;
  signal: AbortSignal;
  onStderr: (s: string) => void;
  log: string | null; // turn id for the debug log
  hub?: { url: string; turn: string }; // where the approval MCP asks, when it is not in env
  // a fenced turn (user-limits.ts): argv in front of claude (ulimits + own process group), and what to sweep at the end
  fence?: { prefix: string[]; sweep: (pgid: number) => void };
};

const APPROVE = new URL("../../mcp/approve.ts", import.meta.url).pathname;

export function cliArgs(t: Omit<CliTurn, "content" | "signal" | "onStderr" | "cwd" | "log">) {
  const a = ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--include-partial-messages"];
  if (t.permissionMode === "bypassPermissions") a.push("--dangerously-skip-permissions");
  else {
    // ask the person: tool calls that need permission go to mcp/approve.ts, which shows purrbot's Allow / Deny card
    // (the address comes from t.hub when the turn's own env must not carry it: a user's turn, user-sandbox.ts)
    const mcp = { mcpServers: { purrbot: { command: process.execPath, args: [APPROVE], env: { PURRBOT_URL: t.hub?.url ?? t.env.PURRBOT_URL ?? "", PURRBOT_TURN: t.hub?.turn ?? t.env.PURRBOT_TURN ?? "" } } } };
    // claude 2.1.3xx has no "default" mode any more (manual | acceptEdits | auto | ...); "default" fell back to the
    // settings' mode (auto here), which approved on its own. purrbot's Ask me = manual: every prompt asks.
    const mode = t.permissionMode === "default" ? "manual" : t.permissionMode;
    a.push("--permission-mode", mode, "--permission-prompts", "host", "--permission-prompt-tool", "mcp__purrbot__approve", "--mcp-config", JSON.stringify(mcp));
  }
  if (t.resume) a.push("--resume", t.resume);
  if (t.model) a.push("--model", t.model);
  if (t.append) a.push("--append-system-prompt", t.append);
  for (const [k, v] of Object.entries(t.extraArgs)) v === null ? a.push(`--${k}`) : a.push(`--${k}`, v);
  return a;
}

export async function* cliTurn(t: CliTurn): AsyncGenerator<SDKMessage> {
  const args = cliArgs(t);
  dlog("cli.spawn", t.log, { bin: t.bin, args: args.map((x) => (x.length > 200 ? `${x.slice(0, 200)}…` : x)) });
  // MCP_TOOL_TIMEOUT: an approval may wait for the person (purrbot gives up after 15 min)
  const p = Bun.spawn([...(t.fence?.prefix ?? []), t.bin, ...args], { cwd: t.cwd, env: { ...t.env, MCP_TOOL_TIMEOUT: "960000" }, stdin: "pipe", stdout: "pipe", stderr: "pipe" });
  // Stop: SIGINT ends the turn the way Ctrl-C does; what was written so far stays in the jsonl
  const stop = () => {
    try {
      p.kill("SIGINT");
    } catch {}
  };
  t.signal.addEventListener("abort", stop);
  p.stdin.write(JSON.stringify({ type: "user", message: { role: "user", content: t.content }, parent_tool_use_id: null }) + "\n");
  p.stdin.end();
  (async () => {
    const dec = new TextDecoder();
    for await (const chunk of p.stderr) t.onStderr(dec.decode(chunk));
  })();
  const dec = new TextDecoder();
  let rest = "";
  let sawResult = false;
  try {
    for await (const chunk of p.stdout) {
      const lines = (rest + dec.decode(chunk, { stream: true })).split("\n");
      rest = lines.pop() ?? "";
      for (const line of lines) {
        if (!line.trim()) continue;
        let m: SDKMessage;
        try {
          m = JSON.parse(line);
        } catch {
          t.onStderr(`(not json) ${line}`);
          continue;
        }
        if (m.type === "result") sawResult = true;
        yield m;
      }
    }
  } finally {
    // a fenced turn's whole process group goes with it, and whatever left the group (user-limits.ts)
    if (t.fence) {
      if (p.exitCode === null) stop();
      t.fence.sweep(p.pid);
    }
  }
  const code = await p.exited;
  t.signal.removeEventListener("abort", stop);
  if (!sawResult && !t.signal.aborted) throw new Error(`claude -p exited with code ${code} before a result (see Debug: claude.stderr)`);
}
