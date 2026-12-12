// A whole purrbot server for a test: its own port, HOME, data folder and Claude Code folder (all under one temp
// folder), `claude` replaced by test/fixtures/fake-claude.ts, no keeper, no hosted sites. Never this machine's
// ~/.config/purrbot, ~/.claude or the live server. Stopped by its own PID (stop()), never by a name pattern.
//
//   const s = await startServer();
//   const r = await s.call("GET", "/api/me", undefined, { cookie: "purrbot_user=..." });
//   await s.stop();
//
// A file that starts one calls setDefaultTimeout(20_000) at its top level. When a test runs past its time, bun kills
// the processes the file started ("killed 1 dangling process"), this server among them, and every test after it in
// the file fails at once (m5 under a load of 25 to 37, 2026-12-12: one turn past bun's 5 s took 36 and 39 tests with
// it). Bun 1.4.5 reads the default when a test is registered: set in test/preload.ts it reached one test file of a
// run, set in beforeAll or as `timeout` in bunfig.toml none.
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "../../..");
export const FAKE_CLAUDE = join(ROOT, "test/fixtures/fake-claude.ts");

export type Answer = { status: number; body: any; headers: Headers; text: string };

export async function startServer(env: Record<string, string> = {}) {
  const dir = mkdtempSync(join(tmpdir(), "purr-roles-"));
  const port = 4900 + Math.floor(Math.random() * 900);
  for (const d of ["home", "config", "claude", "purrbot-home", "uploads", "bots"]) mkdirSync(join(dir, d), { recursive: true });
  const proc = Bun.spawn(["bun", join(ROOT, "server.ts")], {
    cwd: ROOT,
    env: {
      PATH: process.env.PATH ?? "",
      HOME: join(dir, "home"),
      PURRBOT_DATA_DIR: join(dir, "config"),
      CLAUDE_CONFIG_DIR: join(dir, "claude"),
      PURRBOT_HOME: join(dir, "purrbot-home"),
      PURRBOT_UPLOADS: join(dir, "uploads"),
      PURRBOT_PORT: String(port),
      PURRBOT_KEEPER: "0",
      PURRBOT_SITES: "",
      PURRBOT_PAIR_BASE: "https://purrbot.test.example",
      PURRBOT_TAILNET_USERS: "owner@example.com",
      PURRBOT_CLAUDE: FAKE_CLAUDE,
      // a stand-in for the server's secrets (tokens, keys): a user's turn must never carry it
      PURRBOT_TEST_SECRET: "server-secret-do-not-leak",
      ...env,
    },
    stdout: "pipe",
    stderr: "pipe",
  });
  let log = "";
  const dec = new TextDecoder();
  // PURR_TEST_SERVER_LOG=1 also copies the server's own output to stderr, to see why a test server died
  const tee = (c: Uint8Array) => (process.env.PURR_TEST_SERVER_LOG ? process.stderr.write(`[server] ${dec.decode(c)}`) : undefined);
  void (async () => {
    for await (const c of proc.stdout) (log += dec.decode(c)), tee(c);
  })();
  void (async () => {
    for await (const c of proc.stderr) (log += dec.decode(c)), tee(c);
  })();
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 150; i++) {
    if (log.includes("purrbot on http")) break;
    if (proc.exitCode !== null) throw new Error(`test server ended: ${log}`);
    await Bun.sleep(100);
  }
  const call = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<Answer> => {
    const init: RequestInit = { method, headers: { ...headers }, redirect: "manual", timeout: false } as RequestInit;
    if (body !== undefined) {
      init.body = typeof body === "string" ? body : JSON.stringify(body);
      (init.headers as Record<string, string>)["content-type"] ??= "application/json";
    }
    const res = await fetch(base + path, init);
    const text = await res.text();
    let parsed: unknown = text;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {}
    return { status: res.status, body: parsed, headers: res.headers, text };
  };
  return {
    dir,
    port,
    base,
    call,
    log: () => log,
    stop: async () => {
      proc.kill();
      await proc.exited;
    },
  };
}

// a remote visitor through tailscale serve (no tailnet login): what a phone sends
export const REMOTE = { "x-forwarded-for": "100.64.0.9" };
export const cookieOf = (h: Headers) => (h.get("set-cookie") ?? "").split(";")[0];
