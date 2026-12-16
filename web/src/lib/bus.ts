// The server's event bus (server/core/bus.ts) in this page: ONE EventSource on GET /api/events, shared by every hook
// that listens. Opened on the first listener, closed with the last. After a reconnect every listener hears
// { type: "reconnected" }: whatever changed while the stream was down is fetched again.
import type { BusEvent, BusEventType } from "../../../server/core/bus";
import { apiUrl, backend } from "./host";

export type { BusEvent, BusEventType };
/** what a listener hears: a server event, or that the stream came back after a gap */
export type BusMessage = BusEvent | { type: "reconnected" };
export type BusHandler = (e: BusMessage) => void;

const handlers = new Set<BusHandler>();
let source: EventSource | null = null;
let hellos = 0;

function open() {
  if (source || typeof EventSource === "undefined") return;
  source = new EventSource(apiUrl("/api/events"), { withCredentials: Boolean(backend()) });
  source.onmessage = (m) => {
    let e: BusEvent | { type: "hello" };
    try {
      e = JSON.parse(m.data);
    } catch {
      return;
    }
    if (e.type === "hello") {
      if (hellos++ > 0) for (const h of [...handlers]) h({ type: "reconnected" });
      return;
    }
    for (const h of [...handlers]) h(e);
  };
}

/** listen to the events of these types (and to reconnects); returns the function that stops it */
export function onBus(types: readonly BusEventType[], h: BusHandler): () => void {
  const want = new Set<string>(types);
  const one: BusHandler = (e) => (e.type === "reconnected" || want.has(e.type)) && h(e);
  handlers.add(one);
  open();
  return () => {
    handlers.delete(one);
    if (!handlers.size && source) {
      source.close();
      source = null;
      hellos = 0;
    }
  };
}
