// Where purrbot keeps its own files: ~/.config/purrbot, or the folder named by PURRBOT_DATA_DIR (a test run, or a second
// purrbot that must not share this machine's state). Every path under it comes from dataDir(), called where the path is
// used rather than once when a module loads. Two Bun facts make that matter:
//   - os.homedir() does not follow a HOME changed while the process runs, so setting HOME in a test moves nothing;
//   - `bun test` loads every test file into one process with one module registry, so a path fixed at load time is
//     whatever was set when the FIRST test file imported that module.
// Both together once let a full test run overwrite this machine's config.json (2026-12-07). bunfig.toml now preloads
// test-preload.ts, which points PURRBOT_DATA_DIR at a fresh temp folder before any test file loads.
import { homedir } from "node:os";
import { join } from "node:path";

export const dataDir = (...parts: string[]) => join(process.env.PURRBOT_DATA_DIR || join(homedir(), ".config", "purrbot"), ...parts);
