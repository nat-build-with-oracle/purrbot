#!/usr/bin/env bun
// A stand-in for `thclaws -p --prompt-file - [--resume <id>]` as a direct turn runs it (plugins/thclaws/direct.ts), for
// tests with no model. It answers
//   "heard: <prompt> · session <id> · resumed <yes|no> · earlier <the first prompt of the session, or -> · envrc <FAKE_ENVRC or ->"
// streamed on stdout in two parts, with thclaws 0.158's stderr lines ([run], [tool], [session] saved <id>), and files the
// session as <cwd>/.thclaws/state/sessions/<id>.jsonl (a header line, then the prompts), so a later --resume remembers
// it. Its argv goes to $FAKE_THCLAWS_LOG. FAKE_THCLAWS_NO_KEY=1: thclaws's missing-key error (exit 1).
import { appendFileSync, existsSync, mkdirSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";

const args = process.argv.slice(2);
if (args[0] === "--version") {
  console.log("thclaws 0.0.0-fake");
  process.exit(0);
}
if (process.env.FAKE_THCLAWS_LOG) appendFileSync(process.env.FAKE_THCLAWS_LOG, JSON.stringify({ args, cwd: process.cwd() }) + "\n");
const prompt = (await new Response(Bun.stdin.stream()).text()).trim();
if (process.env.FAKE_THCLAWS_NO_KEY) {
  process.stderr.write("\x1b[31merror: config error: no API key found for provider 'anthropic' — set ANTHROPIC_API_KEY\x1b[0m\n");
  process.exit(1);
}
const r = args.indexOf("--resume");
const resume = r >= 0 ? args[r + 1] : undefined;
const id = resume ?? `sess-${crypto.randomUUID().slice(0, 16).replace(/-/g, "")}`;
const cwd = realpathSync(process.cwd());
const dir = join(cwd, ".thclaws", "state", "sessions");
const file = join(dir, `${id}.jsonl`);
if (resume && !existsSync(file)) {
  process.stderr.write(`error: session not found: ${resume}\n`);
  process.exit(1);
}
mkdirSync(dir, { recursive: true });
const earlier = resume ? (readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).find((o) => o.type === "user")?.text ?? "-") : "-";
if (!resume) appendFileSync(file, JSON.stringify({ type: "header", id, model: "fake", cwd }) + "\n");
appendFileSync(file, JSON.stringify({ type: "user", text: prompt }) + "\n");
const m = args.indexOf("-m");
process.stderr.write(`[run] model=${m >= 0 ? args[m + 1] : "auto"} · permissions=auto · 1 tools: Read\n`);
if (resume) process.stderr.write(`[session] resumed ${id} (2 messages)\n`);
process.stderr.write(`[tool] Ls {"path":${JSON.stringify(cwd)}}\n`);
const reply = `heard: ${prompt} · session ${id} · resumed ${resume ? "yes" : "no"} · earlier ${earlier} · envrc ${process.env.FAKE_ENVRC ?? "-"}`;
process.stdout.write(reply.slice(0, 8));
await Bun.sleep(10);
process.stdout.write(reply.slice(8) + "\n");
process.stderr.write("[tokens: 100in/10out · 0.1s]\n");
process.stderr.write(`[session] saved ${id}\n`);
