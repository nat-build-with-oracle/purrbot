// A session woken or forked into a herdr pane runs on the login a headless turn in its folder uses (issue #83). With no
// auth chosen for the folder, no default in Settings and no Claude login in the folder's .envrc, the pane gets the token
// purrbot itself runs on, by name: its key is read by pass inside the pane, never put in the command.
// direnv is a fake script first on the PATH, the pass store and the data folder are temp folders: this machine's pass,
// direnv and purrbot settings are never read.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { paneAuthPrefix } from "./env";

const tmp = realpathSync(mkdtempSync(join(tmpdir(), "purr-paneauth-")));
const bin = join(tmp, "bin");
const plain = join(tmp, "plain"); // a folder with no login of its own
const own = join(tmp, "own"); // a folder whose .envrc brings a Claude login
const KEYS = ["PATH", "PASSWORD_STORE_DIR", "PURRBOT_DATA_DIR", "CLAUDE_TOKEN_NAME", "CLAUDE_CODE_OAUTH_TOKEN", "ANTHROPIC_BASE_URL"];
const saved: Record<string, string | undefined> = {};

beforeAll(() => {
  for (const k of KEYS) saved[k] = process.env[k];
  for (const d of [bin, plain, own]) mkdirSync(d);
  writeFileSync(join(own, ".has-login"), "");
  // direnv: the "own" folder exports a Claude token (a made-up value), any other folder brings nothing
  writeFileSync(join(bin, "direnv"), `#!/bin/sh\n[ -f .has-login ] && echo '{"CLAUDE_CODE_OAUTH_TOKEN":"folder-token"}'\nexit 0\n`);
  chmodSync(join(bin, "direnv"), 0o755);
  process.env.PATH = `${bin}:/usr/bin:/bin`;
  const store = join(tmp, "store");
  mkdirSync(join(store, "claude"), { recursive: true });
  writeFileSync(join(store, "claude", "token-gamma.gpg"), "");
  process.env.PASSWORD_STORE_DIR = store;
  process.env.PURRBOT_DATA_DIR = join(tmp, "data"); // no folder choice, no Settings default
  // purrbot runs on the token "gamma" (the value is made up)
  process.env.CLAUDE_TOKEN_NAME = "gamma";
  process.env.CLAUDE_CODE_OAUTH_TOKEN = "not-a-real-token";
  delete process.env.ANTHROPIC_BASE_URL;
});
afterAll(() => {
  for (const k of KEYS) if (saved[k] === undefined) delete process.env[k];
  else process.env[k] = saved[k];
  rmSync(tmp, { recursive: true, force: true });
});

test("a session woken in a folder with no login runs on purrbot's token, read by pass in the pane", () => {
  const p = paneAuthPrefix(plain, null, { serverFallback: true });
  expect(p).toContain("pass show 'claude/token-gamma'");
  expect(p).toContain("CLAUDE_TOKEN_NAME='gamma'");
  expect(p).not.toContain("not-a-real-token"); // the key itself never goes into the pane's command
});

test("without serverFallback (a bot's pane): unchanged, the pane's own shell login", () => {
  expect(paneAuthPrefix(plain)).toBe("");
});

test("a folder that brings its own login keeps it", () => {
  expect(paneAuthPrefix(own, null, { serverFallback: true })).toBe("");
});

test("a charter's token still wins", () => {
  expect(paneAuthPrefix(plain, "t2", { serverFallback: true })).toContain("CLAUDE_TOKEN_NAME='t2'");
});

test("purrbot not on a named token from pass, or on a gateway: no fallback", () => {
  process.env.CLAUDE_TOKEN_NAME = "delta"; // no claude/token-delta in the store
  expect(paneAuthPrefix(plain, null, { serverFallback: true })).toBe("");
  process.env.CLAUDE_TOKEN_NAME = "gamma";
  process.env.ANTHROPIC_BASE_URL = "https://gateway.invalid";
  expect(paneAuthPrefix(plain, null, { serverFallback: true })).toBe("");
  delete process.env.ANTHROPIC_BASE_URL;
  delete process.env.CLAUDE_CODE_OAUTH_TOKEN; // a name with no token behind it
  expect(paneAuthPrefix(plain, null, { serverFallback: true })).toBe("");
  process.env.CLAUDE_CODE_OAUTH_TOKEN = "not-a-real-token";
});
