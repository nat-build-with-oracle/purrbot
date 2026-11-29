#!/usr/bin/env bun
// prove-engine.ts [--url http://127.0.0.1:4747] [--cwd <scratch folder>] [--token <maw token name>]
// Proof of what a purrbot turn really runs, from the outside (Nat 2026-11-29: "proove about use claude code agent sdk
// or claude -p ... vs zai too"). For each engine (pool = Agent SDK query(), cli = claude -p) and each credential
// (server env, a maw token) it sends one tiny turn and records, without any secret value:
//   - the child process the server started (argv: "-p" only for claude -p; "--permission-prompt-tool=stdio" = SDK)
//   - where that child's API calls go (ANTHROPIC_BASE_URL host from its environment, or "api.anthropic.com" if unset)
//   - which credential NAMES it carries (CLAUDE_CODE_OAUTH_TOKEN / ANTHROPIC_AUTH_TOKEN / ANTHROPIC_API_KEY)
//   - the model the backend answered with (init event, and message.model in the session transcript)
import { mkdirSync, readFileSync, readdirSync, existsSync } from "fs";
import { homedir } from "os";
import { join } from "path";

const arg = (k: string, d: string) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const URL_ = arg("--url", "http://127.0.0.1:4747"), CWD = arg("--cwd", "/opt/tmp/purrbot-engine-proof"), TOKEN = arg("--token", "");
mkdirSync(CWD, { recursive: true });
const port = new URL(URL_).port;
const sh = (c: string[]) => Bun.spawnSync(c, { stdout: "pipe", stderr: "ignore" }).stdout.toString();
const serverPid = sh(["lsof", "-tiTCP:" + port, "-sTCP:LISTEN"]).trim().split("\n")[0];
const children = () => new Map(sh(["pgrep", "-P", serverPid]).trim().split("\n").filter(Boolean).map((p) => [p, sh(["ps", "eww", "-o", "command=", "-p", p]).trim()]));

type Row = { engine: string; auth: string; argv: string; dest: string; creds: string; model: string; transcriptModel: string; answer: string };
async function one(engine: string, auth: string): Promise<Row> {
  const before = new Set(children().keys());
  const seen = new Map<string, string>();
  const poll = setInterval(() => { for (const [p, c] of children()) if (!before.has(p) && /claude/.test(c)) seen.set(p, c); }, 150);
  const r = await fetch(URL_ + "/api/turn", { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ prompt: "reply with the single word PONG", cwd: CWD, engine, permissionMode: "bypassPermissions", ...(auth === "server" ? {} : { auth }) }) });
  const text = await r.text();
  clearInterval(poll);
  const ev = text.split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return {}; } });
  const init = ev.find((e) => e.type === "init") ?? {};
  const answer = ev.filter((e) => e.type === "delta").map((e) => e.text).join("").trim().slice(0, 20);
  const full = [...seen.values()][0] ?? "";
  // argv = the part before the environment (ps eww prints argv then NAME=value pairs)
  const cut = full.search(/ [A-Z_][A-Z0-9_]*=/);
  const argv = (cut > 0 ? full.slice(0, cut) : full).replace(/^\S*\/claude/, "claude").slice(0, 120);
  const env = cut > 0 ? full.slice(cut) : "";
  const base = env.match(/ ANTHROPIC_BASE_URL=(\S+)/)?.[1];
  const dest = base ? new URL(base).host : "api.anthropic.com (default)";
  const creds = ["CLAUDE_CODE_OAUTH_TOKEN", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_API_KEY"].filter((k) => new RegExp(` ${k}=\\S`).test(env)).join(",") || "-";
  // the session transcript: what model the backend put on its answer
  const proj = join(homedir(), ".claude", "projects", CWD.replace(/[^a-zA-Z0-9]/g, "-"));
  let transcriptModel = "?";
  const f = join(proj, `${init.sessionId}.jsonl`);
  if (existsSync(f)) for (const l of readFileSync(f, "utf8").split("\n")) { try { const m = JSON.parse(l); if (m.type === "assistant" && m.message?.model) transcriptModel = m.message.model; } catch {} }
  return { engine, auth, argv, dest, creds, model: init.model ?? "?", transcriptModel, answer };
}

const rows: Row[] = [];
for (const engine of ["pool", "cli"]) for (const auth of ["server", ...(TOKEN ? [`token:${TOKEN}`] : [])]) rows.push(await one(engine, auth));
console.log(`purrbot engine proof · ${URL_} · ${new Date().toISOString()} · scratch ${CWD}\n`);
for (const r of rows) {
  console.log(`engine=${r.engine.padEnd(4)} auth=${r.auth}`);
  console.log(`  process : ${r.argv}`);
  console.log(`  goes to : ${r.dest}    creds: ${r.creds}`);
  console.log(`  model   : init ${r.model} · transcript ${r.transcriptModel} · answer "${r.answer}"\n`);
}
