// The guard behind datadir.ts: a test run never sees this machine's ~/.config/purrbot (bunfig.toml preloads
// test-preload.ts, which points PURRBOT_DATA_DIR at a fresh temp folder before any test file loads).
import { expect, test } from "bun:test";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { dataDir } from "../../../server/core/datadir";
import { configFile } from "../../../server/workspaces/config";

test("every test run keeps purrbot's files in a temp folder, never this machine's", () => {
  const real = join(homedir(), ".config", "purrbot");
  for (const p of [dataDir(), configFile(), dataDir("keep.json"), dataDir("pair-token")]) {
    expect(p.startsWith(tmpdir())).toBe(true);
    expect(p.startsWith(real)).toBe(false);
  }
  expect(process.env.PURRBOT_UPLOADS?.startsWith(tmpdir())).toBe(true);
});

test("PURRBOT_DATA_DIR is read at each use, not once when a module loads", () => {
  const was = process.env.PURRBOT_DATA_DIR;
  try {
    process.env.PURRBOT_DATA_DIR = join(tmpdir(), "purr-somewhere-else");
    expect(configFile()).toBe(join(tmpdir(), "purr-somewhere-else", "config.json"));
  } finally {
    process.env.PURRBOT_DATA_DIR = was;
  }
});
