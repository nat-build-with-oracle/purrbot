// purrbot settings that live on the server: ~/.config/purrbot/config.json.
// The page's own choices (theme, sidebar grouping) stay in the browser; these are shared by every tab.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

export type Config = {
  claudePath?: string; // which Claude Code runs both views (empty = PURRBOT_CLAUDE, else `claude` on PATH)
  defaultModel?: string; // a new session's model when its bot has none chosen
  defaultAuth?: string; // "server" | "folder" | "token:<name>" for folders with no choice yet
  defaultArgs?: string; // Claude Code arguments for folders with none set
  charterPath?: string; // default team charter repo for Import
  teamFilePath?: string; // default team file for Import
  orphanSeconds?: number; // a terminal nobody watches is ended after this long
  defaultPermission?: string; // "default" (ask) | "acceptEdits" | "bypassPermissions" (skip all) for folders with none set
  engine?: "pool" | "oneshot" | "cli" | "omp"; // pool (default): keep a session's claude warm 5 min after a turn; oneshot: one process per turn; cli: plain `claude -p` per turn
};

const FILE = join(homedir(), ".config", "purrbot", "config.json");
const KEYS: (keyof Config)[] = ["claudePath", "defaultModel", "defaultAuth", "defaultArgs", "charterPath", "teamFilePath", "orphanSeconds", "defaultPermission", "engine"];

export function readConfig(): Config {
  try {
    return JSON.parse(readFileSync(FILE, "utf8"));
  } catch {
    return {};
  }
}

export function writeConfig(input: unknown): Config {
  const src = (input ?? {}) as Record<string, unknown>;
  const next: Config = {};
  for (const k of KEYS) {
    const v = src[k];
    if (k === "orphanSeconds") {
      if (typeof v === "number" && v >= 5 && v <= 3600) next.orphanSeconds = Math.round(v);
    } else if (k === "engine") {
      if (v === "pool" || v === "oneshot" || v === "cli" || v === "omp") next.engine = v;
    } else if (typeof v === "string" && v.trim()) (next as Record<string, string>)[k] = v.trim().slice(0, 1000);
  }
  if (next.claudePath && !existsSync(next.claudePath)) throw new Error(`no such file: ${next.claudePath}`);
  mkdirSync(dirname(FILE), { recursive: true });
  writeFileSync(`${FILE}.tmp`, JSON.stringify(next, null, 2));
  renameSync(`${FILE}.tmp`, FILE);
  return next;
}

export const CONFIG_FILE = FILE;
