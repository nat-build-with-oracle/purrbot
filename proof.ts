// What a turn REALLY ran, for the Debug panel (Nat 2026-11-29: "show the proof in the Debug panel too"): the engine,
// the child process the server started (argv only), where its API calls go, which credential NAMES it carries and the
// model the backend answered with. Never a secret value. scripts/prove-engine.ts is the same check from outside.
const ENGINE_NAME: Record<string, string> = { pool: "Claude Agent SDK · query() (warm pool)", oneshot: "Claude Agent SDK · query() (one-shot)", cli: "claude -p" };
const CREDS = ["CLAUDE_CODE_OAUTH_TOKEN", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_API_KEY"];

const sh = (c: string[]) => {
  try {
    return Bun.spawnSync(c, { stdout: "pipe", stderr: "ignore", timeout: 2000 }).stdout.toString();
  } catch {
    return "";
  }
};

// the claude child of this server that serves this session (its argv names the session, or its env the turn); else
// the newest claude child
function childArgv(session: string, turn: string | null): string | null {
  const pids = sh(["pgrep", "-P", String(process.pid)]).trim().split("\n").filter(Boolean);
  let best: string | null = null;
  for (const p of pids.reverse()) {
    const full = sh(["ps", "eww", "-o", "command=", "-p", p]).trim();
    if (!/\bclaude\b/.test(full)) continue;
    const cut = full.search(/ [A-Z_][A-Z0-9_]*=/);
    const argv = (cut > 0 ? full.slice(0, cut) : full).replace(/^\S*\/claude/, "claude");
    const env = cut > 0 ? full.slice(cut) : "";
    if (argv.includes(session) || (turn && env.includes(`PURRBOT_TURN=${turn}`))) return argv;
    best ??= argv;
  }
  return best;
}

export function turnProof(o: { engine: string; env: Record<string, string>; session: string; turn: string | null; model?: string; claude?: string }) {
  const base = o.env.ANTHROPIC_BASE_URL;
  let dest = "api.anthropic.com (Claude, default)";
  try {
    if (base) dest = new URL(base).host + (/z\.ai/.test(base) ? " (Z.ai)" : "");
  } catch {}
  const argv = childArgv(o.session, o.turn);
  return {
    engine: o.engine,
    engineName: ENGINE_NAME[o.engine] ?? o.engine,
    process: argv ? argv.slice(0, 220) : null,
    viaP: argv ? /\sclaude -p\b|^claude -p\b/.test(argv) : o.engine === "cli",
    sdkStdio: argv ? argv.includes("--permission-prompt-tool=stdio") : null,
    dest,
    creds: CREDS.filter((k) => o.env[k]),
    model: o.model ?? null,
    claudeCode: o.claude ?? null,
  };
}

// every turn's proof, kept: ~/.config/purrbot/proof-log.jsonl (one line a turn, names only, never a value)
import { appendFileSync, existsSync, readFileSync } from "fs";
import { join } from "path";
import { dataDir } from "./datadir";
const proofLog = () => dataDir("proof-log.jsonl");
export function logProof(p: ReturnType<typeof turnProof> & { session: string; cwd: string }) {
  try {
    appendFileSync(proofLog(), JSON.stringify({ at: Date.now(), ...p }) + "\n");
  } catch {}
}
export function readProofs(limit = 200) {
  if (!existsSync(proofLog())) return [];
  const lines = readFileSync(proofLog(), "utf8").trim().split("\n").filter(Boolean);
  return lines.slice(-limit).reverse().map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
}
// the 4-way check (scripts/prove-engine.ts) run against this server: two engines x server env / one maw token
export async function runProof(port: number, token?: string) {
  const args = ["bun", join(import.meta.dir, "scripts", "prove-engine.ts"), "--url", `http://127.0.0.1:${port}`, ...(token ? ["--token", token] : [])];
  const p = Bun.spawn(args, { stdout: "pipe", stderr: "pipe" });
  const [out, err] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]);
  return { ok: (await p.exited) === 0, output: (out + (err ? `\n${err}` : "")).trim() };
}
