// SessionIndex: the session list kept between calls (Nat + lead, 2026-12-16). The SDK's listSessions() rescans every
// transcript under ~/.claude/projects on each call: 0.8-2 s for the list on m5, and routes that need ONE session (its
// folder, its title) ran listSessions({ limit: 3000 }) to find it (GET /:id/meta took 2.0 s). The index keeps the last
// list in memory and on disk (<data dir>/sessions-index.json, 0600) with the time it was built:
//   list()          the snapshot at once; one older than staleMs is rebuilt in the background (refreshing: true) and the
//                   next call gets it; { refresh: true } waits for a rebuild; only a machine with no snapshot waits
//   get(id)         one session, fresh: Claude Code's own getSessionInfo() for that id, in the folder the index knows
//                   (about 2 ms; 120 ms when the folder is not known), the index's row for an omp or engine plugin row
//   builtAt         when the snapshot was read
// One rebuild at a time; callers that come while it runs share it. A rebuild is the whole list again (the SDK has no
// "changed since"): checking 58,000 transcripts' mtimes alone takes ~460 ms on m5, so it is not done on any request;
// get() is where freshness by id is cheap. Used by GET /api/sessions/table and GET /api/sessions/:id/meta; the other
// listSessions({ limit: 3000 }) lookups can move to get() later.
import { getSessionInfo } from "@anthropic-ai/claude-agent-sdk";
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

export class SessionIndex {
  private mem: { path: string; snap: IndexSnapshot } | null = null;
  private running: Promise<IndexSnapshot> | null = null;
  private readonly file: () => string;
  private readonly staleMs: number;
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
    const fresh = { ...row, ...info, sessionId: id } as Session;
    if (row && this.mem) this.mem.snap.rows[this.mem.snap.rows.indexOf(row)] = fresh; // memory only; the disk copy waits for the next rebuild
    return fresh;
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

// one index per server object (app.ts's purr): the routes that read sessions share it
const indexes = new WeakMap<object, SessionIndex>();
export function sessionIndexOf(owner: { sessions: (q: { limit?: number }) => Promise<Session[]> }, rows = 1000): SessionIndex {
  let ix = indexes.get(owner);
  if (!ix) indexes.set(owner, (ix = new SessionIndex(() => owner.sessions({ limit: rows }))));
  return ix;
}
