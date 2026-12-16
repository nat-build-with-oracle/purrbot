// What changes on its own, outside purrbot's own calls, told on the bus (core/bus.ts):
//   transcripts  fs.watch on Claude Code's projects folder (recursive: FSEvents on macOS, inotify on Linux). A written
//                <id>.jsonl is gathered for DEBOUNCE_MS, then the index reads those rows again (SessionIndex.touch) and
//                sessions.changed names them. One watcher for the server, however many pages listen.
//   herdr panes  herdrAgentsAsync() every AGENTS_MS, only while someone listens; agents.changed when a pane's agent,
//                status or session moved. One look for the server instead of one poll per open page.
// Where fs.watch cannot watch (no folder, too many files for inotify), the index falls back to its timed rebuild.
import { watch, type FSWatcher } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { emit, listening } from "../core/bus";
import { herdrAgentsAsync } from "../herdr/herdr";
import type { SessionIndex } from "./index";

const DEBOUNCE_MS = 500;
const AGENTS_MS = 3000;
// the full rebuild behind a list() while the watcher keeps rows fresh (a safety net for what it may miss: omp, plugins)
const WATCHED_STALE_MS = 5 * 60_000;
const ID = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.jsonl$/;

export type Watching = { transcripts: boolean; stop: () => void };

/** the transcript ids a changed path names (subagent transcripts live under <id>/subagents/: not a session row) */
export function idOfPath(path: string | null | undefined): string | null {
  if (!path || path.includes("/subagents/")) return null;
  return path.match(ID)?.[1] ?? null;
}

export function watchSessions(index: SessionIndex, root = join(process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude"), "projects")): Watching {
  const pending = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | null = null;
  const flush = async () => {
    timer = null;
    const ids = [...pending];
    pending.clear();
    if (!ids.length) return;
    await index.touch(ids).catch(() => []);
    emit({ type: "sessions.changed", ids });
  };
  let w: FSWatcher | null = null;
  try {
    w = watch(root, { recursive: true }, (_ev, file) => {
      const id = idOfPath(typeof file === "string" ? file : null);
      if (!id) return;
      pending.add(id);
      timer ??= setTimeout(() => void flush(), DEBOUNCE_MS);
    });
    w.on("error", () => {
      w?.close();
      w = null;
      index.staleMs = 30_000; // back to the timed rebuild
    });
    index.staleMs = WATCHED_STALE_MS;
  } catch {
    w = null;
  }

  // herdr: one look every few seconds while a page listens
  let last: Map<string, string> | null = null;
  let looking = false;
  const look = async () => {
    if (looking || !listening()) return;
    looking = true;
    try {
      const now = new Map<string, string>();
      for (const a of await herdrAgentsAsync()) now.set(`${a.hsession}:${a.pane}`, JSON.stringify([a.status, a.sessionId ?? null]));
      if (last) {
        const ids = new Set<string>();
        let moved = false;
        for (const k of new Set([...last.keys(), ...now.keys()]))
          if (last.get(k) !== now.get(k)) {
            moved = true;
            for (const v of [last.get(k), now.get(k)]) {
              const sid = v ? (JSON.parse(v) as [string, string | null])[1] : null;
              if (sid) ids.add(sid);
            }
          }
        if (moved) emit({ type: "agents.changed", ids: [...ids] });
      }
      last = now;
    } catch {
    } finally {
      looking = false;
    }
  };
  const agents = setInterval(() => void look(), AGENTS_MS);
  agents.unref?.();

  return {
    transcripts: Boolean(w),
    stop: () => {
      w?.close();
      clearInterval(agents);
      if (timer) clearTimeout(timer);
    },
  };
}
