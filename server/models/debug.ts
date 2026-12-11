// What happens behind the page (server/core/debug.ts, server/http/http.ts): the route timing tables.
import { t, type UnwrapSchema } from "elysia";

const ms = (description: string) => t.Number({ description });

export const DebugRouteStat = t.Object(
  {
    route: t.String({ description: "method and path, ids as :id and numbers as :n", examples: ["GET /api/sessions/:id"] }),
    count: t.Number({ description: "samples kept (the newest 500)" }),
    p50: ms("median ms"),
    p95: ms("95th percentile ms"),
    max: ms("slowest ms"),
    totalMs: ms("all samples together, ms"),
  },
  { description: "Time of one route since the server started." },
);
export type DebugRouteStat = UnwrapSchema<typeof DebugRouteStat>;

export const DebugHandlerStat = t.Object(
  {
    route: t.String({ description: "method and Elysia's route pattern", examples: ["GET /api/sessions/:id"] }),
    count: t.Number({ description: "samples kept (the newest 500)" }),
    p50: ms("median ms"),
    p95: ms("95th percentile ms"),
    max: ms("slowest ms"),
  },
  { description: "Handler time of one route pattern (elysia/trace)." },
);
export type DebugHandlerStat = UnwrapSchema<typeof DebugHandlerStat>;

export const debugModels = { DebugRouteStat, DebugHandlerStat };
