// SessionIndex: the session list kept between calls (Nat + lead, 2026-12-16). The SDK's listSessions() rescans every
// transcript under ~/.claude/projects on each call: 0.8-2 s for the list on m5, and routes that need ONE session (its
// folder, its title) ran listSessions({ limit: 3000 }) to find it (GET /:id/meta took 2.0 s). The index keeps the last
// list in memory and on disk (<data dir>/sessions-index.json, 0600) with the time it was built:
//   list()          the snapshot at once; one older than staleMs is rebuilt in the background (refreshing: true) and the
//                   next call gets it; { refresh: true } waits for a rebuild; only a machine with no snapshot waits
//   get(id)         one session, fresh: Claude Code's own getSessionInfo() for that id, in the folder the index knows
//                   (about 2 ms; 120 ms when the folder is not known), the index's row for an omp or engine plugin row
//   builtAt         when the snapshot was read
//   touch(ids)      transcripts that were written (sessions/watch.ts, fs.watch on ~/.claude/projects): those rows only
//                   are read again by id and the list re-sorted; no full rescan
//   listDir(dir)    one folder's sessions, straight from the SDK (one folder is cheap); here so every lookup has one door
// One rebuild at a time; callers that come while it runs share it. A rebuild is the whole list again (the SDK has no
// "changed since"): checking 58,000 transcripts' mtimes alone takes ~460 ms on m5, so it is never done on a request.
// With the watcher on, the snapshot is kept fresh by touch() and a full rebuild runs at most every few minutes.
import { getSessionInfo, listSessions, type ListSessionsOptions } from "@anthropic-ai/claude-agent-sdk";
import { fillCwd } from "./session-cwd";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { dataDir } from "../core/datadir";
import type { Session } from "../models/sessions";

export const STALE_MS = 30_000;

/** a list as the index answers it */
export type IndexSnapshot = { builtAt: number; buildMs?: number; rows: Session[] };
export type IndexList = IndexSnapshot & { refreshing: boolean };
/** one session by id, fresh (getSessionInfo in a folder; null when that folder does not hold it) */
export type SessionLookup = (id: string, dir?: string) => Promise<Partial<Session> | null | undefined>;
export type SessionIndexOptions = { file?: () => string; staleMs?: number; now?: () => number; lookup?: SessionLookup };

const sdkLookup: SessionLookup = async (id, dir) => (await getSessionInfo(id, dir ? { dir } : undefined).catch(() => undefined)) ?? null;
// a lookup's answer over the index's row: only the fields it has (a transcript with a long first line has no cwd in the
// SDK's answer; the index's row has it from session-cwd.ts)
const defined = (o: Partial<Session>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null)) as Partial<Session>;

export class SessionIndex {
  private mem: { path: string; snap: IndexSnapshot } | null = null;
  private running: Promise<IndexSnapshot> | null = null;
  private readonly file: () => string;
  /** ms before a list() rebuilds behind its answer; raised while the watcher keeps the rows fresh */
  staleMs: number;
  private readonly now: () => number;
  private readonly lookup: SessionLookup;

  constructor(
    private readonly build: () => Promise<Session[]>,
    o: SessionIndexOptions = {},
  ) {
    this.file = o.file ?? (() => dataDir("sessions-index.json"));
    this.staleMs = o.staleMs ?? STALE_MS;
    this.now = o.now ?? Date.now;
    this.lookup = o.lookup ?? sdkLookup;
  }

  /** the snapshot as it is (memory, else disk), or null when none was ever built here */
  snapshot(): IndexSnapshot | null {
    const path = this.file();
    if (this.mem && this.mem.path === path) return this.mem.snap;
    try {
      const s = JSON.parse(readFileSync(path, "utf8")) as IndexSnapshot;
      if (!Array.isArray(s.rows) || typeof s.builtAt !== "number") return null;
      this.mem = { path, snap: s };
      return s;
    } catch {
      return null;
    }
  }

  get builtAt(): number | null {
    return this.snapshot()?.builtAt ?? null;
  }

  /** read the list again (shared by every caller while it runs) */
  rebuild(): Promise<IndexSnapshot> {
    this.running ??= (async () => {
      const t0 = this.now();
      try {
        const rows = await this.build();
        const snap: IndexSnapshot = { builtAt: this.now(), buildMs: this.now() - t0, rows };
        this.save(snap);
        return snap;
      } finally {
        this.running = null;
      }
    })();
    return this.running;
  }

  /** the list: the snapshot at once (rebuilt behind it when stale), a fresh one with refresh, the first build when none */
  async list(o: { refresh?: boolean } = {}): Promise<IndexList> {
    const snap = this.snapshot();
    if (!snap || o.refresh) return { ...(await this.rebuild()), refreshing: false };
    const stale = this.now() - snap.builtAt > this.staleMs;
    if (stale) void this.rebuild().catch(() => {});
    return { ...snap, refreshing: stale || Boolean(this.running) };
  }

  /** one session, fresh from its transcript; the index's row when the SDK does not know it (omp, engine plugins) */
  async get(id: string): Promise<Session | undefined> {
    const row = this.snapshot()?.rows.find((r) => r.sessionId === id);
    const info = (row?.cwd ? await this.lookup(id, row.cwd) : null) ?? (await this.lookup(id));
    if (!info) return row;
    let fresh = { ...row, ...defined(info), sessionId: id } as Session;
    if (!fresh.cwd) [fresh] = fillCwd([fresh]);
    if (row && this.mem) this.mem.snap.rows[this.mem.snap.rows.indexOf(row)] = fresh; // memory only; the disk copy waits for the next rebuild
    return fresh;
  }

  /** the session that has this id, or the one whose id starts with it (an 8-letter short id), from the snapshot */
  byPrefix(prefix: string): Session | undefined {
    return this.snapshot()?.rows.find((r) => r.sessionId.startsWith(prefix));
  }

  /** transcripts written since: read those rows again and put the list back in order (new ones go in) */
  async touch(ids: string[]): Promise<Session[]> {
    const snap = this.snapshot();
    if (!snap || !this.mem) return [];
    const got: Session[] = [];
    for (const id of new Set(ids)) {
      const had = snap.rows.some((r) => r.sessionId === id);
      const s = await this.get(id);
      if (!s) continue;
      if (!had) snap.rows.push(s);
      got.push(s);
    }
    if (got.length) snap.rows.sort((a, b) => b.lastModified - a.lastModified);
    return got;
  }

  /** one folder's sessions, newest first (the SDK reads only that folder's transcripts) */
  listDir(dir: string, o: Omit<ListSessionsOptions, "dir"> = {}): Promise<Session[]> {
    return listSessions({ ...o, dir }).then((rows) => rows as Session[]);
  }

  private save(snap: IndexSnapshot) {
    const path = this.file();
    this.mem = { path, snap };
    try {
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(`${path}.tmp`, JSON.stringify(snap), { mode: 0o600 });
      renameSync(`${path}.tmp`, path); // never half a file
    } catch {}
  }
}

// one index per server object (app.ts's purr, which registers its own): the routes that read sessions share it. A test's
// fake purr gets one built from its sessions().
const indexes = new WeakMap<object, SessionIndex>();
let shared: SessionIndex | null = null;
export const registerSessionIndex = (owner: object, ix: SessionIndex) => void (indexes.set(owner, ix), (shared = ix));
/** the server's index, for modules that have no `purr` (orchestra.ts, herdr/): the SDK's whole list when none was registered */
export const theSessionIndex = (): SessionIndex => (shared ??= new SessionIndex(() => listSessions({ limit: 3000 }).then((r) => r as Session[])));
export function sessionIndexOf(owner: { sessions: (q: { limit?: number }) => Promise<Session[]> }, rows = 1000): SessionIndex {
  let ix = indexes.get(owner);
  if (!ix) indexes.set(owner, (ix = new SessionIndex(() => owner.sessions({ limit: rows }))));
  return ix;
}
