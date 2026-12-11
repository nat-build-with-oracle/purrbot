// A session woken or forked into a herdr pane (issue #83). With no auth chosen for the folder, no default in Settings and
// no Claude login, gateway or token name in the folder's .envrc, its pane runs on the token purrbot itself runs on, by
// name: the key is read by pass inside the pane, never put in the command. Only in a herdr session purrbot started
// (its servers carry PURRBOT_HERDR, and their login was taken away) and only in a pane with no login of its own: the
// pane's shell decides, so the command is run here in sh as a pane would run it.
// direnv, pass and claude are fake scripts first on the PATH; the pass store and the data folder are temp folders: this
// machine's pass, direnv, claude and purrbot settings are never read.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { paneAuthPrefix, paneResume } from "../../../server/core/env";

const tmp = realpathSync(mkdtempSync(join(tmpdir(), "purr-paneauth-")));
const bin = join(tmp, "bin");
const plain = join(tmp, "plain"); // a folder with no login of its own
const own = join(tmp, "own"); // a folder whose .envrc brings a Claude login
const named = join(tmp, "named"); // a folder whose .envrc only names a token
const data = join(tmp, "data");
const PATH = `${bin}:/usr/bin:/bin`;
const KEYS = ["PATH", "PASSWORD_STORE_DIR", "PURRBOT_DATA_DIR", "CLAUDE_TOKEN_NAME", "CLAUDE_CODE_OAUTH_TOKEN", "ANTHROPIC_BASE_URL", "ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN"];
const saved: Record<string, string | undefined> = {};
const CMD = "claude --resume S1";

beforeAll(() => {
  for (const k of KEYS) saved[k] = process.env[k];
  for (const d of [bin, plain, own, named, data]) mkdirSync(d);
  writeFileSync(join(own, ".has-login"), "");
  writeFileSync(join(named, ".names-token"), "");
  const script = (name: string, body: string) => (writeFileSync(join(bin, name), `#!/bin/sh\n${body}\n`), chmodSync(join(bin, name), 0o755));
  // direnv: "own" exports a Claude token, "named" only a token's name (both made up); any other folder brings nothing
  script("direnv", `[ -f .has-login ] && echo '{"CLAUDE_CODE_OAUTH_TOKEN":"folder-token"}'\n[ -f .names-token ] && echo '{"CLAUDE_TOKEN_NAME":"t3"}'\nexit 0`);
  // pass: the entry claude/token-gamma holds purrbot's (made-up) token; no other entry exists
  script("pass", `[ "$1" = show ] && [ "$2" = claude/token-gamma ] && { echo not-a-real-token; exit 0; }\nexit 1`);
  // claude: says which login it was started with
  script("claude", `echo "\${CLAUDE_CODE_OAUTH_TOKEN:-}|\${CLAUDE_TOKEN_NAME:-}"`);
  process.env.PATH = PATH;
  const store = join(tmp, "store");
  mkdirSync(join(store, "claude"), { recursive: true });
  writeFileSync(join(store, "claude", "token-gamma.gpg"), "");
  process.env.PASSWORD_STORE_DIR = store;
  process.env.PURRBOT_DATA_DIR = data; // no folder choice, no Settings default
  // purrbot runs on the token "gamma"
  process.env.CLAUDE_TOKEN_NAME = "gamma";
  process.env.CLAUDE_CODE_OAUTH_TOKEN = "not-a-real-token";
  for (const k of ["ANTHROPIC_BASE_URL", "ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN"]) delete process.env[k];
});
afterAll(() => {
  for (const k of KEYS) if (saved[k] === undefined) delete process.env[k];
  else process.env[k] = saved[k];
  rmSync(tmp, { recursive: true, force: true });
});

// run a pane command the way a pane's shell would, with that pane's env; claude prints "<token>|<token name>"
const inPane = (cmd: string, env: Record<string, string> = {}) => {
  const r = Bun.spawnSync(["/bin/sh", "-c", cmd], { env: { PATH, PASSWORD_STORE_DIR: process.env.PASSWORD_STORE_DIR!, ...env }, stdout: "pipe", stderr: "pipe" });
  return r.stdout.toString().trim();
};

test("a folder with no login: the pane's shell decides, and the key is read there by pass, by name", () => {
  const c = paneResume(plain, CMD);
  expect(c).toContain("PURRBOT_HERDR");
  expect(c).toContain("pass show 'claude/token-gamma'");
  expect(c).toContain("CLAUDE_TOKEN_NAME='gamma'");
  expect(c.endsWith(`else ${CMD}; fi`)).toBe(true);
  expect(c).not.toContain("not-a-real-token"); // the key itself never goes into the pane's command
});

test("in a herdr session purrbot started, a pane with no login runs the session on purrbot's token", () => {
  expect(inPane(paneResume(plain, CMD), { PURRBOT_HERDR: "1" })).toBe("not-a-real-token|gamma");
});

test("a herdr session someone else started, or a pane with a login of its own: the command runs unchanged", () => {
  const c = paneResume(plain, CMD);
  expect(inPane(c)).toBe("|");
  expect(inPane(c, { CLAUDE_CODE_OAUTH_TOKEN: "their-login" })).toBe("their-login|");
  expect(inPane(c, { PURRBOT_HERDR: "1", CLAUDE_CODE_OAUTH_TOKEN: "their-login" })).toBe("their-login|");
  expect(inPane(c, { PURRBOT_HERDR: "1", ANTHROPIC_API_KEY: "their-key" })).toBe("|");
});

test("a folder that brings its own login, or names its own token: unchanged", () => {
  expect(paneResume(own, CMD)).toBe(CMD);
  expect(paneResume(named, CMD)).toBe(CMD);
});

test("a folder's own choice wins, in every herdr session", () => {
  writeFileSync(join(data, "prefs.json"), JSON.stringify({ auth: { [plain]: "token:t9" } }));
  try {
    const c = paneResume(plain, CMD);
    expect(c).not.toContain("PURRBOT_HERDR");
    expect(c).toContain("CLAUDE_TOKEN_NAME='t9'");
    expect(c.endsWith(CMD)).toBe(true);
  } finally {
    rmSync(join(data, "prefs.json"));
  }
});

test("a bot's pane and a charter's token: paneAuthPrefix as before", () => {
  expect(paneAuthPrefix(plain)).toBe("");
  expect(paneAuthPrefix(plain, "t2")).toContain("CLAUDE_TOKEN_NAME='t2'");
});

test("purrbot's headless turns not on that very token: no fallback", () => {
  const none = (set: () => void, undo: () => void) => {
    set();
    try {
      expect(paneResume(plain, CMD)).toBe(CMD);
    } finally {
      undo();
    }
  };
  none(() => (process.env.CLAUDE_TOKEN_NAME = "delta"), () => (process.env.CLAUDE_TOKEN_NAME = "gamma")); // no claude/token-delta
  none(() => (process.env.ANTHROPIC_BASE_URL = "https://gateway.invalid"), () => delete process.env.ANTHROPIC_BASE_URL);
  // an API key or a bearer token in purrbot's env is used instead of the OAuth token, so the accounts would differ
  none(() => (process.env.ANTHROPIC_API_KEY = "made-up-key"), () => delete process.env.ANTHROPIC_API_KEY);
  none(() => (process.env.ANTHROPIC_AUTH_TOKEN = "made-up-bearer"), () => delete process.env.ANTHROPIC_AUTH_TOKEN);
  // purrbot's env token is not what claude/token-gamma holds
  none(() => (process.env.CLAUDE_CODE_OAUTH_TOKEN = "another-token"), () => (process.env.CLAUDE_CODE_OAUTH_TOKEN = "not-a-real-token"));
  // a name with no token behind it
  none(() => delete process.env.CLAUDE_CODE_OAUTH_TOKEN, () => (process.env.CLAUDE_CODE_OAUTH_TOKEN = "not-a-real-token"));
});
