// Pins (sessions and folders) and per-folder auth choice, kept in ~/.config/purrbot/prefs.json.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

export type Prefs = { pinnedSessions: string[]; pinnedFolders: string[]; auth: Record<string, string> };

const FILE = process.env.PURRBOT_PREFS || join(homedir(), ".config", "purrbot", "prefs.json");
const EMPTY: Prefs = { pinnedSessions: [], pinnedFolders: [], auth: {} };

export function readPrefs(): Prefs {
  try {
    return { ...EMPTY, ...JSON.parse(readFileSync(FILE, "utf8")) };
  } catch {
    return { ...EMPTY };
  }
}

export function writePrefs(input: unknown): Prefs {
  const p = (input ?? {}) as Partial<Prefs>;
  const strs = (a: unknown) => (Array.isArray(a) ? a.filter((x): x is string => typeof x === "string").slice(0, 500) : []);
  const auth: Record<string, string> = {};
  if (p.auth && typeof p.auth === "object")
    for (const [k, v] of Object.entries(p.auth)) if (typeof v === "string") auth[k] = v;
  const next: Prefs = { pinnedSessions: strs(p.pinnedSessions), pinnedFolders: strs(p.pinnedFolders), auth };
  if (!existsSync(dirname(FILE))) mkdirSync(dirname(FILE), { recursive: true });
  writeFileSync(`${FILE}.tmp`, JSON.stringify(next, null, 2));
  renameSync(`${FILE}.tmp`, FILE);
  return next;
}
