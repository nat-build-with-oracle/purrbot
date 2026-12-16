// GET /api/events: the bus (core/bus.ts) as Server-Sent Events. One stream per open page; each event is one `data:` line
// of JSON ({ type, ...ids }). A comment line every HEARTBEAT_MS keeps proxies from closing a quiet stream, and the
// browser's EventSource reconnects by itself (retry: below). Events carry names and ids only, never data.
//
// The same role rule as the data an event names (roles.ts): a person with role user hears only about their own
// sessions (sessions, turns, working, approvals, proof); rooms, tasks, herdr agents, plugins and the audit log are the
// admins' pages, so they never reach a user.
import { Elysia } from "elysia";
import { subscribe, type BusEvent } from "../core/bus";
import { whoOf } from "../http/http";
import { owns } from "../http/roles";
import type { Who } from "../http/users";

export const HEARTBEAT_MS = 15_000;

/** what a listener may hear of an event: the event, the event cut to their own ids, or null */
export function eventFor(e: BusEvent, who: Who | null): BusEvent | null {
  if (!who || who.role === "admin") return e;
  const mine = (ids: string[]) => ids.filter((id) => owns(who, id));
  switch (e.type) {
    case "sessions.changed":
    case "approvals.changed":
    case "proof.changed": {
      const ids = mine(e.ids);
      return ids.length ? { ...e, ids } : null;
    }
    case "working.changed":
      return { ...e, ids: mine(e.ids) };
    case "agents.changed":
      return null; // herdr panes are the admins' page
    case "turn.started":
    case "turn.ended":
      return owns(who, e.id) ? e : null;
    default:
      return null;
  }
}

export const eventRoutes = () =>
  new Elysia({ name: "purr/events", prefix: "/api", tags: ["System"] }).get(
    "/events",
    {
      detail: {
        summary: "Listen for changes (Server-Sent Events)",
        description:
          'One stream of small events, one JSON object per `data:` line: sessions.changed {ids}, turn.started / turn.ended {id}, working.changed {ids}, approvals.changed {ids}, agents.changed {ids}, rooms.changed {room}, tasks.changed, plugins.changed, proof.changed {ids}, audit.changed. A page fetches a route again when an event names its data. First event: {type:"hello"}; a ": ping" comment every 15 s. A user hears only about their own sessions.',
      },
    },
    ({ request }) => {
      const who = whoOf(request);
      const enc = new TextEncoder();
      let stop = () => {};
      const body = new ReadableStream<Uint8Array>({
        start(ctrl) {
          const write = (s: string) => {
            try {
              ctrl.enqueue(enc.encode(s));
            } catch {
              stop();
            }
          };
          write(`retry: 2000\ndata: ${JSON.stringify({ type: "hello" })}\n\n`);
          const off = subscribe((e) => {
            const out = eventFor(e, who);
            if (out) write(`data: ${JSON.stringify(out)}\n\n`);
          });
          const beat = setInterval(() => write(`: ping\n\n`), HEARTBEAT_MS);
          stop = () => {
            off();
            clearInterval(beat);
          };
          request.signal.addEventListener("abort", () => {
            stop();
            try {
              ctrl.close();
            } catch {}
          });
        },
        cancel() {
          stop();
        },
      });
      return new Response(body, { headers: { "content-type": "text/event-stream", "cache-control": "no-cache, no-transform", connection: "keep-alive", "x-accel-buffering": "no" } });
    },
  );
