// What happens behind the page: the debug event stream (SSE), the page's own telemetry, the route timing tables.
import { Elysia } from "elysia";
import { debugStream, dlog } from "../core/debug";
import { handlerStats, parsers, routeStats } from "../http/http";

export const debugRoutes = new Elysia({ name: "purr/debug", prefix: "/api/debug" , tags: ["Debug"] })
  .use(parsers)
  // replay what is kept for a session (or everything), then stream live; a closed client ends the stream
  .get("", ({ request, query }) => debugStream(request, query.session ?? null))
  // the page's own telemetry: errors, websocket states, slow fetches
  .post("/client", { parse: "lenient" }, ({ body }) => {
    const e = body as { kind?: string; session?: string | null; data?: unknown };
    dlog(`app.${String(e.kind ?? "client").replace(/[^\w.-]/g, "").slice(0, 40)}`, e.session ?? null, e.data ?? {});
    return { ok: true };
  })
  // time per route since start, slowest first (count, p50, p95, max, total ms)
  .get("/routes", () => routeStats())
  // handler time per Elysia route pattern (elysia/trace)
  .get("/handlers", () => handlerStats());
