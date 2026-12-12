#!/usr/bin/env bun
// A stand-in for the thclaws CLI (plugins/thclaws): answers --version, and for `-p --prompt-file -` says one tool call,
// streams an answer, counts tokens and saves a session, the way thclaws 0.158 does. Its argv, stdin, folder and
// whether it got a Z.ai key go to $FAKE_THCLAWS_LOG, for the tests to read. A prompt with FAIL in it fails like a
// missing key does.
import { appendFileSync } from "node:fs";

const args = process.argv.slice(2);
if (args[0] === "--version") {
  console.log("thclaws 0.0.0-fake");
  process.exit(0);
}
const prompt = await new Response(Bun.stdin.stream()).text();
if (process.env.FAKE_THCLAWS_LOG) appendFileSync(process.env.FAKE_THCLAWS_LOG, `${JSON.stringify({ args, prompt, cwd: process.cwd(), zai: process.env.ZAI_API_KEY ?? null })}\n`);
if (prompt.includes("FAIL")) {
  process.stderr.write("\x1b[31merror: config error: no API key found for provider 'zai' — set ZAI_API_KEY\x1b[0m\n");
  process.exit(1);
}
const m = args.indexOf("-m");
process.stderr.write(`[run] model=${m >= 0 ? args[m + 1] : "auto"} · permissions=auto · 4 tools: Glob, Grep, Ls, Read\n`);
process.stderr.write(`[tool] Ls {"path":${JSON.stringify(process.cwd())}}\n`);
await Bun.sleep(20);
process.stdout.write("สวัสดี ");
await Bun.sleep(20);
const resume = args.indexOf("--resume");
process.stdout.write(resume >= 0 ? `again (${args[resume + 1]}): ${prompt.trim()}\n` : `first: ${prompt.trim()}\n`);
process.stderr.write("[tokens: 1200in (1000 cached)/40out (10 thinking) · 0.1s]\n");
process.stderr.write(`[session] saved ${resume >= 0 ? args[resume + 1] : "sess-fake0001"}\n`);
