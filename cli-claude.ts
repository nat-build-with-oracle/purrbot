// Engine "cli": one turn with the plain `claude -p` command instead of the Agent SDK's query().
// claude -p --input-format stream-json --output-format stream-json speaks the same JSON messages the SDK yields
// (system/init with the session id, stream_event deltas, assistant, user tool results, result), so the turn loop in
// server.ts reads them unchanged. Resume is `--resume <id>`: the same ~/.claude/projects/<dir>/<id>.jsonl.
// What -p cannot do: ask a person mid-turn. Tools that need approval follow --permission-mode (Ask = denied).
import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { dlog } from "./debug";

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
};

export function cliArgs(t: Omit<CliTurn, "content" | "signal" | "onStderr" | "env" | "cwd" | "log">) {
  const a = ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--include-partial-messages"];
  if (t.permissionMode === "bypassPermissions") a.push("--dangerously-skip-permissions");
  else a.push("--permission-mode", t.permissionMode);
  if (t.resume) a.push("--resume", t.resume);
  if (t.model) a.push("--model", t.model);
  if (t.append) a.push("--append-system-prompt", t.append);
  for (const [k, v] of Object.entries(t.extraArgs)) v === null ? a.push(`--${k}`) : a.push(`--${k}`, v);
  return a;
}

export async function* cliTurn(t: CliTurn): AsyncGenerator<SDKMessage> {
  const args = cliArgs(t);
  dlog("cli.spawn", t.log, { bin: t.bin, args: args.map((x) => (x.length > 200 ? `${x.slice(0, 200)}…` : x)) });
  const p = Bun.spawn([t.bin, ...args], { cwd: t.cwd, env: t.env, stdin: "pipe", stdout: "pipe", stderr: "pipe" });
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
  const code = await p.exited;
  t.signal.removeEventListener("abort", stop);
  if (!sawResult && !t.signal.aborted) throw new Error(`claude -p exited with code ${code} before a result (see Debug: claude.stderr)`);
}
