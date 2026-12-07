// Automated probe sessions: a usage refresher on the fleet runs a one-message "." turn in ~/.oracle/probe-cwd every
// 30 s. On m5 (2026-12-07) they were 32 of the newest 50 sessions and 374 of the newest 400, so the session list the
// web (200), the iOS app (300) and the CLI (500) asked for held only a handful of real chats. They are left out of
// the list, and the SDK is asked for enough extra rows to make up for them. A probe transcript is a few lines, so its
// row costs almost nothing to read (the newest 400 took as long as the newest 50).

export const isProbeSession = (s: { cwd?: string | null }): boolean => /\/\.oracle\/probe-cwd\/?$/.test(s.cwd ?? "");

const MAX_ROWS = 4000; // never read more rows than this in one listing

// One listing without the probes. `state.rowsPerChat` is how many rows it took last time to reach the limit-th real
// chat: the next listing asks for that many (plus a margin), so a full page usually takes one SDK call. A call that
// comes up short is followed by one more, sized from what it saw; the measure then follows the probes up or down.
export async function listWithoutProbes<T extends { cwd?: string | null }>(
  limit: number,
  list: (limit: number) => Promise<T[]>,
  state: { rowsPerChat: number },
): Promise<T[]> {
  let ask = Math.min(MAX_ROWS, Math.ceil(limit * Math.max(1, state.rowsPerChat) * 1.15) + 20);
  let kept: T[] = [];
  for (let round = 0; round < 2; round++) {
    const raw = await list(ask);
    kept = [];
    let needed = raw.length;
    for (let i = 0; i < raw.length; i++) {
      if (isProbeSession(raw[i])) continue;
      kept.push(raw[i]);
      if (kept.length === limit) { needed = i + 1; break; }
    }
    if (kept.length === limit) { state.rowsPerChat = needed / limit; return kept; }
    if (raw.length < ask || ask >= MAX_ROWS) return kept; // that is every row there is, or all we read
    state.rowsPerChat = raw.length / Math.max(1, kept.length);
    ask = Math.min(MAX_ROWS, Math.ceil(limit * state.rowsPerChat * 1.2) + 20);
  }
  return kept;
}
