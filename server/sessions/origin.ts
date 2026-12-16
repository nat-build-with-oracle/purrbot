// Who started a session, and who last spoke in it (Nat 2026-12-11: the web was "too much, too messy" because a chat the
// human typed and a session an agent opened through `purrbot ask` / `talk` looked the same). purrbot records it for
// every session it starts or sends into:
//   human  the web composer, New chat, the iOS app, a person on Discord
//   agent  the CLI (ask, talk, send, task, sync, lean / focus), the SDK, rooms, the hub, helper agents
// A turn says which with TurnRequest.origin; a caller that says nothing is an agent (the CLI, the SDK and the server's own
// calls are the many; the web and the iOS app say "human").
//
// Kept in ~/.config/purrbot/origins.json, keyed by session id: { origin, via, at, human?, agent? }. `origin` is the
// FIRST turn's and never changes; `human` / `agent` are the last time each spoke (ms), so a session an agent opened and
// the human then joined still counts as the human's. Transcripts are never rewritten. A session from before this file,
// or one purrbot never ran (a plain `claude` in a terminal), has no entry: its origin is "unknown".
import { mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { dataDir } from "../core/datadir";

export type Origin = "human" | "agent";
// owner + where (cwd, ws, bot): set once, by the first turn a person runs in a new session (roles.ts reads them back
// when that person continues it, instead of what the client sends)
// by: who ran the first turn (2026-12-16, the Sessions page): a signed-in person's login (admins too), a tailnet login,
// or "local" / "pair" for this computer and a paired phone. Set once with the origin; older entries have none.
export type OriginEntry = { origin: Origin; via?: string; at: number; human?: number; agent?: number; owner?: string; by?: string; where?: { cwd: string; ws?: string; bot?: string } };

const file = () => dataDir("origins.json");
// read once per file version (the sessions list asks for every row on each poll)
let cache: { path: string; mtime: number; all: Record<string, OriginEntry> } | null = null;

export function readOrigins(): Record<string, OriginEntry> {
  const path = file();
  let mtime = -1;
  try {
    mtime = statSync(path).mtimeMs;
  } catch {
    return {};
  }
  if (cache && cache.path === path && cache.mtime === mtime) return cache.all;
  let all: Record<string, OriginEntry> = {};
  try {
    all = JSON.parse(readFileSync(path, "utf8")) as Record<string, OriginEntry>;
  } catch {}
  cache = { path, mtime, all };
  return all;
}

// "human" only when said so; anything else (missing, misspelt) is an agent
export const originOf = (x: unknown): Origin => (x === "human" ? "human" : "agent");
const VIA = /^[a-z0-9][a-z0-9:_-]{0,39}$/;

// one turn (or one send) into a session: the first one fixes its origin, every one moves its last-spoke time
// `by` (who ran it, see OriginEntry) is kept only when the entry is new
export function noteOrigin(id: string, origin: Origin, via?: string | null, now = Date.now(), by?: string | null): OriginEntry | null {
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  const all = { ...readOrigins() };
  const prev = all[id];
  const v = via && VIA.test(via) ? via : undefined;
  const b = by && by.length <= 200 ? by : undefined;
  const e: OriginEntry = prev ? { ...prev } : { origin, at: now, ...(v ? { via: v } : {}), ...(b ? { by: b } : {}) };
  e[origin] = now;
  all[id] = e;
  try {
    const path = file();
    mkdirSync(dirname(path), { recursive: true });
    const tmp = `${path}.tmp`;
    writeFileSync(tmp, JSON.stringify(all));
    renameSync(tmp, path); // never half a file
    cache = null;
  } catch {}
  return e;
}

// a fork is a new id with the same story: it keeps the original's origin, and whoever forked it spoke last
export function copyOrigin(from: string, to: string, by: Origin, via?: string | null) {
  const src = readOrigins()[from];
  if (!src) return noteOrigin(to, by, via);
  const all = { ...readOrigins(), [to]: { ...src, at: Date.now() } };
  try {
    const path = file();
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(`${path}.tmp`, JSON.stringify(all));
    renameSync(`${path}.tmp`, path);
    cache = null;
  } catch {}
  return noteOrigin(to, by, via);
}

// the fields a session row carries (models/sessions.ts Session)
export function originFields(id: string): { origin: Origin | "unknown"; humanAt?: number; owner?: string } {
  const e = readOrigins()[id];
  if (!e) return { origin: "unknown" };
  return { origin: e.origin, ...(e.human ? { humanAt: e.human } : {}), ...(e.owner ? { owner: e.owner } : {}) };
}

// The purrbot user a session belongs to (roles.ts): set by the first turn a signed-in person runs in a NEW session, and
// never changed. A session with no owner (older, or started by an admin, this computer, the CLI) is the admins' only.
export const ownerOf = (id: string): string | undefined => readOrigins()[id]?.owner;
export const ownedWhere = (id: string) => readOrigins()[id]?.where;
export function noteOwner(id: string, login: string, where?: { cwd: string; ws?: string; bot?: string }) {
  if (!/^[0-9a-f-]{36}$/.test(id) || !login) return;
  const all = { ...readOrigins() };
  const e = all[id] ?? { origin: "human" as Origin, at: Date.now() };
  if (e.owner) return;
  all[id] = { ...e, owner: login, ...(where ? { where } : {}) };
  try {
    const path = file();
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(`${path}.tmp`, JSON.stringify(all));
    renameSync(`${path}.tmp`, path);
    cache = null;
  } catch {}
}
