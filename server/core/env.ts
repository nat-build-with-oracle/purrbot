// The environment each Claude Code process gets: clean base + the folder's .envrc (direnv) + the chosen token.
// Token values are read from `pass` at spawn time and never leave the server.
import { existsSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { providerById, readConfig } from "../workspaces/config";
import { readPrefs } from "../workspaces/prefs";
import { traced } from "./debug";

export type Auth = "server" | "folder" | `token:${string}` | `provider:${string}`;

// Variables that tie a process to the terminal purrbot was started from. A child that inherits them
// reports itself as that pane (herdr) or as a child of that Claude Code session.
const DROP = [
  /^HERDR_/,
  /^TMUX/,
  /^DIRENV_/,
  /^CLAUDECODE$/,
  /^CLAUDE_PLUGIN_/,
  /^CODEX_COMPANION_/,
  /^CLAUDE_CODE_(CHILD_|MESSAGING_|SESSION_)/,
  /^CLAUDE_CODE_(ENTRYPOINT|EXECPATH|FORCE_SESSION_PERSISTENCE)$/,
];
// Variables that point Claude Code at a model gateway; dropped when a Claude token is chosen.
const GATEWAY = /^ANTHROPIC_(BASE_URL|AUTH_TOKEN|API_KEY|MODEL|DEFAULT_\w+_MODEL)$|^CLAUDE_CODE_MAX_CONTEXT_TOKENS$|^API_TIMEOUT_MS$/;

export function baseEnv(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !DROP.some((r) => r.test(k))) out[k] = v;
  return out;
}

// herdr's own CLI still needs its socket
export function herdrEnv(): Record<string, string> {
  const env = baseEnv();
  for (const k of ["HERDR_SOCKET_PATH", "HERDR_BIN_PATH"]) if (process.env[k]) env[k] = process.env[k]!;
  return env;
}

// read at each call: a test (or a box) that sets PASSWORD_STORE_DIR later still gets its own store
const store = () => process.env.PASSWORD_STORE_DIR || join(homedir(), ".password-store");
const NAME = /^[\w.-]{1,64}$/;

export function tokenNames(): string[] {
  const dir = join(store(), "claude");
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith(".gpg"))
    .map((f) => f.slice(0, -4).replace(/^token-/, "")) // maw token stores claude/token-<name>
    .filter((n) => NAME.test(n))
    .sort();
}

type Direnv = { status: "none" | "allowed" | "blocked" | "error"; vars: Record<string, string | null>; message?: string };

export function direnvFor(cwd: string): Direnv {
  return traced("direnvFor()", { cwd }, () => direnvInner(cwd));
}
function direnvInner(cwd: string): Direnv {
  if (!Bun.which("direnv")) return { status: "none", vars: {} };
  // direnv reports only what CHANGES against the env it runs in: run it without the server's gateway variables, or a
  // folder that sets the same gateway as the server would report nothing and lose it when the gateway is dropped
  const clean = baseEnv();
  for (const k of Object.keys(clean)) if (GATEWAY.test(k)) delete clean[k];
  const r = Bun.spawnSync(["direnv", "export", "json"], { cwd, env: clean, stdout: "pipe", stderr: "pipe" });
  const err = r.stderr.toString();
  if (/is blocked/.test(err)) return { status: "blocked", vars: {}, message: "The folder's .envrc is not allowed yet (run `direnv allow`)." };
  const out = r.stdout.toString().trim();
  if (!out) return { status: /loading/.test(err) ? "allowed" : "none", vars: {} };
  try {
    return { status: "allowed", vars: JSON.parse(out) };
  } catch {
    return { status: "error", vars: {}, message: "direnv returned something that is not JSON." };
  }
}

// one pass entry's first line (a provider's key, a plugin's "pass" setting), by its full name
export function readPass(ref: string): string {
  return traced("readPass() pass show", { ref }, () => {
    // env given, so pass is looked up on the PATH as it is now (Bun otherwise uses the PATH it started with)
    const r = Bun.spawnSync(["pass", "show", ref], { stdout: "pipe", stderr: "pipe", env: process.env as Record<string, string> });
    const value = r.stdout.toString().split("\n")[0].trim();
    if (r.exitCode !== 0 || !value) throw new Error(`could not read "${ref}" from pass`);
    return value;
  });
}

function readToken(name: string): string {
  return traced("readToken() pass show", { name }, () => readTokenInner(name));
}
function readTokenInner(name: string): string {
  if (!NAME.test(name)) throw new Error("bad token name");
  for (const entry of [`claude/token-${name}`, `claude/${name}`]) {
    const r = Bun.spawnSync(["pass", "show", entry], { stdout: "pipe", stderr: "pipe" });
    const value = r.stdout.toString().split("\n")[0].trim();
    if (r.exitCode === 0 && value) return value;
  }
  throw new Error(`could not read token "${name}" from pass`);
}

export function envFor(cwd: string, auth: Auth): Record<string, string> {
  const env = baseEnv();
  if (auth === "server") return env;
  const d = direnvFor(cwd);
  // A folder that brings its own Claude credentials (a subscription token or an API key, or its own gateway) must not
  // keep the server's gateway: before this, a folder with only CLAUDE_CODE_OAUTH_TOKEN still carried the server's
  // ANTHROPIC_BASE_URL / AUTH_TOKEN / MODEL (Z.ai), so a turn meant for Claude went to Z.ai.
  const ownAuth = ["CLAUDE_CODE_OAUTH_TOKEN", "ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_BASE_URL"].some((k) => typeof d.vars[k] === "string");
  if (ownAuth) for (const k of Object.keys(env)) if (GATEWAY.test(k)) delete env[k];
  for (const [k, v] of Object.entries(d.vars)) {
    if (k.startsWith("DIRENV_")) continue;
    if (v === null) delete env[k];
    else env[k] = v;
  }
  // a provider from Settings (Z.ai GLM ...): its door, its key (read from pass now, never stored), its model names.
  // Claude's own login and the server's gateway are dropped, so the turn can only go to that provider.
  if (auth.startsWith("provider:")) {
    const p = providerById(auth.slice(9));
    if (!p) throw new Error(`no provider "${auth.slice(9)}" in Settings → Providers`);
    for (const k of Object.keys(env)) if (GATEWAY.test(k) || k === "CLAUDE_CODE_OAUTH_TOKEN" || k === "CLAUDE_TOKEN_NAME") delete env[k];
    env.ANTHROPIC_BASE_URL = p.baseUrl;
    env.ANTHROPIC_AUTH_TOKEN = readPass(p.keyRef);
    const m = p.models ?? {};
    if (m.default) env.ANTHROPIC_MODEL = m.default;
    if (m.opus) env.ANTHROPIC_DEFAULT_OPUS_MODEL = m.opus;
    if (m.sonnet) env.ANTHROPIC_DEFAULT_SONNET_MODEL = m.sonnet;
    if (m.haiku) env.ANTHROPIC_DEFAULT_HAIKU_MODEL = m.haiku;
    env.API_TIMEOUT_MS = "3000000";
    env.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC = "1";
    return env;
  }
  if (auth.startsWith("token:")) {
    const name = auth.slice(6);
    for (const k of Object.keys(env)) if (GATEWAY.test(k)) delete env[k];
    env.CLAUDE_CODE_OAUTH_TOKEN = readToken(name);
    env.CLAUDE_TOKEN_NAME = name;
  }
  return env;
}

export function parseAuth(v: unknown): Auth {
  if (v === "server" || v === "folder") return v;
  if (typeof v === "string" && v.startsWith("token:") && NAME.test(v.slice(6))) return v as Auth;
  if (typeof v === "string" && v.startsWith("provider:") && /^[a-z0-9][a-z0-9-]{0,30}$/.test(v.slice(9))) return v as Auth;
  return "server";
}

// What the composer shows: which sources exist for this folder. Names only, never values.
export function authOptions(cwd: string | null) {
  const d = cwd ? direnvFor(cwd) : { status: "none" as const, vars: {} as Record<string, string | null> };
  const folderToken = typeof d.vars.CLAUDE_TOKEN_NAME === "string" ? d.vars.CLAUDE_TOKEN_NAME : null;
  const folderHasClaude = "CLAUDE_CODE_OAUTH_TOKEN" in d.vars || "ANTHROPIC_API_KEY" in d.vars || "ANTHROPIC_AUTH_TOKEN" in d.vars;
  return {
    tokens: tokenNames(),
    // providers from Settings: id, name and the door's host only (the key stays in pass)
    providers: (readConfig().providers ?? []).map((p) => ({ id: p.id, name: p.name, host: new URL(p.baseUrl).host })),
    folder: {
      status: d.status,
      token: folderToken,
      hasClaudeAuth: folderHasClaude,
      // where a folder turn really goes: its own gateway, Claude (its own login, the server gateway dropped), or the server's
      gateway: typeof d.vars.ANTHROPIC_BASE_URL === "string" ? new URL(d.vars.ANTHROPIC_BASE_URL).host : folderHasClaude ? null : process.env.ANTHROPIC_BASE_URL ? new URL(process.env.ANTHROPIC_BASE_URL).host : null,
      message: "message" in d ? d.message : undefined,
    },
    server: { gateway: process.env.ANTHROPIC_BASE_URL ? new URL(process.env.ANTHROPIC_BASE_URL).host : null },
  };
}

// purrbot's own Claude token as an auth choice ("token:<name>"), for a folder that brings no login of its own. undefined
// unless a headless "server" turn really runs on that token: no gateway, API key or bearer token in purrbot's env (each
// would be used instead of it), and claude/token-<name> in pass holds that very token (the env may have it from
// elsewhere). Also undefined when the folder's .envrc has a login, a gateway or a token name of its own: its choice stays.
function serverToken(cwd: string): Auth | undefined {
  const name = process.env.CLAUDE_TOKEN_NAME;
  const token = process.env.CLAUDE_CODE_OAUTH_TOKEN;
  if (!name || !NAME.test(name) || !token || ["ANTHROPIC_BASE_URL", "ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN"].some((k) => process.env[k])) return undefined;
  // the pane reads claude/token-<name> (keyGuard): only that entry will do
  if (!existsSync(join(store(), "claude", `token-${name}.gpg`))) return undefined;
  const d = direnvFor(cwd);
  if (["CLAUDE_CODE_OAUTH_TOKEN", "CLAUDE_TOKEN_NAME", "ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_BASE_URL"].some((k) => typeof d.vars[k] === "string")) return undefined;
  // the same entry the pane will read, compared here and never printed; a pass that cannot answer in 10 s means no
  const r = Bun.spawnSync(["pass", "show", `claude/token-${name}`], { env: { ...process.env }, stdout: "pipe", stderr: "pipe", timeout: 10_000 });
  if (r.exitCode !== 0 || r.stdout.toString().split("\n")[0].trim() !== token) return undefined;
  return `token:${name}`;
}

// this machine's short name, as shown to people (⌘J headers, the herdr picker, team files). PURRBOT_MACHINE overrides
// it (a demo instance shows "demo-mac" instead of the real host name).
export function machineName(): string {
  return process.env.PURRBOT_MACHINE || Bun.spawnSync(["hostname", "-s"], { stdout: "pipe" }).stdout.toString().trim();
}

// A herdr pane started for a folder (Open, Summon, Run in herdr) runs in the herdr server's shell, not through envFor.
// This prefix gives it the folder's chosen credentials (prefs.auth, else Settings' default): a provider's door and
// models, or a named Claude token. Keys are read by pass INSIDE the pane, so purrbot never holds them and no key is
// typed into the pane's scrollback (the same rule as the charter start). "" = the pane's own shell login.
// memberToken: the token a team charter names for this member (claude_token: t2). The charter starts the code
// with its token (Nat's design, step 5), so it wins over the folder's choice and the default.
export function paneAuthPrefix(cwd: string, memberToken?: string | null): string {
  return authPrefix((memberToken ? `token:${memberToken}` : undefined) ?? chosenAuth(cwd) ?? "");
}

// the folder's own choice (prefs.auth), else Settings' default; undefined when neither names one
function chosenAuth(cwd: string): string | undefined {
  return (readPrefs() as { auth?: Record<string, string> }).auth?.[cwd] ?? readConfig().defaultAuth ?? undefined;
}

// A session woken or forked into a pane (#83): the command that resumes it, with its login. The folder's choice, or
// Settings' default, as any pane of the folder gets it. With none (or "server"), and no login in the folder's .envrc,
// the pane runs on the token purrbot itself runs on, by name: the account a headless turn in this folder uses, so the
// session continues on the same login. Only where purrbot took the login away: ensureHerdrSession strips it from every
// herdr server it starts and marks the server with PURRBOT_HERDR, which its panes inherit. The pane decides, in its own
// shell: a herdr session someone else started, or a pane that has a login in its env, runs the command unchanged.
// Before, a summoned pane in purrbot's herdr session answered "Not logged in · Please run /login".
export function paneResume(cwd: string, cmd: string): string {
  const chosen = chosenAuth(cwd);
  if (chosen !== undefined && chosen !== "server") return `${authPrefix(chosen)}${cmd}`;
  const fb = serverToken(cwd);
  if (!fb) return cmd;
  return `if [ -n "\${PURRBOT_HERDR:-}" ] && [ -z "\${CLAUDE_CODE_OAUTH_TOKEN:-}\${ANTHROPIC_API_KEY:-}\${ANTHROPIC_AUTH_TOKEN:-}" ]; then ${authPrefix(fb)}${cmd}; else ${cmd}; fi`;
}

function authPrefix(auth: string): string {
  const q = (v: string) => `'${v.replace(/'/g, "'\\''")}'`;
  // read the key in the pane's own shell; if pass gives nothing, say so and do not start claude with an empty token
  const keyGuard = (ref: string) => `_PB_KEY="$(pass show ${q(ref)} | head -1)"; [ -n "$_PB_KEY" ] || { echo "purrbot: could not read ${ref.replace(/[^\w/.-]/g, "")} from pass"; false; } && `;
  const unset = ["CLAUDE_CODE_OAUTH_TOKEN", "CLAUDE_TOKEN_NAME", "ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_BASE_URL", "ANTHROPIC_MODEL", "ANTHROPIC_DEFAULT_OPUS_MODEL", "ANTHROPIC_DEFAULT_SONNET_MODEL", "ANTHROPIC_DEFAULT_HAIKU_MODEL", "CLAUDE_CODE_MAX_CONTEXT_TOKENS", "API_TIMEOUT_MS"].reduce((a, k) => `${a} -u ${k}`, "env");
  if (auth.startsWith("provider:")) {
    const p = providerById(auth.slice(9));
    if (!p) return "";
    const m = p.models ?? {};
    const vars = [
      `ANTHROPIC_BASE_URL=${q(p.baseUrl)}`,
      `ANTHROPIC_AUTH_TOKEN="$_PB_KEY"`,
      ...(m.default ? [`ANTHROPIC_MODEL=${q(m.default)}`] : []),
      ...(m.opus ? [`ANTHROPIC_DEFAULT_OPUS_MODEL=${q(m.opus)}`] : []),
      ...(m.sonnet ? [`ANTHROPIC_DEFAULT_SONNET_MODEL=${q(m.sonnet)}`] : []),
      ...(m.haiku ? [`ANTHROPIC_DEFAULT_HAIKU_MODEL=${q(m.haiku)}`] : []),
      "API_TIMEOUT_MS=3000000",
    ];
    return `${keyGuard(p.keyRef)}${unset} ${vars.join(" ")} `;
  }
  if (auth.startsWith("token:") && NAME.test(auth.slice(6)))
    return `${keyGuard(`claude/token-${auth.slice(6)}`)}${unset} CLAUDE_CODE_OAUTH_TOKEN="$_PB_KEY" CLAUDE_TOKEN_NAME=${q(auth.slice(6))} `;
  return "";
}
