// The event bus (Nat 2026-12-16: "one data path for the whole app"). The web used to poll 20 routes on timers (0.5-15 s
// each); now the server says WHAT changed, on one stream (GET /api/events, routes/events.ts), and a page fetches a route
// again only when an event names its data. Events are small: a name and the ids it touches, never the data itself, so
// the route a page reads still applies its role rule (roles.ts) to what it answers.
//
// Who emits:
//   sessions.changed  the transcript watcher (sessions/watch.ts): ids whose transcript was written
//   turn.started / turn.ended, working.changed   app.ts turn(): a purrbot chat turn began or ended
//   approvals.changed app.ts: a permission card was made or answered
//   agents.changed    sessions/watch.ts: herdr panes' agents changed (looked at every few seconds while a page listens);
//                     ids = the sessions whose pane appeared, went or changed status
//   rooms.changed / tasks.changed   workspaces/rooms.ts save()
//   plugins.changed   the plugin manager, when a plugin's run state changes
//   proof.changed     sessions/proof.ts logProof()
//   audit.changed     http/audit.ts audit()

export type BusEvent =
  | { type: "sessions.changed"; ids: string[] }
  | { type: "turn.started"; id: string }
  | { type: "turn.ended"; id: string }
  | { type: "working.changed"; ids: string[] }
  | { type: "approvals.changed"; ids: string[] }
  | { type: "agents.changed"; ids: string[] }
  | { type: "rooms.changed"; room?: string }
  | { type: "tasks.changed" }
  | { type: "plugins.changed" }
  | { type: "proof.changed"; ids: string[] }
  | { type: "audit.changed" };
export type BusEventType = BusEvent["type"];
export type BusListener = (e: BusEvent) => void;

const listeners = new Set<BusListener>();

/** tell every listener; a listener that throws is dropped from this event only */
export function emit(e: BusEvent) {
  for (const l of listeners)
    try {
      l(e);
    } catch {}
}

/** listen until the returned function is called */
export function subscribe(l: BusListener): () => void {
  listeners.add(l);
  return () => void listeners.delete(l);
}

/** how many listen now (the herdr look runs only while someone does) */
export const listening = () => listeners.size;
