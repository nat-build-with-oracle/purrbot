// What a turn REALLY ran, for the Debug panel (Nat 2026-11-29: "show the proof in the Debug panel too"): the engine,
// the child process the server started (argv only), where its API calls go, which credential NAMES it carries, the
// provider and the pass entry (its NAME) its key came from, and the model the backend answered with. Never a secret
// value. scripts/prove-engine.ts is the same check from outside.
import { providerById } from "../workspaces/config";
import { emit } from "../core/bus";
const ENGINE_NAME: Record<string, string> = { pool: "Claude Agent SDK · query() (warm pool)", oneshot: "Claude Agent SDK · query() (one-shot)", cli: "claude -p" };
const CREDS = ["CLAUDE_CODE_OAUTH_TOKEN", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_API_KEY"];
// A credential value this long or longer is looked for in a proof record and never written (turnProof). A shorter one
// is a placeholder (a local gateway takes any text: "test", "dummy"), not a key, and would be found inside model names,
// pass entry names and hosts.
const KEY_MIN = 12;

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

// The provider a turn ran as (`--auth provider:<id>`, Settings → Providers): its id and the NAME of the pass entry its
// key was read from (the provider's keyRef). Two providers can stand on one door (zai and zai2: same host, another
// key), so dest alone cannot tell their turns apart; these two can. null for server, folder and token credentials.
const PROVIDER_ID = /^[a-z0-9][a-z0-9-]{0,30}$/; // the shape Settings saves an id in (config.ts)
const PASS_NAME = /^[\w./-]{1,80}$/; // the shape Settings saves a keyRef in (config.ts)
function providerProof(auth: string | undefined, env: Record<string, string>) {
  const id = auth?.startsWith("provider:") ? auth.slice(9) : "";
  if (!PROVIDER_ID.test(id)) return { provider: null, keyRef: null };
  // the entry's name is written only while the row still is the door this turn's env was built from
  const p = providerById(id);
  const keyRef = p && p.baseUrl === env.ANTHROPIC_BASE_URL ? p.keyRef : "";
  return { provider: id, keyRef: PASS_NAME.test(keyRef) ? keyRef : null };
}

// auth: the credentials the turn was asked for (the server's parseAuth of its --auth), so a `provider:<id>` turn is
// recorded as that provider
export function turnProof(o: { engine: string; engineName?: string; env: Record<string, string>; session: string; turn: string | null; model?: string; claude?: string; auth?: string }) {
  const base = o.env.ANTHROPIC_BASE_URL;
  let dest = "api.anthropic.com (Claude, default)";
  try {
    if (base) dest = new URL(base).host + (/z\.ai/.test(base) ? " (Z.ai)" : "");
  } catch {}
  const argv = childArgv(o.session, o.turn);
  const p = {
    engine: o.engine,
    engineName: o.engineName ?? ENGINE_NAME[o.engine] ?? o.engine,
    process: argv ? argv.slice(0, 220) : null,
    viaP: argv ? /\sclaude -p\b|^claude -p\b/.test(argv) : o.engine === "cli",
    sdkStdio: argv ? argv.includes("--permission-prompt-tool=stdio") : null,
    dest,
    creds: CREDS.filter((k) => o.env[k]),
    model: o.model ?? null,
    claudeCode: o.claude ?? null,
    ...providerProof(o.auth, o.env),
  };
  // names only, kept whatever a config file or a child process says: a key has the same characters as a pass entry's
  // name (Settings accepts either in keyRef), so a text field of the record that holds a credential value of this
  // turn's env is written as null
  const values = CREDS.map((k) => o.env[k]).filter((v): v is string => Boolean(v && v.length >= KEY_MIN));
  for (const [k, v] of Object.entries(p)) if (typeof v === "string" && values.some((value) => v.includes(value))) (p as Record<string, unknown>)[k] = null;
  return p;
}

// every turn's proof, kept: ~/.config/purrbot/proof-log.jsonl (one line a turn: names only, never a value. provider and
// keyRef are the provider's id and its pass entry's name)
import { appendFileSync, existsSync, readFileSync } from "fs";
import { join } from "path";
import { dataDir } from "../core/datadir";
import { realCwd } from "./session-home";
import type { ProofRow } from "../models/chat";
import { foldEnds, isEndRow } from "./timings";
const proofLog = () => dataDir("proof-log.jsonl");
// asked: the folder the turn was asked for, when it is not where it ran (a subfolder of a repo starts at the repo root,
// session-home.ts): `talk <repo>/sub` finds the sessions that folder started among the root's (#68)
// trace: the message's trace id (#146), so its end row (timings.ts TurnClock) folds into this one
export function logProof(p: ReturnType<typeof turnProof> & { session: string; cwd: string; asked?: string; trace?: string }) {
  try {
    appendFileSync(proofLog(), JSON.stringify({ at: Date.now(), ...p }) + "\n");
    emit({ type: "proof.changed", ids: [p.session] });
  } catch {}
}
// The sessions started for a folder they did not run in (#68): a subfolder's new session runs at the repo root
// (session-home.ts), and its proof rows name the folder it was asked for. A session belongs to the folder its FIRST
// turn was asked for, so a root session resumed once from a subfolder stays the root's. The whole log is read (as
// readProofs does), so an old session is not lost behind a row limit.
export function sessionsStartedFor(dir: string): string[] {
  if (!dir || !existsSync(proofLog())) return [];
  const want = realCwd(dir);
  const first = new Map<string, string | null>();
  for (const l of readFileSync(proofLog(), "utf8").split("\n")) {
    if (!l) continue;
    try {
      const r = JSON.parse(l) as { session?: unknown; asked?: unknown };
      if (isEndRow(r)) continue; // a turn's end row (#146) says nothing of where it was asked
      if (typeof r.session === "string" && !first.has(r.session)) first.set(r.session, typeof r.asked === "string" ? r.asked : null);
    } catch {}
  }
  const real = new Map<string, string>(); // a few distinct folders, each resolved once
  const is = (a: string) => (real.has(a) ? real.get(a)! : real.set(a, realCwd(a)).get(a)!) === want;
  return [...first].filter(([, a]) => a !== null && is(a)).map(([s]) => s);
}

// newest first, each turn's end row (#146) folded into its start row: twice the lines are read, so a turn whose end
// is among them finds its start
export function readProofs(limit = 200): ProofRow[] {
  if (!existsSync(proofLog())) return [];
  const lines = readFileSync(proofLog(), "utf8").trim().split("\n").filter(Boolean);
  const rows = lines.slice(-limit * 2).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter((r) => r && typeof r === "object");
  return foldEnds(rows).slice(-limit).reverse();
}
// the 4-way check (scripts/prove-engine.ts) run against this server: two engines x server env / one maw token
export async function runProof(port: number, token?: string) {
  const args = ["bun", join(import.meta.dir, "..", "..", "scripts", "prove-engine.ts"), "--url", `http://127.0.0.1:${port}`, ...(token ? ["--token", token] : [])];
  const p = Bun.spawn(args, { stdout: "pipe", stderr: "pipe" });
  const [out, err] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]);
  return { ok: (await p.exited) === 0, output: (out + (err ? `\n${err}` : "")).trim() };
}
