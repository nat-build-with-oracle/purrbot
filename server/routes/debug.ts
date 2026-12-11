// What happens behind the page: the debug event stream (SSE), the page's own telemetry, the route timing tables.
import { Elysia, t } from "elysia";
import { debugStream, dlog } from "../core/debug";
import { handlerStats, parsers, routeStats } from "../http/http";
import { commonModels } from "../models/common";
import { DebugHandlerStat, DebugRouteStat, debugModels } from "../models/debug";

export const debugRoutes = new Elysia({ name: "purr/debug", prefix: "/api/debug", tags: ["Debug"] })
  .use(parsers)
  .model({ ...commonModels, ...debugModels })
  // replay what is kept for a session (or everything), then stream live; a closed client ends the stream.
  // Server-Sent Events: stays a Response (text/event-stream), so there is no 200 in a response map.
  .get(
    "",
    {
      query: t.Object({ session: t.Optional(t.String({ description: "only this session's events (and those of no session)", examples: ["11111111-2222-3333-4444-555555555555"] })) }),
      detail: {
        summary: "Stream the debug log (SSE)",
        description:
          "Server-Sent Events: every kept event that matches (the last 4000), then live ones, one `data: <JSON DebugEvent>` frame each, a `: ping` comment every 15 s. The Debug panel reads it.",
      },
    },
    ({ request, query }) => debugStream(request, query.session ?? null),
  )
  // the page's own telemetry: errors, websocket states, slow fetches
  .post(
    "/client",
    {
      parse: "lenient",
      body: t.Object({
        kind: t.Optional(t.String({ description: "logged as app.<kind> (letters, digits, . and -, 40 chars)", examples: ["fetch.failed"] })),
        session: t.Optional(t.Nullable(t.String({ examples: ["11111111-2222-3333-4444-555555555555"] }))),
        data: t.Optional(t.Unknown({ description: "free-form detail", examples: [{ url: "/api/sessions", status: 502, ms: 120 }] })),
      }),
      response: { 200: "Ok" },
      detail: { summary: "Log the page's own telemetry", description: "The page reports its errors, websocket states and slow or failed fetches here; they go into the debug log as app.<kind>. An empty or broken body logs app.client." },
    },
    ({ body }) => {
      dlog(`app.${String(body.kind ?? "client").replace(/[^\w.-]/g, "").slice(0, 40)}`, body.session ?? null, body.data ?? {});
      return { ok: true };
    },
  )
  // time per route since start, slowest first (count, p50, p95, max, total ms)
  .get(
    "/routes",
    {
      response: { 200: t.Array(DebugRouteStat) },
      detail: { summary: "Read time per route", description: "Every route's request time since the server started, slowest p95 first: the baseline a server change is measured against." },
    },
    () => routeStats(),
  )
  // handler time per Elysia route pattern (elysia/trace)
  .get(
    "/handlers",
    {
      response: { 200: t.Array(DebugHandlerStat) },
      detail: { summary: "Read handler time per route pattern", description: "Handler time only (Elysia's lifecycle trace), per method and route pattern, slowest p95 first." },
    },
    () => handlerStats(),
  );
