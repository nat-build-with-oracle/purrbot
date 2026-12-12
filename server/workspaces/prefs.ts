// Pins (sessions and folders) and per-folder auth choice, kept in ~/.config/purrbot/prefs.json.
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { dataDir } from "../core/datadir";
import { isEngineName } from "../engines/engine-name";

export type Prefs = {
  pinnedSessions: string[];
  pinnedFolders: string[];
  auth: Record<string, string>;
  model: Record<string, string>;
  args: Record<string, string>;
  bots?: Record<string, { name?: string; icon?: string; color?: string }>;
  hiddenSessions?: string[];
  archivedSessions?: string[]; // folded away in the sidebar until the eye shows them; nothing is deleted
  engine?: Record<string, string>; // engine per folder: pool | oneshot | cli | omp (none = Settings' engine)
  perm?: Record<string, string>; // permission per folder: default | acceptEdits | bypassPermissions (hub turns use it too)
};

const prefsFile = () => process.env.PURRBOT_PREFS || dataDir("prefs.json");
const EMPTY: Prefs = { pinnedSessions: [], pinnedFolders: [], auth: {}, model: {}, args: {} };

export function readPrefs(): Prefs {
  try {
    return { ...EMPTY, ...JSON.parse(readFileSync(prefsFile(), "utf8")) };
  } catch {
    return { ...EMPTY };
  }
}

// A write MERGES into what is saved: a field the caller did not send keeps its saved value (a PUT with only
// { perm } once wiped every pin and archive). Every write first copies the old file to backups/ (last 30 kept).
export function writePrefs(input: unknown): Prefs {
  const saved = readPrefs();
  const sent = (input ?? {}) as Partial<Prefs>;
  const p = { ...saved, ...Object.fromEntries(Object.entries(sent).filter(([, v]) => v !== undefined)) } as Partial<Prefs>;
  try {
    if (existsSync(prefsFile())) {
      const dir = join(dirname(prefsFile()), "backups", "prefs");
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, `prefs-${new Date().toISOString().replace(/[:.]/g, "-")}.json`), readFileSync(prefsFile()));
      const old = readdirSync(dir).filter((f) => f.startsWith("prefs-")).sort();
      for (const f of old.slice(0, Math.max(0, old.length - 30))) renameSync(join(dir, f), join(dir, `.old-${f}`)); // set aside, not deleted
    }
  } catch {}
  const strs = (a: unknown) => (Array.isArray(a) ? a.filter((x): x is string => typeof x === "string").slice(-2000) : []);
  const map = (o: unknown) => {
    const out: Record<string, string> = {};
    if (o && typeof o === "object") for (const [k, v] of Object.entries(o)) if (typeof v === "string") out[k] = v.slice(0, 2000);
    return out;
  };
  // per-bot identity kept on this computer (icon path under ~/.config/purrbot/icons)
  const bots = (o: unknown) => {
    const out: Record<string, { name?: string; icon?: string; color?: string }> = {};
    if (o && typeof o === "object")
      for (const [k, v] of Object.entries(o as Record<string, Record<string, unknown>>))
        if (v && typeof v === "object")
          out[k] = Object.fromEntries(["name", "icon", "color"].filter((f) => typeof v[f] === "string").map((f) => [f, String(v[f]).slice(0, 500)]));
    return out;
  };
  const next: Prefs = {
    pinnedSessions: strs(p.pinnedSessions),
    pinnedFolders: strs(p.pinnedFolders),
    auth: map(p.auth),
    model: map(p.model),
    args: map(p.args),
    bots: bots(p.bots),
    hiddenSessions: strs(p.hiddenSessions),
    archivedSessions: strs(p.archivedSessions).slice(-2000),
    perm: Object.fromEntries(Object.entries(map(p.perm)).filter(([, v]) => ["default", "acceptEdits", "bypassPermissions"].includes(v))),
    // a built-in engine or an engine plugin's id (engines/registry.ts)
    engine: Object.fromEntries(Object.entries(map(p.engine)).filter(([, v]) => isEngineName(v))),
  };
  if (!existsSync(dirname(prefsFile()))) mkdirSync(dirname(prefsFile()), { recursive: true });
  writeFileSync(`${prefsFile()}.tmp`, JSON.stringify(next, null, 2));
  renameSync(`${prefsFile()}.tmp`, prefsFile());
  return next;
}
