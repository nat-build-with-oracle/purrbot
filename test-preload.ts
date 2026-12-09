// Runs before every `bun test` (bunfig.toml [test] preload), before any test file or module loads. purrbot's data folder
// and its other per-machine files go to a fresh temp folder, so no test can read or write this machine's
// ~/.config/purrbot or ~/.cache/purrbot. A test that wants a folder of its own sets PURRBOT_DATA_DIR again; datadir.ts
// reads it at each call.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = mkdtempSync(join(tmpdir(), "purr-test-"));
process.env.PURRBOT_DATA_DIR = join(root, "config");
process.env.PURRBOT_UPLOADS = join(root, "uploads");
// these two name single files and win over PURRBOT_DATA_DIR: unset, they follow it
delete process.env.PURRBOT_PREFS;
delete process.env.PURRBOT_CLI_CONFIG;
process.env.PURRBOT_HOME = join(root, "purrbot-home");
